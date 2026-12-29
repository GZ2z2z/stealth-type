import * as fs from 'fs';
import * as path from 'path';
import { addPoolBanks } from './pools';

export type TokenKind = 'zh' | 'en' | 'num' | 'punct' | 'space';

export interface PromptToken {
  display: string;
  keys: string;
  kind: TokenKind;
  gloss?: string;
  pinyin?: string;
}

export interface WordbankItem {
  tokens: PromptToken[];
  promptText: string;
  targetText: string;
  hanziCount: number;
}

export interface Wordbank {
  id: string;
  name: string;
  mode: 'zh' | 'en' | 'mixed';
  items: WordbankItem[];
  poolSize?: number;
  layer?: 'muscle' | 'vocab' | 'corpus';
  draw?: (rng: () => number, lines?: number) => WordbankItem[];
}

export const MAX_BANK_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ITEM_TOKENS = 120;
export const MAX_ITEM_TARGET_LENGTH = 200;

const VALID_TOKEN_KINDS = new Set<TokenKind>(['zh', 'en', 'num', 'punct', 'space']);
const RESERVED_USER_BANK_IDS = new Set(['weak-drill', '__auto__', 'full-benchmark']);

interface RawToken {
  display: string;
  keys?: string;
  kind?: TokenKind;
}

interface RawItem {
  text?: string;
  tokens?: RawToken[];
}

interface RawWordbank {
  id?: string;
  name?: string;
  mode?: 'zh' | 'en' | 'mixed';
  items?: RawItem[];
}

const ZH_PUNCT_MAP: Record<string, string> = {
  '，': ',',
  '。': '.',
  '！': '!',
  '？': '?',
  '；': ';',
  '：': ':',
  '、': '\\',
  '（': '(',
  '）': ')',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '—': '-',
  '–': '-',
  '…': '.',
  '《': '<',
  '》': '>',
  '【': '[',
  '】': ']',
  '「': '[',
  '」': ']',
  '『': '[',
  '』': ']',
  '·': '.',
  '￥': '$',
  '　': ' '
};

const CJK_RE = /[\u4e00-\u9fff]/;

function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function mapZhPunctuation(ch: string): string {
  return Object.prototype.hasOwnProperty.call(ZH_PUNCT_MAP, ch)
    ? ZH_PUNCT_MAP[ch]
    : ch;
}

function isHanzi(ch: string): boolean {
  return CJK_RE.test(ch);
}

export function normalizeItem(raw: RawItem, mode: 'zh' | 'en' | 'mixed'): WordbankItem {
  let tokens: PromptToken[] = [];

  if (Array.isArray(raw.tokens) && raw.tokens.length > 0) {
    const parsedTokens: PromptToken[] = [];
    for (const t of raw.tokens) {
      if (!t || typeof t.display !== 'string' || t.display.length === 0) {
        return { tokens: [], promptText: '', targetText: '', hanziCount: 0 };
      }
      const rawKeys = typeof t.keys === 'string' && t.keys.length > 0
        ? t.keys
        : Array.from(t.display).map(mapZhPunctuation).join('');
      let kind: TokenKind;
      if (typeof t.kind === 'string' && VALID_TOKEN_KINDS.has(t.kind as TokenKind)) {
        kind = t.kind as TokenKind;
      } else if (t.display === ' ') {
        kind = 'space';
      } else if (isHanzi(t.display)) {
        kind = 'zh';
      } else if (/^\d+$/.test(t.display)) {
        kind = 'num';
      } else if (t.display.length === 1 && !/[a-zA-Z0-9]/.test(t.display)) {
        kind = 'punct';
      } else {
        kind = mode === 'zh' ? 'zh' : 'en';
      }
      parsedTokens.push({ display: t.display, keys: rawKeys, kind });
    }
    tokens = parsedTokens;
  } else if (typeof raw.text === 'string' && raw.text.length > 0) {
    const parts = raw.text.split(/( +)/);
    for (const part of parts) {
      if (part.length === 0) {
        continue;
      }
      if (/^ +$/.test(part)) {
        for (let i = 0; i < part.length; i++) {
          tokens.push({ display: ' ', keys: ' ', kind: 'space' });
        }
      } else {
        const mapped = Array.from(part).map(mapZhPunctuation).join('');
        const kind: TokenKind = /^\d+$/.test(part)
          ? 'num'
          : /^[.,!?;:'"()[\]{}<>/\\|\-_+=*&^%$#@~`]+$/.test(mapped)
            ? 'punct'
            : 'en';
        tokens.push({ display: part, keys: mapped, kind });
      }
    }
  }

  let promptText = '';
  let targetText = '';
  let hanziCount = 0;
  for (const t of tokens) {
    promptText += t.display;
    targetText += t.keys;
    for (const ch of t.display) {
      if (isHanzi(ch)) {
        hanziCount++;
      }
    }
  }

  return { tokens, promptText, targetText, hanziCount };
}

export function isValidItem(item: WordbankItem): boolean {
  if (
    item.tokens.length === 0 ||
    item.tokens.length > MAX_ITEM_TOKENS ||
    item.targetText.length === 0 ||
    item.targetText.length > MAX_ITEM_TARGET_LENGTH
  ) {
    return false;
  }
  return item.tokens.every(
    (t) =>
      t.display.length > 0 &&
      !hasControlChar(t.display) &&
      /^[\x20-\x7E]+$/.test(t.keys)
  );
}

interface CachedBankEntry {
  mtimeMs: number;
  size: number;
  isUserDir: boolean;
  bank: Wordbank;
}

const bankFileCache = new Map<string, CachedBankEntry>();

function normalizeCacheKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function cloneWordbank(bank: Wordbank): Wordbank {
  return { ...bank, items: bank.items.slice() };
}

function readBankFile(
  filePath: string,
  isUserDir: boolean,
  onWarning?: (msg: string) => void
): Wordbank | null {
  const cacheKey = normalizeCacheKey(filePath);
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      bankFileCache.delete(cacheKey);
      return null;
    }
    if (stat.size > MAX_BANK_FILE_BYTES) {
      bankFileCache.delete(cacheKey);
      onWarning?.(`Skipped oversized wordbank ${path.basename(filePath)} (${stat.size} bytes)`);
      return null;
    }
    const cached = bankFileCache.get(cacheKey);
    if (
      cached &&
      cached.isUserDir === isUserDir &&
      cached.size === stat.size &&
      cached.mtimeMs === stat.mtimeMs
    ) {
      return cloneWordbank(cached.bank);
    }
    const rawText = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(rawText) as RawWordbank;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id.trim()) {
      bankFileCache.delete(cacheKey);
      onWarning?.(`Skipped wordbank without id: ${path.basename(filePath)}`);
      return null;
    }
    const id = parsed.id.trim();
    if (isUserDir && RESERVED_USER_BANK_IDS.has(id)) {
      bankFileCache.delete(cacheKey);
      onWarning?.(`Skipped user wordbank with reserved id "${id}": ${path.basename(filePath)}`);
      return null;
    }
    const mode: 'zh' | 'en' | 'mixed' =
      parsed.mode === 'zh' || parsed.mode === 'mixed' ? parsed.mode : 'en';
    const name = typeof parsed.name === 'string' && parsed.name.trim()
      ? parsed.name.trim()
      : id;
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rawItems
      .map((it) => normalizeItem(it, mode))
      .filter(isValidItem);
    if (items.length === 0) {
      bankFileCache.delete(cacheKey);
      onWarning?.(`Skipped empty/invalid wordbank: ${path.basename(filePath)}`);
      return null;
    }
    const bank: Wordbank = {
      id,
      name,
      mode,
      items
    };
    bankFileCache.set(cacheKey, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      isUserDir,
      bank
    });
    return cloneWordbank(bank);
  } catch (err) {
    bankFileCache.delete(cacheKey);
    onWarning?.(`Failed to parse wordbank ${path.basename(filePath)}: ${String(err)}`);
    return null;
  }
}

function loadDirBanks(
  dirPath: string,
  isUserDir: boolean,
  onWarning?: (msg: string) => void
): Wordbank[] {
  if (!dirPath || !fs.existsSync(dirPath)) {
    return [];
  }
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dirPath)
      .filter((f) => f.toLowerCase().endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  const seenKeys = new Set<string>();
  const banks: Wordbank[] = [];
  for (const name of entries) {
    const fullPath = path.join(dirPath, name);
    seenKeys.add(normalizeCacheKey(fullPath));
    const bank = readBankFile(fullPath, isUserDir, onWarning);
    if (bank) {
      banks.push(bank);
    }
  }
  const normDir = normalizeCacheKey(dirPath);
  const dirPrefix = normDir.endsWith(path.sep) ? normDir : normDir + path.sep;
  for (const key of bankFileCache.keys()) {
    if (key.startsWith(dirPrefix) && !seenKeys.has(key)) {
      bankFileCache.delete(key);
    }
  }
  return banks;
}

export function loadWordbanks(
  builtinDir: string,
  userDir?: string,
  onWarning?: (msg: string) => void
): Wordbank[] {
  const byId = new Map<string, Wordbank>();
  for (const bank of loadDirBanks(builtinDir, false, onWarning)) {
    byId.set(bank.id, bank);
  }
  if (userDir) {
    for (const bank of loadDirBanks(userDir, true, onWarning)) {
      byId.set(bank.id, bank);
    }
  }
  addPoolBanks(path.resolve(builtinDir, '../dist/pools'), byId);
  return Array.from(byId.values());
}

function clampUnitRandom(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  if (raw >= 1) {
    return 0.999999999999;
  }
  return raw;
}

export function pickRandomBank(
  banks: Wordbank[],
  currentId: string | null,
  rng: () => number = Math.random
): Wordbank {
  if (banks.length === 0) {
    throw new Error('No wordbanks available');
  }
  if (banks.length === 1) {
    return banks[0];
  }
  const candidates = currentId
    ? banks.filter((b) => b.id !== currentId)
    : banks;
  const pool = candidates.length > 0 ? candidates : banks;
  const idx = Math.floor(clampUnitRandom(rng()) * pool.length);
  return pool[idx];
}

interface ShuffleBagState {
  signature: string;
  queue: number[];
}

const shuffleBags = new Map<string, ShuffleBagState>();

export function clearShuffleBags(): void {
  shuffleBags.clear();
}

function bankSignature(bank: Wordbank): string {
  const len = bank.items.length;
  const first = bank.items[0]?.promptText ?? '';
  const last = bank.items[len - 1]?.promptText ?? '';
  return `${len}\0${first}\0${last}`;
}

function buildShuffledQueue(length: number, lastIndex: number, rng: () => number): number[] {
  const queue = Array.from({ length }, (_, i) => i);
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(clampUnitRandom(rng()) * (i + 1));
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }
  // queue is popped from the end, so avoid repeating lastIndex on the very next draw
  if (queue.length > 1 && queue[queue.length - 1] === lastIndex) {
    const swapIdx = Math.floor(clampUnitRandom(rng()) * (queue.length - 1));
    const tmp = queue[queue.length - 1];
    queue[queue.length - 1] = queue[swapIdx];
    queue[swapIdx] = tmp;
  }
  return queue;
}

export function pickRandomItem(
  bank: Wordbank,
  lastIndex: number,
  rng: () => number = Math.random
): { item: WordbankItem; index: number } {
  if (bank.draw && (!bank.items.length || !shuffleBags.get(bank.id)?.queue.length)) {
    bank.items = bank.draw(rng);
    shuffleBags.delete(bank.id);
  }
  if (bank.items.length === 0) {
    throw new Error(`Wordbank ${bank.id} is empty`);
  }
  if (bank.items.length === 1) {
    return { item: bank.items[0], index: 0 };
  }
  const sig = bankSignature(bank);
  let bag = shuffleBags.get(bank.id);
  if (!bag || bag.signature !== sig || bag.queue.length === 0) {
    bag = {
      signature: sig,
      queue: buildShuffledQueue(bank.items.length, lastIndex, rng)
    };
    shuffleBags.set(bank.id, bag);
  }
  let idx = bag.queue.pop()!;
  if (idx === lastIndex) {
    if (bag.queue.length > 0) {
      const alt = bag.queue[0];
      bag.queue[0] = idx;
      idx = alt;
    } else {
      bag.queue = buildShuffledQueue(bank.items.length, lastIndex, rng);
      idx = bag.queue.pop()!;
    }
  }
  return { item: bank.items[idx], index: idx };
}
