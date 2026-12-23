import type { WordbankOverview } from '../types';

interface WordbanksViewProps {
  data: WordbankOverview | null;
}

function formatLastTime(ts: number | null): string {
  if (!ts) return '尚未练习';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function WordbanksView({ data }: WordbanksViewProps) {
  const banks = data?.banks ?? [];
  const topMissed = data?.topMissed ?? [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">词库统计</h1>
          <p className="page-sub">默认 Alt+R 进入每日 7 阶段自动强化模式；按 Alt+T 或点状态栏菜单可手动切换 14 大内置词库及动态「强化弱项」</p>
        </div>
      </div>

      <div className="bank-grid">
        {banks.map((b) => (
          <div key={b.bankId} className="card">
            <div className="bank-name">{b.bankName}</div>
            <div className="bank-meta tabular">
              {b.linesCount > 0 ? `${b.linesCount} 行 · ${formatLastTime(b.lastPracticedAt)}` : '尚未练习'}
            </div>
            <div className="bank-stats-row">
              <div>
                <strong>{b.avgCpm > 0 ? Math.round(b.avgCpm) : '--'}</strong>
                <span style={{ color: 'var(--text-muted)' }}>CPM</span>
              </div>
              <div>
                <strong>{b.linesCount > 0 ? `${(b.accuracy * 100).toFixed(1)}%` : '--'}</strong>
                <span style={{ color: 'var(--text-muted)' }}>准确率</span>
              </div>
              <div>
                <strong>{b.totalChars.toLocaleString()}</strong>
                <span style={{ color: 'var(--text-muted)' }}>
                  {b.totalHanzi > 0 ? `键 (${b.totalHanzi}字)` : '键'}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2 className="card-title">高频易错按键排行</h2>
        {topMissed.length === 0 ? (
          <div className="empty-state" style={{ padding: '24px 12px' }}>
            暂无错敲记录，继续保持
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>按键</th>
                <th>归属手指</th>
                <th>错敲次数</th>
                <th>总敲击</th>
                <th>错误率</th>
                <th>可能漏按 Shift</th>
              </tr>
            </thead>
            <tbody>
              {topMissed.map((m) => (
                <tr key={m.key}>
                  <td style={{ fontWeight: 650 }}>{m.key === ' ' ? 'Space' : m.key}</td>
                  <td>{m.finger}</td>
                  <td style={{ color: 'var(--red)' }}>{m.errorCount}</td>
                  <td>{m.totalCount}</td>
                  <td>{(m.errorRate * 100).toFixed(1)}%</td>
                  <td>{m.possibleShiftMissCount > 0 ? m.possibleShiftMissCount : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
