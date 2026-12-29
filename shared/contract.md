# StealthType Cross-Process & Cloud Sync Contract (v1.4.3)

StealthType consists of three cooperating components sharing a unified telemetry event schema, progression/gamification model, and 16 built-in curated wordbanks (7,080 items, plus 25 expansion banks backed by seven shared data files):
1. **VS Code Extension (`vscode-ext/`, v0.6.5)** — zero-edit comment-disguised typing trainer.
2. **Windows Desktop Studio & Monitor (`monitor-app/`, v1.4.3)** — standalone Practice Studio (Zen mode, global shortcuts, timed sprint, 3-heart survival, PB ghost/pacing cursor, English TTS & dictation, AutoCoach 2.0), analytics & gamification hub, local SQLite store, built-in SSH encrypted tunnel (with Windows Job Object lifecycle cleanup), and remote sync client.
3. **Windows-Native Remote Cloud Sync Server (`sync-server/`, v1.4.3)** — standalone Rust HTTP + SQLite server (`stealth-type-server.exe`) designed for multi-PC synchronization over an encrypted OpenSSH local port-forward tunnel.

---

## 1. Local Shared Data Directory (`vscode-ext` ↔ `monitor-app`)

Default path: `%USERPROFILE%\.stealth-type\` (overridable via environment variable `STEALTH_TYPE_HOME`).

| Path | Owner / Access | Description |
| --- | --- | --- |
| `events.jsonl` | Written by `vscode-ext` & `monitor-app`; read by both | Append-only UTF-8 (`\n`-delimited) JSONL event journal with **automatic safe rotation** once file size exceeds threshold (preserving active unread tail / resetting committed offset cleanly). `monitor-app` polls new `\n`-terminated lines incrementally into `stats.db` and mirrors local Practice Studio events here so `vscode-ext` shares weakness/SRS history. |
| `daemon.json` | Written/removed by `monitor-app`; read by `vscode-ext` | `{ "port": 37821, "token": "<32-hex-uuid>" }` written atomically (`daemon.json.tmp` → rename) while `monitor-app` is running; removed on exit only if `token` matches. |
| `reset-epoch` | Written by `monitor-app`; read by `vscode-ext` | Plain non-negative integer string (`0`, `1`, ...). Atomically incremented (`reset-epoch.tmp` → rename) when `monitor-app` clears history so stale in-flight buffers never resurrect deleted rows. |
| `stats.db` (+ `-wal`, `-shm`) | Owned exclusively by `monitor-app` | SQLite database (`auto_vacuum=INCREMENTAL`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `cache_size=-16000`, `temp_store=MEMORY`, `wal_autocheckpoint=1000`). Stores `meta`, `sessions`, `keystrokes`, `lines`, `checkins`, `claimed_rewards`, `unlocked_items`, `equipped_items`, `rank_exams`, `exam_tickets`, and `sync_outbox`. |
| `wordbanks/*.json` | User-supplied; scanned by **both** `vscode-ext` & `monitor-app` | Optional custom wordbank packs (see §8). Overrides built-in banks on matching `id`; malformed files are ignored; `"weak-drill"` (and internal `"__auto__"`) are reserved. |
| `exports/` | Written by `monitor-app` | User-exported session reports (`stealth-type-report-<YYYYMMDD-HHMMSS-mmm>.{csv,json}`). |
| `backups/` | Written by `monitor-app` | Consistent SQLite snapshots (`stats-<YYYYMMDD-HHMMSS-mmm>.db`) created via parameterized `VACUUM INTO ?1` with `meta.sync_token` scrubbed before return. |

---

## 2. Local Ingestion Paths & Security

### A. VS Code Extension → `events.jsonl` + Local HTTP `POST /ingest`
1. `vscode-ext` buffers events and appends them to `events.jsonl` (durable path).
2. If `daemon.json` exists, `vscode-ext` best-effort pushes the same batch to `http://127.0.0.1:<port>/ingest` (default port `37821`, falling back to ephemeral `127.0.0.1:0`).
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
   - `monitor-app` streams `events.jsonl` in 512 KiB chunks (2 MiB corrupt-line guard), consuming only complete `\n`-terminated lines, and commits `meta.events_offset` in the **same SQLite transaction** as the inserted events. If the file shrinks (truncation), offset resets to `0`.

### B. Desktop Standalone Practice Studio → Tauri IPC `ingest_local_events`
1. `monitor-app` Practice Studio emits the exact same `TelemetryEvent` schema with `languageId: "stealthtype-studio"` via Tauri IPC `ingest_local_events(events)`.
2. The frontend omits `epoch` (`epoch` is optional/nullable on local IPC) so the Rust backend stamps the active `reset_epoch` inside `db.io_lock` + SQLite transaction.
3. Under `db.io_lock`, the backend persists the stamped batch into `stats.db`, queues each newly inserted event into `sync_outbox` (in the same SQLite transaction **only when cloud sync is enabled**; acknowledged rows are automatically pruned after push confirmation), and appends the JSONL lines to `events.jsonl` so `vscode-ext`'s bounded tail reader observes desktop practice errors. Subsequent `poll_jsonl` scans pass over these lines with **0 changes** and **0 spurious `stats-updated` events** thanks to `INSERT OR IGNORE` and diff-guarded `ON CONFLICT` upserts.

### C. Idempotency & `reset-epoch` Clear Contract
- Epoch check (`ev.epoch != current_epoch` or not a valid `u64 <= i64::MAX` → drop) runs **inside** the DB lock/transaction to prevent TOCTOU races with `clear_history`.
- `clear_history` atomically (under `db.io_lock`): wipes `keystrokes`, `lines`, `sessions`, `checkins`, `claimed_rewards`, `rank_exams`, `exam_tickets`, and `sync_outbox`; resets `events_offset = 0`, `sync_last_pushed_seq = 0`, `sync_last_pulled_seq = 0`; advances **both** `reset_epoch` (in SQLite and `reset-epoch` file) **and** `growth_started_at = max(now, old + 1)`; settles preserved `unlocked_items` + `consumable_spent` (`meta.coins_spent`) into `growth_coin_credit` so post-clear balance starts cleanly at `0` and newly earned coins are immediately spendable; and truncates `events.jsonl`. Remote sync connection config (`sync_server_url`, `sync_token`, `sync_device_id`, `sync_device_name`) and vault unlocks/equips (`unlocked_items`, `equipped_items`, `meta.coins_spent`) are preserved.
- Deduplication: `keystroke` and `line_complete` use `INSERT OR IGNORE` keyed by `id`; `session_start` and `session_end` upsert by `sessionId` with `WHERE` change guards so duplicate replays return 0 SQLite changes.

---

## 3. Telemetry Event Schema

Every `TelemetryEvent` shares the common envelope:
- `id`: `string` — unique event UUID
- `ts`: `number` — Unix epoch milliseconds
- `sessionId`: `string` — session UUID
- `epoch`: `number` — non-negative integer matching `reset-epoch` (optional/omitted on local IPC `ingest_local_events`, stamped by Rust backend)
- `type`: `"session_start" | "keystroke" | "line_complete" | "session_end"`

### `session_start`
Emitted **lazily on the first keystroke** of a session (preventing 0-keystroke ghost sessions):
- `bankId`: `string` — wordbank ID (e.g. `"num-pure"`, `"zh-common"`, `"weak-drill"`, or custom ID)
- `bankName`: `string` — canonical display name (see §8)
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
- `cpm`: `number` — `round((effectiveChars * 60000 / durationMs) * 10) / 10` with `effectiveChars = charCount > 1 ? charCount - 1 : charCount` (`0` if `charCount <= 0` or `durationMs < 200`; see §3.A)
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

### A. Cross-Engine Scoring Specification
- **Active typing speed (`effectiveChars`)**: Desktop (`SessionEngine`), VS Code (`TypingSession.calcEffectiveCpm`), Analytics Overview, and Rank Exams all compute CPM against measurable inter-key intervals:
  - `effectiveChars(chars, lineCount) = chars > lineCount ? chars - lineCount : chars`
  - `cpm = round((effectiveChars * 60000 / durationMs) * 10) / 10` (`0` when `chars <= 0`, `durationMs < 200`, or non-finite input)
  - `wpm = round((cpm / 5) * 10) / 10`
  - For live and summary averages across multiple lines, `lineCount` counts each line contributing matched characters (so the unmeasured `0ms` first keystroke of each line never inflates speed).
  - Reference parity benchmarks: `4 × 20-char` lines at `620ms` intervals → **`96.8 CPM`** (`19.4 WPM`); `10 / 30 / 60-char` lines at `250ms` intervals → **`240.0 CPM`** (`48.0 WPM`).
- **Timed Sprint (`15s / 30s / 60s`)**: Uses fixed-duration net output rather than active inter-key gaps: `correctChars * 60000 / durationLimitMs`.
- **Consistency**: Requires `>= 10` cleaned latency samples; sessions with fewer than `10` cleaned samples return `null`.

---

## 4. Finger Codes, Ergonomics & Weakness SRS

`FingerCode` enum (left-to-right 10-finger numbering):
- Left hand: `"左1"` (pinky), `"左2"` (ring), `"左3"` (middle), `"左4"` (index), `"左5"` (thumb / alternate)
- Right hand: `"右1"` (thumb, default Space), `"右2"` (index), `"右3"` (middle), `"右4"` (ring), `"右5"` (pinky)

Shift alternation rule:
- Left-hand shifted keys (`~!@#$%QWERTASDFGZXCVB`) use **Right Shift** (`shiftFinger: "右5"`).
- Right-hand shifted keys (`^&*()_+YUIOP{}|HJKL:"NM<>?`) use **Left Shift** (`shiftFinger: "左1"`).

Per-Word-Occurrence SRS Mastery (`weak-drill`):
- Both `vscode-ext/src/weakness.ts` and `monitor-app/src-tauri/src/wordbanks.rs` evaluate mastery **per word occurrence** (grouped by session/line/token span), never per single keystroke. An occurrence increments `cleanStreak` only when all keystrokes in that occurrence satisfy `correct && !wasCorrected`; any error resets `cleanStreak = 0`. A previously missed word graduates once `cleanStreak >= 3`.

---

## 5. Gamification & Progression Engine (`stats.db` & Tauri IPC)

### A. Local SQLite Tables (`monitor-app/src-tauri/src/db.rs`)
| Table | Primary Key | Columns |
| --- | --- | --- |
| `rank_exams` | `target_tier_id` | `passed_at`, `best_cpm`, `best_accuracy` |
| `exam_tickets` | `exam_id` | Binds each issued rank exam (`examId`, target tier, issued prompts/banks, expiry/consumption status, and verified `session_id`) to prevent replay or forged submissions |
| `checkins` | `date` (`YYYY-MM-DD`) | `claimed_at`, `xp_awarded`, `coins_awarded`, `streak_day`, `used_shield` |
| `claimed_rewards` | `claim_key` | `kind`, `xp_awarded`, `coins_awarded`, `claimed_at` |
| `unlocked_items` | `item_id` | `category`, `cost_coins`, `unlocked_at` |
| `equipped_items` | `slot` | `item_id`, `updated_at` |
| `sync_outbox` | `seq` (`AUTOINCREMENT`) | `event_id` (`UNIQUE`), `epoch`, `payload_json`, `created_at` + index `idx_sync_outbox_epoch_seq(epoch, seq)` (enqueued only when sync is enabled; pruned automatically after push confirmation) |

Additional performance index on `keystrokes`:
- `idx_keystrokes_sess_line_shift` `ON keystrokes(session_id, line_id, possible_shift_miss)` — accelerates per-session/per-line Shift-miss lookups and backend verification of rank-exam sessions.

`meta` keys used by progression & sync: `streak_shields_count`, `streak_shields_updated_at`, `coins_spent` (consumable spend, `consumable_spent`), `growth_started_at`, `growth_coin_credit`, `ssh_tunnel_config`, `sync_enabled`, `sync_server_url`, `sync_token`, `sync_device_id`, `sync_device_name`, `sync_auto_on_complete`, `sync_auto_on_startup`, `sync_last_pushed_seq`, `sync_last_pulled_seq`, `sync_last_sync_at`, `sync_last_error`, `sync_server_version`, `sync_devices_json`, `sync_state`, `sync_backfilled_v1`, `jsonl_compacted_while_unsynced`.

### B. Progression Rules (v1.4.2 Calibrated)
- **Plan C Rank RP Decoupling & Leveling**:
  - `total_xp` powers **Account Level** (earned from real SQLite activity — `1 XP / 20` correct keystrokes + character-scaled accuracy-weighted line XP `round(min(chars, 80) * (0.18 + 0.24 * clamp((acc - 0.88) / 0.12, 0.0, 1.0)))` — plus claimed check-in, quest, milestone, achievement, and first promotion exam XP). Level curve: `needed = 250 + (level - 1) * 75` (capped at level 999).
  - `rank.rp` is decoupled from check-in/claim clicks: `rank.rp = 2 * activity_xp + daily_practice_bonus + exam_rp`, ensuring rank progression reflects sustained typing activity and exam performance rather than manual claim timing.
- **8 tiers** from bronze to challenger (`bronze: 0`, `silver: 5,000`, `gold: 15,000`, `platinum: 35,000`, `diamond: 80,000`, `master: 160,000`, `grandmaster: 300,000`, `challenger: 500,000`). RP and each preceding mixed-bank exam are both required (CPM / accuracy thresholds: silver `100 / 88%`, gold `140 / 91%`, platinum `185 / 93%`, diamond `230 / 94.5%`, master `290 / 95.5%`, grandmaster `360 / 96.5%`, challenger `450 / 97.5%`). Pending promotion caps the division at I. The final tier has no division. See [thresholds and task mix](../docs/PROJECT_HANDOVER.md). A first pass awards the unique claim `exam:<tierId>`.
- **7-Day Daily Check-in**: Day 1–7 rewards `(XP, Coins)` = `(60, 20)`, `(80, 25)`, `(100, 30)`, `(120, 40)`, `(140, 50)`, `(160, 60)`, `(300, 150)` (+1 `streak_shield` on Day 7). New profiles start with `1` starter shield; claiming today after a single missed day (when day-before-yesterday was active) automatically consumes 1 shield (`usedShield: true`) to bridge the streak.
- **Quests, Milestones & Achievements**:
  - **6 Daily Quests** (`daily_keys`, `daily_lines`, `daily_precision`, `daily_weak`, `daily_speed`, `daily_variety`) + **5 Weekly Quests** (`weekly_days`, `weekly_keys`, `weekly_banks`, `weekly_perfect`, `weekly_lines`).
  - **18 Career Milestones** + **108 Multi-stage Achievements** across categories and rarities (infinite prestige/loop stages award non-inflationary prestige rewards rather than unbounded coins/XP).
- **Coins & Rewards Vault (188 items)**: Coins = opening credit + exam rewards + earned check-in/quest/milestone/achievement coins + 1 coin per 100 keystrokes in the current progression period minus spent coins (`unlocked_items` + `meta.coins_spent`, clamped `>= 0`). Item breakdown:
  - `key_effect`: 60 items
  - `keyboard_style` (键盘样式工坊): 60 items
  - `sound_pack` (键盘音色): 24 items
  - `hand_material` (3D 手部材质): 14 items
  - `desk_theme` (桌面主题): 14 items
  - `rank_frame` (动态段位框): 12 items
  - `consumable` (实用道具): 4 items

### C. Desktop Tauri IPC Commands (camelCase JSON)
Core analytics & practice commands:
- `get_overview({ rangeDays })` → `OverviewStats` (`PrescriptionStep` includes optional `targetBankId?: string`, durations scaled proportionally to `dailyGoalMinutes`)
- `get_finger_key_stats({ rangeDays })` → `FingerKeyStats`
- `get_wordbank_stats()` → `WordbankOverview`
- `get_sessions({ limit, offset, source?, bankId? })` → `SessionSummaryRow[]` (applies SQL-level `source` and `bankId` filters and excludes legacy 0-keystroke 0-line ghost rows)
- `get_session_detail({ sessionId })` → `LineDetailRow[]`
- `get_settings()` / `update_settings({ settings })` → `AppSettings` (`theme`, `dailyGoalChars` `100..=500000`, `dailyGoalMinutes` `1..=1440`, `autostart`)
- `list_wordbanks()` → `WordbankMeta[]`; `get_wordbank_items({ bankId })` → `WordbankData` (includes optional `description?: string` carrying live `weak-drill` summary)
- `get_adaptive_coach_plan()` → `AdaptiveCoachPlan`
- `get_confusion_drill({ expected, actual, lines? })` → `WordbankData`
- `import_custom_wordbank({ name, content, mode })` → `WordbankMeta`
- `ingest_local_events({ events })` → `void`
- `open_data_dir()`, `get_data_dir_path()`, `export_data({ format })`, `backup_db()`, `clear_history()`

Progression, Cloud Sync & SSH Tunnel commands (v1.4.3):
- `get_rank_exam(targetTierId)` → `RankExamSession` with `examId` (persisted in `exam_tickets`), ordered bank IDs, labels, prompts, thresholds, and rewards.
- `submit_rank_exam(submission)` → `RankExamResult` with pass status, promotion, award, and refreshed progression. `submission` supplies `examId` + `sessionId` so the Rust backend verifies the issued `exam_tickets` row and computes exam metrics directly against persisted SQLite `lines` (and `idx_keystrokes_sess_line_shift` for Shift checks) with idempotent replay protection.
- `get_progression()` → `ProgressionOverview`
- `claim_daily_checkin()` → `ClaimResult` (`{ progression, xpAwarded, coinsAwarded, message }`)
- `claim_reward({ claimKey })` → `ClaimResult`
- `claim_achievement_stages({ familyId })` → `ClaimResult`
- `claim_all_rewards({ scope })` → `ClaimResult`
- `purchase_reward_item({ itemId })` → `ProgressionOverview`
- `equip_reward_item({ itemId, slot? })` → `ProgressionOverview` (Rust derives `slot` from `itemId` when omitted)
- `get_sync_status()` → `SyncStatus`
- `update_sync_config({ config })` → `SyncStatus`
- `test_sync_connection({ serverUrl, token })` → `SyncTestResult`
- `sync_now()` → `SyncRunResult`
- `get_ssh_tunnel_status()` → `SshTunnelStatus`
- `update_ssh_tunnel_config({ config })` → `SshTunnelStatus`

---

## 6. Remote Cloud Sync Server (`sync-server/` → `stealth-type-server.exe`)

### A. Deployment Isolation, CLI & Environment Variables
`stealth-type-server.exe` is a standalone Windows-native Rust + bundled SQLite server (`cloud-sync.db`, WAL mode) designed to bind loopback-only behind an encrypted OpenSSH local port-forward tunnel (zero public ports required).

| CLI Flag | Environment Variable | Default | Description |
| --- | --- | --- | --- |
| `--bind <ADDR:PORT>` | `STEALTH_SYNC_BIND` | `127.0.0.1:37890` | HTTP listen address (localhost-only by default for SSH tunnel) |
| `--data-dir <DIR>` | `STEALTH_SYNC_DATA_DIR` | `<exe-dir>/data` | Isolated directory for `cloud-sync.db` (+ WAL) and `server-token.txt` |
| `--log-dir <DIR>` | `STEALTH_SYNC_LOG_DIR` | `<exe-dir>/logs` | Independent daily rotating logs `server-YYYY-MM-DD.log` (raw token never logged) |
| `--token <TOKEN>` | `STEALTH_SYNC_TOKEN` | `<data-dir>/server-token.txt` | 64-hex CSPRNG Bearer token (auto-generated atomically on first launch if omitted) |
| `-h`, `--help` / `-V`, `--version` | — | — | Show CLI help or version (`stealth-type-server 1.4.3`) |

### B. Cloud SQLite Schema (`cloud-sync.db`)
9 tables: `progression_rank_exams`, `meta`, `devices`, `sync_events` (`seq INTEGER PRIMARY KEY AUTOINCREMENT`, `event_id TEXT UNIQUE NOT NULL`, index `idx_sync_events_epoch_seq(epoch, seq)`), `progression_checkins`, `progression_claims`, `progression_unlocks`, `progression_equipped`, and `progression_meta`.

### C. HTTP Security & Limits
- Hardened stdlib HTTP/1.1 server (`mini_http.rs`) with a bounded **4-worker** thread pool and bounded accept queue (64; immediately returns `503 Service Unavailable` + `Connection: close` when full). All responses send `Connection: close`, `Content-Length`, `Content-Type: application/json; charset=utf-8`, and `Cache-Control: no-store`.
- Socket I/O hardening: **5s** read/write timeouts applied immediately on every accepted socket (5s total header deadline, 60s total body deadline), bounded request-line + headers (`16 KiB`, `64` headers; `431`/`400`), and strict HTTP/1.1 framing (rejects duplicate/non-integer `Content-Length`, simultaneous `Content-Length` + `Transfer-Encoding`, and unsupported `Transfer-Encoding` other than `chunked` with `400 Bad Request`).
- Rejects any request carrying an `Origin` header (even empty `Origin:`) with **`403 Forbidden`** (`{ "ok": false, "error": "forbidden_origin" }`) **before** reading any request body bytes.
- Protected endpoints require strictly one `Authorization: Bearer <token>` header verified via constant-time byte comparison (`401 Unauthorized` on mismatch, missing, or duplicate `Authorization` headers), protected by a non-blocking **per-IP** sliding-window rate limiter (`429 Too Many Requests` without sleeping worker threads; eviction at capacity prefers non-limited IPs over actively rate-limited IPs).
- Graceful OS signal shutdown (`Ctrl+C` / console close) signals the accept loop, joins accept + worker threads, runs `PRAGMA wal_checkpoint(TRUNCATE)` on `cloud-sync.db`, and on Windows `SetConsoleCtrlHandler` waits up to 4s for checkpoint completion before returning.
- Request limits on `POST`: max body **4 MiB** (oversized `Content-Length` or chunked total returns **`413 payload_too_large`** immediately with zero allocation or body draining) and max **10,000 events/batch** (`413 batch_too_large`).

### D. REST API Endpoints (all JSON `camelCase`)

1. **`GET /api/v1/health`** (no auth required; inspects optional Bearer header to report `authenticated`):
   - Unauthenticated, invalid, or duplicate-`Authorization` requests return `authenticated: false` with `totalEvents: 0`, `devicesCount: 0`, and `resetEpoch: 0` (never leaking DB counts); invalid/duplicate `Authorization` headers also record an auth failure against the per-IP rate limiter.
   - `200 OK`:
     ```json
     {
       "ok": true,
       "version": "1.4.3",
       "uptimeSec": 120,
       "authenticated": true,
       "totalEvents": 4200,
       "devicesCount": 2,
       "resetEpoch": 0,
       "serverTimeMs": 1766720000000
     }
     ```

2. **`POST /api/v1/sync/push`** (Bearer required):
   - Request:
     ```json
     {
       "deviceId": "<uuid>",
       "deviceName": "Work-PC",
       "platform": "windows",
       "appVersion": "1.4.3",
       "resetEpoch": 0,
       "growthStartedAt": 0,
       "growthCoinCredit": 0,
       "events": [ /* TelemetryEvent[] (max 10,000) */ ],
       "progression": { /* optional ProgressionSyncState */ }
     }
     ```
     `growthStartedAt` and `growthCoinCredit` are optional top-level hints for multi-batch pushes where earlier batches omit `progression`.
   - Validation & epoch handling:
     - `req.resetEpoch > i64::MAX` → **`400 Bad Request`**: `{ "ok": false, "error": "invalid_reset_epoch" }`.
     - `req.resetEpoch < serverResetEpoch` → **`409 Conflict`**: `{ "ok": false, "error": "epoch_mismatch", "serverResetEpoch": <u64>, "serverGrowthStartedAt": <i64> }`. The desktop client automatically takes a local SQLite backup (`backups/stats-<timestamp>.db`) before clearing stale local state, reconciles to `serverResetEpoch`, and pulls fresh cloud state.
     - `req.resetEpoch > serverResetEpoch` → server bumps `reset_epoch`, deletes lower-epoch `sync_events`, and wipes cloud `progression_checkins`, `progression_claims`, and `progression_rank_exams` while preserving `progression_unlocks` and `progression_equipped`. For growth settlement, if `progression.growthStartedAt` or top-level `growthStartedAt` is newer than the existing period (and `progression` is omitted), the server immediately persists that `(growthCoinCredit, growthStartedAt)` so subsequent batches with `progression` are not rejected; otherwise it advances `growth_started_at = max(server_now_ms, existing + 1)` and settles preserved `progression_unlocks` + `consumable_spent`.
   - Transactional ingest: upserts `devices`, `INSERT OR IGNORE` each valid event by `id` (skipping malformed non-object items and events whose `epoch` is invalid or `!= effective_epoch`; normalizing omitted/`null` `epoch` by inserting `"epoch": effective_epoch`), and CRDT/LWW-merges `progression` with deterministic tie-breaks at equal timestamps.
   - `200 OK`: `{ "ok": true, "accepted": 120, "duplicates": 0, "serverSeq": 4320, "resetEpoch": 0, "devices": [ /* DeviceInfo[] */ ] }`

3. **`GET /api/v1/sync/pull?since=<seq>&limit=<n>`** (Bearer required; `since >= 0` defaults to `0`; `limit` defaults to `2000`, clamped `1..=5000`):
   - `200 OK`:
     ```json
     {
       "ok": true,
       "events": [ /* TelemetryEvent[] ordered by seq ASC */ ],
       "nextSeq": 4320,
       "hasMore": false,
       "resetEpoch": 0,
       "progression": { /* ProgressionSyncState */ },
       "devices": [ /* DeviceInfo[] */ ]
     }
     ```
   - Desktop client ingests pulled events with `queue_for_sync = false` (no re-queueing into `sync_outbox`, preventing ping-pong loops) and pages up to 10×2,000 events per sync run.
   - Corrupt-row fail-fast: if any stored `sync_events.payload_json` fails JSON parsing during `pull_sync`, the server returns an explicit error identifying only the failing `seq` (never raw payload text) and does **not** advance `nextSeq` past the corrupt event.

4. **`GET /api/v1/devices`** (Bearer required):
   - `200 OK`: `{ "ok": true, "devices": [ { "deviceId", "deviceName", "platform", "appVersion", "lastSeenAt", "lastSyncAt", "totalEventsPushed" } ] }`

5. **`POST /api/v1/reset`** (Bearer required):
   - Atomically increments `reset_epoch` and wipes `sync_events` + cloud progression tables.
   - `200 OK`: `{ "ok": true, "resetEpoch": <u64> }`

### E. `ProgressionSyncState` Wire Schema & CRDT / LWW Merge Semantics
```json
{
  "growthStartedAt": 0,
  "growthCoinCredit": 0,
  "consumableSpent": 0,
  "passedExams": [],
  "checkins": [
    { "date": "2026-12-26", "claimedAt": 1766710000000, "xpAwarded": 60, "coinsAwarded": 20, "streakDay": 1, "usedShield": false }
  ],
  "claimedRewards": [
    { "claimKey": "daily:2026-12-26:daily_keys", "kind": "quest", "xpAwarded": 80, "coinsAwarded": 30, "claimedAt": 1766711000000 }
  ],
  "unlockedItems": [
    { "itemId": "aurora", "category": "hand_material", "costCoins": 240, "unlockedAt": 1766712000000 }
  ],
  "equippedItems": {
    "key_effect": { "itemId": "none", "updatedAt": 1766713000000 },
    "hand_material": { "itemId": "aurora", "updatedAt": 1766713000000 }
  },
  "streakShields": { "count": 1, "updatedAt": 1766713000000 }
}
```
Growth period and merge rules

- `growthStartedAt` (Unix milliseconds), `growthCoinCredit`, and `consumableSpent` (lifetime consumable spend mirrored from `meta.coins_spent`) default to zero. `consumableSpent` merges monotonically via `max(local, remote)` across devices so consumable purchases (e.g. `streak_shield`) deduct coins consistently on every PC. On `clear_history`, both `reset_epoch` and `growth_started_at = max(now, old + 1)` advance, and preserved `unlocked_items` + `consumable_spent` are settled into `growth_coin_credit` so post-clear balance starts cleanly at `0` and newly earned coins are immediately spendable. The newer period replaces earlier check-ins, claims, and exam passes (on higher `reset_epoch`, `sync-server` wipes `progression_checkins`, `progression_claims`, and `progression_rank_exams`). Older period data cannot restore them. Inventory and equipment (`progression_unlocks`, `progression_equipped`) merge across periods and are preserved on clear/reset. The desktop stores `growth_started_at` and `growth_coin_credit` in `meta` and filters only progression queries.
- `passedExams` merges by `targetTierId`, earliest `passedAt`, maximum `bestCpm` and `bestAccuracy`.
- `checkins`: set-union by `date`, keeping earliest `claimedAt` (`usedShield` accepts both JSON boolean and `0`/`1` integer on server ingress).
- `claimedRewards`: set-union by `claimKey`, keeping earliest `claimedAt`.
- `unlockedItems`: set-union by `itemId`, keeping earliest `unlockedAt`.
- `equippedItems`: Last-Write-Wins (LWW) per `slot` by `updatedAt` (deterministic lexicographic tie-break on `itemId`).
- `streakShields`: LWW by `updatedAt` (on equal `updatedAt`, preserves higher `count`).

---

## 7. Client Outbox & Offline Tolerance (`monitor-app`)
- **Conditional enqueue & cleanup**: Events are written to `sync_outbox` inside the same SQLite transaction as `keystrokes`/`lines`/`sessions` **only when cloud sync is enabled**. After `POST /api/v1/sync/push` returns `200 OK`, confirmed outbox rows (`seq <= pushed_seq`) are automatically pruned so `stats.db` stays bounded.
- `sync_now()` is serialized by `db.sync_lock`, pushes up to 20×2,000 outbox events + local `ProgressionSyncState` (over the built-in or external SSH encrypted tunnel), strictly verifies full batch acknowledgement (`accepted + duplicates == sent_count`) before advancing `sync_last_pushed_seq` and pruning confirmed rows, then pulls paginated remote events (`queue_for_sync = false`) and CRDT-merges remote progression.
- On Windows the desktop reports `reused` for a loopback listener whose OpenSSH executable and arguments match the configured forward. The process remains independently owned. The desktop never terminates it. An unknown or mismatched listener reports `port_in_use`. Only the managed child is stopped on exit or reconfiguration.
- If the SSH tunnel or remote server is unreachable, `sync_now()` sets `state = "offline"` and preserves every pending outbox row intact for automatic catch-up on the next sync.

---

## 8. Wordbank JSON Schema & Single Source of Truth

`vscode-ext/wordbanks/*.json` (**16 curated built-in banks, 7,080 items**) is the **single source of truth** shared with VS Code and desktop Practice Studio. `monitor-app/scripts/sync_wordbanks.py` validates every invariant and generates compact normalized JSON with tone-marked Unicode pinyin into `monitor-app/src-tauri/wordbanks/*.json` (embedded via Rust `include_str!`). Both clients share 25 expansion banks from `monitor-app/src-tauri/wordbanks-gz`. The VS Code build derives the catalog and row indices from those files and the desktop pool specifications. The picker displays pool sizes and loads only selected rows on demand. Both clients also support the dynamic 20-line `full-benchmark` and `weak-drill`. The desktop supports custom text import (Chinese/English normalization with word-aware line wrapping) plus dynamic weakness drill, confusion drill, and comprehensive test modes.

```bash
uv run monitor-app/scripts/sync_wordbanks.py          # validate & sync
uv run monitor-app/scripts/sync_wordbanks.py --check  # read-only parity & invariant check
```

### Curated bank IDs and names (16 static banks and the weakness drill)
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

### Legacy event migration (0.6.2+)

On first sync, the desktop streams complete lines up to the committed `events_offset`. Only events from the current reset epoch with matching local records enter the outbox. If `jsonl_compacted_while_unsynced = '1'` and `sync_last_pulled_seq == 0` (no remote pulls have ever occurred in this DB), the backfill falls back to reconstructing missing events directly from local SQLite tables (`sessions`, `keystrokes`, `lines`) and clears `jsonl_compacted_while_unsynced`. Unique event IDs and a transactional `sync_backfilled_v1` marker make retries idempotent; re-enabling cloud sync clears `sync_backfilled_v1` so practice performed while sync was disabled is recovered. The desktop also synchronizes every 60 seconds while open when `autoSyncOnComplete` is enabled.
