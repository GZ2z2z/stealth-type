import { FingerCode, getFingerInfo, isPossibleShiftMiss } from './fingerMap';
import { buildLineView, CharState, LineView } from './layout';
import { WordbankItem } from './wordbanks';

export const IDLE_PAUSE_THRESHOLD_MS = 5000;
const MAX_BURST_CHARS = 12;

export interface KeystrokeEventData {
  bankId: string;
  lineId: string;
  idx: number;
  expected: string;
  actual: string;
  correct: boolean;
  wasCorrected: boolean;
  finger: FingerCode;
  shiftFinger: FingerCode | null;
  possibleShiftMiss: boolean;
  latencyMs: number;
  tokenText?: string;
  bigram?: string;
  sameFinger: boolean;
}

export interface LineCompleteEventData {
  bankId: string;
  lineId: string;
  promptText: string;
  targetText: string;
  charCount: number;
  hanziCount: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  durationMs: number;
  cpm: number;
  wpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  avgErrorLagChars: number;
}

export interface SessionSummaryData {
  durationMs: number;
  totalChars: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
}

export interface KeystrokeOutcome {
  accepted: boolean;
  ignored: boolean;
  lineCompleted: boolean;
  event?: KeystrokeEventData;
  completedLine?: LineCompleteEventData;
}

function calcCpm(chars: number, durationMs: number): number {
  if (chars <= 0 || durationMs < 200) {
    return 0;
  }
  return Math.round(((chars * 60000) / durationMs) * 10) / 10;
}

export class TypingSession {
  public readonly bankId: string;
  public readonly bankName: string;
  private readonly nowFn: () => number;

  private item: WordbankItem | null = null;
  private lineId = '';
  private tokenTextByIdx: Array<string | undefined> = [];
  private cursorIndex = 0;
  private typedChars: string[] = [];
  private states: CharState[] = [];
  private missedIndices = new Set<number>();

  private lineKeystrokes = 0;
  private lineErrors = 0;
  private lineActiveMs = 0;
  private lineFinalized = false;
  private lastKeyTs: number | null = null;
  private inBackspaceStreak = false;
  private lineErrorLags: number[] = [];

  private sessionDurationMs = 0;
  private sessionChars = 0;
  private sessionKeystrokes = 0;
  private sessionErrors = 0;
  private sessionCorrected = 0;
  private sessionUnfixedMissed = 0;

  constructor(bankId: string, bankName: string, nowFn: () => number = () => Date.now()) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.nowFn = nowFn;
  }

  public startLine(item: WordbankItem, lineId: string): void {
    this.item = item;
    this.lineId = lineId;
    this.tokenTextByIdx = [];
    for (const tok of item.tokens) {
      const label = tok.kind === 'space' ? undefined : tok.display;
      for (let i = 0; i < tok.keys.length; i++) {
        this.tokenTextByIdx.push(label);
      }
    }
    this.cursorIndex = 0;
    this.typedChars = [];
    this.states = Array.from({ length: item.targetText.length }, () => 'pending');
    this.missedIndices.clear();
    this.lineKeystrokes = 0;
    this.lineErrors = 0;
    this.lineActiveMs = 0;
    this.lineFinalized = false;
    this.lastKeyTs = null;
    this.inBackspaceStreak = false;
    this.lineErrorLags = [];
  }

  public pause(): void {
    this.lastKeyTs = null;
  }

  public getCurrentItem(): WordbankItem | null {
    return this.item;
  }

  public getView(showDirectionHint = true): LineView | null {
    if (!this.item) {
      return null;
    }
    return buildLineView(this.item, this.cursorIndex, this.typedChars, this.states, showDirectionHint);
  }

  public getLiveCpm(): number {
    let currentCorrect = 0;
    if (this.item && !this.lineFinalized) {
      for (let i = 0; i < this.cursorIndex; i++) {
        if (this.typedChars[i] === this.item.targetText[i]) {
          currentCorrect++;
        }
      }
    }
    const totalChars = this.lineFinalized ? this.sessionChars : this.sessionChars + currentCorrect;
    const totalMs = this.lineFinalized ? this.sessionDurationMs : this.sessionDurationMs + this.lineActiveMs;
    return calcCpm(totalChars, totalMs);
  }

  public handleBackspace(): boolean {
    if (!this.item || this.lineFinalized || this.cursorIndex <= 0) {
      return false;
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
      let earliestErr = -1;
      for (let i = 0; i < this.cursorIndex; i++) {
        if (this.states[i] === 'error') {
          earliestErr = i;
          break;
        }
      }
      if (earliestErr !== -1) {
        this.lineErrorLags.push(this.cursorIndex - earliestErr);
      }
      this.inBackspaceStreak = true;
    }
    this.cursorIndex--;
    this.typedChars.pop();
    this.states[this.cursorIndex] = 'pending';
    return true;
  }

  public handleTextBurst(text: string): KeystrokeOutcome[] {
    if (text.length === 0) {
      return [];
    }
    if (text.length > MAX_BURST_CHARS || /[\r\n]/.test(text)) {
      return [{ accepted: false, ignored: true, lineCompleted: false }];
    }
    const outcomes: KeystrokeOutcome[] = [];
    for (const ch of text) {
      const outcome = this.handleInput(ch);
      outcomes.push(outcome);
      if (outcome.lineCompleted) {
        break;
      }
    }
    return outcomes;
  }

  public handleInput(ch: string): KeystrokeOutcome {
    if (!this.item || this.lineFinalized || this.cursorIndex >= this.item.targetText.length) {
      return { accepted: false, ignored: true, lineCompleted: false };
    }
    if (ch.length !== 1) {
      return { accepted: false, ignored: true, lineCompleted: false };
    }
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) {
      return { accepted: false, ignored: true, lineCompleted: false };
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
    const tokenText = this.tokenTextByIdx[idx];
    this.lineKeystrokes++;

    // Record actual typed char and advance cursor (user backspaces manually to fix errors)
    this.typedChars.push(ch);
    this.cursorIndex++;

    if (ch === expected) {
      const wasCorrected = this.missedIndices.has(idx);
      this.states[idx] = wasCorrected ? 'corrected' : 'correct';

      const event: KeystrokeEventData = {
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
        const avgErrorLagChars = this.lineErrorLags.length > 0
          ? Math.round((this.lineErrorLags.reduce((a, b) => a + b, 0) / this.lineErrorLags.length) * 100) / 100
          : 0;

        const completedLine: LineCompleteEventData = {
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

        // Clear line accumulators so subsequent getLiveCpm() / finishSession() never double-counts
        this.lineKeystrokes = 0;
        this.lineErrors = 0;
        this.lineActiveMs = 0;
        this.missedIndices.clear();
        this.lineFinalized = true;

        return {
          accepted: true,
          ignored: false,
          lineCompleted: true,
          event,
          completedLine
        };
      }

      return { accepted: true, ignored: false, lineCompleted: false, event };
    }

    // Wrong key: print actual char with red background and advance; user presses Backspace to fix
    this.missedIndices.add(idx);
    this.states[idx] = 'error';
    this.lineErrors++;

    const event: KeystrokeEventData = {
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

    return { accepted: false, ignored: false, lineCompleted: false, event };
  }

  public finishSession(): SessionSummaryData {
    if (this.item && !this.lineFinalized && (this.cursorIndex > 0 || this.lineKeystrokes > 0)) {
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
      this.sessionUnfixedMissed += unfixedMissed;

      this.lineKeystrokes = 0;
      this.lineErrors = 0;
      this.lineActiveMs = 0;
      this.missedIndices.clear();
      this.lineFinalized = true;
    }

    const avgCpm = calcCpm(this.sessionChars, this.sessionDurationMs);
    const avgWpm = Math.round((avgCpm / 5) * 10) / 10;
    const attemptedDistinct = this.sessionChars + this.sessionUnfixedMissed;
    const firstTry = Math.max(0, this.sessionChars - this.sessionCorrected);
    const accuracy = attemptedDistinct > 0
      ? firstTry / attemptedDistinct
      : (this.sessionErrors > 0 ? 0 : 1);
    const keystrokeAccuracy = this.sessionKeystrokes > 0
      ? this.sessionChars / this.sessionKeystrokes
      : 1;

    return {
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
  }
}
