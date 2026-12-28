import { ChevronRight, Timer, Keyboard, Layers, History } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { LineDetailRow, SessionSummaryRow } from '../types';
import {
  classifySessionSource,
  formatDateTime,
  formatDuration,
  formatFixed,
  formatPercent
} from '../utils/dashboard';
import { formatConsistencyLabel } from '../utils/analytics';

interface HistoryViewProps {
  statsVersion: number;
}

type SourceFilter = 'all' | 'desktop' | 'vscode';

const PAGE_SIZE = 25;

export function HistoryView({ statsVersion }: HistoryViewProps) {
  const [sessions, setSessions] = useState<SessionSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [knownBanks, setKnownBanks] = useState<Array<[string, string]>>([]);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, LineDetailRow[]>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [detailError, setDetailError] = useState<Record<string, string | null>>({});

  const reqSeqRef = useRef(0);
  const loadedCountRef = useRef(PAGE_SIZE);

  // Seed bank selector from full catalog so filter dropdown stays complete under SQL pushdown.
  useEffect(() => {
    let cancelled = false;
    void api
      .listWordbanks()
      .then((metas) => {
        if (cancelled) return;
        setKnownBanks((prev) => {
          const map = new Map(prev);
          for (const m of metas) {
            if (!map.has(m.id)) map.set(m.id, m.name);
          }
          return Array.from(map.entries());
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const prevFiltersRef = useRef({ sourceFilter, bankFilter });

  const fetchFirstPage = useCallback(
    async (targetCount: number, source: SourceFilter, bank: string) => {
      const reqId = ++reqSeqRef.current;
      const desired = Math.max(PAGE_SIZE, targetCount);
      const sourceParam = source === 'all' ? undefined : source;
      const bankParam = bank === 'all' ? undefined : bank;
      setLoading(true);
      setLoadingMore(false);
      try {
        // Backend clamps limit to 200 per request; fetch in <= 200 chunks so refreshes never truncate > 199 rows.
        const collected: SessionSummaryRow[] = [];
        const seen = new Set<string>();
        let offset = 0;
        let more = false;
        while (collected.length < desired + 1) {
          const need = Math.min(200, desired + 1 - collected.length);
          const rows = await api.getSessions(need, offset, sourceParam, bankParam);
          if (reqId !== reqSeqRef.current) {
            return;
          }
          for (const row of rows) {
            if (!seen.has(row.id)) {
              seen.add(row.id);
              collected.push(row);
            }
          }
          offset += rows.length;
          if (rows.length < need) {
            more = false;
            break;
          }
          if (collected.length > desired) {
            more = true;
            break;
          }
        }
        const sliced = more ? collected.slice(0, desired) : collected;
        setSessions(sliced);
        setKnownBanks((prev) => {
          const map = new Map(prev);
          let changed = false;
          for (const s of sliced) {
            if (!map.has(s.bankId)) {
              map.set(s.bankId, s.bankName);
              changed = true;
            }
          }
          return changed ? Array.from(map.entries()) : prev;
        });
        setHasMore(more);
        setListError(null);
        loadedCountRef.current = Math.max(PAGE_SIZE, sliced.length);
      } catch (err) {
        if (reqId === reqSeqRef.current) {
          setListError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (reqId === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const prev = prevFiltersRef.current;
    if (prev.sourceFilter !== sourceFilter || prev.bankFilter !== bankFilter) {
      prevFiltersRef.current = { sourceFilter, bankFilter };
      loadedCountRef.current = PAGE_SIZE;
    }
    void fetchFirstPage(loadedCountRef.current, sourceFilter, bankFilter);
  }, [statsVersion, sourceFilter, bankFilter, fetchFirstPage]);

  const handleLoadMore = async () => {
    if (loadingMore || loading || !hasMore) {
      return;
    }
    const reqId = reqSeqRef.current;
    setLoadingMore(true);
    try {
      const offset = sessions.length;
      const sourceParam = sourceFilter === 'all' ? undefined : sourceFilter;
      const bankParam = bankFilter === 'all' ? undefined : bankFilter;
      const rows = await api.getSessions(PAGE_SIZE + 1, offset, sourceParam, bankParam);
      if (reqId !== reqSeqRef.current) {
        return;
      }
      const more = rows.length > PAGE_SIZE;
      const sliced = more ? rows.slice(0, PAGE_SIZE) : rows;
      setSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const next = [...prev];
        for (const row of sliced) {
          if (!seen.has(row.id)) {
            next.push(row);
          }
        }
        loadedCountRef.current = next.length;
        return next;
      });
      setHasMore(more);
      setListError(null);
    } catch (err) {
      if (reqId === reqSeqRef.current) {
        setListError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === reqSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const detailVersion = useRef(new Map<string, number>());
  const fetchSessionDetail = useCallback(async (sessionId: string) => {
    if (detailVersion.current.get(sessionId) === statsVersion) return;
    detailVersion.current.set(sessionId, statsVersion);
    setDetailLoading((prev) => ({ ...prev, [sessionId]: true }));
    setDetailError((prev) => ({ ...prev, [sessionId]: null }));
    try {
      const rows = await api.getSessionDetail(sessionId);
      if (detailVersion.current.get(sessionId) !== statsVersion) return;
      setDetails((prev) => ({ ...prev, [sessionId]: rows }));
    } catch (err) {
      if (detailVersion.current.get(sessionId) !== statsVersion) return;
      detailVersion.current.delete(sessionId);
      setDetailError((prev) => ({
        ...prev,
        [sessionId]: err instanceof Error ? err.message : String(err)
      }));
    } finally {
      const pending = detailVersion.current.get(sessionId);
      if (pending === undefined || pending === statsVersion) {
        setDetailLoading((prev) => ({ ...prev, [sessionId]: false }));
      }
    }
  }, [statsVersion]);

  // Refresh currently expanded session whenever stats update
  useEffect(() => {
    if (!expandedId) {
      return;
    }
    void fetchSessionDetail(expandedId);
  }, [expandedId, statsVersion, fetchSessionDetail]);

  const toggleRow = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
  };

  const bankOptions = useMemo(() => {
    const map = new Map<string, string>(knownBanks);
    for (const s of sessions) {
      if (!map.has(s.bankId)) {
        map.set(s.bankId, s.bankName);
      }
    }
    return Array.from(map.entries());
  }, [knownBanks, sessions]);

  const filteredSessions = sessions;

  const totals = filteredSessions.reduce((acc, row) => ({
    ms: acc.ms + row.durationMs, keys: acc.keys + row.totalKeystrokes
  }), {ms: 0, keys: 0});
  return (
    <div className="history">
      <div className="page-header">
        <div>
          <h1 className="page-title">历史记录</h1>
          <p className="page-sub">按来源和词库回看每次练习</p>
        </div>

        <div className="page-header-actions">
          <div className="segmented" role="tablist" aria-label="来源筛选">
            {([
              { id: 'all', label: '全部来源' },
              { id: 'desktop', label: '桌面练习' },
              { id: 'vscode', label: 'VS Code' }
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={sourceFilter === opt.id}
                className={sourceFilter === opt.id ? 'active' : ''}
                onClick={() => {
                  loadedCountRef.current = PAGE_SIZE;
                  setSourceFilter(opt.id);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {bankOptions.length > 0 && (
            <select
              className="pv-select"
              aria-label="按词库筛选历史会话"
              value={bankFilter}
              onChange={(e) => {
                loadedCountRef.current = PAGE_SIZE;
                setBankFilter(e.target.value);
              }}
            >
              <option value="all">全部词库</option>
              {bankOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {listError && (
        <div className="inline-alert is-error" role="alert">
          <span>历史会话加载失败：{listError}</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void fetchFirstPage(loadedCountRef.current, sourceFilter, bankFilter)}
          >
            重试
          </button>
        </div>
      )}

      {filteredSessions.length > 0 && <div className="summary-strip">
        <span><Layers/>当前列表 <b>{filteredSessions.length}</b> 次</span>
        <span><Timer/>有效时长 <b>{formatDuration(totals.ms)}</b></span>
        <span><Keyboard/>累计击键 <b>{totals.keys.toLocaleString()}</b> 次</span>
      </div>}
      <div className="card">
        {loading && sessions.length === 0 ? (
          <div className="empty-state">正在加载历史记录…</div>
        ) : filteredSessions.length === 0 ? (
          <div className="empty-state">
            <History size={32}/>
            {sourceFilter === 'all' && bankFilter === 'all'
              ? '还没有练习记录，完成练习后在这里查看明细'
              : '当前筛选条件下暂无匹配会话'}
            {hasMore && <button className="btn-secondary" disabled={loadingMore} onClick={()=>void handleLoadMore()}>继续搜索更早的记录</button>}
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>词库 / 来源</th>
                    <th>有效时长</th>
                    <th>总击键 / 字符</th>
                    <th>速度 (CPM / WPM)</th>
                    <th>一致性</th>
                    <th>一次 / 击键准度</th>
                    <th>错敲 / 修正</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSessions.map((s) => {
                    const isOpen = expandedId === s.id;
                    const lineRows = details[s.id];
                    const isDetailLoading = Boolean(detailLoading[s.id]);
                    const errMsg = detailError[s.id];
                    const source = classifySessionSource(s.languageId);
                    const accClass =
                      s.accuracy >= 0.95 ? 'text-good' : s.accuracy >= 0.85 ? 'text-warn' : 'text-bad';

                    return (
                      <Fragment key={s.id}>
                        <tr className="clickable" onClick={() => toggleRow(s.id)}>
                          <td>
                            <button
                              type="button"
                              className="history-expand-btn"
                              aria-expanded={isOpen}
                              aria-label={`${isOpen ? '收起' : '展开'} ${formatDateTime(s.startedAt)} ${s.bankName} 逐行明细`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleRow(s.id);
                              }}
                            >
                              <ChevronRight
                                size={15}
                                className={`history-chevron ${isOpen ? 'is-open' : ''}`}
                                aria-hidden="true"
                              />
                              <span>{formatDateTime(s.startedAt)}</span>
                            </button>
                          </td>
                          <td>
                            <div className="history-bank-cell">
                              <span style={{ fontWeight: 600 }}>{s.bankName}</span>
                              <span className={`source-badge is-${source}`}>
                                {source === 'desktop' ? '桌面' : 'VS Code'}
                              </span>
                            </div>
                          </td>
                          <td>{formatDuration(s.durationMs)}</td>
                          <td>
                            {s.totalKeystrokes.toLocaleString()}
                            <span className="text-muted"> / {s.totalChars.toLocaleString()}</span>
                          </td>
                          <td>
                            {Math.round(s.avgCpm)} / {formatFixed(s.avgWpm)}
                          </td>
                          <td>{formatConsistencyLabel(s.consistency, '样本短')}</td>
                          <td>
                            <span className={accClass}>{formatPercent(s.accuracy)}</span>
                            <span className="text-muted"> / {formatPercent(s.keystrokeAccuracy)}</span>
                          </td>
                          <td>
                            <span className={s.errorCount > 0 ? 'text-bad' : 'text-muted'}>
                              {s.errorCount}
                            </span>
                            <span className="text-muted"> / {s.correctedCount}</span>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr>
                            <td colSpan={8} className="history-detail-cell">
                              {isDetailLoading && !lineRows ? (
                                <div className="text-muted">正在加载逐行明细…</div>
                              ) : errMsg ? (
                                <div className="inline-alert is-error" style={{ marginBottom: 0 }}>
                                  <span>加载逐行明细失败：{errMsg}</span>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => void fetchSessionDetail(s.id)}
                                  >
                                    重试
                                  </button>
                                </div>
                              ) : !lineRows || lineRows.length === 0 ? (
                                <div className="text-muted">该会话暂无已完成整行记录</div>
                              ) : (
                                <div className="table-scroll">
                                  <table className="data-table">
                                    <thead>
                                      <tr>
                                        <th>题面</th>
                                        <th>一次对</th>
                                        <th>修正后</th>
                                        <th>错敲</th>
                                        <th>一次 / 击键准度</th>
                                        <th>CPM</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {lineRows.map((l) => (
                                        <tr key={l.id}>
                                          <td
                                            style={{
                                              maxWidth: 320,
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              whiteSpace: 'nowrap'
                                            }}
                                            title={l.promptText}
                                          >
                                            {l.promptText}
                                          </td>
                                          <td className="text-good">{l.firstTryCorrect}</td>
                                          <td className={l.correctedCount > 0 ? 'text-warn' : 'text-muted'}>
                                            {l.correctedCount}
                                          </td>
                                          <td className={l.errorCount > 0 ? 'text-bad' : 'text-muted'}>
                                            {l.errorCount}
                                          </td>
                                          <td>
                                            <span>{formatPercent(l.accuracy)}</span>
                                            <span className="text-muted">
                                              {' '}
                                              / {formatPercent(l.keystrokeAccuracy)}
                                            </span>
                                          </td>
                                          <td>{Math.round(l.cpm)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="history-footer tabular">
              <span className="text-muted">
                已显示 {filteredSessions.length} 条（已加载 {sessions.length} 条会话）
              </span>
              {hasMore && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? '加载中…' : `加载更多（每次 ${PAGE_SIZE} 条）`}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
