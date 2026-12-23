import {
  Activity,
  BookOpen,
  History,
  Keyboard,
  Settings,
  Slash
} from 'lucide-react';
import type { NavTab } from '../types';

interface SidebarProps {
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  totalKeystrokes: number;
  streakDays: number;
}

const ITEMS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: '总览', icon: Activity },
  { id: 'fingers', label: '指法与按键', icon: Keyboard },
  { id: 'wordbanks', label: '词库统计', icon: BookOpen },
  { id: 'history', label: '历史记录', icon: History },
  { id: 'settings', label: '设置', icon: Settings }
];

export function Sidebar({ active, onSelect, totalKeystrokes, streakDays }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Slash size={16} strokeWidth={2.75} />
        </div>
        <span className="brand-name">StealthType</span>
      </div>

      <nav className="nav-list" aria-label="主导航">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${active === item.id ? 'active' : ''}`}
              onClick={() => onSelect(item.id)}
            >
              <Icon size={17} strokeWidth={1.9} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer tabular">
        <div>累计击键 {totalKeystrokes.toLocaleString()}</div>
        <div>连续打卡 {streakDays} 天</div>
      </div>
    </aside>
  );
}
