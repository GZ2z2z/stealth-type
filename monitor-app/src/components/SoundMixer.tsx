import { AudioLines, Play, Volume2, VolumeX } from 'lucide-react';
import { auditionPack, defaults, updateMix, useMix } from '../typing/mixer';
import { sharedSoundEngine as fx, SOUND_NAMES, qualityOrder } from '../typing/soundEngine';

const channels = [
  ['master', '总音量'], ['keys','键盘敲击'], ['feedback','练习反馈'],
  ['ui','页面与操作'], ['reward','成就与奖励']
] as const;

export function SoundMixer() {
  const mix = useMix();
  const preview = (id: typeof channels[number][0]) => {
    if (id === 'keys') auditionPack(mix.profile);
    else if (id === 'feedback') fx.playLineComplete();
    else if (id === 'reward') fx.award('epic');
    else fx.page('settings');
  };
  return <section className="mix-console card" aria-label="声音与音量">
    <header>
      <AudioLines size={22} />
      <h2>声音与音量</h2>
      <button type="button" className="btn-secondary" onClick={() => {
        updateMix({ ...defaults, profile: mix.profile, equipped: mix.equipped });
        fx.setEnabled(true);
        fx.cue('tap');
      }}>恢复音量</button>
      <button type="button" className="btn-secondary" aria-pressed={mix.muted} onClick={() => {
        updateMix({muted: !mix.muted});
        if (mix.muted) { fx.setEnabled(true); fx.cue('tap'); }
      }}>{mix.muted ? <VolumeX size={16}/> : <Volume2 size={16}/>}
        {mix.muted ? '取消静音' : '全部静音'}</button>
    </header>
    <div className="mix-strips">
      {channels.map(([id,label]) => <div className="mix-strip" key={id}>
        <label htmlFor={'mix-'+id}>{label}<b>{Math.round(mix[id]*100)}%</b></label>
        <div>
          <input type="range" min="0" max="100" value={Math.round(mix[id]*100)} id={'mix-'+id}
            onChange={e => updateMix({[id]: Number(e.target.value)/100})}
            onPointerUp={() => preview(id)}
            onKeyUp={e => { if (e.key.startsWith('Arrow')) preview(id); }} />
          <button type="button" aria-label={'试听'+label} title={'试听'+label}
            disabled={mix.muted || !mix.master || !mix[id]} onClick={() => preview(id)}><Play size={12}/></button>
        </div>
      </div>)}
    </div>
    <footer>
      <label><input type="checkbox" checked={mix.keysOn} onChange={e => updateMix({keysOn:e.target.checked})}/>
        练习键音 · {SOUND_NAMES[mix.profile]}</label>
      <span>成就试听</span>
      {qualityOrder.map((q,i) => <button key={q} type="button" disabled={mix.muted || !mix.master || !mix.reward}
        className={'achv-rarity rarity-'+q} onClick={() => fx.award(q)}>
        <Play size={10}/>{['普通','稀有','史诗','传说'][i]}</button>)}
    </footer>
  </section>;
}
