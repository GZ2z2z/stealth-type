import { Engraving, Sparks } from './CollectionArt';
import { Coins } from 'lucide-react';
import { memo } from 'react';
import type { AchievementItem } from '../types';
import { RARITY_META, normalizeRarity } from '../utils/dashboard';

export interface AchievementUnlockToastProps {
  items: AchievementItem[];
  onInspect: () => void;
}

/**
 * Non-blocking achievement unlock notification stack.
 * The host container uses `pointer-events: none` and never touches focus or
 * interrupts active typing inside PracticeView.
 */
export const AchievementUnlockToast = memo(function AchievementUnlockToast({
  items,
  onInspect
}: AchievementUnlockToastProps) {
  if (items.length === 0) return null;

  return (
    <aside
      className="ach-toast-stack"
      role="status"
      aria-live="polite"
      aria-label="新成就解锁提醒"
    >
      {items.slice(0, 3).map((ach) => {
        const rarity = normalizeRarity(ach.rarity);
        const meta = RARITY_META[rarity];
        return (
          <div key={ach.id} className={`ach-toast rarity-${rarity}`}>
            <Engraving tier={rarity}/>
            <Sparks/>
            <img
              src={`/icons/achievements/${ach.id}.png`}
              alt=""
              width={36}
              height={36}
              decoding="async"
              className="ach-toast-icon"
              draggable={false}
            />
            <div className="ach-toast-copy">
              <div className="ach-toast-eyebrow">
                <span className={`ach-toast-rarity rarity-${rarity}`}>{meta.label}</span>
                <span>成就已达成</span>
              </div>
              <div className="ach-toast-title">{ach.title}</div>
              <div className="ach-toast-reward tabular">
                +{ach.xpReward} XP · <Coins size={11} aria-hidden="true" />+{ach.coinReward} 积分
              </div>
            </div>
            <button
              type="button"
              className="ach-toast-btn"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onInspect}
            >
              查看
            </button>
          </div>
        );
      })}
    </aside>
  );
});
