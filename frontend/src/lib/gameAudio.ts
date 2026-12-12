export type GameScene = "bingo" | "slot" | "hilo" | "lucky50" | "crash" | "mines" | "keno" | "wallet" | "account";
export type MusicIntensity = "calm" | "tension" | "climax";

class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private sfxEnabled = true;
  private musicEnabled = true;
  private isPlayingMusic = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;
  private scene: GameScene = "bingo";
  private intensity: MusicIntensity = "calm";
  private listeners = new Set<() => void>();

  // Continuous jet / rocket boost engine nodes
  private jetActive = false;
  private jetNoiseSrc: AudioBufferSourceNode | null = null;
  private jetOsc: OscillatorNode | null = null;
  private jetFilter: BiquadFilterNode | null = null;
  private jetGain: GainNode | null = null;

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.005;
      comp.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.55;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.85;

      this.musicBus.connect(comp);
      this.sfxBus.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlockAndStartIfEnabled() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.musicEnabled && !this.isPlayingMusic) {
      this.startMusic();
    }
  }

  setSfxEnabled(v: boolean) {
    this.sfxEnabled = v;
    if (!v) {
      this.stopJetEngine();
    }
    this.notify();
  }

  isSfxEnabled() {
    return this.sfxEnabled;
  }

  isMusicEnabled() {
    return this.musicEnabled;
  }

  setMusicEnabled(v: boolean) {
    this.musicEnabled = v;
    if (v) {
      this.startMusic();
    } else {
      this.stopMusic();
    }
    this.notify();
  }

  toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  }

  setScene(scene: GameScene) {
    this.scene = scene;
    if (scene !== "crash") {
      this.stopJetEngine();
    }
  }

  setIntensity(level: MusicIntensity) {
    this.intensity = level;
  }

  private getDestination(bus: "music" | "sfx"): AudioNode | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    return bus === "music" ? this.musicBus : this.sfxBus;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.2,
    delay = 0,
  ) {
    if (!this.sfxEnabled) return;
    this.rawTone(freqStart, freqEnd, duration, type, volume, delay, undefined, "sfx");
  }

  private rawTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    lowpassHz?: number,
    bus: "music" | "sfx" = "music",
    detuneCents = 0,
  ) {
    const ctx = this.ensureContext();
    const dest = this.getDestination(bus);
    if (!ctx || !dest) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
      if (detuneCents !== 0) osc.detune.setValueAtTime(detuneCents, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.025, duration * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      if (lowpassHz) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.Q.value = 1.8;
        filter.frequency.setValueAtTime(lowpassHz, now);
        osc.connect(filter);
        filter.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + duration + 0.04);
    } catch {
      /* ignore */
    }
  }

  private playKick(volume = 0.34, delay = 0) {
    const ctx = this.ensureContext();
    const dest = this.getDestination("music");
    if (!ctx || !dest) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.24);
    } catch {
      /* ignore */
    }
  }

  private playHat(volume = 0.07, open = false) {
    const ctx = this.ensureContext();
    const dest = this.getDestination("music");
    if (!ctx || !dest) return;
    try {
      const dur = open ? 0.14 : 0.045;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 6500;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);

      src.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      src.start();
      src.stop(ctx.currentTime + dur + 0.01);
    } catch {
      /* ignore */
    }
  }

  private noiseBurst(duration: number, filterHz: number, volume = 0.24) {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    const dest = this.getDestination("sfx");
    if (!ctx || !dest) return;
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(filterHz, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start();
      src.stop(ctx.currentTime + duration + 0.02);
    } catch {
      /* ignore */
    }
  }

  // ---------- Dynamic Dramatic Multi-Game Soundtrack ----------
  startMusic() {
    if (this.isPlayingMusic) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.musicEnabled = true;
    this.isPlayingMusic = true;

    // Distinct dramatic progressions per game family
    const progressions: Record<string, Array<{ bass: number; pad: number[]; arp: number[] }>> = {
      crash: [
        // Addis Jet Aviation Anthem: Heroic F#m -> Dmaj7 -> A -> E soaring sky-chase
        { bass: 46.25, pad: [185.0, 220.0, 277.18, 329.63], arp: [369.99, 440.0, 554.37, 739.99, 554.37, 440.0, 659.25, 554.37] },
        { bass: 36.71, pad: [146.83, 185.0, 220.0, 277.18], arp: [293.66, 369.99, 440.0, 587.33, 440.0, 369.99, 554.37, 440.0] },
        { bass: 55.0, pad: [164.81, 220.0, 277.18, 329.63], arp: [329.63, 440.0, 554.37, 659.25, 554.37, 440.0, 554.37, 440.0] },
        { bass: 41.2, pad: [164.81, 207.65, 246.94, 329.63], arp: [329.63, 415.3, 493.88, 659.25, 830.61, 659.25, 493.88, 415.3] },
      ],
      adrenaline: [
        // Mines / Keno: Dark heroic C minor epic
        { bass: 65.41, pad: [130.81, 155.56, 196.0, 233.08], arp: [261.63, 311.13, 392.0, 523.25, 392.0, 311.13, 466.16, 392.0] },
        { bass: 51.91, pad: [103.83, 130.81, 155.56, 196.0], arp: [207.65, 261.63, 311.13, 415.3, 311.13, 261.63, 392.0, 311.13] },
        { bass: 43.65, pad: [87.31, 130.81, 174.61, 207.65], arp: [174.61, 207.65, 261.63, 349.23, 261.63, 207.65, 311.13, 261.63] },
        { bass: 49.0, pad: [98.0, 146.83, 196.0, 246.94], arp: [196.0, 246.94, 293.66, 392.0, 493.88, 392.0, 293.66, 246.94] },
      ],
      royal: [
        // Bingo / Lucky50 / Slots / HiLo: Warm Dramatic D minor luxury casino
        { bass: 73.42, pad: [146.83, 174.61, 220.0, 261.63], arp: [293.66, 349.23, 440.0, 587.33, 440.0, 349.23, 523.25, 440.0] },
        { bass: 58.27, pad: [116.54, 146.83, 174.61, 220.0], arp: [233.08, 293.66, 349.23, 466.16, 349.23, 293.66, 440.0, 349.23] },
        { bass: 49.0, pad: [98.0, 146.83, 196.0, 233.08], arp: [196.0, 233.08, 293.66, 392.0, 293.66, 233.08, 349.23, 293.66] },
        { bass: 55.0, pad: [110.0, 164.81, 220.0, 277.18], arp: [220.0, 277.18, 329.63, 440.0, 554.37, 440.0, 329.63, 277.18] },
      ],
    };

    const stepTick = () => {
      if (!this.musicEnabled || !this.isPlayingMusic) return;
      if (this.ctx && this.ctx.state === "suspended") return;

      const prog =
        this.scene === "crash"
          ? progressions.crash
          : this.scene === "mines" || this.scene === "keno"
            ? progressions.adrenaline
            : progressions.royal;
      const bar = Math.floor(this.musicStep / 8) % prog.length;
      const stepInBar = this.musicStep % 8;
      const chord = prog[bar];
      const inten = this.intensity;

      // 1. Deep Heartbeat Kick (stronger during tension/climax)
      if (stepInBar === 0 || stepInBar === 4 || (inten === "climax" && (stepInBar === 2 || stepInBar === 6))) {
        this.playKick(inten === "climax" ? 0.38 : inten === "tension" ? 0.3 : 0.22);
      }

      // 2. Crisp Tension Hi-Hats
      if (inten !== "calm") {
        if (stepInBar % 2 === 1) this.playHat(inten === "climax" ? 0.08 : 0.045, false);
        if (inten === "climax" && stepInBar === 7) this.playHat(0.075, true);
      }

      // 3. Driving Cinematic Sub-Bass Pulse
      const bassCutoff = inten === "climax" ? 680 : inten === "tension" ? 480 : 320;
      const bassVol = inten === "climax" ? 0.19 : 0.14;
      if (stepInBar % 2 === 0 || inten === "climax") {
        this.rawTone(chord.bass, chord.bass, 0.26, "sawtooth", bassVol, 0, bassCutoff, "music");
      }

      // 4. Lush Detuned Cinematic String Pads (swell at start of each bar)
      if (stepInBar === 0) {
        const padCutoff = inten === "climax" ? 1900 : inten === "tension" ? 1400 : 980;
        const padVol = inten === "climax" ? 0.085 : 0.065;
        chord.pad.forEach((f) => {
          this.rawTone(f, f, 1.85, "sawtooth", padVol, 0, padCutoff, "music", -7);
          this.rawTone(f, f, 1.85, "sawtooth", padVol, 0, padCutoff, "music", +7);
        });
      }

      // 5. Dramatic Rising Arpeggio / Melody Lead
      const arpNote = chord.arp[stepInBar];
      const octaveMult = inten === "climax" ? 2 : 1;
      const arpVol = inten === "climax" ? 0.11 : inten === "tension" ? 0.085 : 0.06;
      const arpCutoff = inten === "climax" ? 2800 : 1800;
      this.rawTone(
        arpNote * octaveMult,
        arpNote * octaveMult,
        inten === "climax" ? 0.19 : 0.24,
        inten === "climax" ? "sawtooth" : "triangle",
        arpVol,
        0,
        arpCutoff,
        "music",
      );

      // 6. Climax Heroic Fifth Harmony Hit on beat 0 & 4
      if (inten === "climax" && (stepInBar === 0 || stepInBar === 4)) {
        const lead = chord.arp[0] * 2;
        this.rawTone(lead, lead, 0.45, "triangle", 0.09, 0, 2400, "music");
        this.rawTone(lead * 1.5, lead * 1.5, 0.45, "sine", 0.06, 0, 2400, "music");
      }

      this.musicStep++;
    };

    stepTick();
    this.musicTimer = setInterval(stepTick, 230);
    this.notify();
  }

  stopMusic() {
    this.isPlayingMusic = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.notify();
  }

  // ---------- Crash SFX ----------
  startJetEngine(multiplier = 1.0) {
    if (!this.sfxEnabled || this.jetActive) return;
    const ctx = this.ensureContext();
    const dest = this.getDestination("sfx");
    if (!ctx || !dest) return;
    try {
      // Synthesize smooth pink-like thruster roar buffer (2 seconds looping)
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22));
      }

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;
      noiseSrc.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 2.6;
      filter.frequency.setValueAtTime(280, ctx.currentTime);

      // Subtle turbine / rocket core hum
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(64, ctx.currentTime);

      const oscGain = ctx.createGain();
      oscGain.gain.value = 0.22;

      const masterJetGain = ctx.createGain();
      masterJetGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterJetGain.gain.linearRampToValueAtTime(0.13, ctx.currentTime + 0.28);

      noiseSrc.connect(filter);
      osc.connect(oscGain);
      oscGain.connect(filter);
      filter.connect(masterJetGain);
      masterJetGain.connect(dest);

      noiseSrc.start();
      osc.start();

      this.jetNoiseSrc = noiseSrc;
      this.jetOsc = osc;
      this.jetFilter = filter;
      this.jetGain = masterJetGain;
      this.jetActive = true;

      this.updateJetEngine(multiplier);
    } catch {
      /* ignore */
    }
  }

  updateJetEngine(multiplier: number) {
    if (!this.jetActive || !this.ctx || !this.jetFilter || !this.jetOsc || !this.jetGain) return;
    if (!this.sfxEnabled) {
      this.stopJetEngine();
      return;
    }
    try {
      const progress = Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(12));
      const now = this.ctx.currentTime;
      const targetCutoff = 280 + progress * 920;
      const targetPitch = 64 + progress * 86;
      const targetGain = 0.12 + progress * 0.08;
      this.jetFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);
      this.jetOsc.frequency.setTargetAtTime(targetPitch, now, 0.08);
      this.jetGain.gain.setTargetAtTime(targetGain, now, 0.08);
    } catch {
      /* ignore */
    }
  }

  stopJetEngine() {
    if (!this.jetActive) return;
    this.jetActive = false;
    const ctx = this.ctx;
    const noise = this.jetNoiseSrc;
    const osc = this.jetOsc;
    const gain = this.jetGain;
    this.jetNoiseSrc = null;
    this.jetOsc = null;
    this.jetFilter = null;
    this.jetGain = null;
    try {
      if (ctx && gain) {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.04);
      }
      setTimeout(() => {
        try {
          noise?.stop();
          noise?.disconnect();
          osc?.stop();
          osc?.disconnect();
          gain?.disconnect();
        } catch {
          /* ignore */
        }
      }, 180);
    } catch {
      /* ignore */
    }
  }

  playJetTakeoff() {
    this.tone(110, 620, 0.65, "sawtooth", 0.16);
    this.tone(220, 880, 0.55, "triangle", 0.14, 0.04);
    this.noiseBurst(0.55, 2200, 0.16);
  }

  playCrashBoom() {
    this.stopJetEngine();
    this.tone(150, 38, 0.65, "sawtooth", 0.26);
    this.tone(95, 32, 0.72, "square", 0.15);
    this.noiseBurst(0.7, 1400, 0.3);
  }

  playCashoutChing(mult = 2) {
    const base = mult >= 5 ? 659.25 : 523.25;
    this.tone(base, base, 0.16, "triangle", 0.2, 0);
    this.tone(base * 1.25, base * 1.25, 0.18, "triangle", 0.2, 0.07);
    this.tone(base * 1.5, base * 2, 0.32, "sine", 0.22, 0.14);
  }

  // ---------- Mines SFX ----------
  playTileTap() {
    this.tone(320, 220, 0.05, "triangle", 0.1);
  }

  playGemReveal(stepIndex: number) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5, 1174.66, 1318.5];
    const f = scale[Math.min(scale.length - 1, Math.max(0, stepIndex - 1))];
    this.tone(f, f * 1.02, 0.2, "sine", 0.2, 0);
    this.tone(f * 1.5, f * 1.5, 0.24, "triangle", 0.12, 0.04);
  }

  playMineExplosion() {
    this.tone(160, 36, 0.45, "sawtooth", 0.26);
    this.noiseBurst(0.48, 1400, 0.3);
  }

  // ---------- Keno SFX ----------
  playNumberSelect() {
    this.tone(480, 560, 0.05, "sine", 0.11);
  }

  playBallPop(isHit: boolean, index = 0) {
    if (isHit) {
      const f = 680 + Math.min(8, index) * 35;
      this.tone(f, f * 1.25, 0.18, "triangle", 0.2, 0);
      this.tone(f * 1.5, f * 1.5, 0.22, "sine", 0.14, 0.04);
    } else {
      this.tone(340, 260, 0.08, "sine", 0.1, 0);
    }
  }
}

export const gameAudio = new GameAudioEngine();
