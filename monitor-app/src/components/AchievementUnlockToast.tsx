import { Engraving, Sparks } from './CollectionArt';
import { Award, Coins } from 'lucide-react';
import { memo, useState } from 'react';
import type { AchievementItem } from '../types';
import { RARITY_META, normalizeRarity } from '../utils/dashboard';

export interface AchievementUnlockToastProps {
  items: AchievementItem[];
  onInspect: (ach: AchievementItem) => void;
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
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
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
        const iconId = ach.legacyIconId || null;
        const showImg = Boolean(iconId && !failedIcons.has(iconId));
        return (
          <div key={`${ach.id}-${ach.stage ?? 1}`} className={`ach-toast rarity-${rarity}`}>
            <Engraving tier={rarity} />
            <Sparks />
            {showImg ? (
              <img
                src={`/icons/achievements/${iconId}.png`}
                alt=""
                width={36}
                height={36}
                decoding="async"
                className="ach-toast-icon"
                draggable={false}
                onError={() => {
                  if (!iconId) return;
                  setFailedIcons((prev) => new Set(prev).add(iconId));
                }}
              />
            ) : (
              <span className={`ach-toast-icon achv-vector-medal`} aria-hidden="true">
                <Award size={20} />
              </span>
            )}
            <div className="ach-toast-copy">
              <div className="ach-toast-eyebrow">
                <span className={`ach-toast-rarity rarity-${rarity}`}>{meta.label}</span>
                <span>{ach.stageLabel ? `${ach.stageLabel} 已达成` : '成就已达成'}</span>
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
              onClick={() => onInspect(ach)}
            >
              去领取
            </button>
          </div>
        );
      })}
    </aside>
  );
});
