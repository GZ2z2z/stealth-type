import { Fragment, useEffect, useState } from 'react';
import { api } from '../api';
import type { LineDetailRow, SessionSummaryRow } from '../types';

interface HistoryViewProps {
  sessions: SessionSummaryRow[];
  statsVersion: number;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function formatDuration(ms: number): string {
  const secs = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

export function HistoryView({ sessions, statsVersion }: HistoryViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, LineDetailRow[]>>({});

  // Refresh currently expanded session whenever stats update
  useEffect(() => {
    if (!expandedId) {
      return;
    }
    void api.getSessionDetail(expandedId)
      .then((rows) => setDetails((prev) => ({ ...prev, [expandedId]: rows })))
      .catch(() => {});
  }, [expandedId, statsVersion]);

  const toggleRow = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    try {
      const rows = await api.getSessionDetail(id);
      setDetails((prev) => ({ ...prev, [id]: rows }));
    } catch {
      // Ignore transient read error
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">历史记录</h1>
          <p className="page-sub">点击任意练习会话展开逐行明细与修正统计</p>
        </div>
      </div>

      <div className="card">
        {sessions.length === 0 ? (
          <div className="empty-state">暂无历史会话记录</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>词库</th>
                <th>有效时长</th>
                <th>击键数</th>
                <th>速度 (CPM / WPM)</th>
                <th>一次准确率</th>
                <th>错敲 / 修正</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const isOpen = expandedId === s.id;
                const lineRows = details[s.id] ?? [];
                return (
                  <Fragment key={s.id}>
                    <tr className="clickable" onClick={() => void toggleRow(s.id)}>
                      <td>{formatDateTime(s.startedAt)}</td>
                      <td style={{ fontWeight: 600 }}>{s.bankName}</td>
                      <td>{formatDuration(s.durationMs)}</td>
                      <td>{s.totalChars}</td>
                      <td>{Math.round(s.avgCpm)} / {s.avgWpm.toFixed(1)}</td>
                      <td style={{ color: s.accuracy >= 0.95 ? 'var(--green)' : s.accuracy >= 0.85 ? 'var(--amber)' : 'var(--red)' }}>
                        {(s.accuracy * 100).toFixed(1)}%
                      </td>
                      <td>{s.errorCount} / {s.correctedCount}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={7} style={{ background: 'var(--bg-subtle)', padding: '12px 16px' }}>
                          {lineRows.length === 0 ? (
                            <div style={{ color: 'var(--text-muted)' }}>该会话暂无已完成整行记录</div>
                          ) : (
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>题面</th>
                                  <th>一次对</th>
                                  <th>修正后</th>
                                  <th>错敲次数</th>
                                  <th>击键准确率</th>
                                  <th>CPM</th>
                                </tr>
                              </thead>
                              <tbody>
                                {lineRows.map((l) => (
                                  <tr key={l.id}>
                                    <td style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.promptText}>
                                      {l.promptText}
                                    </td>
                                    <td style={{ color: 'var(--green)' }}>{l.firstTryCorrect}</td>
                                    <td style={{ color: l.correctedCount > 0 ? 'var(--amber)' : 'var(--text-muted)' }}>{l.correctedCount}</td>
                                    <td style={{ color: l.errorCount > 0 ? 'var(--red)' : 'var(--text-muted)' }}>{l.errorCount}</td>
                                    <td>{(l.keystrokeAccuracy * 100).toFixed(1)}%</td>
                                    <td>{Math.round(l.cpm)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
