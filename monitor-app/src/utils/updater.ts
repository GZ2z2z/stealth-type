export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'installed'
  | 'error';

export interface AppUpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

export interface AppUpdateState {
  phase: AppUpdatePhase;
  currentVersion: string;
  available: AppUpdateInfo | null;
  downloadedBytes: number;
  totalBytes: number | null;
  lastCheckedAt: number | null;
  error: string | null;
}

export const INITIAL_UPDATE_STATE: AppUpdateState = {
  phase: 'idle',
  currentVersion: '',
  available: null,
  downloadedBytes: 0,
  totalBytes: null,
  lastCheckedAt: null,
  error: null
};

export function computeUpdateProgress(
  downloadedBytes: number,
  totalBytes: number | null
): number | null {
  if (
    totalBytes === null ||
    !Number.isFinite(totalBytes) ||
    totalBytes <= 0 ||
    !Number.isFinite(downloadedBytes)
  ) {
    return null;
  }
  const safeDownloaded = Math.max(0, downloadedBytes);
  return Math.min(100, Math.round((safeDownloaded / totalBytes) * 100));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatUpdateDate(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') {
    return '';
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatUpdateError(err: unknown): string {
  const raw = (err instanceof Error ? err.message : String(err ?? '')).trim();
  const lower = raw.toLowerCase();
  if (!raw) {
    return '检查或下载更新失败，请稍后重试';
  }
  if (lower.includes('signature') || lower.includes('minisign') || lower.includes('pubkey')) {
    return '安装包签名校验未通过，已中止升级（请确认通过官方 GitHub Releases 发布）';
  }
  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('network') ||
    lower.includes('dns') ||
    lower.includes('error sending request') ||
    lower.includes('connect')
  ) {
    return '无法连接 GitHub Releases，请检查网络或代理设置后重试';
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return '未找到远程更新清单（latest.json），请确认已发布包含签名的 NSIS 版本';
  }
  return raw;
}
