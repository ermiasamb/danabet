class SlotAudioEngine {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  private activePourNodes: { stop: () => void } | null = null;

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

  unlock() {
    const ctx = this.ensureContext();
    if (ctx && !this.unlocked) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.01);
        this.unlocked = true;
      } catch {
        /* ignore */
      }
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Pink-ish noise for warm natural liquid & crowd texture
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.14,
    delay = 0,
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      /* ignore */
    }
  }

  playButtonClick() {
    this.playTone(620, 480, 0.045, "triangle", 0.07, 0);
  }

  /**
   * Realistic liquor pouring sound: rising resonant splash stream + organic bottle glugs/bubbles.
   */
  startPouring(durationSec = 1.45) {
    this.stopPouring();
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.001, now);
      masterGain.gain.linearRampToValueAtTime(0.28, now + 0.09);
      masterGain.gain.setValueAtTime(0.26, now + Math.max(0.15, durationSec - 0.15));
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      masterGain.connect(ctx.destination);

      // Continuous liquid stream through rising resonant filter (pitch rises as glass fills)
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.createNoiseBuffer(ctx, durationSec + 0.1);

      const streamFilter = ctx.createBiquadFilter();
      streamFilter.type = "bandpass";
      streamFilter.Q.value = 3.2;
      streamFilter.frequency.setValueAtTime(480, now);
      streamFilter.frequency.exponentialRampToValueAtTime(1750, now + durationSec);

      const splashFilter = ctx.createBiquadFilter();
      splashFilter.type = "highpass";
      splashFilter.frequency.setValueAtTime(2200, now);

      const splashGain = ctx.createGain();
      splashGain.gain.value = 0.32;

      noiseSrc.connect(streamFilter);
      streamFilter.connect(masterGain);

      noiseSrc.connect(splashFilter);
      splashFilter.connect(splashGain);
      splashGain.connect(masterGain);

      noiseSrc.start(now);
      noiseSrc.stop(now + durationSec + 0.05);

      // Bottle "glug-glug" and liquid bubble pops along the pour
      const bubbleTimers: ReturnType<typeof setTimeout>[] = [];
      const bubbleCount = Math.max(4, Math.floor(durationSec * 12));
      for (let i = 0; i < bubbleCount; i++) {
        const progress = i / bubbleCount;
        const offsetMs = progress * durationSec * 920 + Math.random() * 40;
        const t = setTimeout(() => {
          const baseFreq = 260 + progress * 380 + Math.random() * 160;
          this.playTone(baseFreq, baseFreq * 1.48, 0.055, "sine", 0.065, 0);
        }, offsetMs);
        bubbleTimers.push(t);
      }

      this.activePourNodes = {
        stop: () => {
          bubbleTimers.forEach(clearTimeout);
          try {
            const stopAt = ctx.currentTime;
            masterGain.gain.cancelScheduledValues(stopAt);
            masterGain.gain.setValueAtTime(masterGain.gain.value, stopAt);
            masterGain.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.06);
            noiseSrc.stop(stopAt + 0.07);
          } catch {
            /* ignore */
          }
        },
      };
    } catch {
      /* ignore */
    }
  }

  stopPouring() {
    if (this.activePourNodes) {
      this.activePourNodes.stop();
      this.activePourNodes = null;
    }
  }

  playReelStop(reelIdx: number, highlight = false) {
    // Crisp coaster tap / glass set-down on bar counter
    this.playTone(210 - reelIdx * 15, 90, 0.08, "triangle", 0.14, 0);
    if (highlight) {
      // Subtle crystal glass ring hint when a Whisky / Wild / Weed lands
      this.playTone(2240, 2240, 0.18, "sine", 0.055, 0.01);
    }
  }

  private playGlassClink(delay = 0, pitchShift = 1) {
    // Crystal glassware inharmonic partials for unmistakable "clink!"
    const partials = [
      { f: 2420 * pitchShift, dur: 0.42, vol: 0.14 },
      { f: 3690 * pitchShift, dur: 0.34, vol: 0.10 },
      { f: 5140 * pitchShift, dur: 0.24, vol: 0.07 },
      { f: 6820 * pitchShift, dur: 0.16, vol: 0.045 },
    ];
    partials.forEach((p) => {
      this.playTone(p.f, p.f * 0.996, p.dur, "sine", p.vol, delay);
    });
  }

  private playCrowdCheers(durationSec = 1.6, intensity = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + 0.06;
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, durationSec + 0.1);

      // Crowd vocal formants ("Yaaay / Cheers!")
      const lowBody = ctx.createBiquadFilter();
      lowBody.type = "bandpass";
      lowBody.frequency.setValueAtTime(480, now);
      lowBody.Q.value = 1.1;

      const midCheer = ctx.createBiquadFilter();
      midCheer.type = "bandpass";
      midCheer.frequency.setValueAtTime(1180, now);
      midCheer.frequency.linearRampToValueAtTime(1520, now + durationSec * 0.45);
      midCheer.Q.value = 1.6;

      const applauseAir = ctx.createBiquadFilter();
      applauseAir.type = "bandpass";
      applauseAir.frequency.setValueAtTime(2900, now);
      applauseAir.Q.value = 0.9;

      const env = ctx.createGain();
      const peak = Math.min(0.42, 0.26 * intensity);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.18);
      env.gain.setValueAtTime(peak * 0.88, now + durationSec * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      noise.connect(lowBody);
      noise.connect(midCheer);
      noise.connect(applauseAir);
      lowBody.connect(env);
      midCheer.connect(env);
      applauseAir.connect(env);
      env.connect(ctx.destination);

      noise.start(now);
      noise.stop(now + durationSec + 0.05);
    } catch {
      /* ignore */
    }
  }

  /**
   * Winning sound: Double crystal glasses colliding ("Clink! Clink!") + lively Bar Cheers!
   */
  playWin(multiplier: number) {
    this.stopPouring();
    if (multiplier >= 10) {
      // Triple toast clinks + big roaring bar cheers + celebratory chord
      this.playGlassClink(0, 1.0);
      this.playGlassClink(0.11, 1.07);
      this.playGlassClink(0.24, 0.96);
      this.playCrowdCheers(1.9, 1.35);
      this.playTone(523.25, 523.25, 0.24, "triangle", 0.10, 0.08);
      this.playTone(659.25, 659.25, 0.24, "triangle", 0.10, 0.16);
      this.playTone(783.99, 1046.5, 0.38, "triangle", 0.12, 0.24);
    } else {
      // Crisp two-glass toast collision + warm bar cheers
      this.playGlassClink(0, 1.0);
      this.playGlassClink(0.13, 1.08);
      this.playCrowdCheers(1.15, 0.95);
    }
  }

  playMiss() {
    this.stopPouring();
    this.playTone(175, 120, 0.09, "sine", 0.055, 0);
  }
}

export const slotAudio = new SlotAudioEngine();
