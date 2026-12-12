"use client";

export type LottieJson = Record<string, unknown>;

const CACHE_VERSION = "v1";
const CACHE_NAME = `game-lottie-assets-${CACHE_VERSION}`;
const IDB_NAME = "danabet-lottie-cache";
const IDB_STORE = "animations";

export const LOTTIE_ASSETS = {
  BIG_WIN_BANNER: "/animations/big-win-banner.json",
  ETHIOPIA_BIRR_COINS: "/animations/ethiopia-birr-coins-celebration.json",
  ADDIS_JET_3D: "/animations/addis-jet-3d.json",
  ADDIS_JET_CRASH: "/animations/addis-jet-crash.json",
  MINES_CHEST_IDLE: "/animations/mines-chest-idle.json",
  MINES_DIAMOND_WIN: "/animations/mines-diamond-win.json",
  MINES_BOMB_LOSE: "/animations/mines-bomb-lose.json",
} as const;

export const ALL_GAME_LOTTIE_ASSETS: readonly string[] = Object.values(LOTTIE_ASSETS);

class LottieAssetCache {
  private memoryCache = new Map<string, LottieJson>();
  private pendingFetches = new Map<string, Promise<LottieJson>>();
  private preloadedAll = false;

  /**
   * L1 synchronous retrieval (0ms latency) when already parsed in memory.
   */
  getSync(src: string): LottieJson | null {
    return this.memoryCache.get(src) ?? null;
  }

  /**
   * Returns a safe deep copy so lottie-web's internal layer/asset mutations
   * never corrupt the shared L1 memory object across 25+ concurrent instances
   * or 50+ consecutive rounds.
   */
  cloneData(data: LottieJson): LottieJson {
    if (typeof structuredClone === "function") {
      return structuredClone(data);
    }
    return JSON.parse(JSON.stringify(data)) as LottieJson;
  }

  /**
   * L1 (Memory) -> L2 (CacheStorage / IndexedDB) -> Deduplicated Network Fetch.
   */
  async get(src: string): Promise<LottieJson> {
    const mem = this.memoryCache.get(src);
    if (mem) return mem;

    const inflight = this.pendingFetches.get(src);
    if (inflight) return inflight;

    const promise = this.loadWithPersistence(src).finally(() => {
      this.pendingFetches.delete(src);
    });

    this.pendingFetches.set(src, promise);
    return promise;
  }

  /**
   * Preload a specific list of URLs concurrently (deduplicated).
   */
  async preload(urls: readonly string[]): Promise<void> {
    await Promise.allSettled(urls.map((url) => this.get(url)));
  }

  /**
   * Silently preloads all game Lottie JSONs during browser idle time.
   */
  preloadAllIdle(): void {
    if (typeof window === "undefined" || this.preloadedAll) return;
    this.preloadedAll = true;

    const run = () => {
      void this.preload(ALL_GAME_LOTTIE_ASSETS);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };

    if (typeof win.requestIdleCallback === "function") {
      win.requestIdleCallback(run, { timeout: 1500 });
    } else {
      window.setTimeout(run, 120);
    }
  }

  private async loadWithPersistence(src: string): Promise<LottieJson> {
    // 1. Check L2 CacheStorage
    const fromCacheApi = await this.readFromCacheStorage(src);
    if (fromCacheApi) {
      this.memoryCache.set(src, fromCacheApi);
      return fromCacheApi;
    }

    // 2. Check L2 IndexedDB fallback
    const fromIdb = await this.readFromIndexedDb(src);
    if (fromIdb) {
      this.memoryCache.set(src, fromIdb);
      return fromIdb;
    }

    // 3. Single network fetch (relies on immutable HTTP cache headers as well)
    const response = await fetch(src, {
      method: "GET",
      cache: "force-cache",
      credentials: "same-origin",
    });

    if (!response.ok) {
      throw new Error(`Failed to load Lottie asset ${src} (${response.status})`);
    }

    const clonedForStorage = response.clone();
    const json = (await response.json()) as LottieJson;
    this.memoryCache.set(src, json);

    // Persist asynchronously in L2 without blocking rendering
    void this.writeToCacheStorage(src, clonedForStorage).then((stored) => {
      if (!stored) {
        void this.writeToIndexedDb(src, json);
      }
    });

    return json;
  }

  private async readFromCacheStorage(src: string): Promise<LottieJson | null> {
    if (typeof window === "undefined" || !("caches" in window)) return null;
    try {
      const cache = await window.caches.open(CACHE_NAME);
      const match = await cache.match(src);
      if (!match) return null;
      return (await match.json()) as LottieJson;
    } catch {
      return null;
    }
  }

  private async writeToCacheStorage(src: string, response: Response): Promise<boolean> {
    if (typeof window === "undefined" || !("caches" in window)) return false;
    try {
      const cache = await window.caches.open(CACHE_NAME);
      await cache.put(src, response);
      return true;
    } catch {
      return false;
    }
  }

  private openIdb(): Promise<IDBDatabase | null> {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async readFromIndexedDb(src: string): Promise<LottieJson | null> {
    const db = await this.openIdb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(`${CACHE_VERSION}:${src}`);
        req.onsuccess = () => resolve((req.result as LottieJson | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async writeToIndexedDb(src: string, data: LottieJson): Promise<void> {
    const db = await this.openIdb();
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(data, `${CACHE_VERSION}:${src}`);
    } catch {
      /* ignore quota or private-mode errors */
    }
  }
}

export const lottieCache = new LottieAssetCache();
