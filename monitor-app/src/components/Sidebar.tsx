import {
  Activity,
  BookOpen,
  History,
  Keyboard,
  PlayCircle,
  Settings,
  Slash
} from 'lucide-react';
import type { ActiveSessionInfo, NavTab } from '../types';

interface SidebarProps {
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  totalKeystrokes: number;
  streakDays: number;
  activeSession?: ActiveSessionInfo | null;
  isPreview?: boolean;
}

const STUDIO_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'practice', label: '练习', icon: PlayCircle }
];

const ANALYTICS_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: '总览', icon: Activity },
  { id: 'fingers', label: '指法与按键', icon: Keyboard },
  { id: 'wordbanks', label: '词库统计', icon: BookOpen },
  { id: 'history', label: '历史记录', icon: History },
  { id: 'settings', label: '设置', icon: Settings }
];

export function Sidebar({
  active,
  onSelect,
  totalKeystrokes,
  streakDays,
  activeSession = null,
  isPreview = false
}: SidebarProps) {
  const modeLabel = isPreview
    ? '浏览器预览模式'
    : activeSession
      ? '实时记录中'
      : active === 'practice'
        ? '桌面练习模式'
        : '桌面练习 · VS Code 监控';

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Slash size={16} strokeWidth={2.75} />
        </div>
        <span className="brand-name">StealthType</span>
      </div>

      <nav className="nav-list" aria-label="主导航">
        {STUDIO_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelect(item.id)}
            >
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <div className="nav-divider" role="separator" />

        {ANALYTICS_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelect(item.id)}
            >
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer tabular">
        <div className={`sidebar-mode ${activeSession ? 'is-live' : ''}`}>
          {activeSession && <span className="status-dot" aria-hidden="true" />}
          <span>{modeLabel}</span>
        </div>
        <div>累计击键 {totalKeystrokes.toLocaleString()}</div>
        <div>连续打卡 {streakDays} 天</div>
      </div>
    </aside>
  );
}
