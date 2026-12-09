export type VoiceLangMode = "both" | "am" | "en" | "off";

const AM_ONES = ["", "አንድ", "ሁለት", "ሶስት", "አራት", "አምስት", "ስድስት", "ሰባት", "ስምንት", "ዘጠኝ"];
const AM_TENS = ["", "አስራ", "ሃያ", "ሰላሳ", "አርባ", "ሃምሳ", "ስልሳ", "ሰባ"];

const PHONETIC_ONES = ["", "and", "hulet", "sost", "arat", "ammist", "siddist", "sebat", "simmint", "zetegn"];
const PHONETIC_TENS = ["", "asra", "haya", "selasa", "arba", "hamsa", "silsa", "seba"];

export function numberToAmharicText(n: number): string {
  if (n === 10) return "አስር";
  if (n < 10) return AM_ONES[n] ?? String(n);
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (ones === 0) return tens === 1 ? "አስር" : AM_TENS[tens] ?? String(n);
  return `${AM_TENS[tens]} ${AM_ONES[ones]}`.trim();
}

export function numberToAmharicPhonetic(n: number): string {
  if (n === 10) return "assir";
  if (n < 10) return PHONETIC_ONES[n] ?? String(n);
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (ones === 0) return tens === 1 ? "assir" : PHONETIC_TENS[tens] ?? String(n);
  return `${PHONETIC_TENS[tens]} ${PHONETIC_ONES[ones]}`.trim();
}

class BingoAudioEngine {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  private activeUtterances: SpeechSynthesisUtterance[] = [];
  private speakTimer: ReturnType<typeof setTimeout> | null = null;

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
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        /* ignore */
      }
    }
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
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      /* ignore */
    }
  }

  playDrawStartPing() {
    this.playTone(880, 1320, 0.16, "triangle", 0.16, 0);
    this.playTone(1320, 1760, 0.24, "sine", 0.14, 0.13);
  }

  playCountdownPing(finalSecond = false) {
    if (finalSecond) {
      this.playDrawStartPing();
    } else {
      this.playTone(740, 880, 0.11, "sine", 0.11, 0);
    }
  }

  playHitSound(nearWin = false) {
    this.playTone(587.33, 587.33, 0.12, "triangle", 0.16, 0);
    this.playTone(880, 880, 0.16, "triangle", 0.16, 0.08);
    this.playTone(1174.66, 1174.66, 0.25, "sine", 0.18, 0.16);
    if (nearWin) {
      this.playTone(1567.98, 1760, 0.3, "sine", 0.16, 0.24);
    }
  }

  playMissSound() {
    this.playTone(230, 165, 0.14, "sine", 0.1, 0);
  }

  playBallPop() {
    this.playTone(420, 620, 0.09, "sine", 0.1, 0);
  }

  playWinFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, idx) => {
      this.playTone(freq, freq, 0.22, "triangle", 0.17, idx * 0.08);
    });
    this.playTone(1046.5, 1046.5, 0.65, "sine", 0.14, 0.5);
    this.playTone(1318.51, 1318.51, 0.65, "sine", 0.12, 0.5);
    this.playTone(1567.98, 1567.98, 0.65, "sine", 0.12, 0.5);
  }

  private speakQueue(utterances: SpeechSynthesisUtterance[]) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    if (this.speakTimer) {
      clearTimeout(this.speakTimer);
      this.speakTimer = null;
    }
    try {
      synth.cancel();
      synth.resume();
    } catch {
      /* ignore */
    }
    this.activeUtterances = utterances;
    // Small delay after cancel() avoids Chrome dropping the first queued utterance
    this.speakTimer = setTimeout(() => {
      for (const utt of utterances) {
        try {
          synth.speak(utt);
        } catch {
          /* ignore */
        }
      }
    }, 55);
  }

  announceBall(letter: string, ball: number, mode: VoiceLangMode) {
    if (mode === "off" || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      const amVoice = voices.find((v) => v.lang.toLowerCase().startsWith("am"));
      const enVoice = voices.find((v) => v.lang.toLowerCase().startsWith("en"));

      const queue: SpeechSynthesisUtterance[] = [];

      if (mode === "en" || mode === "both") {
        const uEn = new SpeechSynthesisUtterance(`${letter} ${ball}`);
        if (enVoice) uEn.voice = enVoice;
        uEn.lang = enVoice?.lang || "en-US";
        uEn.rate = 1.04;
        uEn.pitch = 1.05;
        queue.push(uEn);
      }

      if (mode === "am" || mode === "both") {
        if (amVoice) {
          const uAm = new SpeechSynthesisUtterance(`${letter}፣ ${numberToAmharicText(ball)}`);
          uAm.voice = amVoice;
          uAm.lang = amVoice.lang;
          uAm.rate = 1.0;
          queue.push(uAm);
        } else {
          const uAmPhon = new SpeechSynthesisUtterance(`${letter}, ${numberToAmharicPhonetic(ball)}`);
          if (enVoice) uAmPhon.voice = enVoice;
          uAmPhon.lang = enVoice?.lang || "en-US";
          uAmPhon.rate = 0.96;
          uAmPhon.pitch = 1.06;
          queue.push(uAmPhon);
        }
      }

      this.speakQueue(queue);
    } catch {
      /* ignore */
    }
  }

  announceTest(mode: VoiceLangMode) {
    if (mode === "off") return;
    this.playCountdownPing(false);
    this.announceBall("B", 7, mode);
  }
}

export const bingoAudio = new BingoAudioEngine();
