# StealthType 项目交接与全量上下文手册（Project Handover）

> 桌面端 `v1.4.0` · 同步服务 `1.4.0` · VS Code 扩展 `0.6.2` · Windows x64。发布文件与校验值见 [GitHub Releases](https://github.com/GZ2z2z/stealth-type/releases/latest)。

## 1. 项目全景与技术架构

- **GitHub 远程仓库**：`https://github.com/GZ2z2z/stealth-type`（主分支 `main`）
- **本地共享数据目录**：`%USERPROFILE%\.stealth-type\`（可通过环境变量 `STEALTH_TYPE_HOME` 覆盖），包含 `events.jsonl`（支持自动安全轮转）、`stats.db`（WAL）、`daemon.json`、`reset-epoch`、`wordbanks/*.json`、`exports/`、`backups/`。
- **版本对齐策略**：桌面端（`monitor-app/package.json`、`monitor-app/src-tauri/Cargo.toml`、`monitor-app/src-tauri/tauri.conf.json`）为 **`v1.4.0`**，云同步服务端（`sync-server/Cargo.toml`）对齐为 **`1.4.0`**；可选 VS Code 扩展（`vscode-ext/package.json`）保持独立发布版本号 **`0.6.2`**，三端严格共享同一套本地事件与词库契约。

### 核心模块

| 目录 | 栈 | 责任 |
| --- | --- | --- |
| `vscode-ext/` | TypeScript、esbuild | 行内零修改练习、洗牌袋选题、逐键采集、防冲突 `type` 命令捕获、多窗口非阻塞输入法守护、启动监控。装饰池按十进制位宽排序，更新脏区时重绘尾部。 |
| `monitor-app/` | Tauri 2、React、Three.js、Rust、SQLite | 独立练习室（Zen 专注模式、全局快捷键、限时冲刺、3 心精准生存、PB 影子/配速光标、英文朗读与默写、AutoCoach 2.0）、指法分析、成长、商店（188 件）、成就（108 组）、内置 SSH 加密隧道与历史。关闭窗口会退出进程，离线日志在下次运行时补录。 |
| `sync-server/` | Rust、tiny_http、SQLite | 对齐版本 `1.4.0`，默认监听 `127.0.0.1:37890`，通过内置或独立 SSH 隧道同步，部署说明见 [Windows 部署](../sync-server/deploy/README.md)。 |
| `monitor-app/scripts/sync_wordbanks.py` | uv、pypinyin | 从 `vscode-ext/wordbanks/` 校验 16 套精选词库，为桌面端添加带调拼音。 |
| `vscode-ext/build-pools.mjs` | Node.js | 扩展测试和打包时，从桌面端的 7 个压缩文件生成 25 套词库的目录、行数据和偏移索引。修改 `pools.rs` 的分类时同步核对筛选规则，检查 VSIX 中的 `dist/pools/`。 |

### 跨进程数据流与核心契约（详见 [shared/contract.md](../shared/contract.md)）
1. **VS Code → 桌面端**：写入 `%USERPROFILE%\.stealth-type\events.jsonl` 并 best-effort 推送至本地 `http://127.0.0.1:<port>/ingest`（Bearer 鉴权、`2 MiB`/`5,000` 限流、`Origin` `403`）；桌面端后台每 1s 分块轮询 `events.jsonl` 补齐离线记录，并支持 `events.jsonl` 自动安全轮转。
2. **桌面端 → SQLite & `events.jsonl`**：独立练习通过 Tauri IPC `ingest_local_events` 写入 `stats.db`（`languageId: "stealthtype-studio"`，含 `idx_keystrokes_sess_line_shift` 联合索引优化 Shift 失误与会话查询），**仅在启用同步时**在同事务内写入 `sync_outbox`（并在推送确认后自动清理），同时镜像追加到 `events.jsonl`（确保 VS Code 弱项引擎共享桌面练习错题）。
3. **桌面端 ↔ 云同步服务端（内置 SSH 加密隧道）**：`sync_now()` 串行推送 `sync_outbox`（每批 2,000）+ `ProgressionSyncState` 到 `POST /api/v1/sync/push`（含 `409 epoch_mismatch` 自动对齐；确认成功后清理已推送 `sync_outbox` 行），再分页拉取 `GET /api/v1/sync/pull?since=&limit=2000`（拉取入库时 `queue_for_sync = false` 防止同步乒乓）并执行 CRDT/LWW 合并。

---

## 2. 界面与成长规则

1. **纯浅色 / 纯碳黑严格极性 + 全局零滚动条**：
   - 浅色模式（`:root`）**绝对禁止出现大块深炭黑 Hero 或深色摘要栏**，统一采用白瓷 `#ffffff` / 柔和浅灰 `#f5f6f8` / 日光渐变；深色模式（`[data-theme="dark"]`）全碳黑 `#111317` / `#1a1e26` 统一。
   - **全局彻底隐藏所有滚动条**（`scrollbar-width: none; -ms-overflow-style: none;` 与 `*::-webkit-scrollbar { display: none; width: 0; height: 0; }`），移除 `.main-scroll` 的 `scrollbar-gutter: stable both-edges`，保持鼠标滚轮/触控/键盘顺滑滚动且无右侧留白槽。
2. **字体规范**：中英文全部使用**等宽、线条柔和细长的圆体**——离线内置子集化 `Maple Mono CN`（Light 300 / Regular 400 / Medium 500 WOFF2，位于 `monitor-app/public/fonts/`），**零外部 CDN 请求**。
3. **练习页与总览页视觉交互硬性要求**：
   - **空格纯空白显示**：`TypingCanvas.tsx` 中待敲/当前/已敲空格一律渲染 `\u00a0` 纯空白，**严禁渲染 `·` 中点**；仅敲错时显示实际误敲红字。
   - **禁止截断第 2 行预览**：移除 `.st-canvas` 底部遮罩淡出（`mask-image`），保证第 1 行当前行与第 2 行预览行（汉字 + 声调拼音）100% 完整可见，不被底部切半。
   - **真 3D 立体可按压键盘 + 商店 188 件商品**：60% ANSI 键盘具备 CNC 金属框与 3D 立体 PBT 键帽，按下可见 `3.8px` 下压位移与松开弹簧回弹；商店共 **188 件商品**（**60 款按键特效** + **60 把键盘工坊** + **24 套键盘音色** + **14 款手部材质** + **14 款桌面主题** + **12 款动态段位框** + **4 款道具**），兑换装备后持久化入 SQLite 并同步云端。
   - **练习新体验与全局快捷键**：支持 **Zen 专注模式**（`Ctrl+Shift+Z`）、全局快捷键（`Ctrl+1..6` 切换主视图、`Tab+Enter` 快速开练/重开、`Ctrl+M` 静音）、**限时冲刺**（15s/30s/60s）、**3 心精准生存**、**PB 影子/配速光标**、**英文朗读与默写模式**、**AutoCoach 2.0 自适应闭环**，以及动态强化弱项 / 混淆专练 / 全面测试。
   - **总览页 3D 键帽雕塑真实键盘互动**：位于 `总览` 页时，直接敲击物理键盘 `W / E / R / S / D / F / X / Enter` 触发对应 3D 键帽下压回弹并释放当前装备的按键特效。
4. **8 大段位与多词库综合晋级考（双门槛规则，v1.3.0 重新校准）**：
   - 晋级必须同时满足 **RP 达标** + **通过该段位专属多词库综合考核**（`rank_exams` 表记录）；RP 达标但未通过考核时，当前段位停留在 `I` 级并高亮提示「已达 RP 门槛 · 立即参加晋级考试」。
   - 段位主标题严禁重复（展示 `{tierName} {division}` + 副标题 `{title}`，绝不出现 `钻石行云 III · 钻石行云 III`）。

| 段位 ID | 名称 | 称号 | 门槛 RP | 子段位 | 考核行数与综合题型 | 速度门槛 (CPM / WPM) | 一次准确率 | 首次通过奖励 |
| --- | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| `bronze` | 青铜 | 键海启程 | 0 | III–I | 入门初始段位 | — | — | — |
| `silver` | 白银 | 盲打初成 | 5,000 | III–I | 4 行：`zh-common` / `en-words` / `num-pure` / `punct-zh-en` | ≥ 100 / 20 | ≥ 88.0% | +180 XP / +80 积分 |
| `gold` | 黄金 | 十指律动 | 15,000 | III–I | 5 行：`zh-words` / `en-common` / `num-ladder` / `pinky-symbols` / `punct-zh-en` | ≥ 140 / 28 | ≥ 91.0% | +260 XP / +120 积分 |
| `platinum` | 铂金 | 全域行者 | 35,000 | III–I | 6 行：`zh-common` / `en-tech` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 185 / 37 | ≥ 93.0% | +360 XP / +160 积分 |
| `diamond` | 钻石 | 稳健熟手（普通人标准） | 80,000 | III–I | 6 行：`zh-tech` / `en-common` / `zh-literature` / `sym-pure` / `punct-zh-en` / `mixed-all` | ≥ 230 / 46 | ≥ 94.5% | +500 XP / +220 积分 |
| `master` | 大师 | 疾风高手 | 160,000 | III–I | 8 行：`zh-tech` / `en-tech` / `num-pure` / `sym-pure` / `right-shift` / `left-shift` / `zh-literature` / `mixed-all` | ≥ 290 / 58 | ≥ 95.5% | +750 XP / +320 积分 |
| `grandmaster` | 宗师 | 无影宗师 | 300,000 | III–I | 8 行：`zh-literature` / `en-tech` / `pinky-symbols` / `num-ladder` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 360 / 72 | ≥ 96.5% | +1,200 XP / +500 积分 |
| `challenger` | 王者 | 键道王者（顶尖高手） | 500,000 | 无 | 10 行：`zh-tech` / `en-tech` / `zh-literature` / `en-common` / `num-pure` / `sym-pure` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 450 / 90 | ≥ 97.5% | +2,500 XP / +1,000 积分 |

5. **独立页面信息架构**：
   - 顶栏主导航 6 项（`Ctrl+1..6` 直达）：`总览` / `练习` / `成长` / `指法分析` / `词库` / `历史记录`；顶栏右侧提供 **`成就`**（带待领角标）与 **`商店`**（带键力积分余额）常驻快捷入口，以及云同步状态胶囊、主题切换与设置齿轮。
   - `成长`（`ProgressionView`）聚焦：8 大段位 Hero + 综合晋级考卡片 + 左右平衡双栏（左栏：7 天打卡 + 10 项生涯里程碑；右栏：4 项每日任务 + 3 项每周任务，彻底消除底部留白空洞）。
   - `成就`（`AchievementsView`）：独立全页，**108 组多阶段成就**（无限轮回阶段改为无通胀声望奖励），配套 MIT **Microsoft Fluent Emoji** 彩色 SVG（`monitor-app/public/icons/achievements/<id>.svg`），支持分类 × 稀有度筛选与一键领取。
   - `商店`（`ShopView`）：独立全页，**188 件商品**（60 款按键特效 + 60 把键盘工坊 + 24 套键盘音色 + 14 款手部材质 + 14 款桌面主题 + 12 款动态段位框 + 4 款道具），内置交互式按键特效/音色实时预览舞台。

速度按每五个输入字符折算一词。钻石、大师、宗师、王者分别约为 46、58、72、90 WPM。设计依据见 [README](../README.md)。考试按整套题的速度和一次准确率判定，首次通过发奖。桌面端使用 `get_rank_exam` 和 `submit_rank_exam`（支持可选 `sessionId` 供后端校验会话记录防伪），通过记录写入 `rank_exams`，同步字段为 `passedExams`。

### 仅重置成长

先退出桌面端。在 `monitor-app/src-tauri` 内运行 `cargo run --example reset_growth` 可查看进度。确认后执行 `cargo run --example reset_growth -- --confirm`，程序先在 `backups/` 创建数据库快照。该操作保留打字历史、同步队列、商店余额、保护卡和装备，重置签到、任务、成就、里程碑、考试与经验。

成长按 `growth_started_at` 起算，积分通过 `growth_coin_credit` 结转。新旧周期合并时保留新周期的成长记录，防止旧进度回流。升级服务器和各客户端后再开启同步。设置中的“清空历史”会删除打字记录，不适用于本操作。

## 3. 里程碑与 Git 提交历史

### 关键提交时间线（`main` 分支）

| 提交 SHA | 标签 / 里程碑 | 核心变更内容 |
| --- | --- | --- |
| `3b98013` | `v0.4.2` | 新增纯数字（`num-pure`）与纯符号（`sym-pure`）词库，共 16 静态词库（2,955 条）。 |
| `eadd306` | **`v0.5.0`**（已发布 GitHub Release） | 桌面独立练习工作台 + Three.js 3D 双手 + 全栈 Rust/React/VS Code 性能优化；前端入口缩减 97.3%（898.55 kB → 23.87 kB）；16 词库清洗去重与单源同步校验器；116 自动化测试。GitHub Release: `https://github.com/GZ2z2z/stealth-type/releases/tag/v0.5.0`。 |
| `210092b` | 词库大扩充 + 空格去中点 | 16 大词库由 2,955 条扩充至 **7,080 条**（+4,125 条，0 重复、0 fallback、29/29 多音字抽检）；`TypingCanvas` 移除空格 `·` 中点改为纯空白显示。 |
| `848b98d` | Studio 刷新 + 装饰对齐修复 | Codex 刷新桌面工作室（无托盘精简生命周期、会话队列写入、VS Code 启动监控）+ 修复 VS Code 装饰池跨 10 进制位宽乱序与脏区尾重刷错位（66→71 测试，已本地安装 `b4dman.stealth-type@0.5.0`）。 |
| `8b6c9c0` | **`v0.6.0` 检查点**（Phase 5 前还原点） | 落地 Stitch 纯浅色/纯碳黑 UI、离线 `Maple Mono CN` WOFF2、真 3D 可按压机械键盘、4 款 3D 手部材质、5 套音效、游戏化成长引擎（`progression.rs`）、独立 Windows 云同步服务端 `sync-server/` 与客户端 `sync_client.rs`；**146/146 自动化测试 + 17/17 Playwright 视觉检查全绿**。 |


## 4. 版本演进与验收摘要

- **`v0.6.2` 基线验收**：156 项自动化测试通过（扩展 71、桌面前端 28、桌面 Rust 44、同步服务 13），词库单源校验含 29 项多音字回归，浅/深色 UI 预览、成长重置、装备恢复与双机隔离去重均验证通过。
- **`v1.3.0` 优化与统一口径**：桌面端与 `sync-server` 对齐至 `1.3.0`（VS Code 扩展保持独立版本 `0.6.2`）；语料扩充至 16 套精选内置词库（7,080 条）+ 25 套压缩扩展词池（118,822 条，合计 125,902 条）+ 自定义文本导入；重新校准 8 大段位 RP 与 7 场综合晋级考门槛；成就扩展至 108 组多阶段（无限轮回阶段改为无通胀声望奖励），商店扩展至 94 件商品；内置 SSH 加密隧道、按需 `sync_outbox` 入队与确认后清理、`events.jsonl` 自动安全轮转、`idx_keystrokes_sess_line_shift` 联合索引与 `submit_rank_exam` 可选 `sessionId` 后端校验；VS Code 扩展修复 `'type'` 命令冲突崩溃、多变更锚点坐标偏移、输入行编辑快捷键泄漏、多窗口非阻塞 IME 守护、洗牌袋选题、误差滞后 off-by-1 及叠字 Hanzi SRS 合并。

## 5. 构建、测试、校验与部署速查命令（Runbook）

> 所有命令均在 Windows PowerShell (`pwsh`) 中运行；注意 `rg`/`fd`/`eza`/`jq` 永远传显式路径。

从仓库根目录开始，先执行 `$repo = (Get-Location).Path`。

### 5.1 词库单源校验与同步
```powershell
# 只读校验 16 词库（7,080 条）双端一致性、声调、纯度与长度约束
uv run $repo\monitor-app\scripts\sync_wordbanks.py --check

# 修改 vscode-ext/wordbanks/*.json 后同步到 monitor-app/src-tauri/wordbanks/
uv run $repo\monitor-app\scripts\sync_wordbanks.py
rtk ruff check $repo\monitor-app\scripts\sync_wordbanks.py
```

### 5.2 VS Code 扩展（`vscode-ext/`）
```powershell
Set-Location $repo\vscode-ext
npm run typecheck
npm run lint
npm test
npm run build
# 先完成 5.3 的桌面构建
npm run package:win
# 本地强制安装最新 VSIX 到 VS Code
code --install-extension $repo\vscode-ext\stealth-type-win32-x64-0.6.2.vsix --force
```

### 5.3 Windows 桌面机械工作室（`monitor-app/`）
```powershell
# 前端类型检查、Lint、零依赖单元测试与生产构建
Set-Location $repo\monitor-app
npm run typecheck
npm run lint
npm test
npm run build

# Rust 后端测试与零警告 Clippy
Set-Location $repo\monitor-app\src-tauri
cargo test
cargo clippy --all-targets -- -D warnings

# 推荐：本地极速一键签名发版（复用本机热缓存，约 30–90 秒；先同步更新 monitor-app 的 3 处版本号并提交）
.\monitor-app\scripts\release.ps1 -Version 1.4.0 -DryRun
.\monitor-app\scripts\release.ps1 -Version 1.4.0 -Notes "更新说明"

# 或推送 tag 走 GitHub Actions 自动构建（已排除 Defender 扫描并复用 --release 编译）
#   git tag v1.4.0 && git push origin main && git push origin v1.4.0
# 注意：私钥仅存本机 %USERPROFILE%\.tauri\stealth-type.key 与 GitHub Secret TAURI_SIGNING_PRIVATE_KEY，绝不入库。
```

### 5.4 Windows 原生云同步服务端（`sync-server/`）
```powershell
Set-Location $repo\sync-server
cargo test
cargo clippy --all-targets -- -D warnings
cargo build --release
.\target\release\stealth-type-server.exe --version

# 目标 Windows 服务器（管理员 PowerShell）：安装独立开机自启计划任务 StealthTypeSyncServer
.\deploy\install-windows-service.ps1 -SourceExe .\stealth-type-server.exe

# 两台个人 Windows PC：建立自动重连 OpenSSH 加密隧道（本地 37890 -> 服务器 127.0.0.1:37890）
.\deploy\start-ssh-tunnel.ps1 -Target "Administrator@<服务器IP>"
```
