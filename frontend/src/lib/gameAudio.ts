class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private musicEnabled = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setSfxEnabled(v: boolean) {
    this.sfxEnabled = v;
  }

  isSfxEnabled() {
    return this.sfxEnabled;
  }

  isMusicEnabled() {
    return this.musicEnabled;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.12,
    delay = 0,
  ) {
    if (!this.sfxEnabled) return;
    this.rawTone(freqStart, freqEnd, duration, type, volume, delay);
  }

  private rawTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    lowpassHz?: number,
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.02, duration * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      if (lowpassHz) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = lowpassHz;
        osc.connect(filter);
        filter.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch {
      /* ignore */
    }
  }

  private noiseBurst(duration: number, filterHz: number, volume = 0.16) {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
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
      gain.connect(ctx.destination);
      src.start();
      src.stop(ctx.currentTime + duration + 0.02);
    } catch {
      /* ignore */
    }
  }

  // ---------- Ambient Synthwave / Lounge Music ----------
  toggleMusic(): boolean {
    if (this.musicEnabled) {
      this.stopMusic();
      return false;
    } else {
      this.startMusic();
      return true;
    }
  }

  startMusic() {
    if (this.musicEnabled) return;
    this.ensureContext();
    this.musicEnabled = true;

    const chords = [
      [220, 261.63, 329.63, 392], // Am7
      [174.61, 220, 261.63, 329.63], // Fmaj7
      [146.83, 220, 261.63, 349.23], // Dm9
      [164.81, 246.94, 329.63, 392], // Em7
    ];
    const arp = [440, 523.25, 659.25, 783.99, 659.25, 523.25, 587.33, 493.88];

    const playTick = () => {
      if (!this.musicEnabled) return;
      const bar = Math.floor(this.musicStep / 8) % chords.length;
      const stepInBar = this.musicStep % 8;
      const chord = chords[bar];

      // Warm bass pulse on beat 0 & 4
      if (stepInBar === 0 || stepInBar === 4) {
        this.rawTone(chord[0] / 2, chord[0] / 2, 0.45, "triangle", 0.045, 0, 420);
      }
      // Soft pad on beat 0
      if (stepInBar === 0) {
        chord.slice(1).forEach((f) => this.rawTone(f, f, 1.8, "sine", 0.018, 0, 950));
      }
      // Light rhythmic synth arp
      const arpFreq = arp[this.musicStep % arp.length];
      this.rawTone(arpFreq, arpFreq, 0.22, "sine", 0.02, 0, 1400);

      this.musicStep++;
    };

    playTick();
    this.musicTimer = setInterval(playTick, 280);
  }

  stopMusic() {
    this.musicEnabled = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  // ---------- Crash SFX ----------
  playJetTakeoff() {
    this.tone(130, 560, 0.55, "sawtooth", 0.07);
    this.tone(260, 780, 0.48, "triangle", 0.06, 0.04);
    this.noiseBurst(0.45, 1800, 0.06);
  }

  playCrashBoom() {
    this.tone(150, 38, 0.52, "sawtooth", 0.18);
    this.tone(95, 32, 0.6, "square", 0.09);
    this.noiseBurst(0.55, 1200, 0.22);
  }

  playCashoutChing(mult = 2) {
    const base = mult >= 5 ? 659.25 : 523.25;
    this.tone(base, base, 0.14, "triangle", 0.12, 0);
    this.tone(base * 1.25, base * 1.25, 0.16, "triangle", 0.12, 0.07);
    this.tone(base * 1.5, base * 2, 0.28, "sine", 0.14, 0.14);
  }

  // ---------- Mines SFX ----------
  playTileTap() {
    this.tone(320, 220, 0.05, "triangle", 0.06);
  }

  playGemReveal(stepIndex: number) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5, 1174.66, 1318.5];
    const f = scale[Math.min(scale.length - 1, Math.max(0, stepIndex - 1))];
    this.tone(f, f * 1.02, 0.18, "sine", 0.13, 0);
    this.tone(f * 1.5, f * 1.5, 0.22, "triangle", 0.07, 0.04);
  }

  playMineExplosion() {
    this.tone(160, 36, 0.45, "sawtooth", 0.2);
    this.noiseBurst(0.48, 1400, 0.24);
  }

  // ---------- Keno SFX ----------
  playNumberSelect() {
    this.tone(480, 560, 0.05, "sine", 0.07);
  }

  playBallPop(isHit: boolean, index = 0) {
    if (isHit) {
      const f = 680 + Math.min(8, index) * 35;
      this.tone(f, f * 1.25, 0.15, "triangle", 0.13, 0);
      this.tone(f * 1.5, f * 1.5, 0.2, "sine", 0.09, 0.04);
    } else {
      this.tone(340, 260, 0.07, "sine", 0.06, 0);
    }
  }
}

export const gameAudio = new GameAudioEngine();
