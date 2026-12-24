import type {
  KeystrokeEventPayload,
  LineCompleteEventPayload,
  PromptToken,
  SessionEndEventPayload,
  SessionStartEventPayload,
  TypingEventPayload,
  WordbankItem
} from '../types';
import { getFingerInfo, isPossibleShiftMiss } from './fingerMap';

export type {
  KeystrokeEventPayload,
  LineCompleteEventPayload,
  PromptToken,
  SessionEndEventPayload,
  SessionStartEventPayload,
  TypingEventPayload,
  WordbankItem
};

export const IDLE_PAUSE_THRESHOLD_MS = 5000;

export type CharState = 'pending' | 'correct' | 'corrected' | 'error';

export interface SessionSummary {
  durationMs: number;
  totalChars: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  avgErrorLagChars: number;
  maxStreak: number;
}

export interface SessionSnapshot {
  sessionId: string;
  bankId: string;
  bankName: string;
  lineId: string;
  cursorIndex: number;
  charStates: CharState[];
  typedChars: string[];
  activeTokenIndex: number;
  activeKeyIndexInToken: number;
  expectedChar: string | null;
  hasUnfixedErrors: boolean;
  needsBackspace: boolean;
  liveCpm: number;
  liveWpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  comboStreak: number;
  maxStreak: number;
  lineErrorCount: number;
  sessionErrorCount: number;
  sessionCorrectedCount: number;
  sessionChars: number;
  sessionDurationMs: number;
  avgErrorLagChars: number;
  lastKeyTs: number | null;
}

export interface KeystrokeOutcome {
  accepted: boolean;
  ignored: boolean;
  lineCompleted: boolean;
  event?: KeystrokeEventPayload;
  completedLine?: LineCompleteEventPayload;
  snapshot: SessionSnapshot;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function calcCpm(chars: number, durationMs: number): number {
  if (chars <= 0 || durationMs < 200) {
    return 0;
  }
  return Math.round(((chars * 60000) / durationMs) * 10) / 10;
}

export function locateTokenPosition(
  item: WordbankItem | null,
  cursorIndex: number
): { tokenIndex: number; keyIndexInToken: number } {
  if (!item || item.tokens.length === 0) {
    return { tokenIndex: 0, keyIndexInToken: 0 };
  }
  let offset = 0;
  for (let i = 0; i < item.tokens.length; i++) {
    const len = item.tokens[i].keys.length;
    if (cursorIndex < offset + len) {
      return { tokenIndex: i, keyIndexInToken: Math.max(0, cursorIndex - offset) };
    }
    offset += len;
  }
  const lastIdx = item.tokens.length - 1;
  return { tokenIndex: lastIdx, keyIndexInToken: item.tokens[lastIdx].keys.length };
}

export class SessionEngine {
  public readonly sessionId: string;
  public readonly bankId: string;
  public readonly bankName: string;
  public readonly epoch: number;
  private readonly nowFn: () => number;

  private item: WordbankItem | null = null;
  private lineId = '';
  private cursorIndex = 0;
  private typedChars: string[] = [];
  private states: CharState[] = [];
  private missedIndices = new Set<number>();

  private lineKeystrokes = 0;
  private lineErrors = 0;
  private lineActiveMs = 0;
  private lastKeyTs: number | null = null;
  private inBackspaceStreak = false;
  private lineErrorLags: number[] = [];

  private sessionDurationMs = 0;
  private sessionChars = 0;
  private sessionKeystrokes = 0;
  private sessionErrors = 0;
  private sessionCorrected = 0;
  private sessionUnfixedErrors = 0;
  private sessionErrorLags: number[] = [];
  private comboStreak = 0;
  private maxStreak = 0;

  constructor(
    bankId: string,
    bankName: string,
    options: { sessionId?: string; epoch?: number; nowFn?: () => number } = {}
  ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.sessionId = options.sessionId ?? makeUuid();
    this.epoch = options.epoch ?? 0;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  public createStartEvent(languageId = 'stealthtype-studio'): SessionStartEventPayload {
    return {
      id: makeUuid(),
      ts: this.nowFn(),
      sessionId: this.sessionId,
      epoch: this.epoch,
      type: 'session_start',
      bankId: this.bankId,
      bankName: this.bankName,
      languageId
    };
  }

  /**
   * Clears inter-key timestamp so explicit pauses (Esc, window blur, tab switch)
   * never inflate active typing duration or single-keystroke latency.
   */
  public pause(): void {
    this.lastKeyTs = null;
  }

  public startLine(item: WordbankItem, lineId?: string): SessionSnapshot {
    this.item = item;
    this.lineId = lineId ?? makeUuid();
    this.cursorIndex = 0;
    this.typedChars = [];
    this.states = Array.from({ length: item.targetText.length }, () => 'pending');
    this.missedIndices.clear();
    this.lineKeystrokes = 0;
    this.lineErrors = 0;
    this.lineActiveMs = 0;
    this.lastKeyTs = null;
    this.inBackspaceStreak = false;
    this.lineErrorLags = [];
    return this.getSnapshot();
  }

  public getCurrentItem(): WordbankItem | null {
    return this.item;
  }

  private findTokenText(keyIdx: number): string | undefined {
    if (!this.item) return undefined;
    let offset = 0;
    for (const tok of this.item.tokens) {
      const end = offset + tok.keys.length;
      if (keyIdx >= offset && keyIdx < end) {
        return tok.kind === 'space' ? undefined : tok.display;
      }
      offset = end;
    }
    return undefined;
  }

  public handleBackspace(): SessionSnapshot | null {
    if (!this.item || this.cursorIndex <= 0) {
      return null;
    }
    const now = this.nowFn();
    if (this.lastKeyTs !== null) {
      const delta = Math.max(0, now - this.lastKeyTs);
      if (delta <= IDLE_PAUSE_THRESHOLD_MS) {
        this.lineActiveMs += delta;
      }
    }
    this.lastKeyTs = now;

    if (!this.inBackspaceStreak) {
      const earliestErr = this.states.slice(0, this.cursorIndex).indexOf('error');
      if (earliestErr !== -1) {
        const lag = this.cursorIndex - earliestErr;
        this.lineErrorLags.push(lag);
        this.sessionErrorLags.push(lag);
      }
      this.inBackspaceStreak = true;
    }
    this.cursorIndex--;
    this.typedChars.pop();
    this.states[this.cursorIndex] = 'pending';
    return this.getSnapshot();
  }

  public handleInput(ch: string): KeystrokeOutcome {
    if (!this.item || this.cursorIndex >= this.item.targetText.length) {
      return { accepted: false, ignored: true, lineCompleted: false, snapshot: this.getSnapshot() };
    }
    if (ch.length !== 1) {
      return { accepted: false, ignored: true, lineCompleted: false, snapshot: this.getSnapshot() };
    }
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) {
      return { accepted: false, ignored: true, lineCompleted: false, snapshot: this.getSnapshot() };
    }

    const now = this.nowFn();
    let latencyMs = 0;
    if (this.lastKeyTs !== null) {
      const delta = Math.max(0, now - this.lastKeyTs);
      if (delta <= IDLE_PAUSE_THRESHOLD_MS) {
        latencyMs = delta;
        this.lineActiveMs += delta;
      }
    }
    this.lastKeyTs = now;
    this.inBackspaceStreak = false;

    const expected = this.item.targetText[this.cursorIndex];
    const prevExpected = this.cursorIndex > 0 ? this.item.targetText[this.cursorIndex - 1] : null;
    const fingerInfo = getFingerInfo(expected);
    const bigram = prevExpected !== null ? `${prevExpected}${expected}` : undefined;
    const sameFinger =
      prevExpected !== null &&
      prevExpected !== ' ' &&
      expected !== ' ' &&
      getFingerInfo(prevExpected).finger === fingerInfo.finger;
    const idx = this.cursorIndex;
    const tokenText = this.findTokenText(idx);
    this.lineKeystrokes++;

    // Record actual typed char and advance; user presses Backspace to fix errors.
    this.typedChars.push(ch);
    this.cursorIndex++;

    if (ch === expected) {
      const wasCorrected = this.missedIndices.has(idx);
      this.states[idx] = wasCorrected ? 'corrected' : 'correct';
      if (!wasCorrected) {
        this.comboStreak++;
        if (this.comboStreak > this.maxStreak) {
          this.maxStreak = this.comboStreak;
        }
      }

      const event: KeystrokeEventPayload = {
        id: makeUuid(),
        ts: now,
        sessionId: this.sessionId,
        epoch: this.epoch,
        type: 'keystroke',
        bankId: this.bankId,
        lineId: this.lineId,
        idx,
        expected,
        actual: ch,
        correct: true,
        wasCorrected,
        finger: fingerInfo.finger,
        shiftFinger: fingerInfo.shiftFinger,
        possibleShiftMiss: false,
        latencyMs,
        tokenText,
        bigram,
        sameFinger
      };

      const allMatch =
        this.cursorIndex >= this.item.targetText.length &&
        !this.states.some((s) => s === 'error');

      if (allMatch) {
        const charCount = this.item.targetText.length;
        const correctedCount = this.missedIndices.size;
        const firstTryCorrect = Math.max(0, charCount - correctedCount);
        const cpm = calcCpm(charCount, this.lineActiveMs);
        const wpm = Math.round((cpm / 5) * 10) / 10;
        const accuracy = charCount > 0 ? firstTryCorrect / charCount : 1;
        const keystrokeAccuracy = this.lineKeystrokes > 0 ? charCount / this.lineKeystrokes : 1;
        const avgErrorLagChars =
          this.lineErrorLags.length > 0
            ? Math.round(
                (this.lineErrorLags.reduce((a, b) => a + b, 0) / this.lineErrorLags.length) * 100
              ) / 100
            : 0;

        const completedLine: LineCompleteEventPayload = {
          id: makeUuid(),
          ts: now,
          sessionId: this.sessionId,
          epoch: this.epoch,
          type: 'line_complete',
          bankId: this.bankId,
          lineId: this.lineId,
          promptText: this.item.promptText,
          targetText: this.item.targetText,
          charCount,
          hanziCount: this.item.hanziCount,
          totalKeystrokes: this.lineKeystrokes,
          errorCount: this.lineErrors,
          correctedCount,
          durationMs: this.lineActiveMs,
          cpm,
          wpm,
          accuracy,
          keystrokeAccuracy,
          avgErrorLagChars
        };

        this.sessionDurationMs += this.lineActiveMs;
        this.sessionChars += charCount;
        this.sessionKeystrokes += this.lineKeystrokes;
        this.sessionErrors += this.lineErrors;
        this.sessionCorrected += correctedCount;

        // Clear line accumulators so subsequent getSnapshot() or finishSession() doesn't double-count.
        this.lineKeystrokes = 0;
        this.lineErrors = 0;
        this.lineActiveMs = 0;
        this.missedIndices.clear();

        return {
          accepted: true,
          ignored: false,
          lineCompleted: true,
          event,
          completedLine,
          snapshot: this.getSnapshot()
        };
      }

      return {
        accepted: true,
        ignored: false,
        lineCompleted: false,
        event,
        snapshot: this.getSnapshot()
      };
    }

    // Wrong key: show error and reset streak.
    this.missedIndices.add(idx);
    this.states[idx] = 'error';
    this.lineErrors++;
    this.comboStreak = 0;

    const event: KeystrokeEventPayload = {
      id: makeUuid(),
      ts: now,
      sessionId: this.sessionId,
      epoch: this.epoch,
      type: 'keystroke',
      bankId: this.bankId,
      lineId: this.lineId,
      idx,
      expected,
      actual: ch,
      correct: false,
      wasCorrected: false,
      finger: fingerInfo.finger,
      shiftFinger: fingerInfo.shiftFinger,
      possibleShiftMiss: isPossibleShiftMiss(expected, ch),
      latencyMs,
      tokenText,
      bigram,
      sameFinger
    };

    return {
      accepted: false,
      ignored: false,
      lineCompleted: false,
      event,
      snapshot: this.getSnapshot()
    };
  }

  public getSnapshot(): SessionSnapshot {
    let currentCorrect = 0;
    let currentCorrected = 0;
    if (this.item && (this.lineKeystrokes > 0 || this.cursorIndex > 0)) {
      for (let i = 0; i < this.cursorIndex; i++) {
        if (this.typedChars[i] === this.item.targetText[i]) {
          currentCorrect++;
          if (this.missedIndices.has(i)) {
            currentCorrected++;
          }
        }
      }
    }
    const lineAlreadyFlushed = this.lineKeystrokes === 0 && this.lineActiveMs === 0;
    const totalChars = lineAlreadyFlushed ? this.sessionChars : this.sessionChars + currentCorrect;
    const totalCorrected = lineAlreadyFlushed
      ? this.sessionCorrected
      : this.sessionCorrected + currentCorrected;
    const totalKeystrokes = lineAlreadyFlushed
      ? this.sessionKeystrokes
      : this.sessionKeystrokes + this.lineKeystrokes;
    const totalMs = lineAlreadyFlushed
      ? this.sessionDurationMs
      : this.sessionDurationMs + this.lineActiveMs;
    const totalErrors = lineAlreadyFlushed ? this.sessionErrors : this.sessionErrors + this.lineErrors;

    let unfixedMissed = 0;
    if (this.item && !lineAlreadyFlushed) {
      for (const missedIdx of this.missedIndices) {
        if (this.states[missedIdx] !== 'corrected') {
          unfixedMissed++;
        }
      }
    }
    const totalUnfixed = this.sessionUnfixedErrors + unfixedMissed;
    const attemptedDistinct = totalChars + totalUnfixed;
    const liveCpm = calcCpm(totalChars, totalMs);
    const liveWpm = Math.round((liveCpm / 5) * 10) / 10;
    const firstTry = Math.max(0, totalChars - totalCorrected);
    const accuracy =
      attemptedDistinct > 0 ? firstTry / attemptedDistinct : totalErrors > 0 ? 0 : 1;
    const keystrokeAccuracy = totalKeystrokes > 0 ? totalChars / totalKeystrokes : 1;
    const avgErrorLagChars =
      this.sessionErrorLags.length > 0
        ? Math.round(
            (this.sessionErrorLags.reduce((a, b) => a + b, 0) / this.sessionErrorLags.length) * 100
          ) / 100
        : 0;

    const { tokenIndex, keyIndexInToken } = locateTokenPosition(this.item, this.cursorIndex);
    const expectedChar =
      this.item && this.cursorIndex < this.item.targetText.length
        ? this.item.targetText[this.cursorIndex]
        : null;
    const hasUnfixedErrors = this.states.some((s) => s === 'error');
    const needsBackspace = Boolean(
      this.item && this.cursorIndex >= this.item.targetText.length && hasUnfixedErrors
    );

    return {
      sessionId: this.sessionId,
      bankId: this.bankId,
      bankName: this.bankName,
      lineId: this.lineId,
      cursorIndex: this.cursorIndex,
      charStates: [...this.states],
      typedChars: [...this.typedChars],
      activeTokenIndex: tokenIndex,
      activeKeyIndexInToken: keyIndexInToken,
      expectedChar,
      hasUnfixedErrors,
      needsBackspace,
      liveCpm,
      liveWpm,
      accuracy,
      keystrokeAccuracy,
      comboStreak: this.comboStreak,
      maxStreak: this.maxStreak,
      lineErrorCount: this.lineErrors,
      sessionErrorCount: totalErrors,
      sessionCorrectedCount: totalCorrected,
      sessionChars: totalChars,
      sessionDurationMs: totalMs,
      avgErrorLagChars,
      lastKeyTs: this.lastKeyTs
    };
  }

  public finishSession(): { summary: SessionSummary; endEvent: SessionEndEventPayload } {
    // Flush any uncompleted line (including a full-length line parked on an unfixed error).
    // Completed lines already reset lineKeystrokes/lineActiveMs/lineErrors to 0.
    if (this.item && (this.lineKeystrokes > 0 || this.lineActiveMs > 0)) {
      let partialCorrect = 0;
      let partialCorrected = 0;
      for (let i = 0; i < this.cursorIndex; i++) {
        if (this.typedChars[i] === this.item.targetText[i]) {
          partialCorrect++;
          if (this.missedIndices.has(i)) {
            partialCorrected++;
          }
        }
      }
      let unfixedMissed = 0;
      for (const missedIdx of this.missedIndices) {
        if (this.states[missedIdx] !== 'corrected') {
          unfixedMissed++;
        }
      }
      this.sessionDurationMs += this.lineActiveMs;
      this.sessionChars += partialCorrect;
      this.sessionKeystrokes += this.lineKeystrokes;
      this.sessionErrors += this.lineErrors;
      this.sessionCorrected += partialCorrected;
      this.sessionUnfixedErrors += unfixedMissed;
      this.lineKeystrokes = 0;
      this.lineActiveMs = 0;
      this.lineErrors = 0;
      this.missedIndices.clear();
    }

    const avgCpm = calcCpm(this.sessionChars, this.sessionDurationMs);
    const avgWpm = Math.round((avgCpm / 5) * 10) / 10;
    const attemptedDistinct = this.sessionChars + this.sessionUnfixedErrors;
    const firstTry = Math.max(0, this.sessionChars - this.sessionCorrected);
    const accuracy =
      attemptedDistinct > 0
        ? firstTry / attemptedDistinct
        : this.sessionErrors > 0
          ? 0
          : 1;
    const keystrokeAccuracy =
      this.sessionKeystrokes > 0 ? this.sessionChars / this.sessionKeystrokes : 1;
    const avgErrorLagChars =
      this.sessionErrorLags.length > 0
        ? Math.round(
            (this.sessionErrorLags.reduce((a, b) => a + b, 0) / this.sessionErrorLags.length) * 100
          ) / 100
        : 0;

    const endEvent: SessionEndEventPayload = {
      id: makeUuid(),
      ts: this.nowFn(),
      sessionId: this.sessionId,
      epoch: this.epoch,
      type: 'session_end',
      durationMs: this.sessionDurationMs,
      totalChars: this.sessionChars,
      totalKeystrokes: this.sessionKeystrokes,
      errorCount: this.sessionErrors,
      correctedCount: this.sessionCorrected,
      avgCpm,
      avgWpm,
      accuracy,
      keystrokeAccuracy
    };

    return {
      summary: {
        durationMs: this.sessionDurationMs,
        totalChars: this.sessionChars,
        totalKeystrokes: this.sessionKeystrokes,
        errorCount: this.sessionErrors,
        correctedCount: this.sessionCorrected,
        avgCpm,
        avgWpm,
        accuracy,
        keystrokeAccuracy,
        avgErrorLagChars,
        maxStreak: this.maxStreak
      },
      endEvent
    };
  }
}
