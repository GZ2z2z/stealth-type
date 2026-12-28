import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { KeystrokeEventData, LineCompleteEventData, SessionSummaryData } from './session';

export interface BaseEvent {
  id: string;
  ts: number;
  sessionId: string;
  epoch: number;
}

export interface SessionStartEvent extends BaseEvent {
  type: 'session_start';
  bankId: string;
  bankName: string;
  languageId: string;
}

export interface KeystrokeEvent extends BaseEvent, KeystrokeEventData {
  type: 'keystroke';
}

export interface LineCompleteEvent extends BaseEvent, LineCompleteEventData {
  type: 'line_complete';
}

export interface SessionEndEvent extends BaseEvent, SessionSummaryData {
  type: 'session_end';
}

export type TelemetryEvent =
  | SessionStartEvent
  | KeystrokeEvent
  | LineCompleteEvent
  | SessionEndEvent;

export interface TelemetryOptions {
  dataDir?: string;
  batchSize?: number;
  flushIntervalMs?: number;
  httpTimeoutMs?: number;
  backoffBaseMs?: number;
  maxBackoffMs?: number;
  maxBufferSize?: number;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  onEpochReset?: (newEpoch: number) => void;
}

interface DaemonInfo {
  port: number;
  token: string;
  signature: string;
}

const DEFAULT_HTTP_TIMEOUT_MS = 500;
const DISPOSE_HTTP_TIMEOUT_MS = 200;
const DEFAULT_BACKOFF_BASE_MS = 2000;
const DEFAULT_MAX_BACKOFF_MS = 60000;
const DEFAULT_MAX_BUFFER_SIZE = 2000;

export function getDataDir(): string {
  const override = process.env.STEALTH_TYPE_HOME?.trim();
  if (override) {
    return override;
  }
  return path.join(os.homedir(), '.stealth-type');
}

function readEpochFromDiskSync(dataDir: string): number {
  const epochFile = path.join(dataDir, 'reset-epoch');
  try {
    const raw = fs.readFileSync(epochFile, 'utf8').trim();
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

async function readEpochFromDiskAsync(dataDir: string): Promise<number> {
  const epochFile = path.join(dataDir, 'reset-epoch');
  try {
    const raw = (await fs.promises.readFile(epochFile, 'utf8')).trim();
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

async function readDaemonInfoAsync(dataDir: string): Promise<DaemonInfo | null> {
  const daemonFile = path.join(dataDir, 'daemon.json');
  try {
    const [stat, raw] = await Promise.all([
      fs.promises.stat(daemonFile),
      fs.promises.readFile(daemonFile, 'utf8')
    ]);
    const parsed = JSON.parse(raw) as {
      port?: number;
      token?: string;
    };
    if (
      typeof parsed.port === 'number' &&
      Number.isInteger(parsed.port) &&
      parsed.port > 0 &&
      parsed.port < 65536 &&
      typeof parsed.token === 'string' &&
      parsed.token.length > 0
    ) {
      return {
        port: parsed.port,
        token: parsed.token,
        signature: `${stat.mtimeMs}:${parsed.port}:${parsed.token}`
      };
    }
    return null;
  } catch {
    return null;
  }
}

export class TelemetryClient {
  private readonly dataDir: string;
  private readonly eventsPath: string;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly httpTimeoutMs: number;
  private readonly backoffBaseMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxBufferSize: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => number;
  private readonly onEpochReset?: (newEpoch: number) => void;

  private buffer: TelemetryEvent[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushingPromise: Promise<void> | null = null;
  private flushRequested = false;
  private dirEnsured = false;
  private currentEpoch: number;
  private disposed = false;

  private lastDaemonSig = '';
  private httpFailures = 0;
  private httpBackoffUntil = 0;

  constructor(options: TelemetryOptions = {}) {
    this.dataDir = options.dataDir ?? getDataDir();
    this.eventsPath = path.join(this.dataDir, 'events.jsonl');
    this.batchSize = options.batchSize ?? 10;
    this.flushIntervalMs = options.flushIntervalMs ?? 150;
    this.httpTimeoutMs = options.httpTimeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
    this.backoffBaseMs = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.maxBufferSize = options.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.onEpochReset = options.onEpochReset;
    this.currentEpoch = readEpochFromDiskSync(this.dataDir);
  }

  public getCurrentEpoch(): number {
    return this.currentEpoch;
  }

  public syncEpoch(): number {
    const diskEpoch = readEpochFromDiskSync(this.dataDir);
    if (diskEpoch > this.currentEpoch) {
      this.currentEpoch = diskEpoch;
      this.buffer = [];
    }
    return this.currentEpoch;
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  public enqueue(event: TelemetryEvent): void {
    if (this.disposed) {
      return;
    }
    this.buffer.push(event);
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.splice(0, this.buffer.length - this.maxBufferSize);
    }
    if (this.buffer.length >= this.batchSize) {
      void this.flush();
      return;
    }
    this.scheduleFlushTimer(this.flushIntervalMs);
  }

  private scheduleFlushTimer(delayMs: number): void {
    if (this.timer || this.disposed) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delayMs);
    this.timer.unref?.();
  }

  public flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flushRequested = true;
    if (!this.flushingPromise) {
      this.flushingPromise = this.runFlushLoop().finally(() => {
        this.flushingPromise = null;
      });
    }
    return this.flushingPromise;
  }

  private async runFlushLoop(): Promise<void> {
    while (this.flushRequested) {
      this.flushRequested = false;
      const shouldRetryLater = await this.doFlush();
      if (shouldRetryLater) {
        if (!this.disposed) {
          this.scheduleFlushTimer(Math.max(this.flushIntervalMs, 500));
        }
        break;
      }
      if (this.buffer.length > 0) {
        this.flushRequested = true;
      }
    }
  }

  private async doFlush(): Promise<boolean> {
    const diskEpoch = await readEpochFromDiskAsync(this.dataDir);
    if (diskEpoch > this.currentEpoch) {
      this.currentEpoch = diskEpoch;
      this.buffer = [];
      if (this.onEpochReset) {
        this.onEpochReset(diskEpoch);
      }
      return false;
    }

    if (this.buffer.length === 0) {
      return false;
    }

    const MAX_FLUSH_BATCH_EVENTS = 500;
    const slice = this.buffer.slice(0, MAX_FLUSH_BATCH_EVENTS);
    const remainder = this.buffer.length > MAX_FLUSH_BATCH_EVENTS
      ? this.buffer.slice(MAX_FLUSH_BATCH_EVENTS)
      : [];
    const batch = slice.filter((e) => e.epoch >= this.currentEpoch);
    this.buffer = remainder;
    if (batch.length === 0) {
      return false;
    }

    let jsonLines: string[];
    try {
      if (!this.dirEnsured) {
        await fs.promises.mkdir(this.dataDir, { recursive: true });
        this.dirEnsured = true;
      }
      jsonLines = batch.map((e) => JSON.stringify(e));
      const chunk = jsonLines.join('\n') + '\n';
      await fs.promises.appendFile(this.eventsPath, chunk, 'utf8');
    } catch {
      this.dirEnsured = false;
      // Preserve unsaved batch in bounded retry buffer if disk is transiently locked
      if (!this.disposed) {
        const merged = [...batch, ...this.buffer];
        this.buffer = merged.length > this.maxBufferSize
          ? merged.slice(merged.length - this.maxBufferSize)
          : merged;
      }
      return true;
    }

    const daemon = await readDaemonInfoAsync(this.dataDir);
    if (!daemon) {
      this.lastDaemonSig = '';
      this.httpFailures = 0;
      this.httpBackoffUntil = 0;
      return false;
    }

    if (daemon.signature !== this.lastDaemonSig) {
      this.lastDaemonSig = daemon.signature;
      this.httpFailures = 0;
      this.httpBackoffUntil = 0;
    }

    const now = this.nowFn();
    if (now < this.httpBackoffUntil) {
      return false;
    }

    const timeoutMs = this.disposed
      ? Math.min(this.httpTimeoutMs, DISPOSE_HTTP_TIMEOUT_MS)
      : this.httpTimeoutMs;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      timeout.unref?.();
      try {
        const res = await this.fetchImpl(`http://127.0.0.1:${daemon.port}/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${daemon.token}`
          },
          body: `[${jsonLines.join(',')}]`,
          signal: controller.signal
        });
        const ok = res.ok;
        await res.body?.cancel().catch(() => {});
        if (!ok) {
          this.recordHttpFailure(now);
        } else {
          this.httpFailures = 0;
          this.httpBackoffUntil = 0;
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      this.recordHttpFailure(now);
    }

    return false;
  }

  private recordHttpFailure(now: number): void {
    this.httpFailures = Math.min(this.httpFailures + 1, 6);
    const delay = Math.min(
      this.maxBackoffMs,
      this.backoffBaseMs * Math.pow(2, this.httpFailures - 1)
    );
    this.httpBackoffUntil = now + delay;
  }

  public async dispose(): Promise<void> {
    if (this.disposed) {
      if (this.flushingPromise) {
        await this.flushingPromise;
      }
      return;
    }
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.flush();
  }
}
