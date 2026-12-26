import type { NavTab, SoundProfile } from '../types';
export type { SoundProfile };

// Housing resonance, final frequency, decay (ms), switch ping, hammer level,
// hammer filter (Hz), rebound delay (ms). No streaming or decoding on keydown.
type Switch = readonly [number, number, number, number, number, number, number];
const switches: Record<SoundProfile, Switch> = {
  thock:      [300, 110, 76,  580, .48, 1500, 26],
  click:      [670, 270, 35, 3180, .83, 4600, 17],
  soft:       [235, 145, 45,  390, .17,  710,  0],
  marble:     [880, 396, 52, 1460, .39, 2120, 21],
  tactile:    [455, 180, 47, 1780, .71, 2800, 12],
  typewriter: [420, 142, 72, 2350, .94, 3900, 38],
  creamy:     [255, 152, 84,  510, .24, 1050, 31],
  crystal:    [640, 480, 88, 2490, .23, 3520, 21],
  bamboo:     [580, 421, 61, 1120, .48, 1750, 34],
  bubble:     [310, 970, 69,  840, .08,  620, 44],
  copper:     [375, 189, 58, 1930, .63, 3240, 25],
  prism:      [410, 617, 96, 1560, .16, 2020, 42]
};
export const ALL_SOUND_PROFILES = Object.keys(switches) as readonly SoundProfile[];
export const SOUND_NAMES: Record<SoundProfile,string> = {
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

/**
 * Subtle synthesized Web Audio feedback for tactile keystrokes.
 * Zero external audio assets; uses a shared master gain + soft dynamics limiter,
 * smooth 1.5ms attack ramps and one channel gain for each mixer control.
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
        this.channelNodes.clear();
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

  private channelNodes = new Map<Channel, GainNode>();
  private mix = { keys: 1, feedback: 1, ui: 1, reward: 1 };
  private lastReward = -Infinity;

  public setMix(mix: Record<Channel, number>) {
    for (const key of Object.keys(this.mix) as Channel[]) {
      this.mix[key] = clampVolume(mix[key]);
      if (this.ctx) this.channelNodes.get(key)?.gain.setTargetAtTime(this.mix[key], this.ctx.currentTime, .01);
    }
  }

  private play(ch: Channel, render: (ctx: AudioContext, out: GainNode) => void) {
    if (!this.mix[ch] || (typeof document !== 'undefined' && document.hidden)) return;
    const ctx = this.ensureRunningContext();
    if (!ctx) return;
    try {
      let bus = this.channelNodes.get(ch);
      if (!bus) {
        bus = ctx.createGain();
        bus.gain.setValueAtTime(this.mix[ch], ctx.currentTime);
        bus.connect(this.getOutputNode(ctx));
        this.channelNodes.set(ch, bus);
      }
      render(ctx, bus);
    } catch { /* Audio device changes must never interrupt input. */ }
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

  private key(ctx: AudioContext, out: GainNode, profile: SoundProfile, space: boolean, delay: number) {
    const [hz,end,ms,ping,noise,filter,rebound] = switches[profile];
    const at = ctx.currentTime + delay;
    const scale = (space ? .73 : 1) * (.97 + Math.random() * .06);
    const level = profile === 'soft' ? .075 : .22;
    const metal = profile === 'typewriter' || profile === 'copper';
    this.strike(ctx,out,at,filter*scale,noise);
    this.impact(ctx,out,at,hz*scale,end*scale,ms,level,metal ? 'triangle' : 'sine');
    this.impact(ctx,out,at+.002,ping*scale,ping*scale*.96,metal ? 115 : ms*.83,level*.38);
    if (rebound) {
      const t = at + rebound * .001;
      this.strike(ctx,out,t,filter*1.22,noise*.48);
      if (metal || space || profile === 'prism' || profile === 'bubble') {
        this.impact(ctx,out,t,ping*.63,ping*.81,ms*1.25,.057);
      }
    }
  }

  public playKeyClick(space = false) {
    this.play('keys',(ctx,out) => this.key(ctx,out,this.profile,space,0));
  }
  public preview(profile: string) {
    this.play('keys',(ctx,out) => {
      for (const t of [0,.105,.245]) this.key(ctx,out,normalizeSoundProfile(profile),t > .2,t);
    });
  }
  public playBackspace() {
    this.play('keys',(c,o) => {
      this.strike(c,o,c.currentTime,1240,.4);
      this.impact(c,o,c.currentTime,580,138,72,.18,'triangle');
    });
  }
  public playErrorThud() {
    this.play('feedback',(c,o) => {
      this.impact(c,o,c.currentTime,158,76,115,.26,'triangle');
      this.impact(c,o,c.currentTime+.026,102,88,96,.13);
    });
  }
  public playLineComplete() {
    this.play('feedback',(c,o) => {
      this.impact(c,o,c.currentTime,525,700,90,.15);
      this.impact(c,o,c.currentTime+.046,1050,1060,164,.095);
    });
  }
  public page(tab: NavTab) {
    this.play('ui',(c,o) => {
      const [a,b,delay] = pages[tab];
      this.strike(c,o,c.currentTime,a*3,.19);
      this.impact(c,o,c.currentTime,a,a*.77,67,.145,'triangle');
      this.impact(c,o,c.currentTime+delay*.001,b,b*1.02,110,.095);
    });
  }
  public award(quality: Quality) {
    this.play('reward',(c,o) => {
      const tier = qualityOrder.indexOf(quality);
      const at = c.currentTime;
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
    this.play(ch,(c,o) => {
      const at = c.currentTime;
      if (id==='claim' && at-this.lastReward < .22) return;
      if (id==='claim') this.lastReward = at;
      this.impact(c,o,at,a,b,d,id==='tap' ? .09 : .17,'triangle');
      this.strike(c,o,at,2*a,.18);
      if (echo) this.impact(c,o,at+d*.00044,echo,echo*.994,d*1.25,.11);
      if (id==='pass' || id==='milestone') this.impact(c,o,at+.085,203,315,460,.18);
    });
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
    this.channelNodes.clear();
    this.noiseBuffer = null;
    this.resuming = false;
  }
}

export const sharedSoundEngine = new SoundEngine();
