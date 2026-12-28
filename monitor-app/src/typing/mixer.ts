import { useSyncExternalStore } from 'react';
import { normalizeSoundProfile, sharedSoundEngine as fx, type SoundProfile } from './soundEngine';

const storageKey = 'stealthtype.mix.v1';
export const defaults = {
  master: .72, keys: .72, feedback: .52, ui: .38, reward: .68, muted: false,
  keysOn: true, profile: 'thock' as SoundProfile, equipped: 'thock' as SoundProfile
};
type Mix = typeof defaults;

function read(): Mix {
  try {
    const saved = localStorage.getItem(storageKey);
    const legacy = JSON.parse(localStorage.getItem('stealthtype.practicePrefs.v1') || '{}');
    const opts = saved ? JSON.parse(saved) : {
      keys: legacy.soundVolume, keysOn: legacy.soundEnabled, profile: legacy.soundProfile
    };
    const mix = { ...defaults };
    for (const k of ['master','keys','feedback','ui','reward'] as const) {
      if (Number.isFinite(opts[k])) mix[k] = Math.min(1, Math.max(0, opts[k]));
    }
    mix.keysOn = opts.keysOn !== false;
    mix.muted = opts.muted === true;
    mix.profile = normalizeSoundProfile(opts.profile);
    mix.equipped = normalizeSoundProfile(opts.equipped);
    return mix;
  } catch { return { ...defaults }; }
}

let state = read();
const observers = new Set<() => void>();
function cancelSpeech(): void {
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

function apply() {
  if (!state.keysOn || !state.keys || !state.master || state.muted) fx.clearKeys();
  if (state.muted || state.master <= 0) cancelSpeech();
  fx.setMix(state);
  fx.setProfile(state.profile);
  fx.setVolume(state.muted ? 0 : state.master);
}
apply();
export function updateMix(patch: Partial<Mix>) {
  state = { ...state, ...patch };
  apply();
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* session only */ }
  observers.forEach(fn => fn());
}
export function adoptPack(id: string, force = false) {
  const profile = normalizeSoundProfile(id);
  if (force || state.equipped !== profile) {
    updateMix({ profile, equipped: profile, keysOn: force || state.keysOn });
  }
}
export function playSwitch(code = 'KeyA', hold = false, flowLevel = 0) {
  if (state.keysOn) {
    warmKeyboardSamples();
    fx.playKeyClick(code, hold, flowLevel);
  }
}

// Decode the bundled PCM on demand, without opening an output device on startup.
let samples: Promise<void> | undefined;
function prepareKeyboard() {
  samples ??= fetch('/keys.wav')
    .then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.arrayBuffer();
    })
    .then(bytes => new OfflineAudioContext(1, 1, 32000).decodeAudioData(bytes))
    .then(buffer => fx.setKeyboardSamples(buffer))
    .catch(error => {
      samples = undefined;
      console.warn('Keyboard samples unavailable', error);
    });
}
export function warmKeyboardSamples() {
  if (state.muted || !state.master || !state.keysOn || !state.keys) return;
  prepareKeyboard();
}
function subscribe(fn: () => void) {
  observers.add(fn);
  return () => { observers.delete(fn); };
}
export function getMixSnapshot(): Readonly<Mix> {
  return state;
}
export const soundMixer = {
  get muted(): boolean {
    return state.muted;
  },
  effectiveVolume(channel: 'master' | 'keys' | 'feedback' | 'ui' | 'reward'): number {
    if (state.muted || state.master <= 0) return 0;
    if (channel === 'master') return state.master;
    return state.master * state[channel];
  }
};
export function useMix() {
  return useSyncExternalStore(subscribe, () => state);
}

// Unlock on a real gesture. Avoid scheduling sound or decoding PCM on silent startup.
export function attachAudio() {
  const unlock = () => {
    if (state.muted || !state.master) return;
    if (!samples && state.keysOn && state.keys > 0) prepareKeyboard();
    if (fx.isEnabled()) fx.unlock();
    else fx.setEnabled(true);
  };
  const click = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button, [role="switch"], input[type=checkbox]');
    if (button && !button.closest('.mast,.mix-console,[data-audio],.pv-host')) fx.cue('tap');
  };
  const release = (event: KeyboardEvent) => fx.releaseKey(event.code || event.key);
  const blur = () => fx.clearKeys();
  window.addEventListener('keyup', release, true);
  window.addEventListener('blur', blur);
  const hide = () => { if (document.hidden) fx.suspend(); };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('click', click, true);
  document.addEventListener('visibilitychange', hide);
  return () => {
    window.removeEventListener('keyup', release, true);
    window.removeEventListener('blur', blur);
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
    document.removeEventListener('click', click, true);
    document.removeEventListener('visibilitychange', hide);
  };
}
