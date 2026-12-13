"use client";

import { lottieCache, LOTTIE_ASSETS } from "@/lib/lottieCache";

export type AircraftVariant = "fighter_jet" | "ethiopian_airliner" | "spaceship";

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

type BuildingKind = "tower" | "hangar" | "terminal" | "radar" | "gantry";

interface BuildingSprite {
  x: number;
  kind: BuildingKind;
  w: number;
  h: number;
  depth: 0 | 1 | 2; // 0 = far, 1 = mid, 2 = near
  tint: string;
}

interface CloudInstance {
  x: number;
  yFrac: number;
  scale: number;
  alpha: number;
  speedMul: number;
  variant: number;
  depth: 0 | 1 | 2;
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
  private craftSprites: Record<AircraftVariant, HTMLCanvasElement> | null = null;
  private cloudSpriteSets: Record<AircraftVariant, HTMLCanvasElement[]> | null = null;
  private buildingSprites: Record<BuildingKind, HTMLCanvasElement> | null = null;
  private parachuteSprite: HTMLCanvasElement | null = null;
  private moonSprite: HTMLCanvasElement | null = null;
  private planetSprite: HTMLCanvasElement | null = null;
  private satelliteSprite: HTMLCanvasElement | null = null;
  private preloaded = false;
  private lastCanvasWidth = 640;

  private buildingsByRoom: Record<AircraftVariant, BuildingSprite[]> = {
    fighter_jet: [],
    ethiopian_airliner: [],
    spaceship: [],
  };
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

  // Last computed jet screen position
  public lastJetX = 200;
  public lastJetY = 180;
  private frozenCurveEndX = 0;
  private frozenCurveEndY = 0;
  private hasFrozenCurveEnd = false;

  constructor() {
    this.initEntities();
  }

  private initEntities() {
    const sizeMap: Record<BuildingKind, [number, number]> = {
      tower: [72, 136],
      hangar: [148, 74],
      terminal: [168, 86],
      radar: [84, 72],
      gantry: [78, 148],
    };

    const makeSkyline = (layout: Array<{ kind: BuildingKind; depth: 0 | 1 | 2; tint: string }>) => {
      let cursorX = 30;
      return layout.map((item, i) => {
        const [bw, bh] = sizeMap[item.kind];
        const depthScale = item.depth === 0 ? 0.62 : item.depth === 1 ? 0.88 : 1.14;
        const w = Math.round(bw * depthScale);
        const h = Math.round(bh * depthScale);
        const b: BuildingSprite = { x: cursorX, kind: item.kind, w, h, depth: item.depth, tint: item.tint };
        cursorX += w + 46 + (i % 3) * 28;
        return b;
      });
    };

    // Room 1: Military Airbase Skyline (radar domes, tactical towers, reinforced hangars)
    this.buildingsByRoom.fighter_jet = makeSkyline([
      { kind: "radar", depth: 0, tint: "rgba(251, 146, 60, 0.25)" },
      { kind: "hangar", depth: 2, tint: "rgba(56, 189, 248, 0.16)" },
      { kind: "tower", depth: 1, tint: "rgba(251, 191, 36, 0.2)" },
      { kind: "radar", depth: 1, tint: "rgba(244, 63, 94, 0.18)" },
      { kind: "hangar", depth: 0, tint: "rgba(148, 163, 184, 0.2)" },
      { kind: "tower", depth: 2, tint: "rgba(56, 189, 248, 0.2)" },
      { kind: "hangar", depth: 1, tint: "rgba(251, 146, 60, 0.18)" },
    ]);

    // Room 2: Bole International Hub (glass terminals, ATC towers, wide hangars)
    this.buildingsByRoom.ethiopian_airliner = makeSkyline([
      { kind: "terminal", depth: 0, tint: "rgba(253, 224, 71, 0.2)" },
      { kind: "hangar", depth: 1, tint: "rgba(16, 185, 129, 0.18)" },
      { kind: "tower", depth: 2, tint: "rgba(245, 184, 46, 0.22)" },
      { kind: "terminal", depth: 2, tint: "rgba(56, 189, 248, 0.18)" },
      { kind: "tower", depth: 0, tint: "rgba(148, 163, 184, 0.16)" },
      { kind: "hangar", depth: 2, tint: "rgba(245, 184, 46, 0.2)" },
      { kind: "terminal", depth: 1, tint: "rgba(16, 185, 129, 0.18)" },
    ]);

    // Room 3: Orbital Starport (launch gantries, radar spheres, futuristic hangars)
    this.buildingsByRoom.spaceship = makeSkyline([
      { kind: "gantry", depth: 0, tint: "rgba(168, 85, 247, 0.24)" },
      { kind: "radar", depth: 2, tint: "rgba(34, 211, 238, 0.26)" },
      { kind: "gantry", depth: 2, tint: "rgba(232, 121, 249, 0.24)" },
      { kind: "terminal", depth: 1, tint: "rgba(34, 211, 238, 0.2)" },
      { kind: "gantry", depth: 1, tint: "rgba(139, 92, 246, 0.22)" },
      { kind: "radar", depth: 0, tint: "rgba(16, 185, 129, 0.2)" },
      { kind: "hangar", depth: 2, tint: "rgba(168, 85, 247, 0.24)" },
    ]);

    // Multi-depth dynamic clouds (far small wispy, mid balanced, near large fast foreground puffs)
    this.clouds = [
      { x: 0.08, yFrac: 0.17, scale: 0.58, alpha: 0.34, speedMul: 0.45, variant: 0, depth: 0 },
      { x: 0.38, yFrac: 0.12, scale: 0.65, alpha: 0.38, speedMul: 0.52, variant: 1, depth: 0 },
      { x: 0.72, yFrac: 0.22, scale: 0.54, alpha: 0.32, speedMul: 0.48, variant: 2, depth: 0 },
      { x: 0.22, yFrac: 0.32, scale: 0.96, alpha: 0.5, speedMul: 0.88, variant: 2, depth: 1 },
      { x: 0.61, yFrac: 0.27, scale: 1.04, alpha: 0.48, speedMul: 0.96, variant: 0, depth: 1 },
      { x: 0.92, yFrac: 0.41, scale: 0.9, alpha: 0.44, speedMul: 0.84, variant: 1, depth: 1 },
      { x: 0.46, yFrac: 0.52, scale: 1.42, alpha: 0.56, speedMul: 1.45, variant: 2, depth: 2 },
      { x: 0.86, yFrac: 0.58, scale: 1.32, alpha: 0.5, speedMul: 1.38, variant: 0, depth: 2 },
    ];

    // Deep-space starfield
    this.stars = Array.from({ length: 85 }, (_, i) => ({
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

    // 3x High-DPI procedural 3D aircraft sprites (equal physical size across all 3 rooms)
    this.craftSprites = {
      fighter_jet: this.buildFighterJet3DSprite(),
      ethiopian_airliner: this.buildEthiopianAirliner3DSprite(),
      spaceship: this.buildSpaceship3DSprite(),
    };

    // Room-tinted dynamic cloud sets
    this.cloudSpriteSets = {
      fighter_jet: [0, 1, 2].map((v) => this.buildCloudSprite(v, [255, 224, 210], [168, 108, 138])),
      ethiopian_airliner: [0, 1, 2].map((v) => this.buildCloudSprite(v, [255, 250, 236], [156, 174, 208])),
      spaceship: [0, 1, 2].map((v) => this.buildCloudSprite(v, [165, 243, 252], [109, 40, 217])),
    };

    this.buildingSprites = {
      tower: this.buildTowerSprite(),
      hangar: this.buildHangarSprite(),
      terminal: this.buildTerminalSprite(),
      radar: this.buildRadarDomeSprite(),
      gantry: this.buildLaunchGantrySprite(),
    };

    this.parachuteSprite = this.buildParachuteSprite();
    this.moonSprite = this.buildMoonSprite();
    this.planetSprite = this.buildRingedPlanetSprite();
    this.satelliteSprite = this.buildSatelliteSprite();

    // Preload fallback Lottie jet image too
    try {
      const jetData = (await lottieCache.get(LOTTIE_ASSETS.ADDIS_JET_3D)) as {
        assets?: Array<{ id: string; p: string }>;
      };
      const bodyAsset = (jetData.assets ?? []).find((a) => a.id === "jet_body");
      if (bodyAsset?.p) {
        const img = new Image();
        img.src = bodyAsset.p;
        this.jetImage = img;
      }
    } catch {
      /* ignore */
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
    let slot = this.parachutePool.find((p) => !p.active);
    if (!slot) {
      slot = this.parachutePool.reduce((oldest, cur) => (cur.age > oldest.age ? cur : oldest), this.parachutePool[0]);
    }
    slot.active = true;
    // Always spawn along the very top sky band so parachutes NEVER overlay the aircraft
    const minX = Math.max(70, this.lastCanvasWidth * 0.14);
    const maxX = Math.max(minX + 120, this.lastCanvasWidth * 0.84);
    slot.x = minX + Math.random() * (maxX - minX);
    slot.y = 48 + Math.random() * 18;
    slot.vx = -28 - Math.random() * 24;
    slot.vy = 9 + Math.random() * 7;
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
      craftVariant?: AircraftVariant;
    },
  ) {
    const { status, serverMult, timeSec, craftVariant = "ethiopian_airliner" } = state;
    this.lastCanvasWidth = width;
    const isFlying = status === "flying";
    const isCrashed = status === "crashed";

    // Altitude thresholds strictly driven by authoritative server multiplier
    const groundAlpha = serverMult <= 2.6 ? 1 : serverMult >= 3.0 ? 0 : 1 - (serverMult - 2.6) / 0.4;
    const cloudAlpha =
      serverMult <= 4.4 ? 1 : serverMult >= 5.0 ? 0 : 1 - (serverMult - 4.4) / 0.6;
    const spaceAlpha = serverMult <= 4.5 ? 0 : serverMult >= 5.3 ? 1 : (serverMult - 4.5) / 0.8;

    // 1. Room-Distinct Multi-Stage Sky Gradient
    const skyMix = clamp((serverMult - 1.0) / 4.2, 0, 1);
    const spaceMix = spaceAlpha;

    let topA: [number, number, number] = [14, 28, 66];
    let topB: [number, number, number] = [9, 18, 46];
    let midA: [number, number, number] = [32, 56, 108];
    let midB: [number, number, number] = [19, 34, 74];
    let botA: [number, number, number] = [136, 94, 84];
    let botB: [number, number, number] = [44, 52, 92];

    if (craftVariant === "fighter_jet") {
      // Canyon Highland Sunset Airbase
      topA = [32, 22, 58];
      topB = [18, 16, 48];
      midA = [94, 42, 78];
      midB = [48, 28, 72];
      botA = [196, 96, 68];
      botB = [76, 44, 76];
    } else if (craftVariant === "spaceship") {
      // Aurora Orbital Starport
      topA = [6, 16, 42];
      topB = [4, 10, 30];
      midA = [22, 28, 76];
      midB = [14, 20, 56];
      botA = [18, 86, 106];
      botB = [16, 42, 76];
    }

    const topCol =
      spaceMix > 0.01 ? lerpColor(topB, [3, 5, 16], spaceMix) : lerpColor(topA, topB, skyMix);
    const midCol =
      spaceMix > 0.01 ? lerpColor(midB, [6, 10, 28], spaceMix) : lerpColor(midA, midB, skyMix);
    const botCol =
      spaceMix > 0.01 ? lerpColor(botB, [11, 16, 40], spaceMix) : lerpColor(botA, botB, skyMix);

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, topCol);
    grad.addColorStop(0.56, midCol);
    grad.addColorStop(1, botCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Room-specific ambient sky features (Sun/Canyon Glow, Aurora Ribbons, Horizon Stars)
    this.renderRoomSkyAtmosphere(ctx, width, height, craftVariant, groundAlpha, spaceAlpha, timeSec);

    // 2. Stage 3 — Deep Outer Space (> 5.00x, smoothly fades in past 4.50x)
    if (spaceAlpha > 0.01) {
      this.renderSpaceStage(ctx, width, height, dt, isFlying ? serverMult : 1, spaceAlpha, timeSec);
    }

    // 3. Stage 2 — Dynamic Depth Clouds (1.00x to 5.00x, hidden > 5.00x)
    if (cloudAlpha > 0.01) {
      this.renderCloudsStage(ctx, width, height, dt, isFlying, serverMult, cloudAlpha, craftVariant);
    }

    // 4. Stage 1 — Multi-Depth Room Airport / Starport & Runway (1.00x to 3.00x, hidden > 3.00x)
    const runwayY = height - 46;
    if (groundAlpha > 0.01) {
      this.renderGroundStage(
        ctx,
        width,
        height,
        runwayY,
        dt,
        isFlying,
        serverMult,
        groundAlpha,
        timeSec,
        craftVariant,
      );
    }

    // 5. Update & Render Top-Sky Parachute Cashout Drops
    this.renderParachutes(ctx, width, height, dt);

    // 6. Equal-Sized 3D Aircraft Physics, Framing & Fly-Away
    if (this.flyAwayActive) {
      this.flyAwayVx += 1350 * dt;
      this.flyAwayVy -= 640 * dt;
      this.flyAwayOffsetX += this.flyAwayVx * dt;
      this.flyAwayOffsetY += this.flyAwayVy * dt;
      this.flyAwayScale = Math.max(0.28, this.flyAwayScale - 0.55 * dt);
    }

    const liftT = status === "betting" ? 0 : clamp(Math.log(Math.max(1, serverMult)) / Math.log(2.2), 0, 1);
    const restX = width * 0.5;
    const restY = runwayY - 30;
    const centerCruiseY = height * 0.41;

    const bob = isFlying ? Math.sin(timeSec * 3.6) * 4.2 : 0;
    const jetX = restX + (isCrashed ? this.flyAwayOffsetX : 0);
    const jetY = lerp(restY, centerCruiseY, liftT) + bob + (isCrashed ? this.flyAwayOffsetY : 0);

    this.lastJetX = jetX;
    this.lastJetY = jetY;

    const pitchDeg = status === "betting" ? 0 : isCrashed ? -22 : -13.5 * clamp((serverMult - 1.0) / 1.2, 0, 1);
    // Equal aircraft scale across all 3 rooms!
    const uniformCraftScale = 1.15;
    const jetScale = (isCrashed ? this.flyAwayScale : 1) * uniformCraftScale;

    // 5b. Exponential Climax Graph & Contrail Trailer behind the Aircraft
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const tailX = jetX - Math.cos(pitchRad) * 44 * jetScale;
    const tailY = jetY - Math.sin(pitchRad) * 44 * jetScale + 3 * jetScale;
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
      craftVariant,
    );

    if (jetX < width + 220 && jetY > -220) {
      this.drawAircraft(ctx, jetX, jetY, pitchDeg, jetScale, isFlying || isCrashed, timeSec, craftVariant);
    }
  }

  private renderRoomSkyAtmosphere(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    craftVariant: AircraftVariant,
    groundAlpha: number,
    spaceAlpha: number,
    timeSec: number,
  ) {
    ctx.save();
    if (craftVariant === "fighter_jet" && spaceAlpha < 0.9) {
      // Warm canyon sunset sun glow + distant mountain silhouette
      const sunAlpha = (1 - spaceAlpha) * 0.75;
      const sunGrad = ctx.createRadialGradient(width * 0.78, height * 0.56, 8, width * 0.78, height * 0.56, 150);
      sunGrad.addColorStop(0, `rgba(254, 240, 138, ${0.42 * sunAlpha})`);
      sunGrad.addColorStop(0.4, `rgba(249, 115, 22, ${0.22 * sunAlpha})`);
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, width, height);

      if (groundAlpha > 0.05) {
        const ridgeY = height - 46;
        ctx.globalAlpha = groundAlpha * 0.65;
        ctx.fillStyle = "#2E1938";
        ctx.beginPath();
        ctx.moveTo(0, ridgeY);
        ctx.lineTo(width * 0.12, ridgeY - 46);
        ctx.lineTo(width * 0.28, ridgeY - 22);
        ctx.lineTo(width * 0.45, ridgeY - 68);
        ctx.lineTo(width * 0.62, ridgeY - 28);
        ctx.lineTo(width * 0.8, ridgeY - 54);
        ctx.lineTo(width, ridgeY - 18);
        ctx.lineTo(width, ridgeY);
        ctx.closePath();
        ctx.fill();
      }
    } else if (craftVariant === "ethiopian_airliner" && groundAlpha > 0.05) {
      // Distant Addis Ababa city skyline & Entoto ridge haze
      const baseY = height - 46;
      ctx.globalAlpha = groundAlpha * 0.52;
      ctx.fillStyle = "#162447";
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      ctx.quadraticCurveTo(width * 0.25, baseY - 38, width * 0.52, baseY - 14);
      ctx.quadraticCurveTo(width * 0.78, baseY - 42, width, baseY - 12);
      ctx.lineTo(width, baseY);
      ctx.closePath();
      ctx.fill();
    } else if (craftVariant === "spaceship" && spaceAlpha < 0.95) {
      // Shimmering orbital aurora borealis curtains
      const auroraAlpha = (1 - spaceAlpha * 0.6) * 0.45;
      const wave = Math.sin(timeSec * 0.7) * 18;
      const aurGrad = ctx.createLinearGradient(0, height * 0.14, width, height * 0.46);
      aurGrad.addColorStop(0, `rgba(16, 185, 129, ${auroraAlpha * 0.2})`);
      aurGrad.addColorStop(0.5, `rgba(34, 211, 238, ${auroraAlpha * 0.55})`);
      aurGrad.addColorStop(1, `rgba(192, 132, 252, ${auroraAlpha * 0.35})`);
      ctx.fillStyle = aurGrad;
      ctx.beginPath();
      ctx.moveTo(0, height * 0.26 + wave);
      ctx.bezierCurveTo(width * 0.3, height * 0.12 - wave, width * 0.65, height * 0.34 + wave, width, height * 0.18);
      ctx.lineTo(width, height * 0.38);
      ctx.bezierCurveTo(width * 0.62, height * 0.48 - wave, width * 0.32, height * 0.25 + wave, 0, height * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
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
    craftVariant: AircraftVariant,
  ) {
    const graphLeft = 42;
    const graphBottom = lerp(height - 26, runwayY - 8, groundAlpha);
    const graphTop = 44;

    ctx.save();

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

    const steps = 36;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = graphLeft + spanX * t;
      const expPow = 1.65 + clamp((mult - 1) * 0.12, 0, 1.35);
      const y = lerp(graphBottom, clampedEndY, Math.pow(t, expPow));
      pts.push({ x, y });
    }

    const areaGrad = ctx.createLinearGradient(0, clampedEndY, 0, graphBottom);
    if (isCrashed) {
      areaGrad.addColorStop(0, "rgba(244, 63, 94, 0.34)");
      areaGrad.addColorStop(0.65, "rgba(244, 63, 94, 0.10)");
      areaGrad.addColorStop(1, "rgba(244, 63, 94, 0.01)");
    } else if (craftVariant === "fighter_jet") {
      areaGrad.addColorStop(0, "rgba(56, 189, 248, 0.30)");
      areaGrad.addColorStop(0.55, "rgba(249, 115, 22, 0.14)");
      areaGrad.addColorStop(1, "rgba(56, 189, 248, 0.01)");
    } else if (craftVariant === "spaceship") {
      areaGrad.addColorStop(0, "rgba(192, 132, 252, 0.32)");
      areaGrad.addColorStop(0.55, "rgba(34, 211, 238, 0.14)");
      areaGrad.addColorStop(1, "rgba(192, 132, 252, 0.01)");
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

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = isCrashed
      ? "#FB7185"
      : craftVariant === "fighter_jet"
        ? "#38BDF8"
        : craftVariant === "spaceship"
          ? "#E879F9"
          : "#FDE047";
    ctx.shadowColor = isCrashed
      ? "rgba(244, 63, 94, 0.85)"
      : craftVariant === "fighter_jet"
        ? "rgba(56, 189, 248, 0.85)"
        : craftVariant === "spaceship"
          ? "rgba(217, 70, 239, 0.85)"
          : "rgba(245, 184, 46, 0.85)";
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();

    if (!isCrashed) {
      const trailLen = 84;
      const trailGrad = ctx.createLinearGradient(clampedEndX - trailLen, clampedEndY + 12, clampedEndX, clampedEndY);
      trailGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      if (craftVariant === "fighter_jet") {
        trailGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.4)");
        trailGrad.addColorStop(1, "rgba(186, 230, 253, 0.9)");
      } else if (craftVariant === "spaceship") {
        trailGrad.addColorStop(0.55, "rgba(192, 132, 252, 0.45)");
        trailGrad.addColorStop(1, "rgba(232, 121, 249, 0.92)");
      } else {
        trailGrad.addColorStop(0.55, "rgba(16, 185, 129, 0.4)");
        trailGrad.addColorStop(1, "rgba(253, 224, 71, 0.9)");
      }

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

    const neb = ctx.createRadialGradient(width * 0.72, height * 0.28, 12, width * 0.72, height * 0.28, width * 0.42);
    neb.addColorStop(0, "rgba(99, 102, 241, 0.22)");
    neb.addColorStop(0.5, "rgba(168, 85, 247, 0.08)");
    neb.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, width, height);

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

    this.planetXFrac -= (dt * speed * 0.16) / Math.max(400, width);
    if (this.planetXFrac < -0.2) this.planetXFrac = 1.18;
    if (this.planetSprite) {
      ctx.drawImage(this.planetSprite, this.planetXFrac * width - 58, height * 0.14, 116, 76);
    }

    this.moonXFrac -= (dt * speed * 0.25) / Math.max(400, width);
    if (this.moonXFrac < -0.15) this.moonXFrac = 1.15;
    if (this.moonSprite) {
      ctx.drawImage(this.moonSprite, this.moonXFrac * width - 34, height * 0.12, 68, 68);
    }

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
    craftVariant: AircraftVariant,
  ) {
    const sprites = this.cloudSpriteSets?.[craftVariant];
    if (!sprites || sprites.length === 0) return;

    ctx.save();
    const roomSpeedBoost = craftVariant === "fighter_jet" ? 1.25 : craftVariant === "spaceship" ? 1.15 : 1.0;
    const speedFrac = (isFlying ? 0.11 + Math.min(0.42, (mult - 1) * 0.08) : 0.022) * roomSpeedBoost * dt;

    // Render far -> mid -> near depth layers for authentic atmospheric depth
    for (const depth of [0, 1, 2] as const) {
      for (const c of this.clouds) {
        if (c.depth !== depth) continue;
        c.x -= speedFrac * c.speedMul;
        if (c.x < -0.3) c.x = 1.26;
        const sprite = sprites[c.variant % sprites.length];
        ctx.globalAlpha = alpha * c.alpha;
        const w = sprite.width * c.scale;
        const h = sprite.height * c.scale;
        ctx.drawImage(sprite, c.x * width - w * 0.5, c.yFrac * height - h * 0.5, w, h);
      }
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
    craftVariant: AircraftVariant,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    const scrollSpeed = isFlying ? 190 + Math.min(340, (mult - 1) * 140) : 0;
    this.groundScrollPx += dt * scrollSpeed;

    // Distant hazy ground horizon band
    ctx.fillStyle =
      craftVariant === "fighter_jet"
        ? "rgba(42, 24, 48, 0.72)"
        : craftVariant === "spaceship"
          ? "rgba(12, 34, 58, 0.75)"
          : "rgba(15, 23, 42, 0.72)";
    ctx.fillRect(0, runwayY - 18, width, 20);

    // Multi-depth Parallax Buildings (far -> mid -> near with different speed, size & atmospheric haze)
    const roomBuildings = this.buildingsByRoom[craftVariant];
    const totalSpan = Math.max(width + 320, 1100);
    if (this.buildingSprites) {
      for (const depth of [0, 1, 2] as const) {
        const parallaxFactor = depth === 0 ? 0.28 : depth === 1 ? 0.52 : 0.78;
        const depthAlpha = depth === 0 ? 0.58 : depth === 1 ? 0.82 : 1.0;
        ctx.globalAlpha = alpha * depthAlpha;
        for (const b of roomBuildings) {
          if (b.depth !== depth) continue;
          const sprite = this.buildingSprites[b.kind];
          const bx = (((b.x - this.groundScrollPx * parallaxFactor) % totalSpan) + totalSpan) % totalSpan - 160;
          const by = runwayY - b.h + (depth === 0 ? 1 : depth === 1 ? 3 : 5);
          ctx.drawImage(sprite, bx, by, b.w, b.h);
          // Subtle room-color ambient light wash over building face
          ctx.fillStyle = b.tint;
          ctx.fillRect(bx + 4, by + 10, b.w - 8, b.h - 14);
        }
      }
    }

    ctx.globalAlpha = alpha;

    // Room-Themed Illuminated Runway / Launchpad Surface
    const tarmacGrad = ctx.createLinearGradient(0, runwayY, 0, height);
    if (craftVariant === "spaceship") {
      tarmacGrad.addColorStop(0, "#0F2942");
      tarmacGrad.addColorStop(0.4, "#09182D");
      tarmacGrad.addColorStop(1, "#030712");
    } else if (craftVariant === "fighter_jet") {
      tarmacGrad.addColorStop(0, "#292524");
      tarmacGrad.addColorStop(0.4, "#1C1917");
      tarmacGrad.addColorStop(1, "#09090B");
    } else {
      tarmacGrad.addColorStop(0, "#1E293B");
      tarmacGrad.addColorStop(0.35, "#0F172A");
      tarmacGrad.addColorStop(1, "#070B14");
    }
    ctx.fillStyle = tarmacGrad;
    ctx.fillRect(0, runwayY, width, height - runwayY);

    // Top runway edge glow strip
    ctx.fillStyle =
      craftVariant === "spaceship"
        ? "rgba(34, 211, 238, 0.65)"
        : craftVariant === "fighter_jet"
          ? "rgba(251, 146, 60, 0.55)"
          : "rgba(245, 184, 46, 0.48)";
    ctx.fillRect(0, runwayY, width, 2.5);

    // Scrolling center-line markings
    const dashStep = 64;
    const dashOffset = this.groundScrollPx % dashStep;
    ctx.fillStyle =
      craftVariant === "spaceship" ? "rgba(103, 232, 249, 0.78)" : "rgba(255, 255, 255, 0.75)";
    for (let x = -dashStep; x < width + dashStep; x += dashStep) {
      ctx.fillRect(x - dashOffset, runwayY + 20, 34, 4);
    }

    // Pulsing runway edge beacon lights
    const lightStep = 84;
    const lightOffset = this.groundScrollPx % lightStep;
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5);
    for (let x = -lightStep; x < width + lightStep; x += lightStep) {
      const lx = x - lightOffset;
      ctx.fillStyle =
        craftVariant === "spaceship"
          ? `rgba(34, 211, 238, ${0.85 * pulse})`
          : `rgba(250, 204, 21, ${0.8 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx, runwayY + 5, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle =
        craftVariant === "fighter_jet"
          ? `rgba(251, 146, 60, ${0.6 * pulse})`
          : craftVariant === "spaceship"
            ? `rgba(232, 121, 249, ${0.65 * pulse})`
            : `rgba(52, 211, 153, ${0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx + 42, runwayY + 36, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderParachutes(ctx: CanvasRenderingContext2D, _width: number, height: number, dt: number) {
    ctx.save();
    // Strict upper-sky ceiling so parachutes ALWAYS remain at the very top and never overlay the aircraft
    const maxTopZoneY = Math.min(height * 0.25, Math.max(92, this.lastJetY - 56));
    for (const p of this.parachutePool) {
      if (!p.active) continue;
      p.age += dt;
      p.x += p.vx * dt + Math.sin(p.age * 3.8 + p.swayPhase) * 10 * dt;
      p.y += p.vy * dt;

      const fadeOut =
        p.age > 2.0
          ? Math.max(0, 1 - (p.age - 2.0) / 0.65)
          : p.y > maxTopZoneY - 24
            ? Math.max(0, (maxTopZoneY - p.y) / 24)
            : 1;

      if (fadeOut <= 0.02 || p.x < -110 || p.y >= maxTopZoneY) {
        p.active = false;
        continue;
      }

      const tilt = Math.sin(p.age * 3.8 + p.swayPhase) * 0.12;
      ctx.save();
      ctx.globalAlpha = fadeOut * clamp(p.age * 5, 0, 1);
      ctx.translate(p.x, p.y);
      ctx.rotate(tilt);

      if (this.parachuteSprite) {
        ctx.drawImage(this.parachuteSprite, -18, -24, 36, 40);
      }

      const badgeText = `${p.label} • ${p.payoutText}`;
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tw = ctx.measureText(badgeText).width;
      const bw = tw + 14;
      const bh = 17;
      const bx = -bw / 2;
      const by = 16;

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
    craftVariant: AircraftVariant,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    const pitchRad = (pitchDeg * Math.PI) / 180;
    ctx.rotate(pitchRad);

    // Preserved engine exhaust / afterburner plume
    if (afterburnerOn) {
      const glow = ctx.createRadialGradient(-48, 3, 2, -48, 3, 38);
      if (craftVariant === "fighter_jet") {
        glow.addColorStop(0, "rgba(56, 189, 248, 0.85)");
        glow.addColorStop(0.55, "rgba(14, 165, 233, 0.3)");
      } else if (craftVariant === "spaceship") {
        glow.addColorStop(0, "rgba(232, 121, 249, 0.9)");
        glow.addColorStop(0.5, "rgba(168, 85, 247, 0.35)");
      } else {
        glow.addColorStop(0, "rgba(250, 204, 21, 0.8)");
        glow.addColorStop(0.55, "rgba(249, 115, 22, 0.3)");
      }
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(-48, 3, 38, 0, Math.PI * 2);
      ctx.fill();

      const flicker = 0.88 + Math.sin(timeSec * 42) * 0.14;
      const plumeGrad = ctx.createLinearGradient(-46, 3, -46 - 48 * flicker, 3);
      if (craftVariant === "fighter_jet") {
        plumeGrad.addColorStop(0, "rgba(224, 242, 254, 0.96)");
        plumeGrad.addColorStop(0.45, "rgba(56, 189, 248, 0.85)");
        plumeGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      } else if (craftVariant === "spaceship") {
        plumeGrad.addColorStop(0, "rgba(250, 245, 255, 0.98)");
        plumeGrad.addColorStop(0.45, "rgba(217, 70, 239, 0.88)");
        plumeGrad.addColorStop(1, "rgba(139, 92, 246, 0)");
      } else {
        plumeGrad.addColorStop(0, "rgba(254, 249, 195, 0.96)");
        plumeGrad.addColorStop(0.45, "rgba(251, 146, 60, 0.85)");
        plumeGrad.addColorStop(1, "rgba(239, 68, 68, 0)");
      }
      ctx.fillStyle = plumeGrad;
      ctx.beginPath();
      ctx.moveTo(-46, -5);
      ctx.lineTo(-46 - 50 * flicker, 3);
      ctx.lineTo(-46, 11);
      ctx.closePath();
      ctx.fill();
    }

    const sprite = this.craftSprites?.[craftVariant];
    if (sprite) {
      ctx.drawImage(sprite, -68, -39, 136, 78);
    } else if (this.jetImage && this.jetImage.complete && this.jetImage.naturalWidth > 0) {
      const baseArtworkCorrectionRad = (34 * Math.PI) / 180;
      ctx.rotate(baseArtworkCorrectionRad);
      ctx.drawImage(this.jetImage, -52, -36, 108, 73);
    }

    ctx.restore();
  }

  // ---------- 3D High-Detail Supersampled (3x) Aircraft Sprites ----------
  private buildFighterJet3DSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 408;
    c.height = 234;
    const ctx = c.getContext("2d")!;
    ctx.scale(3, 3);

    // 1. Far-side canted vertical stabilizer (dark shadow depth)
    ctx.fillStyle = "#1E293B";
    ctx.beginPath();
    ctx.moveTo(32, 34);
    ctx.lineTo(15, 11);
    ctx.lineTo(29, 11);
    ctx.lineTo(44, 33);
    ctx.closePath();
    ctx.fill();

    // 2. Far-side swept wingtip hint
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.moveTo(64, 33);
    ctx.lineTo(50, 21);
    ctx.lineTo(62, 22);
    ctx.lineTo(80, 34);
    ctx.closePath();
    ctx.fill();

    // 3. Sculpted 3D metallic fuselage (Brushed titanium top -> Cobalt alloy -> Deep gunmetal belly)
    const hullGrad = ctx.createLinearGradient(18, 24, 18, 52);
    hullGrad.addColorStop(0, "#F8FAFC");
    hullGrad.addColorStop(0.28, "#CBD5E1");
    hullGrad.addColorStop(0.62, "#475569");
    hullGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = hullGrad;
    ctx.beginPath();
    ctx.moveTo(16, 37);
    ctx.bezierCurveTo(36, 29, 72, 27, 102, 34);
    ctx.bezierCurveTo(116, 36.5, 128, 38.5, 130, 39.5);
    ctx.bezierCurveTo(126, 41.5, 112, 44, 96, 46);
    ctx.bezierCurveTo(64, 49, 34, 47, 18, 43);
    ctx.closePath();
    ctx.fill();

    // Specular metallic spine reflection along dorsal ridge
    const spineGrad = ctx.createLinearGradient(34, 30, 114, 38);
    spineGrad.addColorStop(0, "rgba(255,255,255,0.05)");
    spineGrad.addColorStop(0.5, "rgba(255,255,255,0.65)");
    spineGrad.addColorStop(1, "rgba(56,189,248,0.25)");
    ctx.strokeStyle = spineGrad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(34, 34);
    ctx.quadraticCurveTo(72, 29, 116, 38);
    ctx.stroke();

    // Stealth carbon nose radome cone
    const noseGrad = ctx.createLinearGradient(108, 36, 130, 42);
    noseGrad.addColorStop(0, "#334155");
    noseGrad.addColorStop(1, "#090D16");
    ctx.fillStyle = noseGrad;
    ctx.beginPath();
    ctx.moveTo(108, 35.2);
    ctx.quadraticCurveTo(124, 37.5, 130, 39.5);
    ctx.quadraticCurveTo(122, 42, 108, 43.8);
    ctx.closePath();
    ctx.fill();

    // 4. 3D Gold-Tinted Iridescent Bubble Canopy with curved glass reflection
    const canopyGrad = ctx.createLinearGradient(74, 21, 98, 35);
    canopyGrad.addColorStop(0, "#FEF08A");
    canopyGrad.addColorStop(0.45, "#F59E0B");
    canopyGrad.addColorStop(0.85, "#78350F");
    canopyGrad.addColorStop(1, "#1E293B");
    ctx.fillStyle = canopyGrad;
    ctx.beginPath();
    ctx.moveTo(70, 33);
    ctx.bezierCurveTo(76, 22, 95, 22, 104, 34.5);
    ctx.quadraticCurveTo(86, 36, 70, 33);
    ctx.closePath();
    ctx.fill();
    // Curved canopy highlight
    ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(75, 30);
    ctx.quadraticCurveTo(86, 23.5, 98, 31);
    ctx.stroke();

    // 5. Side supersonic air intake + dark recessed duct shadow
    ctx.fillStyle = "#090D16";
    ctx.beginPath();
    ctx.moveTo(74, 38);
    ctx.lineTo(81, 38);
    ctx.lineTo(79, 44);
    ctx.lineTo(72, 44);
    ctx.closePath();
    ctx.fill();

    // 6. Near-side canted vertical tail fin with sky-cyan squadron stripe
    const tailGrad = ctx.createLinearGradient(16, 10, 40, 36);
    tailGrad.addColorStop(0, "#0284C7");
    tailGrad.addColorStop(0.55, "#475569");
    tailGrad.addColorStop(1, "#1E293B");
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(22, 36);
    ctx.lineTo(10, 9);
    ctx.lineTo(24, 9);
    ctx.lineTo(40, 34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#38BDF8";
    ctx.beginPath();
    ctx.moveTo(14, 15);
    ctx.lineTo(26, 15);
    ctx.lineTo(28, 19);
    ctx.lineTo(15.5, 19);
    ctx.closePath();
    ctx.fill();

    // 7. 3D Sculpted Near-Side Delta Wing + Ambient Shadow + Wingtip Rail
    ctx.fillStyle = "rgba(2, 6, 23, 0.35)";
    ctx.beginPath();
    ctx.moveTo(42, 41);
    ctx.lineTo(28, 56);
    ctx.lineTo(66, 44);
    ctx.closePath();
    ctx.fill();

    const wingGrad = ctx.createLinearGradient(46, 38, 34, 59);
    wingGrad.addColorStop(0, "#E2E8F0");
    wingGrad.addColorStop(0.5, "#64748B");
    wingGrad.addColorStop(1, "#0284C7");
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(46, 39);
    ctx.lineTo(26, 56);
    ctx.lineTo(42, 57);
    ctx.lineTo(74, 42);
    ctx.closePath();
    ctx.fill();
    // Wingtip missile rail highlight
    ctx.strokeStyle = "#7DD3FC";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(24, 56.5);
    ctx.lineTo(45, 57);
    ctx.stroke();

    // Vectoring titanium exhaust nozzle
    const nozGrad = ctx.createLinearGradient(11, 35, 19, 44);
    nozGrad.addColorStop(0, "#64748B");
    nozGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = nozGrad;
    ctx.beginPath();
    ctx.roundRect(11, 35.5, 8, 8, 1.5);
    ctx.fill();

    return c;
  }

  private buildEthiopianAirliner3DSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 408;
    c.height = 234;
    const ctx = c.getContext("2d")!;
    ctx.scale(3, 3);

    // 1. Far-side swept wing
    ctx.fillStyle = "#64748B";
    ctx.beginPath();
    ctx.moveTo(68, 32);
    ctx.lineTo(54, 17);
    ctx.lineTo(64, 17);
    ctx.lineTo(82, 32);
    ctx.closePath();
    ctx.fill();

    // 2. Iconic Ethiopian Airlines Sweeping Tail Fin (Green / Gold / Red + 3D shading)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(19, 35);
    ctx.lineTo(6, 6);
    ctx.lineTo(23, 6);
    ctx.lineTo(39, 31);
    ctx.closePath();
    ctx.clip();

    // Green upper third
    ctx.fillStyle = "#059669";
    ctx.fillRect(4, 6, 38, 11);
    // Gold middle band
    ctx.fillStyle = "#F5B82E";
    ctx.fillRect(4, 17, 38, 8);
    // Crimson lower band
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(4, 25, 38, 11);

    // 3D Tail fin specular highlight
    const tailSheen = ctx.createLinearGradient(6, 6, 36, 34);
    tailSheen.addColorStop(0, "rgba(255,255,255,0.28)");
    tailSheen.addColorStop(0.6, "rgba(255,255,255,0)");
    tailSheen.addColorStop(1, "rgba(0,0,0,0.3)");
    ctx.fillStyle = tailSheen;
    ctx.fillRect(4, 6, 38, 30);
    ctx.restore();

    // Horizontal stabilizer
    ctx.fillStyle = "#94A3B8";
    ctx.beginPath();
    ctx.moveTo(18, 36);
    ctx.lineTo(6, 30);
    ctx.lineTo(14, 30);
    ctx.lineTo(27, 36);
    ctx.closePath();
    ctx.fill();

    // 3. 3D Cylindrical Wide-Body Fuselage (Pearl white top gleam -> silver curve -> slate belly shadow)
    const bodyGrad = ctx.createLinearGradient(20, 24, 20, 49);
    bodyGrad.addColorStop(0, "#FFFFFF");
    bodyGrad.addColorStop(0.28, "#F8FAFC");
    bodyGrad.addColorStop(0.62, "#CBD5E1");
    bodyGrad.addColorStop(0.84, "#64748B");
    bodyGrad.addColorStop(1, "#334155");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(15, 36);
    ctx.bezierCurveTo(28, 25.5, 92, 24.5, 114, 28);
    ctx.bezierCurveTo(125, 30.5, 129, 36, 128, 40.5);
    ctx.bezierCurveTo(126, 45, 114, 47, 94, 47);
    ctx.lineTo(24, 43);
    ctx.closePath();
    ctx.fill();

    // Sweeping fuselage cheatline ribbons (Green / Gold / Red)
    ctx.fillStyle = "#059669";
    ctx.fillRect(28, 37.2, 82, 1.4);
    ctx.fillStyle = "#F5B82E";
    ctx.fillRect(28, 38.6, 82, 1.4);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(28, 40.0, 82, 1.3);

    // Subtle fuselage top specular highlight
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(32, 27.5);
    ctx.quadraticCurveTo(75, 26, 114, 29.5);
    ctx.stroke();

    // 4. 3D Curved Flight-Deck Windshield with glass highlight
    const cockGrad = ctx.createLinearGradient(108, 29, 122, 36);
    cockGrad.addColorStop(0, "#0F172A");
    cockGrad.addColorStop(0.55, "#38BDF8");
    cockGrad.addColorStop(1, "#020617");
    ctx.fillStyle = cockGrad;
    ctx.beginPath();
    ctx.moveTo(108, 29.5);
    ctx.quadraticCurveTo(118, 31, 122, 34.5);
    ctx.lineTo(110, 35);
    ctx.closePath();
    ctx.fill();

    // Passenger windows & cabin door seams
    ctx.fillStyle = "#1E293B";
    for (let wx = 34; wx <= 102; wx += 4.2) {
      ctx.beginPath();
      ctx.roundRect(wx, 31.8, 2.3, 2.8, 1);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(30, 30.5, 3.6, 7.5);
    ctx.strokeRect(102, 30.2, 3.6, 7.5);

    // 5. 3D Sculpted Swept Wing + Blended Winglet + Drop Shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
    ctx.beginPath();
    ctx.moveTo(54, 42);
    ctx.lineTo(28, 60);
    ctx.lineTo(44, 60);
    ctx.lineTo(78, 43);
    ctx.closePath();
    ctx.fill();

    const wingGrad = ctx.createLinearGradient(56, 38, 34, 60);
    wingGrad.addColorStop(0, "#F8FAFC");
    wingGrad.addColorStop(0.55, "#CBD5E1");
    wingGrad.addColorStop(1, "#475569");
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(56, 39);
    ctx.lineTo(26, 58);
    ctx.lineTo(39, 59);
    ctx.lineTo(78, 41);
    ctx.closePath();
    ctx.fill();
    // Raked winglet tip
    ctx.fillStyle = "#059669";
    ctx.beginPath();
    ctx.moveTo(26, 58);
    ctx.lineTo(22, 52);
    ctx.lineTo(29, 55);
    ctx.closePath();
    ctx.fill();

    // 6. 3D High-Bypass Turbofan Engine Nacelle (metallic intake lip + shaded cowling)
    const engGrad = ctx.createLinearGradient(54, 42, 54, 54);
    engGrad.addColorStop(0, "#F8FAFC");
    engGrad.addColorStop(0.5, "#94A3B8");
    engGrad.addColorStop(1, "#1E293B");
    ctx.fillStyle = engGrad;
    ctx.beginPath();
    ctx.roundRect(50, 43.5, 22, 9.5, 4);
    ctx.fill();
    // Chrome intake ring & dark fan core
    ctx.fillStyle = "#E2E8F0";
    ctx.beginPath();
    ctx.ellipse(71.5, 48.2, 2.2, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.ellipse(71.2, 48.2, 1.3, 3.3, 0, 0, Math.PI * 2);
    ctx.fill();

    return c;
  }

  private buildSpaceship3DSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 408;
    c.height = 234;
    const ctx = c.getContext("2d")!;
    ctx.scale(3, 3);

    // 1. Upper sculpted dorsal star-fin (Royal Violet + Gold edge)
    const dorsalGrad = ctx.createLinearGradient(12, 8, 48, 34);
    dorsalGrad.addColorStop(0, "#C084FC");
    dorsalGrad.addColorStop(0.5, "#7E22CE");
    dorsalGrad.addColorStop(1, "#3B0764");
    ctx.fillStyle = dorsalGrad;
    ctx.beginPath();
    ctx.moveTo(26, 32);
    ctx.bezierCurveTo(18, 18, 12, 10, 10, 8);
    ctx.lineTo(30, 11);
    ctx.bezierCurveTo(44, 18, 52, 24, 58, 29);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#F5B82E";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 2. Lower ventral stabilizer fin
    ctx.fillStyle = "#3B0764";
    ctx.beginPath();
    ctx.moveTo(32, 43);
    ctx.lineTo(14, 58);
    ctx.lineTo(44, 46);
    ctx.closePath();
    ctx.fill();

    // 3. 3D Armored Star Cruiser Hull (Specular gold-amethyst upper hull -> Obsidian underbelly)
    const hullGrad = ctx.createLinearGradient(18, 22, 22, 50);
    hullGrad.addColorStop(0, "#F5D0FE");
    hullGrad.addColorStop(0.24, "#A855F7");
    hullGrad.addColorStop(0.58, "#4C1D95");
    hullGrad.addColorStop(1, "#090D16");
    ctx.fillStyle = hullGrad;
    ctx.beginPath();
    ctx.moveTo(16, 33);
    ctx.bezierCurveTo(42, 22, 86, 23, 126, 36.5);
    ctx.bezierCurveTo(120, 42, 106, 46.5, 84, 47.5);
    ctx.lineTo(22, 44.5);
    ctx.closePath();
    ctx.fill();

    // Brushed gold forward nose armor plate & ridge highlight
    const goldPlate = ctx.createLinearGradient(96, 30, 126, 42);
    goldPlate.addColorStop(0, "#FDE68A");
    goldPlate.addColorStop(0.5, "#F59E0B");
    goldPlate.addColorStop(1, "#92400E");
    ctx.fillStyle = goldPlate;
    ctx.beginPath();
    ctx.moveTo(96, 31.5);
    ctx.quadraticCurveTo(116, 33.5, 126, 36.5);
    ctx.quadraticCurveTo(116, 40.5, 96, 42);
    ctx.closePath();
    ctx.fill();

    // 4. 3D Bioluminescent Cyan Plasma Bridge Dome with dual specular reflections
    const domeGrad = ctx.createLinearGradient(68, 21, 96, 36);
    domeGrad.addColorStop(0, "#CFFAFE");
    domeGrad.addColorStop(0.35, "#22D3EE");
    domeGrad.addColorStop(0.75, "#0284C7");
    domeGrad.addColorStop(1, "#1E1B4B");
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.moveTo(64, 30.5);
    ctx.bezierCurveTo(72, 19, 96, 20, 104, 33);
    ctx.quadraticCurveTo(82, 34.5, 64, 30.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(70, 27);
    ctx.quadraticCurveTo(84, 21, 98, 29);
    ctx.stroke();

    // 5. Sculpted Forward-Swept Star Wing + Glowing Energy Conduit
    const wingGrad = ctx.createLinearGradient(44, 38, 32, 60);
    wingGrad.addColorStop(0, "#C084FC");
    wingGrad.addColorStop(0.5, "#581C87");
    wingGrad.addColorStop(1, "#1E1B4B");
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(46, 38);
    ctx.lineTo(26, 56);
    ctx.lineTo(44, 58);
    ctx.lineTo(74, 42);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#22D3EE";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(30, 37.5);
    ctx.lineTo(94, 37.5);
    ctx.moveTo(33, 55);
    ctx.lineTo(66, 42);
    ctx.stroke();

    // 6. Twin Armored Ion Thruster Pods
    for (const ty of [29, 39]) {
      const podGrad = ctx.createLinearGradient(12, ty, 12, ty + 7.5);
      podGrad.addColorStop(0, "#6D28D9");
      podGrad.addColorStop(1, "#090D16");
      ctx.fillStyle = podGrad;
      ctx.beginPath();
      ctx.roundRect(12, ty, 15, 7.5, 2.5);
      ctx.fill();
      ctx.strokeStyle = "#E879F9";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    return c;
  }

  // ---------- Pre-rendered Offscreen Sprites ----------
  private buildCloudSprite(
    variant: number,
    topRgb: [number, number, number],
    botRgb: [number, number, number],
  ): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 220;
    c.height = 100;
    const ctx = c.getContext("2d")!;
    const puffs =
      variant === 0
        ? [
            [62, 58, 28],
            [98, 44, 38],
            [138, 52, 30],
            [168, 64, 20],
          ]
        : variant === 1
          ? [
              [55, 62, 24],
              [92, 46, 35],
              [130, 44, 32],
              [164, 58, 22],
            ]
          : [
              [50, 60, 26],
              [86, 44, 34],
              [122, 38, 38],
              [158, 54, 26],
            ];
    for (const [px, py, r] of puffs) {
      const g = ctx.createRadialGradient(px, py - r * 0.25, 2, px, py + r * 0.12, r);
      g.addColorStop(0, `rgba(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]}, 0.96)`);
      g.addColorStop(0.62, `rgba(${botRgb[0]}, ${botRgb[1]}, ${botRgb[2]}, 0.65)`);
      g.addColorStop(1, `rgba(${botRgb[0]}, ${botRgb[1]}, ${botRgb[2]}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  private buildTowerSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 72;
    c.height = 136;
    const ctx = c.getContext("2d")!;

    const shaftGrad = ctx.createLinearGradient(24, 38, 48, 38);
    shaftGrad.addColorStop(0, "#334155");
    shaftGrad.addColorStop(0.55, "#1E293B");
    shaftGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = shaftGrad;
    ctx.fillRect(25, 42, 22, 94);

    ctx.fillStyle = "#475569";
    for (let y = 52; y < 126; y += 16) {
      ctx.fillRect(25, y, 22, 2);
      ctx.fillStyle = "rgba(253, 224, 71, 0.5)";
      ctx.fillRect(34, y + 5, 4, 7);
      ctx.fillStyle = "#475569";
    }

    ctx.fillStyle = "#475569";
    ctx.beginPath();
    ctx.moveTo(16, 42);
    ctx.lineTo(56, 42);
    ctx.lineTo(48, 50);
    ctx.lineTo(24, 50);
    ctx.closePath();
    ctx.fill();

    const glassGrad = ctx.createLinearGradient(12, 22, 60, 42);
    glassGrad.addColorStop(0, "#38BDF8");
    glassGrad.addColorStop(0.5, "#0284C7");
    glassGrad.addColorStop(1, "#0C4A6E");
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.moveTo(10, 22);
    ctx.lineTo(62, 22);
    ctx.lineTo(54, 42);
    ctx.lineTo(18, 42);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 2;
    for (const mx of [22, 36, 50]) {
      ctx.beginPath();
      ctx.moveTo(mx, 22);
      ctx.lineTo(mx + (mx < 36 ? 2 : mx > 36 ? -2 : 0), 42);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.beginPath();
    ctx.moveTo(16, 23);
    ctx.lineTo(26, 23);
    ctx.lineTo(22, 41);
    ctx.lineTo(18, 41);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#64748B";
    ctx.fillRect(8, 17, 56, 5);
    ctx.fillStyle = "#CBD5E1";
    ctx.beginPath();
    ctx.arc(36, 17, 7, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(36, 10);
    ctx.lineTo(36, 3);
    ctx.stroke();
    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.arc(36, 3, 2.8, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private buildHangarSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 148;
    c.height = 74;
    const ctx = c.getContext("2d")!;

    const roofGrad = ctx.createLinearGradient(0, 6, 0, 74);
    roofGrad.addColorStop(0, "#475569");
    roofGrad.addColorStop(0.45, "#1E293B");
    roofGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = roofGrad;
    ctx.beginPath();
    ctx.moveTo(4, 74);
    ctx.lineTo(4, 30);
    ctx.quadraticCurveTo(74, 4, 144, 30);
    ctx.lineTo(144, 74);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1;
    for (let rx = 20; rx < 136; rx += 16) {
      ctx.beginPath();
      ctx.moveTo(rx, 20);
      ctx.lineTo(rx, 74);
      ctx.stroke();
    }

    const bayGrad = ctx.createLinearGradient(0, 38, 0, 74);
    bayGrad.addColorStop(0, "#0F172A");
    bayGrad.addColorStop(0.25, "rgba(245, 184, 46, 0.48)");
    bayGrad.addColorStop(1, "rgba(253, 224, 71, 0.16)");
    ctx.fillStyle = bayGrad;
    ctx.fillRect(26, 40, 96, 34);

    ctx.fillStyle = "#FEF08A";
    for (const lx of [42, 74, 106]) {
      ctx.fillRect(lx - 6, 41, 12, 3);
    }

    ctx.fillStyle = "#334155";
    ctx.fillRect(26, 40, 14, 34);
    ctx.fillRect(108, 40, 14, 34);
    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(26, 40, 96, 34);
    return c;
  }

  private buildTerminalSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 168;
    c.height = 86;
    const ctx = c.getContext("2d")!;

    const bodyGrad = ctx.createLinearGradient(8, 22, 160, 86);
    bodyGrad.addColorStop(0, "#1E293B");
    bodyGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(10, 26, 148, 60);

    ctx.fillStyle = "#64748B";
    ctx.beginPath();
    ctx.moveTo(2, 20);
    ctx.lineTo(166, 20);
    ctx.lineTo(160, 28);
    ctx.lineTo(8, 28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(253, 224, 71, 0.55)";
    ctx.fillRect(12, 27, 144, 2);

    for (let i = 0; i < 8; i++) {
      const wx = 18 + i * 17;
      ctx.fillStyle = i % 3 === 0 ? "rgba(56, 189, 248, 0.65)" : "rgba(253, 224, 71, 0.72)";
      ctx.fillRect(wx, 33, 13, 18);
      ctx.fillStyle = i % 2 === 0 ? "rgba(245, 184, 46, 0.45)" : "rgba(56, 189, 248, 0.35)";
      ctx.fillRect(wx, 56, 13, 18);
      ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
      ctx.fillRect(wx + 1, 34, 3, 16);
    }

    ctx.fillStyle = "#334155";
    ctx.fillRect(148, 42, 18, 10);
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(152, 44, 10, 4);

    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.arc(16, 18, 2, 0, Math.PI * 2);
    ctx.arc(152, 18, 2, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private buildRadarDomeSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 84;
    c.height = 72;
    const ctx = c.getContext("2d")!;

    // Concrete cylindrical pedestal
    const baseGrad = ctx.createLinearGradient(22, 34, 62, 34);
    baseGrad.addColorStop(0, "#475569");
    baseGrad.addColorStop(0.55, "#1E293B");
    baseGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(24, 36, 36, 36);

    // Geodesic radar sphere
    const domeGrad = ctx.createRadialGradient(34, 18, 4, 42, 24, 24);
    domeGrad.addColorStop(0, "#F8FAFC");
    domeGrad.addColorStop(0.6, "#94A3B8");
    domeGrad.addColorStop(1, "#334155");
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(42, 24, 21, 0, Math.PI * 2);
    ctx.fill();

    // Geodesic triangulation seams
    ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(42, 24, 21, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(42, 24, 8, 21, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Door & beacon
    ctx.fillStyle = "#F59E0B";
    ctx.fillRect(38, 52, 8, 14);
    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.arc(42, 3, 2.5, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private buildLaunchGantrySprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 78;
    c.height = 148;
    const ctx = c.getContext("2d")!;

    // Steel truss vertical launch tower
    const towerGrad = ctx.createLinearGradient(18, 10, 44, 148);
    towerGrad.addColorStop(0, "#334155");
    towerGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = towerGrad;
    ctx.fillRect(20, 14, 22, 134);

    // Diagonal steel lattice crossbars
    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 1.6;
    for (let y = 18; y < 140; y += 18) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(42, y + 18);
      ctx.moveTo(42, y);
      ctx.lineTo(20, y + 18);
      ctx.stroke();
    }

    // Umbilical service arms + glowing cyan plasma tips
    for (const ay of [36, 72]) {
      ctx.fillStyle = "#475569";
      ctx.fillRect(42, ay, 24, 5);
      ctx.fillStyle = "#22D3EE";
      ctx.fillRect(62, ay - 1, 6, 7);
    }

    // Lightning mast & magenta beacon
    ctx.strokeStyle = "#94A3B8";
    ctx.beginPath();
    ctx.moveTo(31, 14);
    ctx.lineTo(31, 3);
    ctx.stroke();
    ctx.fillStyle = "#E879F9";
    ctx.beginPath();
    ctx.arc(31, 3, 2.8, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private buildParachuteSprite(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 44;
    const ctx = c.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(20, 16, 16, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = "#F5B82E";
    ctx.fill();
    ctx.strokeStyle = "#FEF3C7";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#10B981";
    ctx.beginPath();
    ctx.moveTo(14, 16);
    ctx.quadraticCurveTo(20, 0, 26, 16);
    ctx.closePath();
    ctx.fill();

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
    const g = ctx.createLinearGradient(42, 16, 88, 68);
    g.addColorStop(0, "#F59E0B");
    g.addColorStop(0.5, "#B45309");
    g.addColorStop(1, "#451A03");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(65, 43, 24, 0, Math.PI * 2);
    ctx.fill();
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
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(2, 9, 14, 12);
    ctx.fillRect(32, 9, 14, 12);
    ctx.strokeStyle = "#BAE6FD";
    ctx.lineWidth = 1;
    ctx.strokeRect(2, 9, 14, 12);
    ctx.strokeRect(32, 9, 14, 12);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(18, 10, 12, 10);
    ctx.strokeStyle = "#FACC15";
    ctx.beginPath();
    ctx.moveTo(24, 10);
    ctx.lineTo(24, 4);
    ctx.stroke();
    return c;
  }
}
