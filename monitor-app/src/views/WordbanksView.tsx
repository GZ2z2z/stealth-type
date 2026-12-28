import { ArrowUpRight, Search, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isTauriEnv } from '../api';
import type { WordbankMeta, WordbankOverview, WordbankStat } from '../types';
import { formatLastPracticed, formatPercent } from '../utils/dashboard';

interface WordbanksViewProps {
  data: WordbankOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectBank: (bankId: string) => void;
}

type LayerFilter = 'all' | 'muscle' | 'vocab' | 'corpus' | 'dynamic';
type StatusFilter = 'all' | 'practiced' | 'unpracticed';

const LAYER_TABS: ReadonlyArray<{ id: LayerFilter; label: string }> = [
  { id: 'all', label: '全部词库' },
  { id: 'muscle', label: '肌记忆与弱指' },
  { id: 'vocab', label: '词频与场景词池' },
  { id: 'corpus', label: '真实语料与实战' },
  { id: 'dynamic', label: '动态与自定义' }
];

const LAYER_LABELS: Record<string, string> = {
  muscle: '肌记忆',
  vocab: '词池',
  corpus: '语料',
  dynamic: '动态'
};

interface MergedBankEntry {
  id: string;
  name: string;
  mode: string;
  layer: string;
  description: string;
  poolCount: number;
  hasGloss: boolean;
  stat: WordbankStat | null;
}

export function WordbanksView({
  data,
  loading,
  error,
  onRetry,
  onSelectBank
}: WordbanksViewProps) {
  const [query, setQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [catalog, setCatalog] = useState<WordbankMeta[]>([]);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadCatalog = useCallback(async () => {
    try {
      const list = await api.listWordbanks();
      setCatalog(list);
    } catch {
      // Fallback to stats list if catalog fails
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const mergedBanks = useMemo<MergedBankEntry[]>(() => {
    const statMap = new Map<string, WordbankStat>();
    for (const b of data?.banks ?? []) {
      statMap.set(b.bankId, b);
    }
    const entries: MergedBankEntry[] = [];
    const seen = new Set<string>();
    for (const meta of catalog) {
      seen.add(meta.id);
      entries.push({
        id: meta.id,
        name: meta.name,
        mode: meta.mode,
        layer: meta.layer ?? 'corpus',
        description: meta.description,
        poolCount: meta.itemCount,
        hasGloss: Boolean(meta.hasGloss),
        stat: statMap.get(meta.id) ?? null
      });
    }
    for (const b of data?.banks ?? []) {
      if (!seen.has(b.bankId)) {
        entries.push({
          id: b.bankId,
          name: b.bankName,
          mode: b.bankId.startsWith('zh') ? 'zh' : 'en',
          layer: b.bankId === 'weak-drill' || b.bankId === 'full-benchmark' ? 'dynamic' : 'corpus',
          description: '',
          poolCount: 0,
          hasGloss: false,
          stat: b
        });
      }
    }
    return entries;
  }, [catalog, data?.banks]);

  const topMissed = data?.topMissed ?? [];

  const counts = useMemo(() => {
    let practiced = 0;
    let curated = 0;
    let pools = 0;
    let dynamic = 0;
    for (const b of mergedBanks) {
      if ((b.stat?.linesCount ?? 0) > 0) practiced += 1;
      if (b.layer === 'vocab') pools += 1;
      else if (b.layer === 'dynamic') dynamic += 1;
      else curated += 1;
    }
    return {
      all: mergedBanks.length,
      practiced,
      unpracticed: mergedBanks.length - practiced,
      curated,
      pools,
      dynamic
    };
  }, [mergedBanks]);

  const visibleBanks = useMemo(() => {
    const term = query.trim().toLowerCase();
    return mergedBanks.filter((b) => {
      if (layerFilter !== 'all' && b.layer !== layerFilter) return false;
      const practiced = (b.stat?.linesCount ?? 0) > 0;
      if (statusFilter === 'practiced' && !practiced) return false;
      if (statusFilter === 'unpracticed' && practiced) return false;
      if (term) {
        const hay = `${b.name} ${b.id} ${b.description}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [mergedBanks, layerFilter, statusFilter, query]);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const maxImportBytes = 10 * 1024 * 1024;
    if (file.size > maxImportBytes) {
      setImportNotice({
        kind: 'err',
        text: `文件过大（${(file.size / (1024 * 1024)).toFixed(1)} MB），导入上限为 10 MB`
      });
      return;
    }
    setImporting(true);
    setImportNotice(null);
    try {
      const content = await file.text();
      const baseName = file.name.replace(/\.[^.]+$/, '') || '导入词库';
      const hasZh = /[\u4e00-\u9fff]/.test(content);
      const hasEn = /[A-Za-z]/.test(content);
      const inferredMode: 'zh' | 'mixed' | 'en' = hasZh && hasEn ? 'mixed' : hasZh ? 'zh' : 'en';
      const meta = await api.importCustomWordbank(baseName, content, inferredMode);
      await loadCatalog();
      setLayerFilter('dynamic');
      setImportNotice({
        kind: 'ok',
        text: `已导入「${meta.name}」（${meta.itemCount} 行），点击即可开始练习`
      });
    } catch (err) {
      setImportNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="library">
      <div className="page-header">
        <div>
          <h1 className="page-title">练习词库</h1>
          <p className="page-sub tabular">
            {counts.pools > 0 && counts.dynamic > 0
              ? `${counts.curated} 套精选 · ${counts.pools} 个主题词池 · ${counts.dynamic} 种动态训练`
              : '16 套精选 · 25 个主题词池 · 2 种动态训练'} · 已练 {counts.practiced}
          </p>
        </div>

        <div className="page-header-actions">
          <label className="bank-search">
            <Search size={16} />
            <input
              type="search"
              value={query}
              placeholder="搜索词库、CET4、雅思、诗词…"
              aria-label="搜索词库"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept=".txt,.md,.ts,.tsx,.js,.jsx,.rs,.py,.c,.h,.cpp,.go,.java,.sql,.json,.toml,.yaml,.yml,.sh,.ps1,.css,.html"
            onChange={(e) => void handleImportFile(e)}
          />
          <button
            type="button"
            className="btn-secondary"
            disabled={!isTauriEnv() || importing}
            title={isTauriEnv() ? '导入本地 .txt / .md / 源码文件作为练习词库' : '仅桌面端支持本地导入'}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} aria-hidden="true" />
            {importing ? '导入中…' : '导入文件'}
          </button>

          <div className="segmented" role="tablist" aria-label="练习状态筛选">
            {([
              { id: 'all', label: `全部 (${counts.all})` },
              { id: 'practiced', label: `已练 (${counts.practiced})` },
              { id: 'unpracticed', label: `未练 (${counts.unpracticed})` }
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === opt.id}
                className={statusFilter === opt.id ? 'active' : ''}
                onClick={() => setStatusFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="wb-layer-bar" role="tablist" aria-label="词库层级筛选">
        {LAYER_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={layerFilter === t.id}
            className={`wb-layer-pill${layerFilter === t.id ? ' active' : ''}`}
            onClick={() => setLayerFilter(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {importNotice && (
        <div
          className={`inline-alert ${importNotice.kind === 'err' ? 'is-error' : 'is-celebrate'}`}
          role="status"
        >
          <span>{importNotice.text}</span>
        </div>
      )}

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
            {loading && mergedBanks.length === 0
              ? '正在加载词库…'
              : query.trim()
                ? '没有匹配的词库，请更换关键词或层级筛选'
                : '当前筛选条件下暂无词库'}
          </div>
        </div>
      ) : (
        <div className="bank-grid">
          {visibleBanks.map((b) => {
            const symbol =
              b.id === 'full-benchmark'
                ? '测'
                : b.id === 'weak-drill'
                  ? '↻'
                  : b.mode === 'zh'
                    ? '字'
                    : b.id.includes('shift')
                      ? '⇧'
                      : b.id.startsWith('num')
                        ? '09'
                        : b.mode === 'en'
                          ? 'Aa'
                          : b.id === 'mixed-all'
                            ? '拼'
                            : '#';
            const st = b.stat;
            const practiced = (st?.linesCount ?? 0) > 0;
            const accClass = !practiced
              ? ''
              : (st?.accuracy ?? 1) >= 0.95
                ? 'text-good'
                : (st?.accuracy ?? 1) >= 0.85
                  ? 'text-warn'
                  : 'text-bad';
            return (
              <button
                key={b.id}
                type="button"
                className={`card bank-card ${practiced ? '' : 'is-unpracticed'}${b.id === 'full-benchmark' ? ' is-benchmark' : ''}`}
                onClick={() => onSelectBank(b.id)}
                aria-label={`${b.name}，点击开始练习`}
              >
                <div className="bank-card-head">
                  <span className="bank-symbol" aria-hidden="true">
                    {symbol}
                  </span>
                  <div className="bank-name">{b.name}</div>
                  <span className="bank-launch-cta" aria-hidden="true">
                    <ArrowUpRight size={17} />
                  </span>
                </div>
                <div className="bank-tags-row">
                  <span className="bank-mini-tag">{LAYER_LABELS[b.layer] ?? '词库'}</span>
                  {b.hasGloss && <span className="bank-mini-tag is-gloss">含中文释义</span>}
                  {b.poolCount > 0 && (
                    <span className="bank-mini-tag tabular">
                      {b.poolCount.toLocaleString()} {b.id === 'full-benchmark' ? '题' : '条'}
                    </span>
                  )}
                </div>
                {b.description && <div className="bank-desc">{b.description}</div>}
                <div className="bank-meta tabular">
                  {practiced
                    ? `${st!.linesCount} 行 · ${formatLastPracticed(st!.lastPracticedAt)}`
                    : '尚未练习'}
                </div>
                <div className="bank-stats-row">
                  <div>
                    <strong>{st && st.avgCpm > 0 ? Math.round(st.avgCpm) : '--'}</strong>
                    <span className="text-muted">CPM</span>
                  </div>
                  <div>
                    <strong className={accClass}>
                      {practiced ? formatPercent(st!.accuracy) : '--'}
                    </strong>
                    <span className="text-muted">准确率</span>
                  </div>
                  <div>
                    <strong>{st ? st.totalChars.toLocaleString() : '0'}</strong>
                    <span className="text-muted">
                      {st && st.totalHanzi > 0 ? `字符 (${st.totalHanzi}字)` : '字符'}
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
