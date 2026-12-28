import { sounds } from '../atelier';
import type { NavTab, SoundProfile } from '../types';
export type { SoundProfile };

// Index order matches the banks in public/keys.wav.
export const ALL_SOUND_PROFILES: readonly SoundProfile[] = [
  'thock', 'click', 'soft', 'marble', 'tactile', 'typewriter',
  'creamy', 'crystal', 'bamboo', 'bubble', 'copper', 'prism',
  ...sounds.map(sound => sound.id)
];
export const SOUND_NAMES: Record<SoundProfile,string> = {
  felt: '毡垫木槌',
  sand: '雪地脚步',
  paper: '纸页翻角',
  camera_snap: '胶片快门',
  soda: '汽水开盖',
  paw_pad: '猫爪软糖',
  spring: '弹簧玩具',
  arcade: '像素投币',
  sonar: '潜艇声呐',
  porcelain_tap: '茶盏碰瓷',
  clockwork: '怀表擒纵',
  teleport: '量子跃迁',
  thock: '厚轴', click: '青轴', soft: '轻柔', marble: '麻将音', tactile: '茶轴',
  typewriter: '打字机', creamy: '麻薯', crystal: '冰晶', bamboo: '竹林',
  bubble: '气泡', copper: '黄铜', prism: '极光'
};

export type Channel = 'keys' | 'feedback' | 'ui' | 'reward';
export type Quality = 'common' | 'rare' | 'epic' | 'legendary';
export const qualityOrder: Quality[] = ['common', 'rare', 'epic', 'legendary'];
// Each view has a short two-part material gesture, triggered only on navigation.
const pages: Record<NavTab, [number,number,number]> = {
  overview:[380,690,46], practice:[220,432,25], progression:[468,935,55],
  achievements:[840,1460,68], shop:[1220,870,39], fingers:[510,682,28],
  wordbanks:[330,491,53], history:[620,350,57], settings:[762,572,22]
};
export type Cue = 'tap' | 'checkin' | 'equip' | 'buy' | 'claim' | 'milestone' |
  'pass' | 'fail' | 'pause' | 'resume' | 'complete' | 'sync' | 'error';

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

// Recorded keystrokes and synthesized interface cues share a limiter and mixer.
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
        this.channelNodes.clear();
        this.masterGain = null;
        this.limiter = null;
        this.noiseBuffer = null;
        this.lastReward = -Infinity;
        this.lastBeam = -Infinity;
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
    this.clearKeys();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  private channelNodes = new Map<Channel, GainNode>();
  private mix = { keys: 1, feedback: 1, ui: 1, reward: 1 };
  private lastReward = -Infinity;

  public setMix(mix: Record<Channel, number>) {
    for (const key of Object.keys(this.mix) as Channel[]) {
      this.mix[key] = clampVolume(mix[key]);
      if (this.ctx) this.channelNodes.get(key)?.gain.setTargetAtTime(this.mix[key], this.ctx.currentTime, .01);
    }
  }

  private play(ch: Channel, render: (ctx: AudioContext, out: GainNode, at: number) => void) {
    if (!this.mix[ch] || (typeof document !== 'undefined' && document.hidden)) return;
    if (!this.enabled || this.volume <= 0) return;
    const ctx = this.createOrGetContext();
    if (!ctx) return;

    const getBus = (runningCtx: AudioContext): GainNode => {
      let bus = this.channelNodes.get(ch);
      if (!bus) {
        bus = runningCtx.createGain();
        bus.gain.setValueAtTime(this.mix[ch], runningCtx.currentTime);
        bus.connect(this.getOutputNode(runningCtx));
        this.channelNodes.set(ch, bus);
      }
      return bus;
    };

    if (ctx.state === 'running') {
      try {
        render(ctx, getBus(ctx), ctx.currentTime);
      } catch { /* Audio device changes must never interrupt input. */ }
      return;
    }

    if (ctx.state === 'suspended') {
      const requestedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const canResume = !this.resuming;
      if (canResume) {
        this.resuming = true;
      }
      // Schedule the very first keystroke cleanly once resume settles within 80ms
      // so launch / Alt-Tab return never silently drops the first hit.
      void ctx
        .resume()
        .then(() => {
          const elapsed =
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - requestedAt;
          if (
            elapsed <= 80 &&
            this.enabled &&
            this.volume > 0 &&
            this.mix[ch] > 0 &&
            ctx.state === 'running' &&
            (typeof document === 'undefined' || !document.hidden)
          ) {
            try {
              render(ctx, getBus(ctx), ctx.currentTime + 0.005);
            } catch { /* Ignore audio scheduling failures */ }
          }
        })
        .catch(() => {})
        .finally(() => {
          if (canResume) {
            this.resuming = false;
          }
        });
    }
  }

  private impact(ctx: AudioContext, out: GainNode, at: number, hz: number, end: number,
                 ms: number, level: number, wave: OscillatorType = 'sine') {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const stop = at + ms / 1000;
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + ms * .00052);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + .0015);
    env.gain.exponentialRampToValueAtTime(.0001, stop);
    osc.connect(env);
    env.connect(out);
    osc.start(at);
    osc.stop(stop);
  }

  private strike(ctx: AudioContext, out: GainNode, at: number, hz: number, level: number) {
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    noise.buffer = this.noiseBuffer;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hz, at);
    filter.Q.setValueAtTime(1.4, at);
    env.gain.setValueAtTime(level, at);
    noise.connect(filter);
    filter.connect(env);
    env.connect(out);
    noise.start(at);
  }

  private keyboard: AudioBuffer | null = null;
  private held = new Map<string, { bank: number; pitch: number; time: number }>();
  private lastSlot = -1;
  private lastBeam = -Infinity;
  private audition: AudioBufferSourceNode[] = [];
  private activeVoices: Array<{ src: AudioBufferSourceNode; gain: GainNode | null }> = [];
  private static readonly MAX_VOICES = 16;

  /** Each bank contains 16 independent 100 ms slots, including silent tails. */
  public setKeyboardSamples(buffer: AudioBuffer) {
    if (Math.abs(buffer.duration - ALL_SOUND_PROFILES.length * 1.6) > .001) {
      throw new Error('Unexpected keyboard recording length');
    }
    this.keyboard = buffer;
  }

  private sample(ctx: AudioContext, out: GainNode, bank: number, slot: number,
                 pitch: number, at: number, preview = false) {
    if (!this.keyboard) return;
    // Cap concurrent sample voices so extreme bursts never clip or starve AudioContext.
    while (this.activeVoices.length >= SoundEngine.MAX_VOICES) {
      const oldest = this.activeVoices.shift();
      if (!oldest) break;
      try {
        oldest.src.stop();
      } catch { /* Already ended */ }
      try {
        oldest.gain?.disconnect();
      } catch { /* Ignore */ }
    }

    const src = ctx.createBufferSource();
    src.buffer = this.keyboard;
    src.playbackRate.value = pitch;

    const clipDur = 0.1;
    const realDur = clipDur / Math.max(0.5, pitch);
    const fadeStart = at + Math.max(0.01, realDur - 0.005);
    let voiceGain: GainNode | null = null;
    if (typeof ctx.createGain === 'function') {
      voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(1, at);
      voiceGain.gain.setValueAtTime(1, fadeStart);
      voiceGain.gain.linearRampToValueAtTime(0.0001, at + realDur);
      src.connect(voiceGain);
      voiceGain.connect(out);
    } else {
      src.connect(out);
    }

    const entry = { src, gain: voiceGain };
    this.activeVoices.push(entry);
    src.onended = () => {
      const vIdx = this.activeVoices.indexOf(entry);
      if (vIdx !== -1) this.activeVoices.splice(vIdx, 1);
      if (preview) {
        const aIdx = this.audition.indexOf(src);
        if (aIdx !== -1) this.audition.splice(aIdx, 1);
      }
      try {
        voiceGain?.disconnect();
      } catch { /* Ignore */ }
    };

    src.start(at, (bank * 16 + slot) / 10, clipDur);
    if (preview) this.audition.push(src);
  }

  private stroke(ctx: AudioContext, out: GainNode, code: string, profile: SoundProfile,
                 hold: boolean, baseAt: number, delay = 0, preview = false, flowLift = 0) {
    if (!this.keyboard) return;
    const bank = ALL_SOUND_PROFILES.indexOf(profile);
    const first = code === 'Space' ? 6 : code === 'Backspace' ? 8 :
      code === 'Enter' || code === 'NumpadEnter' ? 10 : 0;
    const count = first ? 2 : 6;
    let slot = first + Math.floor(Math.random() * count);
    if (profile === 'clockwork' && !first) {
      const left = /^Key[QWERTASDFGZXCVB]$|^Digit[1-5]$/.test(code);
      slot = 2 * Math.floor(slot / 2) + (left ? 0 : 1);
      if (slot === this.lastSlot) slot = (slot + 2) % count;
    }
    if (slot === this.lastSlot) slot = first + (slot - first + 1) % count;
    this.lastSlot = slot;
    // A key keeps a small individual pitch bias even as its sample changes.
    const bias = ((code.charCodeAt(code.length - 1) || 0) % 9 - 4) * .009;
    const pitch = (code.startsWith('Shift') ? .91 : 1) + bias + flowLift + (Math.random() - .5) * .024;
    const time = baseAt + delay;
    const speed = profile === 'teleport' && time > this.lastBeam && time - this.lastBeam < .16 ? 1.16 : 1;
    if (profile === 'teleport') this.lastBeam = time;
    this.sample(ctx, out, bank, slot, pitch * speed, time, preview);
    if (hold) this.held.set(code, { bank, pitch, time });
    else this.sample(ctx, out, bank, 12 + slot % 4, pitch, time + .056 + Math.random() * .038, preview);
  }

  public playKeyClick(code = 'KeyA', hold = false, flowLevel = 0) {
    const flowLift = Math.max(0, Math.min(3, flowLevel)) * 0.008;
    this.play('keys', (ctx, out, at) => this.stroke(ctx, out, code, this.profile, hold, at, 0, false, flowLift));
  }

  public releaseKey(code: string) {
    const press = this.held.get(code);
    if (!press) return;
    this.held.delete(code);
    this.play('keys', (ctx, out, at) => {
      const slot = 12 + Math.floor(Math.random() * 4);
      this.sample(ctx, out, press.bank, slot, press.pitch, Math.max(at, press.time + .024));
    });
  }

  public clearKeys() {
    this.held.clear();
    this.stopPreview();
  }

  private stopPreview() {
    const prev = this.audition;
    this.audition = [];
    for (const src of prev) {
      try {
        src.stop();
      } catch { /* Already stopped */ }
    }
  }

  public trySwitch(profile: string, code: string) {
    this.stopPreview();
    this.play('keys', (ctx, out, at) => this.stroke(ctx, out, code, normalizeSoundProfile(profile), true, at));
  }

  public preview(profile: string) {
    this.stopPreview();
    this.play('keys', (ctx, out, at) => {
      const pack = normalizeSoundProfile(profile);
      ['KeyF', 'KeyJ', 'KeyD', 'Space', 'Backspace', 'Enter'].forEach((code, i) => {
        this.stroke(ctx, out, code, pack, false, at, [0, .128, .221, .372, .566, .75][i], true);
      });
    });
  }

  public playErrorThud() {
    this.play('feedback',(c,o,at) => {
      this.strike(c,o,at,480,.21);
      this.impact(c,o,at,134,88,74,.085);
    });
  }
  public playLineComplete() {
    this.play('feedback',(c,o,at) => {
      this.impact(c,o,at,525,700,90,.15);
      this.impact(c,o,at+.046,1050,1060,164,.095);
    });
  }
  public page(tab: NavTab) {
    this.play('ui',(c,o,at) => {
      const [a,b,delay] = pages[tab];
      this.strike(c,o,at,a*3,.19);
      this.impact(c,o,at,a,a*.77,67,.145,'triangle');
      this.impact(c,o,at+delay*.001,b,b*1.02,110,.095);
    });
  }
  public award(quality: Quality) {
    this.play('reward',(c,o,at) => {
      const tier = qualityOrder.indexOf(quality);
      this.impact(c,o,at,295,118,215,.21);
      this.strike(c,o,at,2680,.28);
      for (let i=0; i<=tier+1; i++) {
        const hz = [705,1062,1421,1810,2138][i];
        this.impact(c,o,at+.044*i,hz*.975,hz,245+tier*68,.15/(1+i*.31));
      }
      if (tier>=2) this.impact(c,o,at+.09,387,540,490,.11,'triangle');
    });
  }
  public cue(id: Cue) {
    const bank: Record<Cue,[Channel,number,number,number,number]> = {
      tap:['ui',760,491,38,0], sync:['ui',505,786,104,1050],
      error:['ui',225,132,162,115], pause:['feedback',470,210,108,0],
      resume:['feedback',260,615,98,0], complete:['feedback',530,796,216,1320],
      checkin:['reward',640,840,160,1190], claim:['reward',880,1020,115,1660],
      milestone:['reward',420,837,255,1240], pass:['reward',393,789,355,1578],
      fail:['reward',414,253,250,185], buy:['reward',1310,1410,182,1850],
      equip:['reward',315,545,118,790]
    };
    const [ch,a,b,d,echo] = bank[id];
    this.play(ch,(c,o,at) => {
      if (id==='claim' && at-this.lastReward < .22) return;
      if (id==='claim') this.lastReward = at;
      this.impact(c,o,at,a,b,d,id==='tap' ? .09 : .17,'triangle');
      this.strike(c,o,at,2*a,.18);
      if (echo) this.impact(c,o,at+d*.00044,echo,echo*.994,d*1.25,.11);
      if (id==='pass' || id==='milestone') this.impact(c,o,at+.085,203,315,460,.18);
    });
  }
  public dispose(): void {
    this.clearKeys();
    this.keyboard = null;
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
    this.channelNodes.clear();
    this.noiseBuffer = null;
    this.lastReward = -Infinity;
    this.lastBeam = -Infinity;
    this.resuming = false;
  }
}

export const sharedSoundEngine = new SoundEngine();
