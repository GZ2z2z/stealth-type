import * as fs from 'fs';
import * as path from 'path';
import { FingerCode, getBaseFinger } from './fingerMap';
import { MAX_ITEM_TARGET_LENGTH, MAX_ITEM_TOKENS, PromptToken, Wordbank, WordbankItem } from './wordbanks';

export interface WeakWordStat {
  text: string;
  missCount: number;
  cleanStreak: number;
}

export interface WeaknessProfile {
  hasData: boolean;
  totalKeystrokes: number;
  weakFingers: FingerCode[];
  weakKeys: string[];
  weakBigrams: string[];
  weakWords: WeakWordStat[];
  graduatedCount: number;
  summaryText: string;
}

interface RawEvent {
  epoch?: number;
  type?: string;
  sessionId?: string;
  lineId?: string;
  idx?: number;
  expected?: string;
  correct?: boolean;
  wasCorrected?: boolean;
  finger?: string;
  tokenText?: string;
  bigram?: string;
  sameFinger?: boolean;
  latencyMs?: number;
}

interface OccurrenceEvent {
  idx: number | undefined;
  expected: string;
  isErr: boolean;
  isCorrected: boolean;
}

interface ActiveWordOccurrence {
  sessionId: string;
  lineId: string;
  token: string;
  tokenCharLen: number;
  hasHanzi: boolean;
  startIdx: number | undefined;
  minIdx: number;
  maxIdx: number;
  hasIdx: boolean;
  lastIdx: number | undefined;
  events: OccurrenceEvent[];
}

const HANZI_RE = /[\u4e00-\u9fff]/;

function minimalRepeatCount(chars: string[]): number {
  const total = chars.length;
  for (let period = 1; period <= Math.floor(total / 2); period++) {
    if (total % period !== 0) {
      continue;
    }
    let matches = true;
    for (let i = period; i < total; i++) {
      if (chars[i] !== chars[i % period]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return total / period;
    }
  }
  return 1;
}

interface CacheEntry {
  size: number;
  mtimeMs: number;
  epoch: number;
  profile: WeaknessProfile;
}

const DEFAULT_WEAK_FINGERS: FingerCode[] = ['左1', '左2', '右5'];
const MAX_EVENTS_TO_SCAN = 10000;
const SRS_GRADUATE_STREAK = 3;
const TAIL_CHUNK_BYTES = 256 * 1024;
const MAX_TAIL_BYTES = 8 * 1024 * 1024;

const profileCache = new Map<string, CacheEntry>();

export function clearWeaknessCache(): void {
  profileCache.clear();
}

function readEpoch(dataDir: string): number {
  const epochPath = path.join(dataDir, 'reset-epoch');
  try {
    const raw = fs.readFileSync(epochPath, 'utf8').trim();
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

async function readEpochAsync(dataDir: string): Promise<number> {
  const epochPath = path.join(dataDir, 'reset-epoch');
  try {
    const raw = (await fs.promises.readFile(epochPath, 'utf8')).trim();
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function finalizeTailChunks(chunks: Buffer[], startPos: number, maxLines: number): string[] {
  if (chunks.length === 0) {
    return [];
  }

  chunks.reverse();
  let combined = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);

  // If we started mid-file, discard bytes up through the first newline so we never slice UTF-8 or JSON mid-line
  if (startPos > 0) {
    const firstNl = combined.indexOf(0x0a);
    if (firstNl === -1) {
      return [];
    }
    combined = combined.subarray(firstNl + 1);
  }

  const lines = combined.toString('utf8').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  if (lines.length > maxLines) {
    return lines.slice(lines.length - maxLines);
  }
  return lines;
}

export async function readRecentJsonlLinesAsync(
  filePath: string,
  maxLines: number = MAX_EVENTS_TO_SCAN,
  maxTailBytes: number = MAX_TAIL_BYTES
): Promise<string[]> {
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const stat = await fh.stat();
    if (!stat.isFile() || stat.size === 0) {
      return [];
    }

    const chunks: Buffer[] = [];
    let pos = stat.size;
    let totalRead = 0;
    let newlineCount = 0;
    const minPos = Math.max(0, stat.size - maxTailBytes);

    while (pos > minPos && newlineCount <= maxLines + 1) {
      const toRead = Math.min(TAIL_CHUNK_BYTES, pos - minPos);
      pos -= toRead;
      const buf = Buffer.allocUnsafe(toRead);
      let bytesRead = 0;
      while (bytesRead < toRead) {
        const res = await fh.read(buf, bytesRead, toRead - bytesRead, pos + bytesRead);
        if (res.bytesRead <= 0) {
          break;
        }
        bytesRead += res.bytesRead;
      }
      if (bytesRead === 0) {
        break;
      }
      const slice = bytesRead === toRead ? buf : buf.subarray(0, bytesRead);
      for (let i = 0; i < slice.length; i++) {
        if (slice[i] === 0x0a) {
          newlineCount++;
        }
      }
      chunks.push(slice);
      totalRead += bytesRead;
      if (totalRead >= maxTailBytes) {
        break;
      }
    }

    return finalizeTailChunks(chunks, pos, maxLines);
  } catch {
    return [];
  } finally {
    if (fh !== null) {
      try {
        await fh.close();
      } catch {
        // ignore close error
      }
    }
  }
}

export function readRecentJsonlLines(
  filePath: string,
  maxLines: number = MAX_EVENTS_TO_SCAN,
  maxTailBytes: number = MAX_TAIL_BYTES
): string[] {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size === 0) {
      return [];
    }

    const chunks: Buffer[] = [];
    let pos = stat.size;
    let totalRead = 0;
    let newlineCount = 0;
    const minPos = Math.max(0, stat.size - maxTailBytes);

    while (pos > minPos && newlineCount <= maxLines + 1) {
      const toRead = Math.min(TAIL_CHUNK_BYTES, pos - minPos);
      pos -= toRead;
      const buf = Buffer.allocUnsafe(toRead);
      let bytesRead = 0;
      while (bytesRead < toRead) {
        const n = fs.readSync(fd, buf, bytesRead, toRead - bytesRead, pos + bytesRead);
        if (n <= 0) {
          break;
        }
        bytesRead += n;
      }
      if (bytesRead === 0) {
        break;
      }
      const slice = bytesRead === toRead ? buf : buf.subarray(0, bytesRead);
      for (let i = 0; i < slice.length; i++) {
        if (slice[i] === 0x0a) {
          newlineCount++;
        }
      }
      chunks.push(slice);
      totalRead += bytesRead;
      if (totalRead >= maxTailBytes) {
        break;
      }
    }

    return finalizeTailChunks(chunks, pos, maxLines);
  } catch {
    return [];
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

export function analyzeWeaknessesFromEvents(events: RawEvent[]): WeaknessProfile {
  const fingerMap = new Map<FingerCode, { total: number; errors: number }>();
  const keyMap = new Map<string, { total: number; errors: number }>();
  const bigramMap = new Map<string, { total: number; errors: number; latSum: number; latCount: number; sameFinger: boolean }>();
  const wordSrs = new Map<string, { missCount: number; cleanStreak: number; everMissed: boolean }>();

  let totalKeystrokes = 0;
  let totalErrors = 0;

  let lastLineId = '';
  let lastExpected = '';
  let lastIdx: number | undefined;
  let activeOcc: ActiveWordOccurrence | null = null;

  const commitSubOccurrence = (token: string, hadError: boolean, hadCorrected: boolean): void => {
    const rec = wordSrs.get(token) ?? { missCount: 0, cleanStreak: 0, everMissed: false };
    if (hadError || hadCorrected) {
      rec.everMissed = true;
      rec.missCount += 1;
      rec.cleanStreak = 0;
    } else if (rec.everMissed) {
      rec.cleanStreak++;
    }
    wordSrs.set(token, rec);
  };

  const commitOccurrence = (): void => {
    if (!activeOcc) {
      return;
    }
    const occ = activeOcc;
    activeOcc = null;

    if (occ.hasIdx) {
      const spanLen = occ.maxIdx - occ.minIdx + 1;
      if (spanLen >= 2) {
        const expectedByOffset = Array.from<string | undefined>({ length: spanLen });
        let allFilled = true;
        for (const ev of occ.events) {
          if (ev.idx !== undefined) {
            const offset = ev.idx - occ.minIdx;
            if (offset >= 0 && offset < spanLen && expectedByOffset[offset] === undefined) {
              expectedByOffset[offset] = ev.expected;
            }
          } else {
            allFilled = false;
            break;
          }
        }
        if (allFilled) {
          const seq = expectedByOffset.map((c) => {
            if (c === undefined) {
              allFilled = false;
              return '';
            }
            return c;
          }).join('');
          if (allFilled && seq.length === spanLen && occ.hasHanzi) {
            let minPeriod = 0;
            for (let len = 1; len <= Math.floor(spanLen / 2); len++) {
              if (spanLen % len !== 0) {
                continue;
              }
              const unit = seq.slice(0, len);
              let matches = true;
              for (let pos = len; pos < spanLen; pos += len) {
                if (seq.slice(pos, pos + len) !== unit) {
                  matches = false;
                  break;
                }
              }
              if (matches) {
                minPeriod = len;
                break;
              }
            }
            if (minPeriod > 0) {
              const tokRepeat = minimalRepeatCount(Array.from(occ.token));
              const seqRepeats = spanLen / minPeriod;
              if (seqRepeats % tokRepeat === 0 && seqRepeats > tokRepeat) {
                const unitLen = minPeriod * tokRepeat;
                const bucketCount = spanLen / unitLen;
                const buckets = Array.from({ length: bucketCount }, () => ({
                  hadError: false,
                  hadCorrected: false
                }));
                for (const ev of occ.events) {
                  const bIdx = Math.floor(((ev.idx as number) - occ.minIdx) / unitLen);
                  const bucket = buckets[bIdx];
                  if (!bucket) {
                    continue;
                  }
                  if (ev.isErr) {
                    bucket.hadError = true;
                  }
                  if (ev.isCorrected) {
                    bucket.hadCorrected = true;
                  }
                }
                for (const bucket of buckets) {
                  commitSubOccurrence(occ.token, bucket.hadError, bucket.hadCorrected);
                }
                return;
              }
            }
          }
        }
      }
    }

    let hadError = false;
    let hadCorrected = false;
    for (const ev of occ.events) {
      if (ev.isErr) {
        hadError = true;
      }
      if (ev.isCorrected) {
        hadCorrected = true;
      }
    }
    commitSubOccurrence(occ.token, hadError, hadCorrected);
  };

  for (const ev of events) {
    if (ev.type !== 'keystroke') {
      if (ev.type === 'line_complete' || ev.type === 'session_end' || ev.type === 'session_start') {
        commitOccurrence();
      }
      continue;
    }
    if (typeof ev.expected !== 'string' || ev.expected.length !== 1) {
      continue;
    }
    totalKeystrokes++;
    const isErr = ev.correct === false;
    const isCorrected = ev.wasCorrected === true;
    if (isErr) {
      totalErrors++;
    }

    const finger = (ev.finger as FingerCode) || getBaseFinger(ev.expected);
    const fsRec = fingerMap.get(finger) ?? { total: 0, errors: 0 };
    fsRec.total++;
    if (isErr) {
      fsRec.errors++;
    }
    fingerMap.set(finger, fsRec);

    const ksRec = keyMap.get(ev.expected) ?? { total: 0, errors: 0 };
    ksRec.total++;
    if (isErr) {
      ksRec.errors++;
    }
    keyMap.set(ev.expected, ksRec);

    const evIdx = typeof ev.idx === 'number' && Number.isFinite(ev.idx) ? ev.idx : undefined;

    // Bigram stats (use explicit bigram field, else infer from consecutive indices on same lineId)
    let pair = typeof ev.bigram === 'string' && ev.bigram.length === 2 ? ev.bigram : '';
    const adjacentIdx = evIdx === undefined || lastIdx === undefined || evIdx === lastIdx + 1;
    if (!pair && ev.lineId && ev.lineId === lastLineId && lastExpected.length === 1 && adjacentIdx) {
      pair = `${lastExpected}${ev.expected}`;
    }
    if (pair.length === 2) {
      const sameF =
        typeof ev.sameFinger === 'boolean'
          ? ev.sameFinger
          : pair[0] !== ' ' && pair[1] !== ' ' && getBaseFinger(pair[0]) === getBaseFinger(pair[1]);
      const bg = bigramMap.get(pair) ?? { total: 0, errors: 0, latSum: 0, latCount: 0, sameFinger: sameF };
      bg.total++;
      if (isErr) {
        bg.errors++;
      }
      const lat = typeof ev.latencyMs === 'number' ? ev.latencyMs : 0;
      if (lat > 0 && lat <= 5000) {
        bg.latSum += lat;
        bg.latCount++;
      }
      bigramMap.set(pair, bg);
    }
    if (ev.lineId) {
      lastLineId = ev.lineId;
    }
    lastExpected = ev.expected;
    lastIdx = evIdx;

    // Per-word-occurrence SRS mastery tracking
    const tok = typeof ev.tokenText === 'string' ? ev.tokenText.trim() : '';
    if (tok.length === 0) {
      commitOccurrence();
    } else {
      const evSession = typeof ev.sessionId === 'string' ? ev.sessionId : '';
      const evLine = typeof ev.lineId === 'string' ? ev.lineId : '';
      let sameOcc =
        activeOcc !== null &&
        activeOcc.token === tok &&
        activeOcc.sessionId === evSession &&
        activeOcc.lineId === evLine;

      if (sameOcc && activeOcc !== null) {
        if (evLine === '') {
          // Synthetic events without lineId: treat sequential increasing idx or error/correction retry as one occurrence
          if (evIdx === undefined || activeOcc.lastIdx === undefined) {
            sameOcc = false;
          } else {
            sameOcc = evIdx > activeOcc.lastIdx || isErr || isCorrected;
          }
        } else if (evIdx !== undefined && activeOcc.hasIdx) {
          // Enforce idx span continuity so separated or adjacent identical tokens never merge
          if (evIdx > activeOcc.maxIdx + 1) {
            sameOcc = false;
          } else if (activeOcc.startIdx !== undefined && evIdx < activeOcc.startIdx) {
            sameOcc = false;
          } else if (
            !activeOcc.hasHanzi &&
            activeOcc.startIdx !== undefined &&
            evIdx === activeOcc.maxIdx + 1 &&
            evIdx - activeOcc.startIdx >= activeOcc.tokenCharLen
          ) {
            sameOcc = false;
          }
        }
      }

      if (!sameOcc) {
        commitOccurrence();
        const tokChars = Array.from(tok);
        activeOcc = {
          sessionId: evSession,
          lineId: evLine,
          token: tok,
          tokenCharLen: Math.max(1, tokChars.length),
          hasHanzi: HANZI_RE.test(tok),
          startIdx: evIdx,
          minIdx: evIdx ?? 0,
          maxIdx: evIdx ?? 0,
          hasIdx: evIdx !== undefined,
          lastIdx: evIdx,
          events: [{ idx: evIdx, expected: ev.expected, isErr, isCorrected }]
        };
      } else if (activeOcc !== null) {
        if (evIdx !== undefined) {
          if (!activeOcc.hasIdx) {
            activeOcc.hasIdx = true;
            activeOcc.minIdx = evIdx;
            activeOcc.maxIdx = evIdx;
            activeOcc.startIdx = evIdx;
          } else {
            if (evIdx < activeOcc.minIdx) activeOcc.minIdx = evIdx;
            if (evIdx > activeOcc.maxIdx) activeOcc.maxIdx = evIdx;
          }
        }
        activeOcc.events.push({ idx: evIdx, expected: ev.expected, isErr, isCorrected });
        activeOcc.lastIdx = evIdx;
      }
    }
  }

  commitOccurrence();

  const weakFingers = Array.from(fingerMap.entries())
    .filter(([, st]) => st.total >= 2 && st.errors > 0)
    .map(([code, st]) => ({
      code,
      score: (st.errors + 0.5) / (st.total + 3)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.code);

  const weakKeys = Array.from(keyMap.entries())
    .filter(([, st]) => st.errors > 0)
    .map(([key, st]) => ({
      key,
      score: ((st.errors + 0.5) / (st.total + 2)) * (1 + Math.log1p(st.errors))
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.key);

  const weakBigrams = Array.from(bigramMap.entries())
    .filter(([pair, st]) => pair[0] !== ' ' && pair[1] !== ' ' && (st.errors > 0 || (st.total >= 3 && st.latCount > 0 && st.latSum / st.latCount > 280)))
    .map(([pair, st]) => {
      const errRate = (st.errors + 0.2) / (st.total + 2);
      const avgLat = st.latCount > 0 ? st.latSum / st.latCount : 150;
      const latFactor = Math.min(2.0, avgLat / 220);
      const sameBonus = st.sameFinger ? 1.25 : 1.0;
      return {
        pair,
        score: (errRate * 2 + latFactor * 0.4) * (1 + Math.log1p(st.errors)) * sameBonus
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 15)
    .map((x) => x.pair);

  let graduatedCount = 0;
  const weakWords: WeakWordStat[] = [];
  for (const [text, rec] of wordSrs.entries()) {
    if (!rec.everMissed) {
      continue;
    }
    if (rec.cleanStreak >= SRS_GRADUATE_STREAK) {
      graduatedCount++;
      continue;
    }
    weakWords.push({ text, missCount: rec.missCount, cleanStreak: rec.cleanStreak });
  }
  weakWords.sort((a, b) => (b.missCount - b.cleanStreak * 0.5) - (a.missCount - a.cleanStreak * 0.5));
  const topWords = weakWords.slice(0, 24);

  const hasData = totalErrors > 0;
  const resolvedFingers = weakFingers.length > 0 ? weakFingers : DEFAULT_WEAK_FINGERS;
  const prettyKeys = weakKeys
    .slice(0, 4)
    .map((k) => (k === ' ' ? '␣' : k))
    .join('/');
  const prettyBg = weakBigrams.slice(0, 3).join('/');

  let summaryText = '暂无错题记录，先强化小指与无名指';
  if (hasData) {
    const parts = [`弱指: ${resolvedFingers.join('/')}`];
    if (prettyKeys) parts.push(`弱键: ${prettyKeys}`);
    if (prettyBg) parts.push(`弱连击: ${prettyBg}`);
    if (graduatedCount > 0) parts.push(`已毕业 ${graduatedCount} 词`);
    summaryText = parts.join(' · ');
  }

  return {
    hasData,
    totalKeystrokes,
    weakFingers: resolvedFingers,
    weakKeys,
    weakBigrams,
    weakWords: topWords,
    graduatedCount,
    summaryText
  };
}

function parseLinesToProfile(lines: string[], epoch: number): WeaknessProfile {
  const events: RawEvent[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      continue;
    }
    try {
      const parsed = JSON.parse(line) as RawEvent;
      if ((parsed.epoch ?? 0) >= epoch) {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed/partial line
    }
  }
  return analyzeWeaknessesFromEvents(events);
}

export function analyzeWeaknesses(dataDir: string): WeaknessProfile {
  const epoch = readEpoch(dataDir);
  const eventsPath = path.join(dataDir, 'events.jsonl');
  let stat: fs.Stats;
  try {
    stat = fs.statSync(eventsPath);
    if (!stat.isFile()) {
      profileCache.delete(eventsPath);
      return analyzeWeaknessesFromEvents([]);
    }
  } catch {
    profileCache.delete(eventsPath);
    return analyzeWeaknessesFromEvents([]);
  }

  const cached = profileCache.get(eventsPath);
  if (
    cached &&
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.epoch === epoch
  ) {
    return cached.profile;
  }

  const lines = readRecentJsonlLines(eventsPath, MAX_EVENTS_TO_SCAN, MAX_TAIL_BYTES);
  const profile = parseLinesToProfile(lines, epoch);
  profileCache.set(eventsPath, {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    epoch,
    profile
  });
  return profile;
}

export async function analyzeWeaknessesAsync(dataDir: string): Promise<WeaknessProfile> {
  const epoch = await readEpochAsync(dataDir);
  const eventsPath = path.join(dataDir, 'events.jsonl');
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(eventsPath);
    if (!stat.isFile()) {
      profileCache.delete(eventsPath);
      return analyzeWeaknessesFromEvents([]);
    }
  } catch {
    profileCache.delete(eventsPath);
    return analyzeWeaknessesFromEvents([]);
  }

  const cached = profileCache.get(eventsPath);
  if (
    cached &&
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.epoch === epoch
  ) {
    return cached.profile;
  }

  const lines = await readRecentJsonlLinesAsync(eventsPath, MAX_EVENTS_TO_SCAN, MAX_TAIL_BYTES);
  const profile = parseLinesToProfile(lines, epoch);
  profileCache.set(eventsPath, {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    epoch,
    profile
  });
  return profile;
}

function makeDrillItemFromTokens(tokens: PromptToken[]): WordbankItem | null {
  if (tokens.length === 0 || tokens.length > MAX_ITEM_TOKENS) {
    return null;
  }
  let promptText = '';
  let targetText = '';
  let hanziCount = 0;
  for (const t of tokens) {
    if (!t.display || !/^[\x20-\x7E]+$/.test(t.keys)) {
      return null;
    }
    promptText += t.display;
    targetText += t.keys;
    for (const ch of t.display) {
      if (/[\u4e00-\u9fff]/.test(ch)) {
        hanziCount++;
      }
    }
  }
  if (targetText.length === 0 || targetText.length > MAX_ITEM_TARGET_LENGTH) {
    return null;
  }
  return { tokens, promptText, targetText, hanziCount };
}

function buildComboLinesFromTokens(
  tokenPool: PromptToken[],
  maxLines: number,
  chunkSize: number,
  separatorMode: 'zh' | 'space'
): WordbankItem[] {
  const out: WordbankItem[] = [];
  if (tokenPool.length === 0) {
    return out;
  }
  for (let i = 0; i < tokenPool.length && out.length < maxLines; i += chunkSize) {
    const slice = tokenPool.slice(i, i + chunkSize);
    if (slice.length === 0) {
      break;
    }
    const tokens: PromptToken[] = [];
    for (let j = 0; j < slice.length; j++) {
      const tok = slice[j];
      tokens.push(tok);
      if (j + 1 < slice.length) {
        if (separatorMode === 'zh') {
          tokens.push({ display: '，', keys: ',', kind: 'punct' });
        } else {
          tokens.push({ display: ' ', keys: ' ', kind: 'space' });
        }
      }
    }
    const item = makeDrillItemFromTokens(tokens);
    if (item && item.targetText.length <= 90) {
      out.push(item);
    }
  }
  return out;
}

export function buildWeakDrillBank(profile: WeaknessProfile, allBanks: Wordbank[]): Wordbank {
  const sourceBanks = allBanks.filter((b) => b.id !== 'weak-drill');
  const fingerRank = new Map<FingerCode, number>();
  profile.weakFingers.forEach((f, idx) => fingerRank.set(f, profile.weakFingers.length - idx));

  const keyRank = new Map<string, number>();
  profile.weakKeys.forEach((k, idx) => keyRank.set(k, profile.weakKeys.length - idx));

  const bigramRank = new Map<string, number>();
  profile.weakBigrams.forEach((bg, idx) => bigramRank.set(bg, profile.weakBigrams.length - idx));

  const weakWordWeight = new Map<string, number>();
  for (const w of profile.weakWords) {
    weakWordWeight.set(w.text, Math.max(1, w.missCount - w.cleanStreak * 0.4));
  }

  const scoredItems: Array<{ item: WordbankItem; score: number }> = [];
  const tokenScores = new Map<string, { token: PromptToken; score: number }>();

  for (const bank of sourceBanks) {
    for (const item of bank.items) {
      let score = 0;
      const target = item.targetText;
      for (let i = 0; i < target.length; i++) {
        const ch = target[i];
        const kw = keyRank.get(ch);
        if (kw) {
          score += 10 * kw;
        }
        const fw = fingerRank.get(getBaseFinger(ch));
        if (fw) {
          score += 2.5 * fw;
        }
        if (i > 0) {
          const bw = bigramRank.get(`${target[i - 1]}${ch}`);
          if (bw) {
            score += 6 * bw;
          }
        }
      }

      for (const tok of item.tokens) {
        if (tok.kind === 'space' || tok.display.trim().length === 0) {
          continue;
        }
        const mw = weakWordWeight.get(tok.display);
        if (mw) {
          score += 28 * mw;
        }
        const tokenKey = `${tok.display}\0${tok.keys}`;
        if (!tokenScores.has(tokenKey)) {
          let tScore = mw ? 42 * mw : 0;
          for (let i = 0; i < tok.keys.length; i++) {
            const ch = tok.keys[i];
            const kw = keyRank.get(ch);
            if (kw) {
              tScore += 8 * kw;
            }
            const fw = fingerRank.get(getBaseFinger(ch));
            if (fw) {
              tScore += 2 * fw;
            }
            if (i > 0) {
              const bw = bigramRank.get(`${tok.keys[i - 1]}${ch}`);
              if (bw) {
                tScore += 6 * bw;
              }
            }
          }
          if (tScore > 0) {
            tokenScores.set(tokenKey, {
              token: tok,
              score: tScore / Math.sqrt(Math.max(1, tok.keys.length))
            });
          }
        }
      }

      const normScore = score / Math.sqrt(Math.max(1, target.length));
      if (normScore > 0) {
        scoredItems.push({ item, score: normScore });
      }
    }
  }

  scoredItems.sort((a, b) => b.score - a.score);
  const topTokens = Array.from(tokenScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 90)
    .map((x) => x.token);

  const selected: WordbankItem[] = [];
  const seen = new Set<string>();
  const addUnique = (item: WordbankItem, maxLen = 100) => {
    if (seen.has(item.promptText) || item.targetText.length === 0 || item.targetText.length > maxLen) {
      return;
    }
    seen.add(item.promptText);
    selected.push(item);
  };

  const zhTokens = topTokens.filter((t) => t.kind === 'zh');
  const enTokens = topTokens.filter((t) => t.kind === 'en' || t.kind === 'num');
  const punctTokens = topTokens.filter((t) => t.kind === 'punct');
  for (const it of buildComboLinesFromTokens(zhTokens, 10, 5, 'zh')) {
    addUnique(it);
  }
  for (const it of buildComboLinesFromTokens(enTokens, 10, 5, 'space')) {
    addUnique(it);
  }
  for (const it of buildComboLinesFromTokens(punctTokens, 5, 6, 'space')) {
    addUnique(it);
  }

  for (const entry of scoredItems) {
    if (selected.length >= 60) {
      break;
    }
    addUnique(entry.item);
  }

  if (selected.length < 20) {
    for (const bank of sourceBanks) {
      for (const item of bank.items) {
        addUnique(item);
        if (selected.length >= 30) {
          break;
        }
      }
      if (selected.length >= 30) {
        break;
      }
    }
  }

  if (selected.length === 0) {
    for (const entry of scoredItems) {
      if (selected.length >= 60) {
        break;
      }
      addUnique(entry.item, MAX_ITEM_TARGET_LENGTH);
    }
    if (selected.length < 20) {
      for (const bank of sourceBanks) {
        for (const item of bank.items) {
          addUnique(item, MAX_ITEM_TARGET_LENGTH);
          if (selected.length >= 30) {
            break;
          }
        }
        if (selected.length >= 30) {
          break;
        }
      }
    }
  }

  return {
    id: 'weak-drill',
    name: '强化弱项',
    mode: 'mixed',
    items: selected
  };
}
