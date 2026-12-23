import * as fs from 'fs';
import * as path from 'path';
import { FingerCode, getFingerInfo } from './fingerMap';
import { PromptToken, Wordbank, WordbankItem } from './wordbanks';

export interface WeakWordStat {
  text: string;
  missCount: number;
}

export interface WeaknessProfile {
  hasData: boolean;
  totalKeystrokes: number;
  weakFingers: FingerCode[];
  weakKeys: string[];
  weakWords: WeakWordStat[];
  summaryText: string;
}

interface RawEvent {
  epoch?: number;
  type?: string;
  lineId?: string;
  idx?: number;
  expected?: string;
  correct?: boolean;
  finger?: string;
  tokenText?: string;
  promptText?: string;
  targetText?: string;
}

const DEFAULT_WEAK_FINGERS: FingerCode[] = ['左1', '左2', '右5'];
const MAX_EVENTS_TO_SCAN = 8000;

function readEpoch(dataDir: string): number {
  const epochPath = path.join(dataDir, 'reset-epoch');
  try {
    if (!fs.existsSync(epochPath)) {
      return 0;
    }
    const n = Number.parseInt(fs.readFileSync(epochPath, 'utf8').trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function analyzeWeaknessesFromEvents(events: RawEvent[]): WeaknessProfile {
  const fingerMap = new Map<FingerCode, { total: number; errors: number }>();
  const keyMap = new Map<string, { total: number; errors: number }>();
  const wordMissMap = new Map<string, number>();

  let totalKeystrokes = 0;
  let totalErrors = 0;

  for (const ev of events) {
    if (ev.type !== 'keystroke' || typeof ev.expected !== 'string' || ev.expected.length === 0) {
      continue;
    }
    totalKeystrokes++;
    const isErr = ev.correct === false;
    if (isErr) {
      totalErrors++;
    }

    const finger = (ev.finger as FingerCode) || getFingerInfo(ev.expected).finger;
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

    if (isErr && typeof ev.tokenText === 'string') {
      const tok = ev.tokenText.trim();
      if (tok.length > 0) {
        wordMissMap.set(tok, (wordMissMap.get(tok) ?? 0) + 1);
      }
    }
  }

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

  const weakWords = Array.from(wordMissMap.entries())
    .map(([text, missCount]) => ({ text, missCount }))
    .sort((a, b) => b.missCount - a.missCount)
    .slice(0, 24);

  const hasData = totalErrors > 0;
  const resolvedFingers = weakFingers.length > 0 ? weakFingers : DEFAULT_WEAK_FINGERS;
  const prettyKeys = weakKeys
    .slice(0, 5)
    .map((k) => (k === ' ' ? '␣' : k))
    .join('/');

  const summaryText = hasData
    ? `弱指: ${resolvedFingers.join('/')} · 弱键: ${prettyKeys}`
    : '暂无错题记录，先强化小指与无名指';

  return {
    hasData,
    totalKeystrokes,
    weakFingers: resolvedFingers,
    weakKeys,
    weakWords,
    summaryText
  };
}

export function analyzeWeaknesses(dataDir: string): WeaknessProfile {
  const epoch = readEpoch(dataDir);
  const eventsPath = path.join(dataDir, 'events.jsonl');
  if (!fs.existsSync(eventsPath)) {
    return analyzeWeaknessesFromEvents([]);
  }
  try {
    const raw = fs.readFileSync(eventsPath, 'utf8');
    const lines = raw.split('\n');
    const start = Math.max(0, lines.length - MAX_EVENTS_TO_SCAN);
    const events: RawEvent[] = [];
    for (let i = start; i < lines.length; i++) {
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
  } catch {
    return analyzeWeaknessesFromEvents([]);
  }
}

function makeDrillItemFromTokens(tokens: PromptToken[]): WordbankItem | null {
  if (tokens.length === 0) {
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
  return { tokens, promptText, targetText, hanziCount };
}

function buildComboLinesFromTokens(
  tokenPool: PromptToken[],
  maxLines: number,
  chunkSize: number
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
        if (tok.kind === 'zh' || tok.kind === 'punct') {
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

  const weakWordWeight = new Map<string, number>();
  for (const w of profile.weakWords) {
    weakWordWeight.set(w.text, w.missCount);
  }

  // Score full items from all banks
  const scoredItems: Array<{ item: WordbankItem; score: number }> = [];
  const tokenScores = new Map<string, { token: PromptToken; score: number }>();

  for (const bank of sourceBanks) {
    for (const item of bank.items) {
      let score = 0;
      for (const ch of item.targetText) {
        const kw = keyRank.get(ch);
        if (kw) {
          score += 10 * kw;
        }
        const fw = fingerRank.get(getFingerInfo(ch).finger);
        if (fw) {
          score += 2.5 * fw;
        }
      }

      for (const tok of item.tokens) {
        if (tok.kind === 'space' || tok.display.trim().length === 0) {
          continue;
        }
        const mw = weakWordWeight.get(tok.display);
        if (mw) {
          score += 25 * mw;
        }
        // Track individual high-value tokens for dense focused combo lines
        if (!tokenScores.has(tok.display)) {
          let tScore = mw ? 40 * mw : 0;
          for (const ch of tok.keys) {
            const kw = keyRank.get(ch);
            if (kw) {
              tScore += 8 * kw;
            }
            const fw = fingerRank.get(getFingerInfo(ch).finger);
            if (fw) {
              tScore += 2 * fw;
            }
          }
          if (tScore > 0) {
            tokenScores.set(tok.display, {
              token: tok,
              score: tScore / Math.sqrt(Math.max(1, tok.keys.length))
            });
          }
        }
      }

      const normScore = score / Math.sqrt(Math.max(1, item.targetText.length));
      if (normScore > 0) {
        scoredItems.push({ item, score: normScore });
      }
    }
  }

  scoredItems.sort((a, b) => b.score - a.score);
  const topTokens = Array.from(tokenScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 80)
    .map((x) => x.token);

  const selected: WordbankItem[] = [];
  const seen = new Set<string>();
  const addUnique = (item: WordbankItem) => {
    if (seen.has(item.promptText) || item.targetText.length === 0 || item.targetText.length > 100) {
      return;
    }
    seen.add(item.promptText);
    selected.push(item);
  };

  // 1) Dense weak-token combo lines (separate zh and en so alignment stays crisp)
  const zhTokens = topTokens.filter((t) => t.kind === 'zh');
  const enTokens = topTokens.filter((t) => t.kind === 'en' || t.kind === 'num');
  for (const it of buildComboLinesFromTokens(zhTokens, 10, 5)) {
    addUnique(it);
  }
  for (const it of buildComboLinesFromTokens(enTokens, 10, 5)) {
    addUnique(it);
  }

  // 2) Top high-scoring real items across all 10 banks
  for (const entry of scoredItems) {
    if (selected.length >= 60) {
      break;
    }
    addUnique(entry.item);
  }

  // Fallback safety if somehow empty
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

  return {
    id: 'weak-drill',
    name: '强化弱项',
    mode: 'mixed',
    items: selected
  };
}
