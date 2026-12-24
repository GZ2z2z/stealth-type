# StealthType Cross-Process Contract (v0.5.0)

Both the VS Code extension (`vscode-ext/`) and the Windows desktop app (`monitor-app/`, combining Standalone Practice Studio + Analytics Monitor) share a single local data directory and unified event schema.

## 1. Shared Data Directory

Default path: `%USERPROFILE%\.stealth-type\` (overridable via environment variable `STEALTH_TYPE_HOME`).

| Path | Owner / Access | Description |
| --- | --- | --- |
| `events.jsonl` | Written by `vscode-ext` & `monitor-app`; read by both | Append-only UTF-8 (`\n`-delimited) JSONL event journal. `monitor-app` polls new `\n`-terminated lines incrementally into `stats.db` and also mirrors local Practice Studio events here so `vscode-ext` shares weakness/SRS history. **Never truncated** except on explicit `clear_history`. |
| `daemon.json` | Written/removed by `monitor-app`; read by `vscode-ext` | `{ "port": 37821, "token": "<32-hex-uuid>" }` written atomically (`daemon.json.tmp` → rename) while `monitor-app` is running; removed on exit only if `token` matches. |
| `reset-epoch` | Written by `monitor-app`; read by `vscode-ext` | Plain non-negative integer string (`0`, `1`, ...). Atomically incremented (`reset-epoch.tmp` → rename) when `monitor-app` clears history so stale in-flight buffers never resurrect deleted rows. |
| `stats.db` (+ `-wal`, `-shm`) | Owned exclusively by `monitor-app` | SQLite database (`journal_mode=WAL`, `busy_timeout=5000`, `synchronous=NORMAL`). Tracks `meta` (`reset_epoch`, `events_offset`, settings), `sessions`, `keystrokes`, and `lines`. |
| `wordbanks/*.json` | User-supplied; scanned by **both** `vscode-ext` & `monitor-app` | Optional custom wordbank packs (see §6). Overrides built-in banks on matching `id`; malformed files are ignored; `"weak-drill"` is reserved. |
| `exports/` | Written by `monitor-app` | User-exported session reports (`stealth-type-report-<timestamp>.{csv,json}`). |
| `backups/` | Written by `monitor-app` | Consistent SQLite snapshots (`stats-<timestamp>.db`) created via parameterized `VACUUM INTO`. |

## 2. Dual Ingestion Paths & Security

### A. VS Code Extension → `events.jsonl` + HTTP `POST /ingest`
1. `vscode-ext` buffers events and appends them to `events.jsonl` (durable path).
2. If `daemon.json` exists, `vscode-ext` best-effort pushes the same batch to `http://127.0.0.1:<port>/ingest` (default port `37821`, falling back to an ephemeral loopback port `127.0.0.1:0`).
3. **Request format**:
   - `Content-Type: application/json`
   - `Authorization: Bearer <token>` (verified with constant-time comparison)
   - Body: JSON array `TelemetryEvent[]` (single `TelemetryEvent` object also accepted)
4. **Hardening & Status Codes**:
   - Loopback-only (`127.0.0.1`).
   - Rejects requests carrying a non-empty `Origin` header with `403 Forbidden`.
   - Enforces max body size **2 MiB** and max batch size **5,000 events** (both return `413 Payload Too Large`).
   - Responses: `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `413 Payload Too Large`, `500 Internal Server Error`.
5. **Offline catch-up (`poll_jsonl`)**:
   - `monitor-app` polls `events.jsonl` in bounded chunks, consuming only complete `\n`-terminated lines, and commits `meta.events_offset` in the **same SQLite transaction** as the inserted events. If the file shrinks (truncation), offset resets to `0`.

### B. Desktop Standalone Practice Studio → Tauri IPC `ingest_local_events`
1. `monitor-app` Practice Studio emits the exact same `TelemetryEvent` schema with `languageId: "stealthtype-studio"` via Tauri IPC `ingest_local_events(events)`.
2. The frontend omits `epoch` (`epoch` is optional/nullable on local IPC) so the Rust backend stamps the live `reset_epoch` inside `db.io_lock` + SQLite transaction.
3. Under `db.io_lock`, the backend persists the stamped batch into `stats.db` **and** appends the same JSONL lines to `events.jsonl` so `vscode-ext`'s bounded tail reader observes desktop practice errors. Subsequent `poll_jsonl` scans pass over these lines with **0 changes** and **0 spurious `stats-updated` events** thanks to idempotent inserts and diff-guarded upserts.

### C. Idempotency & `reset-epoch` Clear Contract
- Epoch check (`ev.epoch < current_epoch` → drop) runs **inside** the DB lock/transaction to prevent TOCTOU races with `clear_history`.
- `clear_history` atomically (under `db.io_lock`): wipes `keystrokes`, `lines`, `sessions`; resets `events_offset = 0`; bumps `reset_epoch` in SQLite; truncates `events.jsonl`; and writes the new integer to `reset-epoch`.
- Deduplication: `keystroke` and `line_complete` use `INSERT OR IGNORE` keyed by `id`; `session_start` and `session_end` upsert by `sessionId` with `WHERE` change guards so duplicate replays return 0 SQLite changes.

## 3. Event Schema

Every `TelemetryEvent` shares the common envelope:
- `id`: `string` — unique event UUID
- `ts`: `number` — Unix epoch milliseconds
- `sessionId`: `string` — session UUID
- `epoch`: `number` — non-negative integer matching `reset-epoch` (optional/omitted on local IPC `ingest_local_events`, stamped by Rust backend)
- `type`: `"session_start" | "keystroke" | "line_complete" | "session_end"`

### `session_start`
Emitted **lazily on the first keystroke** of a session (preventing 0-keystroke ghost sessions):
- `bankId`: `string` — wordbank ID (e.g. `"num-pure"`, `"zh-common"`, `"weak-drill"`, or custom ID)
- `bankName`: `string` — canonical display name (see §6)
- `languageId`: `string` — VS Code `document.languageId` (e.g. `"typescript"`, `"c"`) or `"stealthtype-studio"` for desktop Practice Studio

### `keystroke`
- `bankId`: `string`
- `lineId`: `string` — unique line attempt UUID
- `idx`: `number` — 0-based cursor index in `targetText`
- `expected`: `string` — single printable ASCII char (`0x20-0x7E`)
- `actual`: `string` — single printable ASCII char actually typed
- `correct`: `boolean` — `actual === expected`
- `wasCorrected`: `boolean` — `true` if `correct` after a prior error at `idx` on this line
- `finger`: `FingerCode` — base target finger (always credited in 10-finger stats)
- `shiftFinger`: `FingerCode | null` — opposite-hand Shift finger (`"左1"` or `"右5"`) when `expected` is shifted, else `null`
- `possibleShiftMiss`: `boolean` — `true` when `expected` is shifted and `actual` equals its unshifted base key
- `latencyMs`: `number` — ms since previous keystroke on this line, capped at `5000` ms (`0` on first key or after an idle pause `> 5000` ms; Backspace updates `lastKeyTs` so correction pauses do not inflate latency)
- `tokenText?`: `string` — prompt token `display` covering `idx` (omitted for `"space"` tokens); persisted to `keystrokes.token_text` for per-word SRS mastery
- `bigram?`: `string` — 2-char ASCII expected transition `${prevExpected}${expected}` (omitted at `idx === 0`)
- `sameFinger`: `boolean` — `true` when `idx > 0`, neither expected char is `' '`, and both share the same base `finger`

### `line_complete`
- `bankId`: `string`
- `lineId?`: `string` — matches `keystroke.lineId` (stored in `lines.line_id`; falls back to `id` for legacy pre-v0.5 rows)
- `promptText`: `string` — full display prompt (Hanzi/punctuation/ASCII)
- `targetText`: `string` — full ASCII keystroke sequence
- `charCount`: `number` — `targetText.length`
- `hanziCount`: `number` — count of CJK Unified Ideographs (`U+4E00..U+9FFF`) in `promptText`
- `totalKeystrokes`: `number` — total accepted + error keystrokes typed on this line (excluding Backspace)
- `errorCount`: `number` — total wrong keystrokes on this line
- `correctedCount`: `number` — count of distinct indices in `targetText` that had at least one error before being fixed
- `durationMs`: `number` — sum of active inter-key intervals (`<= 5000` ms each)
- `cpm`: `number` — `round((charCount * 60000 / durationMs) * 10) / 10` (`0` if `charCount <= 0` or `durationMs < 200`)
- `wpm`: `number` — `round((cpm / 5) * 10) / 10`
- `accuracy`: `number` — first-try accuracy `max(0, charCount - correctedCount) / charCount` (`[0, 1]`)
- `keystrokeAccuracy`: `number` — `charCount / totalKeystrokes` (`[0, 1]`)
- `avgErrorLagChars`: `number` — average characters typed past an error before pressing Backspace (`0` if no backspaced errors; persisted in `lines.avg_error_lag`)

### `session_end`
- `durationMs`: `number` — total active session duration (including any partial or unfixed-end active line)
- `totalChars`: `number` — total matched characters completed across finished + partial lines
- `totalKeystrokes`: `number`
- `errorCount`: `number`
- `correctedCount`: `number`
- `avgCpm`: `number`
- `avgWpm`: `number`
- `accuracy`: `number` — first-try accuracy `max(0, totalChars - correctedCount) / attemptedDistinctChars` (never reports `1.0` when `errorCount > 0`)
- `keystrokeAccuracy`: `number` — `totalChars / totalKeystrokes`

## 4. Finger Codes & Ergonomic Conventions

`FingerCode` enum (left-to-right 10-finger numbering):
- Left hand: `"左1"` (pinky), `"左2"` (ring), `"左3"` (middle), `"左4"` (index), `"左5"` (thumb / alternate)
- Right hand: `"右1"` (thumb, default Space), `"右2"` (index), `"右3"` (middle), `"右4"` (ring), `"右5"` (pinky)

Shift alternation rule:
- Left-hand shifted keys (`~!@#$%QWERTASDFGZXCVB`) use **Right Shift** (`shiftFinger: "右5"`).
- Right-hand shifted keys (`^&*()_+YUIOP{}|HJKL:"NM<>?`) use **Left Shift** (`shiftFinger: "左1"`).

## 5. Weakness Engine, SRS Graduation & IPC Extensions

- **Per-Word-Occurrence SRS Mastery (`weak-drill`)**: Both `vscode-ext/src/weakness.ts` and `monitor-app/src-tauri/src/wordbanks.rs` evaluate mastery **per word occurrence** (grouped by session/line/token span), never per single keystroke. An occurrence increments `cleanStreak` only when all keystrokes in that occurrence satisfy `correct && !wasCorrected`; any error resets `cleanStreak = 0`. A previously missed word graduates once `cleanStreak >= 3`.
- **Desktop Analytics → Practice IPC Fields**:
  - `PrescriptionStep` includes optional `targetBankId?: string` so Overview prescription cards launch Practice Studio directly on the recommended bank, with step minutes scaled proportionally to `dailyGoalMinutes`.
  - `WordbankData` returned by `get_wordbank_items` includes optional `description?: string`, carrying the fresh `weak-drill` weakness summary without an extra `list_wordbanks` IPC roundtrip.

## 6. Wordbank JSON Schema & Single Source of Truth

`vscode-ext/wordbanks/*.json` (16 built-in banks) is the **single source of truth**. `monitor-app/scripts/sync_wordbanks.py` validates every invariant and generates compact normalized JSON with tone-marked Unicode pinyin into `monitor-app/src-tauri/wordbanks/*.json` (embedded via Rust `include_str!`):

```bash
uv run monitor-app/scripts/sync_wordbanks.py          # validate & sync
uv run monitor-app/scripts/sync_wordbanks.py --check  # read-only parity & invariant check
```

### Canonical Built-in Bank IDs & Names (16 static / 7,080 items + 1 dynamic)
`num-pure` (`纯数字`, `en`, 240), `sym-pure` (`纯符号`, `en`, 240), `num-ladder` (`数字回弹`, `en`, 200), `pinky-symbols` (`右小指符号`, `en`, 200), `right-shift` (`右 Shift`, `en`, 200), `left-shift` (`左 Shift`, `en`, 200), `weak-drill` (`强化弱项`, `mixed`, dynamic), `zh-common` (`中文常用`, `zh`, 500), `zh-words` (`中文高频词`, `zh`, 1,000), `zh-literature` (`诗词成语`, `zh`, 750), `zh-tech` (`中文技术`, `zh`, 350), `en-common` (`英文常用`, `en`, 450), `en-words` (`英文高频词`, `en`, 1,000), `en-tech` (`英文编程`, `en`, 350), `punct-zh-en` (`标点符号`, `mixed`, 450), `numbers-symbols` (`数字与符号`, `en`, 500), `mixed-all` (`综合混打`, `mixed`, 450).

### Custom Wordbank Format (`%USERPROFILE%\.stealth-type\wordbanks\*.json`)
```json
{
  "id": "my-custom-bank",
  "name": "自定义词库",
  "mode": "en",
  "items": [
    { "text": "const result = parse(input);" },
    {
      "tokens": [
        { "display": "测", "keys": "ce", "kind": "zh", "pinyin": "cè" },
        { "display": "试", "keys": "shi", "kind": "zh", "pinyin": "shì" },
        { "display": "。", "keys": ".", "kind": "punct" }
      ]
    }
  ]
}
```
- `mode`: `"zh" | "en" | "mixed"`
- `kind`: `"zh" | "en" | "num" | "punct" | "space"` (auto-inferred if omitted)
- `keys`: MUST contain strictly printable US-ANSI ASCII (`0x20-0x7E`); omitted `keys` auto-map Chinese punctuation via `ZH_PUNCT_MAP` (`，→,`, `。→.`, `！→!`, `？→?`, `；→;`, `：→:`, `、→\`, `（→(`, `）→)`, `“”→"`, `‘’→'`, `—–→-`, `…·→.`, `《→<`, `》→>`, `【「『→[`, `】」』→]`, `￥→$`, `\u3000→ `).
- `pinyin` (optional): tone-marked Unicode NFC string for desktop Practice Studio stacked Chinese display; normalized character length (excluding spaces) must match `keys.length`.
- Built-in bank length safety bounds enforced by `sync_wordbanks.py`: `tokens.length <= 120`, `targetText.length <= 75`, VS Code layout width `<= 75ch`.
