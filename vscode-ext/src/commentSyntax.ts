export interface CommentSyntax {
  prefix: string;
  suffix: string;
}

const SLASH_LANGS = new Set([
  'c', 'cpp', 'csharp', 'java', 'javascript', 'javascriptreact',
  'typescript', 'typescriptreact', 'go', 'rust', 'swift', 'kotlin',
  'scala', 'dart', 'php', 'jsonc', 'objective-c', 'objective-cpp',
  'zig', 'solidity', 'proto3', 'verilog', 'systemverilog'
]);

const HASH_LANGS = new Set([
  'python', 'shellscript', 'bash', 'zsh', 'powershell', 'yaml',
  'yml', 'toml', 'ruby', 'perl', 'r', 'dockerfile', 'makefile',
  'cmake', 'ini', 'properties', 'elixir', 'nim', 'julia', 'fish'
]);

const DASH_LANGS = new Set([
  'sql', 'lua', 'haskell', 'ada', 'vhdl', 'elm', 'erlang'
]);

const PERCENT_LANGS = new Set([
  'matlab', 'latex', 'tex', 'bibtex', 'octave'
]);

const HTML_LANGS = new Set([
  'html', 'xml', 'svg', 'markdown', 'vue', 'svelte'
]);

const CSS_LANGS = new Set([
  'css', 'scss', 'less'
]);

export function getCommentSyntax(languageId: string): CommentSyntax {
  const id = (languageId || '').toLowerCase();
  if (SLASH_LANGS.has(id)) {
    return { prefix: '//', suffix: '' };
  }
  if (HASH_LANGS.has(id)) {
    return { prefix: '#', suffix: '' };
  }
  if (DASH_LANGS.has(id)) {
    return { prefix: '--', suffix: '' };
  }
  if (PERCENT_LANGS.has(id)) {
    return { prefix: '%', suffix: '' };
  }
  if (HTML_LANGS.has(id)) {
    return { prefix: '<!-- ', suffix: ' -->' };
  }
  if (CSS_LANGS.has(id)) {
    return { prefix: '/* ', suffix: ' */' };
  }
  return { prefix: '//', suffix: '' };
}
