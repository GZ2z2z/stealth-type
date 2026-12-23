# StealthType Cross-Process Contract

Data directory: `%USERPROFILE%\.stealth-type\` (overridable via `STEALTH_TYPE_HOME`).

## Files
1. `events.jsonl` — Append-only UTF-8 newline-delimited JSON event journal written by `vscode-ext`, polled by `monitor-app`.
2. `daemon.json` — `{ "port": 37821, "token": "<random-hex>" }` written by `monitor-app` while running, removed on exit.
3. `reset-epoch` — Plain integer string (`0`, `1`, ...). Incremented atomically when `monitor-app` clears history.
4. `stats.db` — SQLite database owned exclusively by `monitor-app`.
5. `wordbanks/*.json` — Optional user-supplied extra wordbank packs scanned by `vscode-ext`.

## Event Types (`events.jsonl` and `POST http://127.0.0.1:<port>/ingest`)
All events include:
- `id`: string (UUID)
- `ts`: number (epoch ms)
- `sessionId`: string (UUID)
- `epoch`: number (integer matching `reset-epoch`)
- `type`: `"session_start" | "keystroke" | "line_complete" | "session_end"`

Payloads:
- `session_start`: `{ bankId, bankName, languageId }`
- `keystroke`: `{ bankId, lineId, idx, expected, actual, correct, wasCorrected, finger, shiftFinger, possibleShiftMiss, latencyMs }`
- `line_complete`: `{ bankId, promptText, targetText, charCount, hanziCount, totalKeystrokes, errorCount, correctedCount, durationMs, cpm, wpm, accuracy, keystrokeAccuracy }`
- `session_end`: `{ durationMs, totalChars, totalKeystrokes, errorCount, correctedCount, avgCpm, avgWpm, accuracy, keystrokeAccuracy }`

HTTP ingest header: `Authorization: Bearer <token>`, body: JSON array of event objects (`TelemetryEvent[]`).
