"use client";

import { lottieCache, LOTTIE_ASSETS } from "@/lib/lottieCache";

export interface ParachuteDropItem {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  swayPhase: number;
  label: string;
  payoutText: string;
  multText: string;
  isMine: boolean;
}

interface BuildingSprite {
  x: number;
  kind: "tower" | "hangar" | "terminal";
  w: number;
  h: number;
}

interface CloudInstance {
  x: number;
  yFrac: number;
  scale: number;
  alpha: number;
  speedMul: number;
  variant: number;
}

interface StarInstance {
  xFrac: number;
  yFrac: number;
  size: number;
  twinklePhase: number;
  speedMul: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function lerpColor(hexA: [number, number, number], hexB: [number, number, number], t: number): string {
  const k = clamp(t, 0, 1);
  const r = Math.round(lerp(hexA[0], hexB[0], k));
  const g = Math.round(lerp(hexA[1], hexB[1], k));
  const b = Math.round(lerp(hexA[2], hexB[2], k));
  return `rgb(${r},${g},${b})`;
}

export class CrashCanvasWorld {
  private jetImage: HTMLImageElement | null = null;
  private flameImages: HTMLImageElement[] = [];
  private cloudSprites: HTMLCanvasElement[] = [];
  private buildingSprites: Record<"tower" | "hangar" | "terminal", HTMLCanvasElement> | null = null;
  private parachuteSprite: HTMLCanvasElement | null = null;
  private moonSprite: HTMLCanvasElement | null = null;
  private planetSprite: HTMLCanvasElement | null = null;
  private satelliteSprite: HTMLCanvasElement | null = null;
  private preloaded = false;

  private buildings: BuildingSprite[] = [];
  private clouds: CloudInstance[] = [];
  private stars: StarInstance[] = [];
  private groundScrollPx = 0;
  private spaceScrollPx = 0;
  private satXFrac = 0.85;
  private moonXFrac = 0.78;
  private planetXFrac = 0.25;

  // Object-pooled parachute drops (zero GC churn)
  private parachutePool: ParachuteDropItem[] = Array.from({ length: 32 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    swayPhase: 0,
    label: "",
    payoutText: "",
    multText: "",
    isMine: false,
  }));

  // Fly-away aircraft state
  private flyAwayActive = false;
  private flyAwayOffsetX = 0;
  private flyAwayOffsetY = 0;
  private flyAwayScale = 1;
  private flyAwayVx = 0;
  private flyAwayVy = 0;

  // Last computed jet screen position so parachute drops originate directly at the aircraft
  public lastJetX = 200;
  public lastJetY = 180;
  private frozenCurveEndX = 0;
  private frozenCurveEndY = 0;
  private hasFrozenCurveEnd = false;

  constructor() {
    this.initEntities();
  }

  private initEntities() {
    // Parallax airport skyline
    const kinds: Array<"tower" | "hangar" | "terminal"> = ["hangar", "terminal", "tower", "hangar", "terminal", "tower"];
    let cursorX = 40;
    this.buildings = kinds.map((kind, i) => {
      const w = kind === "tower" ? 56 : kind === "hangar" ? 132 : 148;
      const h = kind === "tower" ? 118 : kind === "hangar" ? 64 : 76;
      const item: BuildingSprite = { x: cursorX, kind, w, h };
      cursorX += w + 70 + (i % 2) * 35;
      return item;
    });

    // Multi-layered volumetric clouds
    this.clouds = [
      { x: 0.12, yFrac: 0.22, scale: 1.05, alpha: 0.42, speedMul: 0.65, variant: 0 },
      { x: 0.48, yFrac: 0.14, scale: 0.85, alpha: 0.35, speedMul: 0.9, variant: 1 },
      { x: 0.78, yFrac: 0.32, scale: 1.25, alpha: 0.48, speedMul: 1.15, variant: 2 },
      { x: 0.96, yFrac: 0.46, scale: 0.9, alpha: 0.34, speedMul: 0.78, variant: 0 },
      { x: 0.3, yFrac: 0.56, scale: 1.1, alpha: 0.3, speedMul: 1.35, variant: 1 },
    ];

    // Deep-space starfield
    this.stars = Array.from({ length: 75 }, (_, i) => ({
      xFrac: ((i * 137.5) % 100) / 100,
      yFrac: ((i * 73.1 + 19) % 92) / 100,
      size: i % 5 === 0 ? 2.2 : i % 2 === 0 ? 1.4 : 0.9,
      twinklePhase: i * 0.7,
      speedMul: 0.18 + (i % 4) * 0.12,
    }));
  }

  async preloadSprites(): Promise<void> {
    if (this.preloaded || typeof document === "undefined") return;
    this.preloaded = true;

    // Build procedural offscreen sprites immediately in memory
    this.cloudSprites = [0, 1, 2].map((v) => this.buildCloudSprite(v));
    this.buildingSprites = {
      tower: this.buildTowerSprite(),
      hangar: this.buildHangarSprite(),
      terminal: this.buildTerminalSprite(),
    };
    this.parachuteSprite = this.buildParachuteSprite();
    this.moonSprite = this.buildMoonSprite();
    this.planetSprite = this.buildRingedPlanetSprite();
    this.satelliteSprite = this.buildSatelliteSprite();

    // Load aircraft & afterburner sprites from cached Lottie JSON
    try {
      const jetData = (await lottieCache.get(LOTTIE_ASSETS.ADDIS_JET_3D)) as {
        assets?: Array<{ id: string; p: string }>;
      };
      const assets = jetData.assets ?? [];
      const loadImg = (dataUrl: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = dataUrl;
        });

      const bodyAsset = assets.find((a) => a.id === "jet_body");
      if (bodyAsset?.p) {
        this.jetImage = await loadImg(bodyAsset.p);
      }
      const flameIds = ["flame_1", "flame_2", "flame_3"];
      const loadedFlames: HTMLImageElement[] = [];
      for (const fid of flameIds) {
        const fa = assets.find((a) => a.id === fid);
        if (fa?.p) loadedFlames.push(await loadImg(fa.p));
      }
      this.flameImages = loadedFlames;
    } catch {
      /* fallback vector jet draws cleanly if Lottie not ready yet */
    }
  }

  triggerFlyAway() {
    if (this.flyAwayActive) return;
    this.flyAwayActive = true;
    this.flyAwayOffsetX = 0;
    this.flyAwayOffsetY = 0;
    this.flyAwayScale = 1;
    this.flyAwayVx = 420;
    this.flyAwayVy = -190;
  }

  resetRound() {
    this.flyAwayActive = false;
    this.flyAwayOffsetX = 0;
    this.flyAwayOffsetY = 0;
    this.flyAwayScale = 1;
    this.flyAwayVx = 0;
    this.flyAwayVy = 0;
    this.hasFrozenCurveEnd = false;
  }

  spawnParachuteDrop(label: string, payoutText: string, multText: string, isMine: boolean) {
    // Acquire inactive slot from object pool
    let slot = this.parachutePool.find((p) => !p.active);
    if (!slot) {
      slot = this.parachutePool.reduce((oldest, cur) => (cur.age > oldest.age ? cur : oldest), this.parachutePool[0]);
    }
    slot.active = true;
    // Always spawn above and behind (to the left of) the aircraft
    slot.x = this.lastJetX - 44 - Math.random() * 42;
    slot.y = Math.max(46, this.lastJetY - 28 - Math.random() * 28);
    slot.vx = -60 - Math.random() * 38;
    slot.vy = 18 + Math.random() * 14;
    slot.age = 0;
    slot.swayPhase = Math.random() * Math.PI * 2;
    slot.label = label;
    slot.payoutText = payoutText;
    slot.multText = multText;
    slot.isMine = isMine;
  }

  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    state: {
      status: "betting" | "flying" | "crashed";
      serverMult: number;
      timeSec: number;
    },
  ) {
    const { status, serverMult, timeSec } = state;
    const isFlying = status === "flying";
    const isCrashed = status === "crashed";

    // Altitude thresholds strictly driven by authoritative server multiplier
    const groundAlpha = serverMult <= 2.6 ? 1 : serverMult >= 3.0 ? 0 : 1 - (serverMult - 2.6) / 0.4;
    const cloudAlpha =
      serverMult <= 4.4 ? 1 : serverMult >= 5.0 ? 0 : 1 - (serverMult - 4.4) / 0.6;
    const spaceAlpha = serverMult <= 4.5 ? 0 : serverMult >= 5.3 ? 1 : (serverMult - 4.5) / 0.8;

    // 1. Multi-Stage Sky Gradient (Dusk Runway -> Twilight Atmosphere -> Deep Outer Space)
    const skyMix = clamp((serverMult - 1.0) / 4.2, 0, 1);
    const spaceMix = spaceAlpha;

    const topCol =
      spaceMix > 0.01
        ? lerpColor([18, 28, 62], [3, 5, 16], spaceMix)
        : lerpColor([22, 34, 68], [13, 21, 50], skyMix);
    const midCol =
      spaceMix > 0.01
        ? lerpColor([36, 52, 96], [6, 10, 28], spaceMix)
        : lerpColor([48, 62, 106], [24, 38, 78], skyMix);
    const botCol =
      spaceMix > 0.01
        ? lerpColor([66, 56, 86], [11, 16, 40], spaceMix)
        : lerpColor([118, 76, 86], [48, 52, 92], skyMix);

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, topCol);
    grad.addColorStop(0.58, midCol);
    grad.addColorStop(1, botCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // 2. Stage 3 — Deep Outer Space (> 5.00x, smoothly fades in past 4.50x)
    if (spaceAlpha > 0.01) {
      this.renderSpaceStage(ctx, width, height, dt, isFlying ? serverMult : 1, spaceAlpha, timeSec);
    }

    // 3. Stage 2 — Atmosphere & Parallax Clouds (1.00x to 5.00x, hidden > 5.00x)
    if (cloudAlpha > 0.01) {
      this.renderCloudsStage(ctx, width, height, dt, isFlying, serverMult, cloudAlpha);
    }

    // 4. Stage 1 — Illuminated Runway, Airport Buildings & Watch Towers (1.00x to 3.00x, hidden > 3.00x)
    const runwayY = height - 44;
    if (groundAlpha > 0.01) {
      this.renderGroundStage(ctx, width, height, runwayY, dt, isFlying, serverMult, groundAlpha, timeSec);
    }

    // 5. Update & Render Object-Pooled Parachute Cashout Boxes
    this.renderParachutes(ctx, width, height, dt);

    // 6. Aircraft Physics, Framing & Fly-Away
    if (this.flyAwayActive) {
      this.flyAwayVx += 1350 * dt;
      this.flyAwayVy -= 640 * dt;
      this.flyAwayOffsetX += this.flyAwayVx * dt;
      this.flyAwayOffsetY += this.flyAwayVy * dt;
      this.flyAwayScale = Math.max(0.28, this.flyAwayScale - 0.55 * dt);
    }

    // Centered upper-sky framing: rests horizontally (0°) on runway at countdown, lifts cleanly above lower multiplier HUD
    const liftT = status === "betting" ? 0 : clamp(Math.log(Math.max(1, serverMult)) / Math.log(2.2), 0, 1);
    const restX = width * 0.5;
    const restY = runwayY - 26;
    const centerCruiseY = height * 0.34;

    const bob = isFlying ? Math.sin(timeSec * 3.6) * 4.5 : 0;
    const jetX = restX + (isCrashed ? this.flyAwayOffsetX : 0);
    const jetY = lerp(restY, centerCruiseY, liftT) + bob + (isCrashed ? this.flyAwayOffsetY : 0);

    this.lastJetX = jetX;
    this.lastJetY = jetY;

    // 0° horizontal at countdown & 1.00x, gentle ~12°–15° climb angle as multiplier builds
    const pitchDeg = status === "betting" ? 0 : isCrashed ? -22 : -13.5 * clamp((serverMult - 1.0) / 1.2, 0, 1);
    const jetScale = isCrashed ? this.flyAwayScale : 1;

    // 5b. Exponential Climax Graph & Contrail Trailer behind the Aircraft
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const tailX = jetX - Math.cos(pitchRad) * 34 * jetScale;
    const tailY = jetY - Math.sin(pitchRad) * 34 * jetScale + 4 * jetScale;
    if (isFlying) {
      this.frozenCurveEndX = tailX;
      this.frozenCurveEndY = tailY;
      this.hasFrozenCurveEnd = true;
    }
    this.renderClimaxGraph(
      ctx,
      width,
      height,
      runwayY,
      groundAlpha,
      status,
      serverMult,
      isCrashed && this.hasFrozenCurveEnd ? this.frozenCurveEndX : tailX,
      isCrashed && this.hasFrozenCurveEnd ? this.frozenCurveEndY : tailY,
      timeSec,
    );

    if (jetX < width + 180 && jetY > -180) {
      this.drawAircraft(ctx, jetX, jetY, pitchDeg, jetScale, isFlying || isCrashed, timeSec);
    }
  }

  private renderClimaxGraph(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    runwayY: number,
    groundAlpha: number,
    status: "betting" | "flying" | "crashed",
    mult: number,
    endX: number,
    endY: number,
    timeSec: number,
  ) {
    const graphLeft = 42;
    const graphBottom = lerp(height - 26, runwayY - 8, groundAlpha);
    const graphTop = 44;

    ctx.save();

    // Subtle Y-axis & X-axis graph gridlines + multiplier scale labels
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(graphLeft, graphTop);
    ctx.lineTo(graphLeft, graphBottom);
    ctx.lineTo(width - 18, graphBottom);
    ctx.stroke();

    const maxScaleMult = Math.max(2.0, mult * 1.15);
    const labelLevels = 4;
    ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= labelLevels; i++) {
      const frac = i / labelLevels;
      const gy = lerp(graphBottom, graphTop + 14, frac);
      const val = 1.0 + (maxScaleMult - 1.0) * frac;

      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.beginPath();
      ctx.moveTo(graphLeft, gy);
      ctx.lineTo(width - 18, gy);
      ctx.stroke();

      ctx.fillStyle = "rgba(203, 213, 225, 0.62)";
      ctx.fillText(`${val.toFixed(val >= 10 ? 0 : 1)}x`, graphLeft - 6, gy);
    }

    if (status === "betting") {
      ctx.restore();
      return;
    }

    const isCrashed = status === "crashed";
    const clampedEndX = clamp(endX, graphLeft + 12, width - 20);
    const clampedEndY = clamp(endY, graphTop, graphBottom - 2);
    const spanX = Math.max(20, clampedEndX - graphLeft);

    // Sample an exponential climb curve from origin (graphLeft, graphBottom) to aircraft tail
    const steps = 36;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = graphLeft + spanX * t;
      // Exponential curve power rises with multiplier for dramatic climax shape
      const expPow = 1.65 + clamp((mult - 1) * 0.12, 0, 1.35);
      const y = lerp(graphBottom, clampedEndY, Math.pow(t, expPow));
      pts.push({ x, y });
    }

    // Shaded gradient area beneath the climax curve
    const areaGrad = ctx.createLinearGradient(0, clampedEndY, 0, graphBottom);
    if (isCrashed) {
      areaGrad.addColorStop(0, "rgba(244, 63, 94, 0.34)");
      areaGrad.addColorStop(0.65, "rgba(244, 63, 94, 0.10)");
      areaGrad.addColorStop(1, "rgba(244, 63, 94, 0.01)");
    } else {
      areaGrad.addColorStop(0, "rgba(245, 184, 46, 0.32)");
      areaGrad.addColorStop(0.55, "rgba(16, 185, 129, 0.14)");
      areaGrad.addColorStop(1, "rgba(245, 184, 46, 0.01)");
    }

    ctx.beginPath();
    ctx.moveTo(graphLeft, graphBottom);
    for (const p of pts) {
      ctx.lineTo(p.x, p.y);
    }
    ctx.lineTo(clampedEndX, graphBottom);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Glowing primary trajectory curve line
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = isCrashed ? "#FB7185" : "#FDE047";
    ctx.shadowColor = isCrashed ? "rgba(244, 63, 94, 0.85)" : "rgba(245, 184, 46, 0.85)";
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();

    // Animated jet contrail / trailer ribbon directly behind aircraft tail
    if (!isCrashed) {
      const trailLen = 84;
      const trailGrad = ctx.createLinearGradient(clampedEndX - trailLen, clampedEndY + 12, clampedEndX, clampedEndY);
      trailGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      trailGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.35)");
      trailGrad.addColorStop(1, "rgba(253, 224, 71, 0.85)");

      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const u = i / 12;
        const tx = clampedEndX - trailLen * (1 - u);
        const wave = Math.sin(timeSec * 18 + u * 6) * (1 - u) * 2.5;
        const ty = clampedEndY + (1 - u) * 14 + wave;
        if (i === 0) ctx.moveTo(tx, ty);
        else ctx.lineTo(tx, ty);
      }
      ctx.stroke();

      // Luminous apex node at curve tip
      ctx.fillStyle = "#FEF08A";
      ctx.beginPath();
      ctx.arc(clampedEndX, clampedEndY, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderSpaceStage(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    mult: number,
    alpha: number,
    timeSec: number,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    const speed = 18 + Math.min(80, Math.max(0, mult - 5) * 4.5);
    this.spaceScrollPx += dt * speed;

    // Subtle cosmic nebula glow
    const neb = ctx.createRadialGradient(width * 0.72, height * 0.28, 12, width * 0.72, height * 0.28, width * 0.42);
    neb.addColorStop(0, "rgba(99, 102, 241, 0.22)");
    neb.addColorStop(0.5, "rgba(168, 85, 247, 0.08)");
    neb.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, width, height);

    // Parallax twinkling stars
    for (const s of this.stars) {
      const sx = (((s.xFrac * width - this.spaceScrollPx * s.speedMul) % width) + width) % width;
      const sy = s.yFrac * height;
      const twinkle = 0.45 + 0.55 * Math.sin(timeSec * 3.1 + s.twinklePhase);
      ctx.globalAlpha = alpha * twinkle;
      ctx.fillStyle = s.size > 1.8 ? "#FEF08A" : "#E2E8F0";
      ctx.beginPath();
      ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = alpha;

    // Textured ringed planet drifting gently across upper-left space
    this.planetXFrac -= (dt * speed * 0.16) / Math.max(400, width);
    if (this.planetXFrac < -0.2) this.planetXFrac = 1.18;
    if (this.planetSprite) {
      ctx.drawImage(this.planetSprite, this.planetXFrac * width - 58, height * 0.14, 116, 76);
    }

    // Moon drifting across upper-right space
    this.moonXFrac -= (dt * speed * 0.25) / Math.max(400, width);
    if (this.moonXFrac < -0.15) this.moonXFrac = 1.15;
    if (this.moonSprite) {
      ctx.drawImage(this.moonSprite, this.moonXFrac * width - 34, height * 0.12, 68, 68);
    }

    // Orbiting satellite
    this.satXFrac -= (dt * speed * 0.42) / Math.max(400, width);
    if (this.satXFrac < -0.15) this.satXFrac = 1.15;
    if (this.satelliteSprite) {
      const satY = height * 0.28 + Math.sin(timeSec * 1.1) * 8;
      ctx.drawImage(this.satelliteSprite, this.satXFrac * width - 22, satY - 14, 44, 28);
    }

    ctx.restore();
  }

  private renderCloudsStage(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    isFlying: boolean,
    mult: number,
    alpha: number,
  ) {
    ctx.save();
    const speedFrac = (isFlying ? 0.12 + Math.min(0.45, (mult - 1) * 0.08) : 0.025) * dt;
    for (const c of this.clouds) {
      c.x -= speedFrac * c.speedMul;
      if (c.x < -0.28) c.x = 1.24;
      const sprite = this.cloudSprites[c.variant % this.cloudSprites.length];
      if (!sprite) continue;
      ctx.globalAlpha = alpha * c.alpha;
      const w = sprite.width * c.scale;
      const h = sprite.height * c.scale;
      ctx.drawImage(sprite, c.x * width - w * 0.5, c.yFrac * height - h * 0.5, w, h);
    }
    ctx.restore();
  }

  private renderGroundStage(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    runwayY: number,
    dt: number,
    isFlying: boolean,
    mult: number,
    alpha: number,
    timeSec: number,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    const scrollSpeed = isFlying ? 190 + Math.min(340, (mult - 1) * 140) : 0;
    this.groundScrollPx += dt * scrollSpeed;

    // Distant horizon silhouette
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fillRect(0, runwayY - 18, width, 20);

    // Parallax Airport Hangars, Terminals & Control Towers
    const totalSpan = Math.max(width + 260, 960);
    if (this.buildingSprites) {
      for (const b of this.buildings) {
        const sprite = this.buildingSprites[b.kind];
        const bx = (((b.x - this.groundScrollPx * 0.52) % totalSpan) + totalSpan) % totalSpan - 150;
        ctx.drawImage(sprite, bx, runwayY - b.h + 4, b.w, b.h);
      }
    }

    // Illuminated Runway Tarmac
    const tarmacGrad = ctx.createLinearGradient(0, runwayY, 0, height);
    tarmacGrad.addColorStop(0, "#1E293B");
    tarmacGrad.addColorStop(0.35, "#0F172A");
    tarmacGrad.addColorStop(1, "#070B14");
    ctx.fillStyle = tarmacGrad;
    ctx.fillRect(0, runwayY, width, height - runwayY);

    // Top runway edge glow strip
    ctx.fillStyle = "rgba(245, 184, 46, 0.45)";
    ctx.fillRect(0, runwayY, width, 2);

    // Scrolling dashed center-line stripes
    const dashStep = 64;
    const dashOffset = this.groundScrollPx % dashStep;
    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    for (let x = -dashStep; x < width + dashStep; x += dashStep) {
      ctx.fillRect(x - dashOffset, runwayY + 20, 34, 4);
    }

    // Pulsing runway edge beacon lights
    const lightStep = 84;
    const lightOffset = this.groundScrollPx % lightStep;
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5);
    for (let x = -lightStep; x < width + lightStep; x += lightStep) {
      const lx = x - lightOffset;
      ctx.fillStyle = `rgba(250, 204, 21, ${0.8 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx, runwayY + 5, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(52, 211, 153, ${0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx + 42, runwayY + 36, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderParachutes(ctx: CanvasRenderingContext2D, _width: number, height: number, dt: number) {
    ctx.save();
    const maxMidAirY = height * 0.62;
    for (const p of this.parachutePool) {
      if (!p.active) continue;
      p.age += dt;
      p.x += p.vx * dt + Math.sin(p.age * 3.8 + p.swayPhase) * 14 * dt;
      p.y += p.vy * dt;

      // Fade out smoothly in mid-air before ever reaching the ground/runway
      const fadeOut =
        p.age > 2.2
          ? Math.max(0, 1 - (p.age - 2.2) / 0.7)
          : p.y > maxMidAirY - 36
            ? Math.max(0, (maxMidAirY - p.y) / 36)
            : 1;

      if (fadeOut <= 0.02 || p.x < -110 || p.y >= maxMidAirY) {
        p.active = false;
        continue;
      }

      const tilt = Math.sin(p.age * 3.8 + p.swayPhase) * 0.14;
      ctx.save();
      ctx.globalAlpha = fadeOut * clamp(p.age * 5, 0, 1);
      ctx.translate(p.x, p.y);
      ctx.rotate(tilt);

      if (this.parachuteSprite) {
        ctx.drawImage(this.parachuteSprite, -20, -28, 40, 44);
      }

      // Floating player & ETB payout badge attached to package
      const badgeText = `${p.label} • ${p.payoutText}`;
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tw = ctx.measureText(badgeText).width;
      const bw = tw + 14;
      const bh = 18;
      const bx = -bw / 2;
      const by = 18;

      ctx.fillStyle = p.isMine ? "rgba(16, 185, 129, 0.95)" : "rgba(15, 23, 42, 0.88)";
      ctx.strokeStyle = p.isMine ? "#A7F3D0" : "rgba(245, 184, 46, 0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = p.isMine ? "#052E16" : "#FEF3C7";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, 0, by + bh / 2);

      ctx.restore();
    }
    ctx.restore();
  }

  private drawAircraft(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    pitchDeg: number,
    scale: number,
    afterburnerOn: boolean,
    timeSec: number,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // jet_body.png artwork nose is tilted ~34° up; +34° clockwise brings it to 0° horizontal
    const baseArtworkCorrectionRad = (34 * Math.PI) / 180;
    const pitchRad = (pitchDeg * Math.PI) / 180;
    ctx.rotate(pitchRad);

    // Subtle under-jet thrust halo when flying
    if (afterburnerOn) {
      const glow = ctx.createRadialGradient(-34, 6, 2, -34, 6, 36);
      glow.addColorStop(0, "rgba(250, 204, 21, 0.65)");
      glow.addColorStop(0.5, "rgba(56, 189, 248, 0.25)");
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(-34, 6, 36, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.jetImage) {
      ctx.rotate(baseArtworkCorrectionRad);
      // Draw pulsing afterburner flame sprite behind jet tail
      if (afterburnerOn && this.flameImages.length > 0) {
        const fIdx = Math.floor(timeSec * 24) % this.flameImages.length;
        const fImg = this.flameImages[fIdx];
        const flicker = 0.92 + Math.sin(timeSec * 40) * 0.1;
        ctx.drawImage(fImg, -74 * flicker, 4, 58 * flicker, 36 * flicker);
      }
      ctx.drawImage(this.jetImage, -52, -36, 108, 73);
    } else {
      // Crisp fallback vector jet while image finishes initial decode
      ctx.fillStyle = "#F5B82E";
      ctx.beginPath();
      ctx.moveTo(46, 0);
      ctx.lineTo(-34, -14);
      ctx.lineTo(-22, 0);
      ctx.lineTo(-34, 14);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  // ---------- Pre-rendered Offscreen Sprites ----------
  private buildCloudSprite(variant: number): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 200;
    c.height = 90;
    const ctx = c.getContext("2d")!;
    const puffs =
      variant === 0
        ? [
            [62, 54, 26],
            [95, 42, 34],
            [132, 50, 28],
            [158, 60, 18],
          ]
        : variant === 1
          ? [
              [55, 58, 22],
              [88, 46, 32],
              [125, 44, 30],
              [155, 56, 20],
            ]
          : [
              [50, 56, 24],
              [82, 42, 30],
              [114, 38, 35],
              [148, 52, 24],
            ];
    for (const [px, py, r] of puffs) {
      const g = ctx.createRadialGradient(px, py - 4, 2, px, py, r);
      g.addColorStop(0, "rgba(255, 255, 255, 0.95)");
      g.addColorStop(0.7, "rgba(226, 232, 240, 0.72)");
      g.addColorStop(1, "rgba(226, 232, 240, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  private buildTowerSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 56;
    c.height = 118;
    const ctx = c.getContext("2d")!;
    // Shaft
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(20, 32, 16, 86);
    // Cab
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.moveTo(8, 18);
    ctx.lineTo(48, 18);
    ctx.lineTo(42, 34);
    ctx.lineTo(14, 34);
    ctx.closePath();
    ctx.fill();
    // Glowing ATC glass windows
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(12, 21, 32, 7);
    // Radar antenna & red beacon
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, 18);
    ctx.lineTo(28, 6);
    ctx.stroke();
    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.arc(28, 5, 3, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private buildHangarSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 132;
    c.height = 64;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#1E293B";
    ctx.beginPath();
    ctx.moveTo(4, 64);
    ctx.lineTo(4, 28);
    ctx.quadraticCurveTo(66, 4, 128, 28);
    ctx.lineTo(128, 64);
    ctx.closePath();
    ctx.fill();
    // Hangar bay door glow
    ctx.fillStyle = "rgba(245, 184, 46, 0.35)";
    ctx.fillRect(26, 36, 80, 28);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 36, 80, 28);
    return c;
  }

  private buildTerminalSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 148;
    c.height = 76;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#172033";
    ctx.fillRect(8, 24, 132, 52);
    ctx.fillStyle = "#334155";
    ctx.fillRect(4, 18, 140, 8);
    // Lit terminal windows
    ctx.fillStyle = "rgba(253, 224, 71, 0.72)";
    for (let x = 16; x < 128; x += 18) {
      ctx.fillRect(x, 32, 10, 12);
      ctx.fillRect(x, 50, 10, 10);
    }
    return c;
  }

  private buildParachuteSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 44;
    const ctx = c.getContext("2d")!;
    // Parachute canopy (Ethiopian gold + emerald + crimson stripes)
    ctx.beginPath();
    ctx.arc(20, 16, 16, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = "#F5B82E";
    ctx.fill();
    ctx.strokeStyle = "#FEF3C7";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Canopy stripe
    ctx.fillStyle = "#10B981";
    ctx.beginPath();
    ctx.moveTo(14, 16);
    ctx.quadraticCurveTo(20, 0, 26, 16);
    ctx.closePath();
    ctx.fill();

    // Suspension cords
    ctx.strokeStyle = "rgba(226, 232, 240, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, 16);
    ctx.lineTo(15, 29);
    ctx.moveTo(34, 16);
    ctx.lineTo(25, 29);
    ctx.moveTo(20, 16);
    ctx.lineTo(20, 29);
    ctx.stroke();

    // Packaging box
    ctx.fillStyle = "#D97706";
    ctx.fillRect(12, 29, 16, 13);
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 29, 16, 13);
    ctx.fillStyle = "#FEF08A";
    ctx.fillRect(18, 29, 4, 13);
    return c;
  }

  private buildMoonSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 80;
    c.height = 80;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(34, 34, 6, 40, 40, 32);
    g.addColorStop(0, "#FEF9C3");
    g.addColorStop(0.75, "#E2E8F0");
    g.addColorStop(1, "rgba(148,163,184,0.1)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(40, 40, 28, 0, Math.PI * 2);
    ctx.fill();
    // Craters
    ctx.fillStyle = "rgba(100, 116, 139, 0.35)";
    for (const [cx, cy, r] of [
      [30, 30, 5],
      [48, 38, 7],
      [36, 52, 4],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  private buildRingedPlanetSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 130;
    c.height = 86;
    const ctx = c.getContext("2d")!;
    // Planet sphere
    const g = ctx.createLinearGradient(42, 16, 88, 68);
    g.addColorStop(0, "#F59E0B");
    g.addColorStop(0.5, "#B45309");
    g.addColorStop(1, "#451A03");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(65, 43, 24, 0, Math.PI * 2);
    ctx.fill();
    // Planetary ring
    ctx.save();
    ctx.translate(65, 43);
    ctx.rotate(-0.28);
    ctx.strokeStyle = "rgba(253, 224, 71, 0.72)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return c;
  }

  private buildSatelliteSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 48;
    c.height = 30;
    const ctx = c.getContext("2d")!;
    // Solar panels
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(2, 9, 14, 12);
    ctx.fillRect(32, 9, 14, 12);
    ctx.strokeStyle = "#BAE6FD";
    ctx.lineWidth = 1;
    ctx.strokeRect(2, 9, 14, 12);
    ctx.strokeRect(32, 9, 14, 12);
    // Core body
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(18, 10, 12, 10);
    // Dish
    ctx.strokeStyle = "#FACC15";
    ctx.beginPath();
    ctx.moveTo(24, 10);
    ctx.lineTo(24, 4);
    ctx.stroke();
    return c;
  }
}
