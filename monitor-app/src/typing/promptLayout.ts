import type { WordbankItem } from '../types';

export const layoutNames = {
  hanzi: '中文', mixed: '中英混排', vocabulary: '英文词汇', english: '英文',
  code: '代码', numbers: '数字', symbols: '符号', shift: 'Shift'
};
export type PromptLayout = keyof typeof layoutNames;

// Dynamic banks and exams can change script on every line. Inspect the prompt,
// never the pinyin in targetText, when deciding whether a line is bilingual.
export function promptLayout(item: WordbankItem, bankId = ''): PromptLayout {
  if (item.hanziCount || item.tokens.some(t => t.kind === 'zh')) {
    return item.tokens.some(t => t.kind === 'en' || t.kind === 'num') ? 'mixed' : 'hanzi';
  }
  const text = item.targetText;
  if (bankId === 'left-shift' || bankId === 'right-shift') return 'shift';
  if (bankId === 'num-ladder' || bankId === 'num-pure') return 'numbers';
  if (['sym-pure', 'pinky-symbols', 'numbers-symbols'].includes(bankId)) return 'symbols';
  if (bankId === 'en-dev-vocab' || bankId === 'en-tech') return 'code';
  if (/^[\d\s]+$/.test(text)) return 'numbers';
  if (!/[a-z]/i.test(text)) return 'symbols';
  if (/=>|::|[{}_=]|\w+\(|[<>][\w/]+>/.test(text)) return 'code';
  if (item.tokens.some(t => t.gloss)) return 'vocabulary';
  return 'english';
}
