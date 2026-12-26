import { ArrowUpRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { WordbankOverview } from '../types';
import { formatLastPracticed, formatPercent } from '../utils/dashboard';

interface WordbanksViewProps {
  data: WordbankOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectBank: (bankId: string) => void;
}

type BankFilter = 'all' | 'practiced' | 'unpracticed';

export function WordbanksView({
  data,
  loading,
  error,
  onRetry,
  onSelectBank
}: WordbanksViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<BankFilter>('all');

  const banks = data?.banks ?? [];
  const topMissed = data?.topMissed ?? [];

  const counts = useMemo(() => {
    let practiced = 0;
    for (const b of banks) {
      if (b.linesCount > 0) {
        practiced += 1;
      }
    }
    return {
      all: banks.length,
      practiced,
      unpracticed: banks.length - practiced
    };
  }, [banks]);

  const visibleBanks = useMemo(() => {
    const term = query.trim().toLowerCase();
    return banks.filter(b => {
      const matches = (b.bankName + ' ' + b.bankId).toLowerCase().includes(term);
      return matches && (filter === 'all' || (filter === 'practiced') === (b.linesCount > 0));
    });
  }, [banks, filter, query]);

  return (
    <div className="library">
      <div className="page-header">
        <div>
          <h1 className="page-title">练习词库</h1>
          <p className="page-sub">
            已练习 {counts.practiced} / {counts.all} 个词库
          </p>
        </div>

        <div className="page-header-actions">
          <label className="bank-search"><Search size={16}/><input type="search" value={query} placeholder="搜索词库" aria-label="搜索词库" onChange={e=>setQuery(e.target.value)}/></label>
        <div className="segmented" role="tablist" aria-label="词库筛选">
          {([
            { id: 'all', label: `全部 (${counts.all})` },
            { id: 'practiced', label: `已练 (${counts.practiced})` },
            { id: 'unpracticed', label: `未练 (${counts.unpracticed})` }
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={filter === opt.id}
              className={filter === opt.id ? 'active' : ''}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div></div>
      </div>

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>词库统计加载失败：{error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      {visibleBanks.length === 0 ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="empty-state">
            {loading && banks.length === 0
              ? '正在加载词库统计…'
              : query.trim() ? '没有匹配的词库，请更换关键词或筛选条件' : filter === 'practiced'
                ? '尚无已练习词库，点击上方「全部」挑选一个词库开始练习'
                : filter === 'unpracticed'
                  ? '全部词库均已练习过，继续保持！'
                  : '暂无可用词库数据'}
          </div>
        </div>
      ) : (
        <div className="bank-grid">
          {visibleBanks.map((b) => {
            const symbol = b.bankId.startsWith('zh') ? '字' : b.bankId === 'weak-drill' ? '↻'
              : b.bankId.includes('shift') ? '⇧' : b.bankId.startsWith('num') ? '09'
              : b.bankId.startsWith('en') ? 'Aa' : b.bankId==='mixed-all' ? '拼' : '#';
            const practiced = b.linesCount > 0;
            const accClass = !practiced
              ? ''
              : b.accuracy >= 0.95
                ? 'text-good'
                : b.accuracy >= 0.85
                  ? 'text-warn'
                  : 'text-bad';
            return (
              <button
                key={b.bankId}
                type="button"
                className={`card bank-card ${practiced ? '' : 'is-unpracticed'}`}
                onClick={() => onSelectBank(b.bankId)}
                aria-label={`${b.bankName}，点击开始练习`}
              >
                <div className="bank-card-head">
                  <span className="bank-symbol" aria-hidden="true">{symbol}</span>
                  <div className="bank-name">{b.bankName}</div>
                  <span className="bank-launch-cta" aria-hidden="true">
                    <ArrowUpRight size={17} />
                  </span>
                </div>
                <div className="bank-meta tabular">
                  {practiced ? `${b.linesCount} 行 · ${formatLastPracticed(b.lastPracticedAt)}` : '尚未练习'}
                </div>
                <div className="bank-stats-row">
                  <div>
                    <strong>{b.avgCpm > 0 ? Math.round(b.avgCpm) : '--'}</strong>
                    <span className="text-muted">CPM</span>
                  </div>
                  <div>
                    <strong className={accClass}>{practiced ? formatPercent(b.accuracy) : '--'}</strong>
                    <span className="text-muted">准确率</span>
                  </div>
                  <div>
                    <strong>{b.totalChars.toLocaleString()}</strong>
                    <span className="text-muted">
                      {b.totalHanzi > 0 ? `字符 (${b.totalHanzi}字)` : '字符'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="card">
        <h2 className="card-title">高频易错按键排行</h2>
        {topMissed.length === 0 ? (
          <div className="empty-state" style={{ padding: '24px 12px' }}>
            暂无错敲记录，继续保持
          </div>
        ) : (
          <div className="table-scroll">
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
                    <td className="text-bad">{m.errorCount}</td>
                    <td>{m.totalCount.toLocaleString()}</td>
                    <td>{formatPercent(m.errorRate)}</td>
                    <td>{m.possibleShiftMissCount > 0 ? m.possibleShiftMissCount : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
