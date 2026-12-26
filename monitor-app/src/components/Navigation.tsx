import { useLayoutEffect, useRef } from 'react';
import {
  ChartNoAxesCombined,
  Keyboard,
  Fingerprint,
  Library,
  History,
  Settings2,
  Moon,
  Sun
} from 'lucide-react';
import type { ActiveSessionInfo, NavTab } from '../types';

const pages = [
  ['overview', '总览', ChartNoAxesCombined],
  ['practice', '练习', Keyboard],
  ['fingers', '指法分析', Fingerprint],
  ['wordbanks', '词库', Library],
  ['history', '历史记录', History]
] as const;

interface Props {
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  activeSession: ActiveSessionInfo | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  isPreview: boolean;
}

export function Navigation({ active, onSelect, activeSession, theme, toggleTheme, isPreview }: Props) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = nav.current!;
    const update = () => {
      const item = el.querySelector<HTMLElement>('[aria-current]');
      if (!item) return;
      el.style.setProperty('--x', item.offsetLeft + 'px');
      el.style.setProperty('--w', item.offsetWidth + 'px');
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);
  return (
    <header className="mast">
      <div className="mast-inner">
        <button className="wordmark" onClick={() => onSelect('overview')} aria-label="StealthType 总览">
          <svg viewBox="0 0 36 34" width="36" height="34" aria-hidden="true">
            <path fill="currentColor" d="M13 3h21l-4 8H14l-2 3h14l-4 7H1L11 5q1-2 2-2ZM1 24h20l-4 7H0Z" />
            <path fill="var(--orange)" d="M29 14h7L26 31h-7Z" />
          </svg>
          StealthType
        </button>
        <nav ref={nav} aria-label="主导航" className={active === 'settings' ? 'no-marker' : ''}>
          {pages.map(([id, label, Icon]) => (
            <button key={id} aria-current={active === id ? 'page' : undefined} onClick={() => onSelect(id)}>
              <Icon size={17} />
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          <span className={'recording' + (activeSession ? ' live' : '')} title={activeSession?.bankName}>
            <i />
            {isPreview ? '预览' : activeSession ? '记录中' : '待机'}
          </span>
          <button
            className="icon-btn"
            title={theme === 'dark' ? '切换浅色' : '切换深色'}
            aria-label="切换主题"
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            className="icon-btn"
            title="设置"
            aria-label="设置"
            aria-current={active === 'settings' ? 'page' : undefined}
            onClick={() => onSelect('settings')}
          >
            <Settings2 size={19} />
          </button>
        </div>
      </div>
    </header>
  );
}
