import * as fs from 'fs';
import * as path from 'path';

export type TokenKind = 'zh' | 'en' | 'num' | 'punct' | 'space';

export interface PromptToken {
  display: string;
  keys: string;
  kind: TokenKind;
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
}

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
    tokens = raw.tokens
      .map((t): PromptToken | null => {
        if (!t || typeof t.display !== 'string' || t.display.length === 0) {
          return null;
        }
        const rawKeys = typeof t.keys === 'string' && t.keys.length > 0
          ? t.keys
          : Array.from(t.display).map(mapZhPunctuation).join('');
        let kind: TokenKind = t.kind ?? 'en';
        if (!t.kind) {
          if (t.display === ' ') {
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
        }
        return { display: t.display, keys: rawKeys, kind };
      })
      .filter((t): t is PromptToken => t !== null);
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

function isValidItem(item: WordbankItem): boolean {
  if (item.tokens.length === 0 || item.targetText.length === 0) {
    return false;
  }
  return item.tokens.every((t) => t.display.length > 0 && /^[\x20-\x7E]+$/.test(t.keys));
}

function readBankFile(filePath: string): Wordbank | null {
  try {
    const rawText = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(rawText) as RawWordbank;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id.trim()) {
      return null;
    }
    const mode: 'zh' | 'en' | 'mixed' =
      parsed.mode === 'zh' || parsed.mode === 'mixed' ? parsed.mode : 'en';
    const name = typeof parsed.name === 'string' && parsed.name.trim()
      ? parsed.name.trim()
      : parsed.id.trim();
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rawItems
      .map((it) => normalizeItem(it, mode))
      .filter(isValidItem);
    if (items.length === 0) {
      return null;
    }
    return {
      id: parsed.id.trim(),
      name,
      mode,
      items
    };
  } catch {
    return null;
  }
}

function loadDirBanks(dirPath: string): Wordbank[] {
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
  const banks: Wordbank[] = [];
  for (const name of entries) {
    const bank = readBankFile(path.join(dirPath, name));
    if (bank) {
      banks.push(bank);
    }
  }
  return banks;
}

export function loadWordbanks(builtinDir: string, userDir?: string): Wordbank[] {
  const byId = new Map<string, Wordbank>();
  for (const bank of loadDirBanks(builtinDir)) {
    byId.set(bank.id, bank);
  }
  if (userDir) {
    for (const bank of loadDirBanks(userDir)) {
      byId.set(bank.id, bank);
    }
  }
  return Array.from(byId.values());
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
  const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[idx];
}

export function pickRandomItem(
  bank: Wordbank,
  lastIndex: number,
  rng: () => number = Math.random
): { item: WordbankItem; index: number } {
  if (bank.items.length === 0) {
    throw new Error(`Wordbank ${bank.id} is empty`);
  }
  if (bank.items.length === 1) {
    return { item: bank.items[0], index: 0 };
  }
  let idx = Math.min(bank.items.length - 1, Math.floor(rng() * bank.items.length));
  if (idx === lastIndex) {
    idx = (idx + 1) % bank.items.length;
  }
  return { item: bank.items[idx], index: idx };
}
