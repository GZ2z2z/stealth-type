export interface CommentSyntax {
  prefix: string;
  suffix: string;
}

const SLASH_LANGS = new Set([
  'c', 'cpp', 'csharp', 'java', 'javascript', 'javascriptreact',
  'typescript', 'typescriptreact', 'go', 'rust', 'swift', 'kotlin',
  'scala', 'dart', 'php', 'json', 'jsonc', 'objective-c', 'objective-cpp',
  'zig', 'solidity', 'proto', 'protobuf', 'proto3', 'verilog', 'systemverilog',
  'groovy', 'glsl', 'hlsl', 'wgsl', 'bicep', 'apex', 'v', 'cue',
  'haxe', 'actionscript', 'fsharp', 'stylus'
]);

const HASH_LANGS = new Set([
  'python', 'shellscript', 'bash', 'zsh', 'powershell', 'yaml',
  'yml', 'toml', 'ruby', 'perl', 'r', 'dockerfile', 'makefile',
  'cmake', 'ini', 'properties', 'elixir', 'nim', 'julia', 'fish',
  'coffeescript', 'crystal', 'graphql', 'hcl', 'terraform', 'nix',
  'starlark', 'awk', 'gitignore', 'dotenv', 'env', 'editorconfig',
  'git-commit', 'pip-requirements', 'ssh_config', 'tcl', 'gdscript',
  'cython', 'mojo'
]);

const DASH_LANGS = new Set([
  'sql', 'plsql', 'tsql', 'postgresql', 'mysql', 'sqlite',
  'lua', 'haskell', 'ada', 'vhdl', 'elm', 'applescript'
]);

const PERCENT_LANGS = new Set([
  'matlab', 'latex', 'tex', 'bibtex', 'octave', 'erlang', 'prolog'
]);

const SEMICOLON_LANGS = new Set([
  'clojure', 'lisp', 'commonlisp', 'scheme', 'racket',
  'asm', 'assembly', 'nasm', 'arm', 'llvm', 'autohotkey'
]);

const QUOTE_LANGS = new Set([
  'vb', 'vba', 'vbscript'
]);

const BAT_LANGS = new Set([
  'bat', 'cmd'
]);

const BANG_LANGS = new Set([
  'fortran', 'fortran-modern', 'fortran_fixed-form'
]);

const ML_LANGS = new Set([
  'ocaml', 'pascal', 'delphi', 'mathematica'
]);

const HTML_LANGS = new Set([
  'html', 'xml', 'xsl', 'xaml', 'svg', 'markdown', 'vue', 'svelte',
  'astro', 'handlebars', 'razor'
]);

const CSS_LANGS = new Set([
  'css', 'scss', 'less', 'postcss'
]);

export function getCommentSyntax(languageId: string): CommentSyntax {
  const id = (languageId || '').toLowerCase().trim();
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
  if (SEMICOLON_LANGS.has(id)) {
    return { prefix: ';', suffix: '' };
  }
  if (QUOTE_LANGS.has(id)) {
    return { prefix: "'", suffix: '' };
  }
  if (BAT_LANGS.has(id)) {
    return { prefix: 'REM', suffix: '' };
  }
  if (BANG_LANGS.has(id)) {
    return { prefix: '!', suffix: '' };
  }
  if (ML_LANGS.has(id)) {
    return { prefix: '(* ', suffix: ' *)' };
  }
  if (HTML_LANGS.has(id)) {
    return { prefix: '<!-- ', suffix: ' -->' };
  }
  if (CSS_LANGS.has(id)) {
    return { prefix: '/* ', suffix: ' */' };
  }
  return { prefix: '//', suffix: '' };
}
