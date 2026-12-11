import crypto from "node:crypto";

interface CacheEntry<T> {
  value: T;
  etag: string;
  expiresAt: number;
}

class BoundedTtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): { value: T; etag: string } | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits++;
    return { value: entry.value as T, etag: entry.etag };
  }

  set<T>(key: string, value: T, ttlMs: number): string {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    const serialized = JSON.stringify(value);
    const etag = `"${crypto.createHash("sha1").update(serialized).digest("hex").slice(0, 16)}"`;
    this.store.set(key, {
      value,
      etag,
      expiresAt: Date.now() + ttlMs,
    });
    return etag;
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) {
        this.store.delete(k);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Number(((this.hits / total) * 100).toFixed(2)) : 0,
    };
  }
}

export const appCache = new BoundedTtlCache(600);
