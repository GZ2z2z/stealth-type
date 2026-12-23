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
  fetchImpl?: typeof fetch;
  onEpochReset?: (newEpoch: number) => void;
}

export function getDataDir(): string {
  const override = process.env.STEALTH_TYPE_HOME?.trim();
  if (override) {
    return override;
  }
  return path.join(os.homedir(), '.stealth-type');
}

function readEpochFromDisk(dataDir: string): number {
  const epochFile = path.join(dataDir, 'reset-epoch');
  try {
    if (!fs.existsSync(epochFile)) {
      return 0;
    }
    const raw = fs.readFileSync(epochFile, 'utf8').trim();
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function readDaemonInfo(dataDir: string): { port: number; token: string } | null {
  const daemonFile = path.join(dataDir, 'daemon.json');
  try {
    if (!fs.existsSync(daemonFile)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(daemonFile, 'utf8')) as {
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
      return { port: parsed.port, token: parsed.token };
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
  private readonly fetchImpl: typeof fetch;
  private readonly onEpochReset?: (newEpoch: number) => void;

  private buffer: TelemetryEvent[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushChain: Promise<void> = Promise.resolve();
  private currentEpoch: number;

  constructor(options: TelemetryOptions = {}) {
    this.dataDir = options.dataDir ?? getDataDir();
    this.eventsPath = path.join(this.dataDir, 'events.jsonl');
    this.batchSize = options.batchSize ?? 10;
    this.flushIntervalMs = options.flushIntervalMs ?? 150;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onEpochReset = options.onEpochReset;
    this.currentEpoch = readEpochFromDisk(this.dataDir);
  }

  public getCurrentEpoch(): number {
    return this.currentEpoch;
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  public enqueue(event: TelemetryEvent): void {
    this.buffer.push(event);
    if (this.buffer.length >= this.batchSize) {
      void this.flush();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, this.flushIntervalMs);
    }
  }

  public flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flushChain = this.flushChain.then(() => this.doFlush()).catch(() => {});
    return this.flushChain;
  }

  private async doFlush(): Promise<void> {
    const diskEpoch = readEpochFromDisk(this.dataDir);
    if (diskEpoch > this.currentEpoch) {
      this.currentEpoch = diskEpoch;
      this.buffer = [];
      if (this.onEpochReset) {
        this.onEpochReset(diskEpoch);
      }
      return;
    }

    if (this.buffer.length === 0) {
      return;
    }

    const batch = this.buffer.filter((e) => e.epoch >= this.currentEpoch);
    this.buffer = [];
    if (batch.length === 0) {
      return;
    }

    try {
      await fs.promises.mkdir(this.dataDir, { recursive: true });
      const chunk = batch.map((e) => JSON.stringify(e)).join('\n') + '\n';
      await fs.promises.appendFile(this.eventsPath, chunk, 'utf8');
    } catch {
      // Keep editor typing responsive if filesystem is temporarily unavailable
    }

    const daemon = readDaemonInfo(this.dataDir);
    if (!daemon) {
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 500);
      try {
        await this.fetchImpl(`http://127.0.0.1:${daemon.port}/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${daemon.token}`
          },
          body: JSON.stringify(batch),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Daemon offline or timed out; durable events.jsonl already persisted
    }
  }

  public async dispose(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.flush();
  }
}
