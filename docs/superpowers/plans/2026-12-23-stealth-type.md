# StealthType Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the StealthType VS Code extension (`.vsix`) for zero-edit stealth comment touch-typing practice and the companion Rust/Tauri 2 Apple-aesthetic Windows monitor app (`.exe`) with durable SQLite history and real-time telemetry.

**Architecture:** Two decoupled local components under `d:\tools\stealth-type\`: `vscode-ext/` (pure-decoration zero-file-edit TypeScript extension, zero native Node addons, writing `events.jsonl` and optionally POSTing to `127.0.0.1`) and `monitor-app/` (Rust/Tauri 2 desktop app owning bundled `rusqlite` `stats.db`, ingesting `events.jsonl` + live HTTP pushes, serving a local React/Vite Apple-aesthetic UI). Cross-process coordination uses `%USERPROFILE%\.stealth-type\` (overridable by `STEALTH_TYPE_HOME`), `daemon.json`, and `reset-epoch`.

**Tech Stack:** TypeScript, Node 22 (`node:test`), VS Code Extension API (`^1.90.0`), `@vscode/vsce`, Rust `1.100.0` (MSVC), Tauri 2, `rusqlite` (bundled), `tiny_http`, `tauri-plugin-single-instance`, `tauri-plugin-autostart`, React 18/19 + Vite + TypeScript + `oxlint`.

**Spec:** [2026-12-23-stealth-type-design.md](file:///d:/tools/stealth-type/docs/superpowers/specs/2026-12-23-stealth-type-design.md)

## Global Constraints

- Zero document modification in VS Code (`document.isDirty` must stay untouched; zero compatibility risk with `"files.autoSave": "onFocusChange"`).
- No brackets `[]` or `【】` anywhere around prompt highlights or pending characters; use soft background colors only.
- Target VS Code `1.151.1` on Windows (`alt+r` bound to `editorTextFocus && !findInputFocussed`, `alt+t` bound to `editorTextFocus`).
- Light-theme colors tuned for warm paper background (`#f8f6f0` / `#f1efe6`) plus Dark/HighContrast variants.
- Ten-finger labels exact mapping: `左1` 小指, `左2` 无名指, `左3` 中指, `左4` 食指, `左5` 拇指, `右1` 拇指 (Space default), `右2` 食指, `右3` 中指, `右4` 无名指, `右5` 小指; Shift combos = opposite pinky + target (e.g. `S` → `右5+左2`, `K` → `左1+右3`, `!` → `右5+左1`).
- Typing metrics use ASCII effective keystrokes (`charCount = targetText.length`), `WPM = CPM / 5`, idle gaps `> 5000ms` excluded, `errorCount` = total wrong attempts, `correctedCount` = unique missed positions, `accuracy` = first-try position accuracy (`(charCount - correctedCount) / charCount`).
- Zero native C++ Node addons inside `vscode-ext/`.
- HTTP ingest server binds strictly to `127.0.0.1` with random Bearer token in `daemon.json`.
- Offline-only monitor app (zero external network fetches or CDN fonts/assets).
- User data root `%USERPROFILE%\.stealth-type\` overridable via `STEALTH_TYPE_HOME`.

## Review Focus

1. **Activating `Alt+R` on the last 2 lines of a file (`L+2 >= lineCount`)**: must not throw or activate; must show status hint and leave cursor/editing untouched.
2. **IME/multi-char `type` burst and Shift mismatch (`"s"` for `"S"`) on Line `L+2`**: handle gracefully without skipping target indices or corrupting state; `"s"` when expecting `"S"` logs error with `possibleShiftMiss: true`.
3. **Partial EOF line or corrupt line in `events.jsonl`, or file truncation**: Rust ingestor must wait for newline on incomplete trailing line without advancing offset past it, skip malformed complete lines without aborting, and reset offset to `0` if file shrinks.
4. **Idle pause `> 5000ms` mid-line (leaving Line `L+2` to code or stepping away)**: pause gap excluded from duration/CPM/WPM; returning to Line `L+2` resumes exact character state and cursor.
5. **Clear History race while VS Code holds buffered events**: `reset-epoch` increments on clear; VS Code checks epoch before flushing, discards stale buffered items, resets counters, and never resurrects deleted rows.

---

### Task 1: Workspace Skeleton, `shared/` Contract, `commentSyntax.ts`, and `fingerMap.ts`

**Files:**
- Create: `d:\tools\stealth-type\.gitignore`
- Create: `d:\tools\stealth-type\shared\contract.md`
- Create: `d:\tools\stealth-type\vscode-ext\package.json`
- Create: `d:\tools\stealth-type\vscode-ext\tsconfig.json`
- Create: `d:\tools\stealth-type\vscode-ext\src\commentSyntax.ts`
- Create: `d:\tools\stealth-type\vscode-ext\src\fingerMap.ts`
- Test: `d:\tools\stealth-type\vscode-ext\test\commentAndFinger.test.ts`

**Interfaces:**
- Produces:
  - `getCommentSyntax(languageId: string): { prefix: string; suffix: string }`
  - `export type FingerCode = '左1'|'左2'|'左3'|'左4'|'左5'|'右1'|'右2'|'右3'|'右4'|'右5'`
  - `export interface FingerInfo { finger: FingerCode; shiftFinger: FingerCode | null; label: string; baseKey: string }`
  - `getFingerInfo(ch: string): FingerInfo`
  - `isPossibleShiftMiss(expected: string, actual: string): boolean`

- [ ] **Step 1: Initialize git repo, `.gitignore`, `shared/contract.md`, `vscode-ext/package.json`, and `tsconfig.json`**
  - `.gitignore` excludes `node_modules/`, `dist/`, `out/`, `target/`, `*.vsix`, `.stealth-type-test/`.
  - `package.json` defines VS Code extension manifest (`name: "stealth-type"`, `version: "0.1.0"`, `publisher: "b4dman"`, `engines.vscode: "^1.90.0"`, `activationEvents: ["onStartupFinished"]`, `main: "./dist/extension.js"`), commands (`stealthType.toggle`, `stealthType.switchBank`, `stealthType.openMonitor`, `stealthType.type`, `stealthType.blockKey`), keybindings (`alt+r` with `editorTextFocus && !findInputFocussed`, `alt+t` with `editorTextFocus`, plus `backspace`/`deleteLeft`/`enter`/`tab` bound to `stealthType.blockKey` when `stealthType.onInputLine`), and build/test scripts (`compile`, `test`, `package`).
- [ ] **Step 2: Write failing tests in `vscode-ext/test/commentAndFinger.test.ts` using `node:test` + `node:assert/strict`**
  - Verify `getCommentSyntax`: `c`/`cpp`/`typescript`/`rust`/`go` → `{prefix:'//', suffix:''}`; `python`/`shellscript`/`yaml` → `{prefix:'#', suffix:''}`; `sql`/`lua` → `{prefix:'--', suffix:''}`; `matlab`/`latex` → `{prefix:'%', suffix:''}`; `html`/`xml` → `{prefix:'<!-- ', suffix:' -->'}`; `css` → `{prefix:'/* ', suffix:' */'}`; unknown → `{prefix:'//', suffix:''}`.
  - Verify `getFingerInfo`: `'s'` → `{finger:'左2', shiftFinger:null, label:'左2', baseKey:'s'}`; `'j'` → `'右2'`; `' '` → `'右1'`; `'S'` → `{finger:'左2', shiftFinger:'右5', label:'右5+左2', baseKey:'s'}`; `'K'` → `{finger:'右3', shiftFinger:'左1', label:'左1+右3', baseKey:'k'}`; `'!'` → `{finger:'左1', shiftFinger:'右5', label:'右5+左1', baseKey:'1'}`; `','` → `'右3'`; `'.'` → `'右4'`; `'/'` → `'右5'`; `';'` → `'右5'`; `'"'` → `{finger:'右5', shiftFinger:'左1', label:'左1+右5', baseKey:"'"}`.
  - Verify `isPossibleShiftMiss`: `('S','s') === true`, `('!','1') === true`, `('S','d') === false`, `('s','S') === false`.
- [ ] **Step 3: Run test to verify failure**
  - Run: `cd d:\tools\stealth-type\vscode-ext && npm install && npm run test` (expect compile error / missing modules).
- [ ] **Step 4: Implement `commentSyntax.ts` and `fingerMap.ts`**
  - Complete ANSI US keyboard map for printable ASCII `0x20..0x7E` with unshifted/shifted pairs (`1`/`!`, ..., `'`/`"`).
- [ ] **Step 5: Run tests and confirm PASS**
  - Run: `cd d:\tools\stealth-type\vscode-ext && npm test` (expect 0 failures).
- [ ] **Step 6: Commit**
  - `git add -A && git commit -m "chore: scaffold project, contract, comment syntax and finger map"`

---

### Task 2: 8 Built-in Wordbanks & `wordbanks.ts`

**Files:**
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\zh-common.json` (100+ items, verified polyphonic pinyin)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\zh-literature.json` (70+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\zh-tech.json` (60+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\en-common.json` (100+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\en-tech.json` (70+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\punct-zh-en.json` (50+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\numbers-symbols.json` (50+ items)
- Create: `d:\tools\stealth-type\vscode-ext\wordbanks\mixed-all.json` (60+ items)
- Create: `d:\tools\stealth-type\vscode-ext\src\wordbanks.ts`
- Test: `d:\tools\stealth-type\vscode-ext\test\wordbanks.test.ts`

**Interfaces:**
- Produces:
  - `export type TokenKind = 'zh' | 'en' | 'num' | 'punct' | 'space'`
  - `export interface PromptToken { display: string; keys: string; kind: TokenKind }`
  - `export interface WordbankItem { tokens: PromptToken[]; promptText: string; targetText: string; hanziCount: number }`
  - `export interface Wordbank { id: string; name: string; mode: 'zh' | 'en' | 'mixed'; items: WordbankItem[] }`
  - `loadWordbanks(builtinDir: string, userDir?: string): Wordbank[]`
  - `pickRandomBank(banks: Wordbank[], currentId: string | null, rng?: () => number): Wordbank`
  - `pickRandomItem(bank: Wordbank, lastIndex: number, rng?: () => number): { item: WordbankItem; index: number }`
  - `mapZhPunctuation(ch: string): string`

- [ ] **Step 1: Write failing tests in `vscode-ext/test/wordbanks.test.ts`**
  - Verify all 8 built-in banks load with exact IDs (`zh-common`, `zh-literature`, `zh-tech`, `en-common`, `en-tech`, `punct-zh-en`, `numbers-symbols`, `mixed-all`) and minimum item counts (`100/70/60/100/70/50/50/60`).
  - Verify EVERY token in EVERY bank has non-empty `display`, non-empty printable ASCII `keys` matching `/^[\x20-\x7E]+$/`, and `zh` banks have zero forced `space` tokens between Hanzi tokens.
  - Verify `mixed-all` contains `zh`, `en`, `num`, `punct`, and `space` tokens (between adjacent `en`/`num` words).
  - Verify `pickRandomBank` never repeats `currentId` when `banks.length > 1` (run 100 iterations).
  - Verify `normalizeItem` accepts shorthand `{ text: "..." }` for `en` banks and splits into word + `space` tokens for whole-word highlighting.
  - Verify `mapZhPunctuation` maps `，。！？；：、“”‘’（）【】《》、—` to expected ASCII keys.
  - Verify custom JSON loaded from temp `userDir` merges cleanly and ignores malformed files without crashing.
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Author all 8 rich JSON wordbanks and implement `wordbanks.ts`**
  - Carefully verify polyphonic Chinese characters in `zh-*` and `mixed-all` (e.g., `觉得 jue de`, `一行 yi hang`, `长短 chang duan`, `重复 chong fu`, `重要 zhong yao`, `处理 chu li`, `了解 liao jie`, `调优 tiao you`, `因为 yin wei`).
- [ ] **Step 4: Run test to verify PASS**
- [ ] **Step 5: Commit**

---

### Task 3: Core Typing Session Engine & Slot Alignment (`session.ts`, `layout.ts`)

**Files:**
- Create: `d:\tools\stealth-type\vscode-ext\src\layout.ts`
- Create: `d:\tools\stealth-type\vscode-ext\src\session.ts`
- Test: `d:\tools\stealth-type\vscode-ext\test\session.test.ts`

**Interfaces:**
- Consumes: `Wordbank`, `WordbankItem`, `PromptToken`, `getFingerInfo`, `isPossibleShiftMiss`
- Produces:
  - `export type CharState = 'correct' | 'corrected' | 'pending' | 'error'`
  - `export interface VisualSlot { tokenIndex: number; display: string; keys: string; kind: TokenKind; displayWidth: number; slotCh: number; isHighlighted: boolean; gapAfterCh: number }`
  - `export interface KeyCharView { index: number; ch: string; state: CharState; padRightCh: number }`
  - `export interface LineView { slots: VisualSlot[]; visibleKeys: KeyCharView[]; fingerLabel: string; cursorIndex: number; targetLength: number }`
  - `buildLineView(item: WordbankItem, cursorIndex: number, states: CharState[], currentHasError: boolean): LineView`
  - `export interface KeystrokeOutcome { accepted: boolean; ignored: boolean; lineCompleted: boolean; event: KeystrokeEventData; completedLine?: LineCompleteEventData }`
  - `export class TypingSession` (`startLine`, `handleInput`, `getView`, `finishSession`, `switchBank`)

- [ ] **Step 1: Write failing tests in `vscode-ext/test/session.test.ts`**
  - **Way A truncation**: at `cursorIndex = 2` on `"zhezhi"`, `visibleKeys` has length `3` (`z`, `h`, `e`), hiding `zhi`.
  - **In-place retry & colors**: pressing wrong key `'x'` at `'e'` keeps `cursorIndex = 2`, marks index 2 `'error'`, sets `errorCount = 1`, `correctedCount = 0`; pressing `'x'` again keeps `cursorIndex = 2`, `errorCount = 2`; pressing `'e'` advances to `cursorIndex = 3`, marks index 2 `'corrected'` (yellow), `correctedCount = 1`, `firstTryCorrect` decremented by 1 only.
  - **Accuracy formulas**: 4-char line with 3 wrong attempts at index 1 → `totalKeystrokes = 7`, `errorCount = 3`, `correctedCount = 1`, `firstTryCorrect = 3`, `accuracy = 0.75`, `keystrokeAccuracy = 4/7`.
  - **Slot alignment**: `displayWidth` counts CJK/fullwidth chars as `2` and ASCII as `1`; for `{display:'况', keys:'kuang'}` → `slotCh = 5`, `{display:'啊', keys:'a'}` → `slotCh = 2` with `padRightCh = 1` on key `'a'`; `{display:'。', keys:'.'}` → `slotCh = 2` with `padRightCh = 1` on key `'.'`; `mixed` Hanzi-to-English transition adds visual `gapAfterCh = 1` without requiring a space keystroke.
  - **Highlight scope**: `zh` highlights only the single current token; `en`/`num` highlights the whole word token.
  - **Idle pause > 5000ms** *(Review Focus #4)*: mock clock gap `60000ms` between keystrokes clamps contribution to `0ms` (or capped excluded pause), keeping `CPM`/`WPM` realistic.
  - **Multi-char `type` burst & Shift mismatch** *(Review Focus #2)*: passing `"zh"` processes `'z'` then `'h'` sequentially; passing `"s"` when expecting `"S"` logs `possibleShiftMiss: true` and keeps cursor in place; passing non-ASCII Chinese IME char `"中"` is ignored safely without incrementing `errorCount` or advancing cursor (returns `{ ignored: true }`).
  - **Line auto-advance & `Alt+T` mid-session**: completing the last char emits `lineCompleted`; calling `finishSession` returns accurate session summary.
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Implement `layout.ts` and `session.ts`**
- [ ] **Step 4: Run test to verify PASS**
- [ ] **Step 5: Commit**

---

### Task 4: Telemetry (`telemetry.ts`) with `events.jsonl`, `reset-epoch`, and HTTP Push

**Files:**
- Create: `d:\tools\stealth-type\vscode-ext\src\telemetry.ts`
- Test: `d:\tools\stealth-type\vscode-ext\test\telemetry.test.ts`

**Interfaces:**
- Produces:
  - `export interface TelemetryEvent` (discriminated union: `session_start | keystroke | line_complete | session_end`, each with `id`, `ts`, `sessionId`, `epoch`, `type`, and payload fields matching spec §5.4)
  - `export function getDataDir(): string` (`process.env.STEALTH_TYPE_HOME || path.join(os.homedir(), '.stealth-type')`)
  - `export class TelemetryClient` (`enqueue(ev)`, `flush(): Promise<void>`, `getCurrentEpoch(): number`, `dispose(): Promise<void>`)
  - Accepts optional `{ dataDir, flushIntervalMs, batchSize, fetchImpl }` for deterministic testing.

- [ ] **Step 1: Write failing tests in `vscode-ext/test/telemetry.test.ts`**
  - Writes valid newline-delimited JSON lines to `events.jsonl` after `batchSize = 10` or `flush()`.
  - Reads `daemon.json` (`{ port, token }`), sends `POST http://127.0.0.1:<port>/ingest` with `Authorization: Bearer <token>` and JSON array body; silently succeeds when daemon is unreachable or returns error while still keeping `events.jsonl` intact.
  - **`reset-epoch` race** *(Review Focus #5)*: enqueue 3 events at epoch `0`, write `1` to `reset-epoch`, call `flush()` → buffered stale events are discarded, `getCurrentEpoch()` updates to `1`, `events.jsonl` receives zero stale lines; subsequent events use `epoch: 1`.
  - Concurrent `flush()` calls never drop or interleave partial lines.
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Implement `telemetry.ts`**
- [ ] **Step 4: Run test to verify PASS**
- [ ] **Step 5: Commit**

---

### Task 5: VS Code Integration (`anchorTracker.ts`, `renderer.ts`, `keyCapture.ts`, `extension.ts`) & `.vsix` Package

**Files:**
- Create: `d:\tools\stealth-type\vscode-ext\src\anchorTracker.ts`
- Create: `d:\tools\stealth-type\vscode-ext\src\renderer.ts`
- Create: `d:\tools\stealth-type\vscode-ext\src\keyCapture.ts`
- Create: `d:\tools\stealth-type\vscode-ext\src\extension.ts`
- Create: `d:\tools\stealth-type\vscode-ext\esbuild.mjs`
- Test: `d:\tools\stealth-type\vscode-ext\test\anchorTracker.test.ts`

**Interfaces:**
- Consumes: `getCommentSyntax`, `loadWordbanks`, `pickRandomBank`, `pickRandomItem`, `TypingSession`, `LineView`, `TelemetryClient`
- Produces: packaged `d:\tools\stealth-type\vscode-ext\stealth-type-0.1.0.vsix`

- [ ] **Step 1: Write failing tests in `vscode-ext/test/anchorTracker.test.ts`**
  - Verify `computeAnchorLine(activeLine, lineCount)` rejects `activeLine + 2 >= lineCount` *(Review Focus #1)*.
  - Verify `applyLineDelta(promptLine, changes)`: insertion above `promptLine` shifts both `promptLine` and `inputLine` down; deletion above shifts up (clamped to `>= 0`); edits below do not shift; deleting the anchor line itself signals `invalidated: true`.
  - Verify `isCursorOnInputLine(editorMatches, activeLine, inputLine, selectionCount, isSelectionEmpty)` returns `true` only when exact match and empty single caret on `inputLine`.
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Implement `anchorTracker.ts`, `renderer.ts`, `keyCapture.ts`, `extension.ts`, and `esbuild.mjs`**
  - `renderer.ts`: pre-allocate ordered `TextEditorDecorationType` pools (e.g., 160 slot types for Line 1 tokens + 200 slot types for Line 2 characters + prefix/finger types) so multiple `after` attachments render in **guaranteed strict left-to-right order** with individual `backgroundColor`, `color`, `width`, `margin`, `textDecoration`. Zero `[]`/`【】`. Detect `window.activeColorTheme.kind` and pick warm-light-friendly (`#d8f5d0`, `#fde6b0`, `#cde4ff`, `#ffd4d8`, prompt highlight `#e6f0ff`) vs dark-mode low-saturation palette. For non-empty lines, append leading space + comment prefix after `line.text.length`; for blank/whitespace-only lines, inherit `anchorLine` leading indentation.
  - `keyCapture.ts`: register `type` command — when `!isOnInputLine()` immediately `return vscode.commands.executeCommand('default:type', args)`; when active on Line `L+2` route `args.text` to `TypingSession`, render update, enqueue telemetry, and block `backspace`/`deleteLeft`/`enter`/`tab` via `stealthType.blockKey`.
  - `extension.ts`: wire `Alt+R` (`stealthType.toggle`), `Alt+T` (`stealthType.switchBank` — ends old session & starts new session when active), status bar item (`ST · 词库名 · CPM`, click quick-pick for toggle / switch bank / launch `stealth-type-monitor.exe`), tab-switch suspend/resume, close-doc auto-end. Zero document edits anywhere!
- [ ] **Step 4: Compile, run all unit tests, bundle via esbuild, and package `.vsix`**
  - Run: `cd d:\tools\stealth-type\vscode-ext && npm test && npm run build && npx @vscode/vsce package --no-dependencies`
  - Expected: `stealth-type-0.1.0.vsix` created cleanly, all tests PASS.
- [ ] **Step 5: Commit**

---

### Task 6: Tauri 2 + React/Vite Monitor Scaffold, App Icon & SQLite Layer (`db.rs`)

**Files:**
- Create: `d:\tools\stealth-type\monitor-app\package.json`
- Create: `d:\tools\stealth-type\monitor-app\vite.config.ts`
- Create: `d:\tools\stealth-type\monitor-app\tsconfig.json`
- Create: `d:\tools\stealth-type\monitor-app\index.html`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\Cargo.toml`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\tauri.conf.json`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\capabilities\default.json`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\build.rs`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\icons\icon.ico` (plus `32x32.png`, `128x128.png` generated from a crisp Apple-style minimalist SVG icon)
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\src\db.rs`

**Interfaces:**
- Produces:
  - `pub struct AppDb` (mutex-guarded `rusqlite::Connection` opening `<data_dir>/stats.db`)
  - Schema tables `meta`, `sessions`, `keystrokes`, `lines` + indexes per spec §5.5
  - `pub fn get_data_dir() -> PathBuf` (respects `STEALTH_TYPE_HOME`)
  - `pub fn get_meta(&self, key: &str) -> Result<Option<String>>`
  - `pub fn set_meta(&self, key: &str, value: &str) -> Result<()>`
  - `pub fn clear_all(&self) -> Result<u64>` (clears tables, resets offset to 0, increments `reset_epoch`)

- [ ] **Step 1: Write unit tests inside `db.rs` (`#[cfg(test)]`)**
  - Test schema creation idempotency, `meta` get/set, and `clear_all` clearing all 3 data tables, resetting `events_offset = "0"`, and incrementing `reset_epoch` monotonically.
- [ ] **Step 2: Scaffold `monitor-app/` (`package.json`, `src-tauri/Cargo.toml`, `tauri.conf.json`, icons)**
  - Crates: `tauri = "2"`, `tauri-plugin-single-instance = "2"`, `tauri-plugin-autostart = "2"`, `rusqlite = { version = "0.32", features = ["bundled"] }`, `serde`, `serde_json`, `tiny_http`, `uuid`, `chrono`, `dirs`.
  - Disable external network calls; set window title `StealthType`, default `1180x760`, min `920x620`, tray icon enabled.
- [ ] **Step 3: Implement `db.rs` and run `cargo test --lib db`**
  - Verify PASS.
- [ ] **Step 4: Commit**

---

### Task 7: Event Ingestor & `127.0.0.1` Live HTTP Server (`ingest.rs`)

**Files:**
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\src\ingest.rs`
- Modify: `d:\tools\stealth-type\monitor-app\src-tauri\Cargo.toml` (if needed)

**Interfaces:**
- Consumes: `AppDb`, `get_data_dir()`
- Produces:
  - `pub fn ingest_events_batch(db: &AppDb, raw_events: &[serde_json::Value]) -> Result<usize>`
  - `pub fn poll_jsonl(db: &AppDb, data_dir: &Path) -> Result<usize>`
  - `pub fn write_reset_epoch(data_dir: &Path, epoch: u64) -> Result<()>`
  - `pub fn clear_history_atomic(db: &AppDb, data_dir: &Path) -> Result<u64>`
  - `pub fn start_http_server(db: Arc<AppDb>, data_dir: PathBuf, app_handle: Option<AppHandle>) -> Result<(u16, String)>` (writes `daemon.json`, cleans up on drop/exit)

- [ ] **Step 1: Write unit tests inside `ingest.rs` (`#[cfg(test)]`)**
  - Idempotent ingestion: ingesting same `id` twice counts 1 row (`INSERT OR IGNORE`).
  - Partial EOF line *(Review Focus #3)*: write `{"id":"1",...}\n{"id":"2","ts":` (no trailing `\n`) → ingests only `"1"`, offset stops right before `{"id":"2"`; append rest + `\n` → next poll ingests `"2"`.
  - Corrupt complete line *(Review Focus #3)*: `{bad json}\n{"id":"3",...}\n` → skips corrupt line, ingests `"3"`, advances offset cleanly.
  - Truncated file *(Review Focus #3)*: shrink `events.jsonl` below stored `events_offset` → resets offset to `0` and ingests new lines.
  - `clear_history_atomic` *(Review Focus #5)*: clears DB, truncates `events.jsonl` to 0 bytes, increments `reset-epoch` file, and rejects subsequent stale event with `epoch < current_epoch`.
  - HTTP server test: rejects missing/wrong Bearer token with `401`; accepts valid token `POST /ingest` and returns `200` + inserts rows.
- [ ] **Step 2: Implement `ingest.rs`**
- [ ] **Step 3: Run `cargo test ingest` and verify PASS**
- [ ] **Step 4: Commit**

---

### Task 8: Stats Aggregation (`stats.rs`), Tauri IPC Commands, Tray & Single-Instance (`lib.rs`, `main.rs`)

**Files:**
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\src\stats.rs`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\src\lib.rs`
- Create: `d:\tools\stealth-type\monitor-app\src-tauri\src\main.rs`

**Interfaces:**
- Consumes: `AppDb`, `ingest::*`
- Produces Tauri commands:
  - `get_overview(range_days: u32)` → today keystrokes/duration/avgCpm/avgWpm/accuracy/streak/dailyGoal/activeSession/trendSeries/heatmap365
  - `get_finger_key_stats(range_days: Option<u32>)` → per-key stats (ANSI keys, count, errorRate, firstTryRate, avgLatencyMs, finger), 10-finger stats (`左1`..`左5`/`右1`..`右5`), shift combo stats (`shiftFinger`, count, errorCount, possibleShiftMissCount)
  - `get_wordbank_stats()` → 8+ bank summaries + top missed chars/words
  - `get_sessions(limit: u32, offset: u32)` & `get_session_detail(session_id: String)` → lines breakdown (`firstTryCorrect`, `correctedCount`, `errorCount`, `accuracy`, `keystrokeAccuracy`, `cpm`, `wpm`)
  - `get_settings()` / `update_settings(settings)` (theme, dailyGoalChars, dailyGoalMinutes, closeToTray, autostart)
  - `open_data_dir()` / `export_data(format: String, dest_path: String)` / `backup_db(dest_path: String)` / `clear_history()`

- [ ] **Step 1: Write unit tests inside `stats.rs` (`#[cfg(test)]`)**
  - Verify streak calculation (consecutive days ending today or yesterday, breaks on gap).
  - Verify 10-finger aggregation attributes shifted targets (`expected='S'`, `finger='左2'`, `shift_finger='右5'`) to `左2` in main finger stats and records `possible_shift_miss` separately in shift stats.
  - Verify `get_overview`, `get_wordbank_stats`, and `get_session_detail` return exact computed figures on seeded synthetic data.
- [ ] **Step 2: Implement `stats.rs`, `lib.rs`, `main.rs`**
  - Register `tauri-plugin-single-instance`, `tauri-plugin-autostart`, tray menu (`显示主窗口` / `打开数据目录` / `退出`), close-to-tray behavior when `closeToTray === true`, 1s background `events.jsonl` poller emitting `stats-updated`, and `daemon.json` cleanup on app exit.
- [ ] **Step 3: Run `cargo test` (all Rust tests) and verify PASS**
- [ ] **Step 4: Commit**

---

### Task 9: Apple-Aesthetic Offline React Frontend (`monitor-app/src/`)

**Files:**
- Create: `d:\tools\stealth-type\monitor-app\src\styles\theme.css`
- Create: `d:\tools\stealth-type\monitor-app\src\types.ts`
- Create: `d:\tools\stealth-type\monitor-app\src\api.ts` (Tauri invoke wrapper + graceful mock preview when inspecting outside Tauri)
- Create: `d:\tools\stealth-type\monitor-app\src\components\Sidebar.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\components\ActivityRing.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\components\TrendChart.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\components\Heatmap365.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\components\KeyboardHeatmap.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\views\OverviewView.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\views\FingersKeysView.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\views\WordbanksView.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\views\HistoryView.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\views\SettingsView.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\App.tsx`
- Create: `d:\tools\stealth-type\monitor-app\src\main.tsx`

**Interfaces:**
- Consumes: Tauri IPC commands from Task 8 + `stats-updated` event

- [ ] **Step 1: Build design system (`theme.css`) & typed API client (`types.ts`, `api.ts`)**
  - Apple System Light (`#F5F5F7` canvas, `#FFFFFFCC` frosted cards, `#007AFF`/`#34C759`/`#FF9500`/`#FF3B30`) & Dark (`#0E0E10` canvas, `#1C1C1ECC` frosted cards), hairline borders, 18px radius, `tabular-nums`, smooth cubic-bezier transitions, zero external fonts/CDNs.
- [ ] **Step 2: Build custom crisp SVG visualization components (`ActivityRing`, `TrendChart`, `Heatmap365`, `KeyboardHeatmap`)**
  - Hover tooltips, smooth cubic curves, animated progress ring, ANSI keyboard heatmap with error-rate / latency toggle and finger badges (`左1`–`左5` / `右1`–`右5`).
- [ ] **Step 3: Build all 5 views (`Overview`, `FingersKeys`, `Wordbanks`, `History`, `Settings`) and `App.tsx`**
  - Listen to Tauri `stats-updated` event and refresh active view smoothly; include live session status capsule on Overview; History click-to-expand per-line breakdown; Settings with two-step Clear History confirmation, theme switch (跟随系统 / 浅色 / 深色), daily goal inputs, export/backup buttons, autostart & close-to-tray toggles.
- [ ] **Step 4: Lint and build frontend**
  - Run: `cd d:\tools\stealth-type\monitor-app && npm install && oxlint src && npm run build`
  - Expected: zero errors.
- [ ] **Step 5: Commit**

---

### Task 10: End-to-End Packaging, Installation & Verification

**Files:**
- Verify: `d:\tools\stealth-type\vscode-ext\stealth-type-0.1.0.vsix`
- Verify: `d:\tools\stealth-type\monitor-app\src-tauri\target\release\stealth-type-monitor.exe`

- [ ] **Step 1: Build release Tauri `.exe`**
  - Run: `cd d:\tools\stealth-type\monitor-app && npx @tauri-apps/cli build --no-bundle` (or `cargo build --release --manifest-path src-tauri/Cargo.toml` with frontend `dist` embedded)
  - Expected: `src-tauri\target\release\stealth-type-monitor.exe` exists; record exact size.
- [ ] **Step 2: Run full automated test suites**
  - `cd d:\tools\stealth-type\vscode-ext && npm test`
  - `cd d:\tools\stealth-type\monitor-app\src-tauri && cargo test`
  - Expected: 100% pass.
- [ ] **Step 3: Install VS Code extension `.vsix`**
  - Run: `code --install-extension d:\tools\stealth-type\vscode-ext\stealth-type-0.1.0.vsix --force`
  - Verify `b4dman.stealth-type` appears in `code --list-extensions`.
- [ ] **Step 4: End-to-end smoke test with isolated `STEALTH_TYPE_HOME`**
  - Seed synthetic `events.jsonl` across all 8 banks + Shift misses + idle pause + multi-day streak, launch `stealth-type-monitor.exe` with `STEALTH_TYPE_HOME`, verify:
    1. `stats.db` created and populated automatically;
    2. `daemon.json` written and live `POST /ingest` updates `stats.db` immediately (and bad token returns 401);
    3. Restarting monitor does not duplicate rows;
    4. Window renders cleanly in both Light and Dark mode (inspect via screenshot or Windows screenshot tool if available);
    5. Clean up temporary test directory and stop test process afterward.
- [ ] **Step 5: Final git status check & concise handover summary with clickable links**
