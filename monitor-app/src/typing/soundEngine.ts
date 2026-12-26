import type { SoundProfile } from '../types';
export type { SoundProfile };

export const ALL_SOUND_PROFILES: readonly SoundProfile[] = [
  'thock',
  'click',
  'soft',
  'marble',
  'tactile',
  'typewriter',
  'creamy',
  'crystal'
];

interface ProfileParams {
  noiseFreq: number;
  noiseSpread: number;
  spaceNoiseFreq: number;
  noiseQ: number;
  noiseGain: number;
  spaceNoiseGain: number;
  noiseDecay: number;
  bodyFreq: number;
  bodySpread: number;
  bodyEndFreq: number;
  spaceBodyFreq: number;
  spaceBodyEndFreq: number;
  bodyGain: number;
  spaceBodyGain: number;
  bodyDecay: number;
  bodyWave: OscillatorType;
  /** Optional HiFi harmonic pop or dual-stage tactile bump layer */
  accent?: {
    delayS: number;
    freq: number;
    spread: number;
    endFreq: number;
    spaceFreq: number;
    spaceEndFreq: number;
    gain: number;
    spaceGain: number;
    decay: number;
    wave: OscillatorType;
  };
  /** Optional delay (s) before main bottom-out body thump (used by tactile brown switches) */
  bodyDelayS?: number;
}

const PROFILE_PARAMS: Record<SoundProfile, ProfileParams> = {
  thock: {
    noiseFreq: 1950,
    noiseSpread: 260,
    spaceNoiseFreq: 860,
    noiseQ: 2.0,
    noiseGain: 0.068,
    spaceNoiseGain: 0.088,
    noiseDecay: 0.025,
    bodyFreq: 275,
    bodySpread: 32,
    bodyEndFreq: 112,
    spaceBodyFreq: 158,
    spaceBodyEndFreq: 82,
    bodyGain: 0.044,
    spaceBodyGain: 0.065,
    bodyDecay: 0.036,
    bodyWave: 'triangle'
  },
  click: {
    noiseFreq: 3400,
    noiseSpread: 380,
    spaceNoiseFreq: 1450,
    noiseQ: 3.1,
    noiseGain: 0.082,
    spaceNoiseGain: 0.095,
    noiseDecay: 0.018,
    bodyFreq: 420,
    bodySpread: 45,
    bodyEndFreq: 190,
    spaceBodyFreq: 230,
    spaceBodyEndFreq: 115,
    bodyGain: 0.032,
    spaceBodyGain: 0.048,
    bodyDecay: 0.026,
    bodyWave: 'sine'
  },
  soft: {
    noiseFreq: 1550,
    noiseSpread: 180,
    spaceNoiseFreq: 740,
    noiseQ: 1.5,
    noiseGain: 0.042,
    spaceNoiseGain: 0.056,
    noiseDecay: 0.02,
    bodyFreq: 225,
    bodySpread: 20,
    bodyEndFreq: 105,
    spaceBodyFreq: 140,
    spaceBodyEndFreq: 78,
    bodyGain: 0.028,
    spaceBodyGain: 0.04,
    bodyDecay: 0.028,
    bodyWave: 'sine'
  },
  // 麻将音 HiFi — crisp resonant mid-high pop + creamy tight sub-thump (PE-foam + POM feel)
  marble: {
    noiseFreq: 2480,
    noiseSpread: 220,
    spaceNoiseFreq: 1120,
    noiseQ: 3.8,
    noiseGain: 0.062,
    spaceNoiseGain: 0.078,
    noiseDecay: 0.019,
    bodyFreq: 215,
    bodySpread: 24,
    bodyEndFreq: 92,
    spaceBodyFreq: 146,
    spaceBodyEndFreq: 74,
    bodyGain: 0.054,
    spaceBodyGain: 0.072,
    bodyDecay: 0.034,
    bodyWave: 'triangle',
    accent: {
      delayS: 0,
      freq: 790,
      spread: 75,
      endFreq: 455,
      spaceFreq: 495,
      spaceEndFreq: 275,
      gain: 0.046,
      spaceGain: 0.054,
      decay: 0.018,
      wave: 'sine'
    }
  },
  // 提前段落茶轴 — crisp early tactile leaf snap + warm 9ms bottom-out thump
  tactile: {
    noiseFreq: 3050,
    noiseSpread: 290,
    spaceNoiseFreq: 1380,
    noiseQ: 2.8,
    noiseGain: 0.072,
    spaceNoiseGain: 0.084,
    noiseDecay: 0.014,
    bodyDelayS: 0.009,
    bodyFreq: 265,
    bodySpread: 28,
    bodyEndFreq: 108,
    spaceBodyFreq: 162,
    spaceBodyEndFreq: 84,
    bodyGain: 0.048,
    spaceBodyGain: 0.066,
    bodyDecay: 0.032,
    bodyWave: 'triangle',
    accent: {
      delayS: 0,
      freq: 625,
      spread: 55,
      endFreq: 340,
      spaceFreq: 390,
      spaceEndFreq: 210,
      gain: 0.034,
      spaceGain: 0.042,
      decay: 0.011,
      wave: 'sine'
    }
  },
  // 复古打字机 — crisp metallic strike + brief platen ping
  typewriter: {
    noiseFreq: 4100,
    noiseSpread: 420,
    spaceNoiseFreq: 1700,
    noiseQ: 3.6,
    noiseGain: 0.085,
    spaceNoiseGain: 0.095,
    noiseDecay: 0.022,
    bodyFreq: 520,
    bodySpread: 55,
    bodyEndFreq: 240,
    spaceBodyFreq: 260,
    spaceBodyEndFreq: 130,
    bodyGain: 0.036,
    spaceBodyGain: 0.052,
    bodyDecay: 0.024,
    bodyWave: 'square',
    accent: {
      delayS: 0.004,
      freq: 1480,
      spread: 110,
      endFreq: 1020,
      spaceFreq: 880,
      spaceEndFreq: 560,
      gain: 0.022,
      spaceGain: 0.028,
      decay: 0.032,
      wave: 'triangle'
    }
  },
  // 糯米麻薯轴 — velvety creamy linear bottom-out, deep and mellow
  creamy: {
    noiseFreq: 1720,
    noiseSpread: 190,
    spaceNoiseFreq: 820,
    noiseQ: 2.3,
    noiseGain: 0.055,
    spaceNoiseGain: 0.072,
    noiseDecay: 0.024,
    bodyFreq: 185,
    bodySpread: 18,
    bodyEndFreq: 84,
    spaceBodyFreq: 122,
    spaceBodyEndFreq: 66,
    bodyGain: 0.062,
    spaceBodyGain: 0.082,
    bodyDecay: 0.04,
    bodyWave: 'sine',
    accent: {
      delayS: 0,
      freq: 520,
      spread: 45,
      endFreq: 310,
      spaceFreq: 340,
      spaceEndFreq: 195,
      gain: 0.032,
      spaceGain: 0.04,
      decay: 0.022,
      wave: 'triangle'
    }
  },
  // 冰晶微光轴 — bright crystalline overtone + crisp quick release
  crystal: {
    noiseFreq: 3750,
    noiseSpread: 320,
    spaceNoiseFreq: 1620,
    noiseQ: 4.2,
    noiseGain: 0.058,
    spaceNoiseGain: 0.07,
    noiseDecay: 0.015,
    bodyFreq: 330,
    bodySpread: 32,
    bodyEndFreq: 145,
    spaceBodyFreq: 195,
    spaceBodyEndFreq: 98,
    bodyGain: 0.038,
    spaceBodyGain: 0.054,
    bodyDecay: 0.025,
    bodyWave: 'sine',
    accent: {
      delayS: 0,
      freq: 1920,
      spread: 140,
      endFreq: 1260,
      spaceFreq: 1120,
      spaceEndFreq: 720,
      gain: 0.028,
      spaceGain: 0.032,
      decay: 0.028,
      wave: 'sine'
    }
  }
};

const ATTACK_S = 0.0015;
const MIN_GAIN = 0.0001;

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0.75;
  return Math.max(0, Math.min(1, v));
}

export function normalizeSoundProfile(p: unknown): SoundProfile {
  if (typeof p === 'string' && (ALL_SOUND_PROFILES as readonly string[]).includes(p)) {
    return p as SoundProfile;
  }
  return 'thock';
}

/**
 * Subtle synthesized Web Audio feedback for tactile keystrokes.
 * Zero external audio assets; uses a shared master gain + soft dynamics limiter,
 * smooth 1.5ms attack ramps (no DC pops), and suspends AudioContext when muted or idle.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private volume = 0.75;
  private profile: SoundProfile = 'thock';
  private resuming = false;

  constructor(enabled = false, volume = 0.75, profile: SoundProfile = 'thock') {
    this.enabled = enabled;
    this.volume = clampVolume(volume);
    this.profile = normalizeSoundProfile(profile);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.suspend();
    } else {
      this.unlock();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(volume: number): void {
    this.volume = clampVolume(volume);
    if (this.ctx && this.masterGain && this.ctx.state !== 'closed') {
      try {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
      } catch {
        // Ignore WebAudio scheduling errors
      }
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setProfile(profile: SoundProfile | string): void {
    this.profile = normalizeSoundProfile(profile);
  }

  public getProfile(): SoundProfile {
    return this.profile;
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    if (!this.masterGain) {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(this.volume, ctx.currentTime);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.setValueAtTime(-12, ctx.currentTime);
        comp.knee.setValueAtTime(18, ctx.currentTime);
        comp.ratio.setValueAtTime(6, ctx.currentTime);
        comp.attack.setValueAtTime(0.002, ctx.currentTime);
        comp.release.setValueAtTime(0.08, ctx.currentTime);
        gain.connect(comp);
        comp.connect(ctx.destination);
        this.limiter = comp;
      } else {
        gain.connect(ctx.destination);
      }
      this.masterGain = gain;
    }
    return this.masterGain;
  }

  private createOrGetContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      if (!this.ctx || this.ctx.state === 'closed') {
        this.masterGain = null;
        this.limiter = null;
        this.noiseBuffer = null;
        try {
          this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          this.ctx = new AudioCtx();
        }
      }
      this.getOutputNode(this.ctx);
      if (!this.noiseBuffer && this.ctx.sampleRate > 0) {
        const len = Math.max(1, Math.floor(this.ctx.sampleRate * 0.028));
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          // Soft 1ms cosine fade-in prevents step pop at sample 0
          const fadeIn = Math.min(1, i / Math.max(1, this.ctx.sampleRate * 0.001));
          data[i] = fadeIn * (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Synchronously creates and resumes the AudioContext inside a user gesture
   * so subsequent keystrokes fire immediately without dropped or bursty audio.
   */
  public unlock(): void {
    if (!this.enabled) return;
    const ctx = this.createOrGetContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.resuming) {
      this.resuming = true;
      void ctx.resume().catch(() => {}).finally(() => {
        this.resuming = false;
      });
    }
  }

  /** Suspends the underlying audio stream while muted, hidden, or inactive. */
  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  private ensureRunningContext(): AudioContext | null {
    if (!this.enabled || this.volume <= 0) {
      return null;
    }
    const ctx = this.createOrGetContext();
    if (!ctx) return null;
    if (ctx.state !== 'running') {
      if (ctx.state === 'suspended' && !this.resuming) {
        this.resuming = true;
        void ctx.resume().catch(() => {}).finally(() => {
          this.resuming = false;
        });
      }
      // Do not schedule into a suspended timeline (prevents stale bursts on resume)
      return null;
    }
    return ctx;
  }

  /** Soft muted mechanical click on a correct keystroke. */
  public playKeyClick(isSpace = false): void {
    const ctx = this.ensureRunningContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const p = PROFILE_PARAMS[this.profile];
    const now = ctx.currentTime;

    try {
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(
          isSpace ? p.spaceNoiseFreq : p.noiseFreq + Math.random() * p.noiseSpread,
          now
        );
        filter.Q.setValueAtTime(isSpace ? Math.max(1.2, p.noiseQ * 0.65) : p.noiseQ, now);

        const gain = ctx.createGain();
        const peak = isSpace ? p.spaceNoiseGain : p.noiseGain;
        gain.gain.setValueAtTime(MIN_GAIN, now);
        gain.gain.linearRampToValueAtTime(peak, now + ATTACK_S);
        gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + ATTACK_S + p.noiseDecay);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        src.start(now);
        src.stop(now + ATTACK_S + p.noiseDecay + 0.005);
      }

      if (p.accent) {
        const acc = p.accent;
        const start = now + acc.delayS;
        const accOsc = ctx.createOscillator();
        const accGain = ctx.createGain();
        accOsc.type = acc.wave;
        const accFreq = isSpace ? acc.spaceFreq : acc.freq + Math.random() * acc.spread;
        const accEnd = isSpace ? acc.spaceEndFreq : acc.endFreq;
        const accPeak = isSpace ? acc.spaceGain : acc.gain;
        accOsc.frequency.setValueAtTime(accFreq, start);
        accOsc.frequency.exponentialRampToValueAtTime(accEnd, start + ATTACK_S + acc.decay);
        accGain.gain.setValueAtTime(MIN_GAIN, start);
        accGain.gain.linearRampToValueAtTime(accPeak, start + ATTACK_S);
        accGain.gain.exponentialRampToValueAtTime(MIN_GAIN, start + ATTACK_S + acc.decay);
        accOsc.connect(accGain);
        accGain.connect(out);
        accOsc.start(start);
        accOsc.stop(start + ATTACK_S + acc.decay + 0.005);
      }

      const bodyStart = now + (p.bodyDelayS ?? 0);
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = p.bodyWave;
      const baseFreq = isSpace ? p.spaceBodyFreq : p.bodyFreq + Math.random() * p.bodySpread;
      const endFreq = isSpace ? p.spaceBodyEndFreq : p.bodyEndFreq;
      const peakBody = isSpace ? p.spaceBodyGain : p.bodyGain;
      osc.frequency.setValueAtTime(baseFreq, bodyStart);
      osc.frequency.exponentialRampToValueAtTime(endFreq, bodyStart + ATTACK_S + p.bodyDecay);
      oscGain.gain.setValueAtTime(MIN_GAIN, bodyStart);
      oscGain.gain.linearRampToValueAtTime(peakBody, bodyStart + ATTACK_S);
      oscGain.gain.exponentialRampToValueAtTime(MIN_GAIN, bodyStart + ATTACK_S + p.bodyDecay);

      osc.connect(oscGain);
      oscGain.connect(out);
      osc.start(bodyStart);
      osc.stop(bodyStart + ATTACK_S + p.bodyDecay + 0.005);
    } catch {
      // Audio playback must never interrupt typing
    }
  }

  /** Subtle hollow tap when pressing Backspace. */
  public playBackspace(): void {
    const ctx = this.ensureRunningContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.exponentialRampToValueAtTime(118, now + 0.024);
      gain.gain.setValueAtTime(MIN_GAIN, now);
      gain.gain.linearRampToValueAtTime(0.04, now + ATTACK_S);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.026);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch {
      // Ignore audio errors
    }
  }

  /** Muted gentle low thud on a wrong keystroke. */
  public playErrorThud(): void {
    const ctx = this.ensureRunningContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(168, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.085);
      gain.gain.setValueAtTime(MIN_GAIN, now);
      gain.gain.linearRampToValueAtTime(0.085, now + ATTACK_S);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.095);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Ignore audio errors
    }
  }

  /** Light two-note warm chime when completing a line. */
  public playLineComplete(): void {
    const ctx = this.ensureRunningContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    try {
      const notes = [523.25, 659.25]; // C5 -> E5 soft major third
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(MIN_GAIN, start);
        gain.gain.linearRampToValueAtTime(0.048, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(MIN_GAIN, start + 0.24);
        osc.connect(gain);
        gain.connect(out);
        osc.start(start);
        osc.stop(start + 0.26);
      });
    } catch {
      // Ignore audio errors
    }
  }

  public dispose(): void {
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.masterGain = null;
    }
    if (this.limiter) {
      try {
        this.limiter.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.limiter = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
    this.resuming = false;
  }
}

export const sharedSoundEngine = new SoundEngine(false, 0.75, 'thock');
