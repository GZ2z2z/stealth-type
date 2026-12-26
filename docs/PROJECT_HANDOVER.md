# StealthType 项目交接与全量上下文手册（Project Handover）

> v0.6.2 · Windows x64。发布文件与校验值见 [GitHub Releases](https://github.com/GZ2z2z/stealth-type/releases/latest)。

## 1. 项目全景与技术架构

- **GitHub 远程仓库**：`https://github.com/GZ2z2z/stealth-type`（主分支 `main`）
- **本地共享数据目录**：`%USERPROFILE%\.stealth-type\`（可通过环境变量 `STEALTH_TYPE_HOME` 覆盖），包含 `events.jsonl`、`stats.db`（WAL）、`daemon.json`、`reset-epoch`、`wordbanks/*.json`、`exports/`、`backups/`。
- **统一版本号**：当前代码基线（全部 5 个清单文件）统一为 **`0.6.2`**（`vscode-ext/package.json`、`monitor-app/package.json`、`monitor-app/src-tauri/Cargo.toml`、`monitor-app/src-tauri/tauri.conf.json`、`sync-server/Cargo.toml`）。

### 核心模块

| 目录 | 栈 | 责任 |
| --- | --- | --- |
| `vscode-ext/` | TypeScript、esbuild | 行内练习、逐键采集、输入法切换、启动监控。装饰池按十进制位宽排序，更新脏区时重绘尾部。 |
| `monitor-app/` | Tauri 2、React、Three.js、Rust、SQLite | 独立练习、指法分析、成长、商店、成就、历史。关闭窗口会退出进程，离线日志在下次运行时补录。 |
| `sync-server/` | Rust、tiny_http、SQLite | 默认监听 `127.0.0.1:37890`，通过 SSH 隧道同步，部署说明见 [Windows 部署](../sync-server/deploy/README.md)。 |
| `monitor-app/scripts/sync_wordbanks.py` | uv、pypinyin | 以 `vscode-ext/wordbanks/` 为源，为桌面词库添加带调拼音，检查 16 套词库的 7,080 条内容。 |

### 跨进程数据流与核心契约（详见 [shared/contract.md](../shared/contract.md)）
1. **VS Code → 桌面端**：写入 `%USERPROFILE%\.stealth-type\events.jsonl` 并 best-effort 推送至本地 `http://127.0.0.1:<port>/ingest`（Bearer 鉴权、`2 MiB`/`5,000` 限流、`Origin` `403`）；桌面端后台每 1s 分块轮询 `events.jsonl` 补齐离线记录。
2. **桌面端 → SQLite & `events.jsonl`**：独立练习通过 Tauri IPC `ingest_local_events` 写入 `stats.db`（`languageId: "stealthtype-studio"`），同时在同事务内写入 `sync_outbox` 并镜像追加到 `events.jsonl`（确保 VS Code 弱项引擎共享桌面练习错题）。
3. **桌面端 ↔ 云同步服务端**：`sync_now()` 串行推送 `sync_outbox`（每批 2,000）+ `ProgressionSyncState` 到 `POST /api/v1/sync/push`（含 `409 epoch_mismatch` 自动对齐），再分页拉取 `GET /api/v1/sync/pull?since=&limit=2000`（拉取入库时 `queue_for_sync = false` 防止同步乒乓）并执行 CRDT/LWW 合并。

---

## 2. 界面与成长规则

1. **纯浅色 / 纯碳黑严格极性 + 全局零滚动条**：
   - 浅色模式（`:root`）**绝对禁止出现大块深炭黑 Hero 或深色摘要栏**，统一采用白瓷 `#ffffff` / 柔和浅灰 `#f5f6f8` / 日光渐变；深色模式（`[data-theme="dark"]`）全碳黑 `#111317` / `#1a1e26` 统一。
   - **全局彻底隐藏所有滚动条**（`scrollbar-width: none; -ms-overflow-style: none;` 与 `*::-webkit-scrollbar { display: none; width: 0; height: 0; }`），移除 `.main-scroll` 的 `scrollbar-gutter: stable both-edges`，保持鼠标滚轮/触控/键盘顺滑滚动且无右侧留白槽。
2. **字体规范**：中英文全部使用**等宽、线条柔和细长的圆体**——离线内置子集化 `Maple Mono CN`（Light 300 / Regular 400 / Medium 500 WOFF2，位于 `monitor-app/public/fonts/`），**零外部 CDN 请求**。
3. **练习页与总览页视觉交互硬性要求**：
   - **空格纯空白显示**：`TypingCanvas.tsx` 中待敲/当前/已敲空格一律渲染 `\u00a0` 纯空白，**严禁渲染 `·` 中点**；仅敲错时显示实际误敲红字。
   - **禁止截断第 2 行预览**：移除 `.st-canvas` 底部遮罩淡出（`mask-image`），保证第 1 行当前行与第 2 行预览行（汉字 + 声调拼音）100% 完整可见，不被底部切半。
   - **真 3D 立体可按压键盘 + 可持久化按键特效**：60% ANSI 键盘具备 CNC 金属框与 3D 立体 PBT 键帽，按下可见 `3.8px` 下压位移与松开弹簧回弹；5 款特效和关闭选项（`none` / `aqua_ripple` 清泉水波纹 / `spark_firework` 余烬烟花 / `plasma_ring` 霓虹冲击波 / `sakura_petals` 落樱微风 / `cyber_matrix` 代码光粒）在商店购买装备后持久化入 SQLite 并同步云端。
   - **总览页 3D 键帽雕塑真实键盘互动**：位于 `总览` 页时，直接敲击物理键盘 `W / E / R / S / D / F / X / Enter` 触发对应 3D 键帽下压回弹并释放当前装备的按键特效。
4. **8 大段位与多词库综合晋级考（双门槛规则）**：
   - 晋级必须同时满足 **RP 达标** + **通过该段位专属多词库综合考核**（`rank_exams` 表记录）；RP 达标但未通过考核时，当前段位停留在 `I` 级并高亮提示「已达 RP 门槛 · 立即参加晋级考试」。
   - 段位主标题严禁重复（展示 `{tierName} {division}` + 副标题 `{title}`，绝不出现 `钻石行云 III · 钻石行云 III`）。

| 段位 ID | 名称 | 称号 | 门槛 RP | 子段位 | 考核行数与综合题型 | 速度门槛 (CPM) | 一次准确率 | 首次通过奖励 |
| --- | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| `bronze` | 青铜 | 键海启程 | 0 | III–I | 入门初始段位 | — | — | — |
| `silver` | 白银 | 盲打初成 | 2,500 | III–I | 4 行：`zh-common` / `en-words` / `num-pure` / `punct-zh-en` | ≥ 100 | ≥ 88.0% | +180 XP / +80 积分 |
| `gold` | 黄金 | 十指律动 | 8,000 | III–I | 5 行：`zh-words` / `en-common` / `num-ladder` / `pinky-symbols` / `punct-zh-en` | ≥ 140 | ≥ 91.0% | +260 XP / +120 积分 |
| `platinum` | 铂金 | 全域行者 | 18,000 | III–I | 6 行：`zh-common` / `en-tech` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 190 | ≥ 93.0% | +360 XP / +160 积分 |
| `diamond` | 钻石 | 稳健熟手（普通人标准） | 35,000 | III–I | 6 行：`zh-tech` / `en-common` / `zh-literature` / `sym-pure` / `punct-zh-en` / `mixed-all` | ≥ 250 | ≥ 94.5% | +500 XP / +220 积分 |
| `master` | 大师 | 疾风高手 | 65,000 | III–I | 8 行：`zh-tech` / `en-tech` / `num-pure` / `sym-pure` / `right-shift` / `left-shift` / `zh-literature` / `mixed-all` | ≥ 330 | ≥ 96.0% | +750 XP / +320 积分 |
| `grandmaster` | 宗师 | 无影宗师 | 115,000 | III–I | 8 行：`zh-literature` / `en-tech` / `pinky-symbols` / `num-ladder` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 430 | ≥ 97.0% | +1,200 XP / +500 积分 |
| `challenger` | 王者 | 键道王者（顶尖高手） | 200,000 | 无 | 10 行：`zh-tech` / `en-tech` / `zh-literature` / `en-common` / `num-pure` / `sym-pure` / `right-shift` / `left-shift` / `numbers-symbols` / `mixed-all` | ≥ 560 | ≥ 98.0% | +2,500 XP / +1,000 积分 |

5. **独立页面信息架构**：
   - 顶栏主导航 6 项：`总览` / `练习` / `成长` / `指法分析` / `词库` / `历史记录`；顶栏右侧提供 **`成就`**（带待领角标）与 **`商店`**（带键力积分余额）常驻快捷入口，以及云同步状态胶囊、主题切换与设置齿轮。
   - `成长`（`ProgressionView`）聚焦：8 大段位 Hero + 综合晋级考卡片 + 左右平衡双栏（左栏：7 天打卡 + 10 项生涯里程碑；右栏：4 项每日任务 + 3 项每周任务，彻底消除底部留白空洞）。
   - `成就`（`AchievementsView`）：独立全页，30 枚独立 MIT **Microsoft Fluent Emoji** 彩色 SVG（`monitor-app/public/icons/achievements/<id>.svg`），支持 6 分类 × 4 稀有度筛选与一键领取。
   - `商店`（`ShopView`）：独立全页，内置**交互式按键特效实时预览舞台**，支持点击测试 5 款特效后再使用键力积分兑换与装备。

速度按每五个输入字符折算一词。钻石、大师、宗师、王者分别约为 50、66、86、112 WPM。设计依据见 [README](../README.md)。考试按整套题的速度和一次准确率判定，首次通过发奖。桌面端使用 `get_rank_exam` 和 `submit_rank_exam`，通过记录写入 `rank_exams`，同步字段为 `passedExams`。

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


## 4. v0.6.2 本地验收

156 项自动化测试通过，其中扩展 71 项、桌面前端 28 项、桌面 Rust 44 项、同步服务 13 项。词库校验通过，含 29 项多音字回归。前端类型检查、Lint、两个 Rust 项目的 Clippy 均通过。

浅色和深色预览均检查了中文两行、隐藏滚动条、顶栏、30 枚独立图标、总览按键、特效、商店和钻石考试。桌面正式版使用独立数据副本验证了成长重置、装备重启恢复和关闭退出。

两个隔离客户端分别验证了旧日志补传、空白设备拉取及重复同步去重。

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

# 打包 Windows 桌面端（NSIS 安装包 + 自动更新签名产物；需本机或 CI 注入 TAURI_SIGNING_PRIVATE_KEY）
Set-Location $repo\monitor-app
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw "$env:USERPROFILE\.tauri\stealth-type.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
npx tauri build
# 产物：monitor-app\src-tauri\target\release\bundle\nsis\StealthType_<ver>_x64-setup.exe（及 .sig）
# 远程自动发版：同步更新 monitor-app 的 3 处版本号（package.json / tauri.conf.json / Cargo.toml）后推送 tag：
#   git tag v0.6.3 && git push origin v0.6.3
# GitHub Actions (.github/workflows/release.yml) 会自动签名并发布 setup.exe、.sig、latest.json 与单文件 exe。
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
