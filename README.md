# StealthType

把标准十指盲打练习藏进 VS Code 代码注释里，并配一款高质感机械工作室审美的 Windows 本地**独立练习 + 成长激励 + 统计监控**桌面软件（Rust + Tauri 2 + React + Three.js），以及支持加密 OpenSSH 隧道多端同步的 Windows 原生云同步服务端（`stealth-type-server.exe`）。

## 核心特性（v0.6.0）

### 1. VS Code 隐蔽指法扩展（`vscode-ext/`）
- **零改文件纯装饰渲染**：使用 VS Code 行内装饰伪元素渲染（惰性初始化 + 幂等尾重刷脏区 diff + 十进制位对齐装饰池），不修改源代码、不产生脏标记、不触发 `files.autoSave`，鼠标天然无法选中或编辑。
- **隐蔽双行注释布局**：按下 `Alt+R` 后在光标行下方两行（不拆开当前行代码）显示伪装注释，自动适配主流语言注释符（`//`、`#`、`--`、`%`、`<!-- -->`、`/* */` 等）。
- **中英文精确对齐 + 柔和背景高光**：
  - 第 1 行：中文按拼音槽位宽度对齐、英文按正常单词显示；当前待敲汉字或英文单词柔和背景高光。
  - 第 2 行：已敲字母保留绿（一次敲对）/ 黄（错后修正）/ 红（实际敲错的字符，需自行按 `Backspace` 删除后重敲）底色；下一个待敲位置留空并以淡蓝底色提示，后续内容隐藏。
  - 行尾附十指指法提示与相对伸指方向箭头（如 `右5↗`、`右5↗2`、`左4↑2`，大写及 Shift 符号显示对侧小指组合 `右5+左2`），支持 `always` 常显 / `smart` 智能（停顿 900ms 或出错显示）/ `off` 隐藏三种模式。
- **零空闲干扰的键盘接管 + Windows 输入法守护**：
  - 仅在练习激活且光标位于第 2 行输入行时动态接管键盘，闲置时对 VSCodeVim / Neovim 零干扰。
  - Windows 下默认开启 `stealthType.autoSwitchEnglishKeyboard`：进入输入行时自动切至美式英文键盘（`0x0409`）防止按 Shift 误触中文输入法，离开输入行或退出时自动恢复（兼容 VS Code、Insiders、Cursor、Windsurf、VSCodium、Antigravity）。

### 2. Windows 桌面机械工作室：独立练习 + 成长激励 + 统计监控（`monitor-app/`）
- **Rust + Tauri 2 + WebView2**：单文件独立 `.exe`，纯离线本地 SQLite（`rusqlite` bundled，WAL 模式）持久化存储，与 VS Code 共享全部练习记录与弱项进度；原生离线内嵌纤细圆体等宽字体 **`Maple Mono CN`（SIL OFL 1.1）**，中英文均呈现柔和纤细的等宽圆体排版。
- **纯净浅色 / 纯净碳黑双极性工作室 UI**：
  - 浅色模式采用温润白瓷与日光点阵工作台（零沉重暗色色块），深色模式采用纯碳黑与炽橙余烬边缘光影，配备 68px 毛玻璃顶部导航与 3D 等轴测键帽雕塑（`KeySculpture`）。
- **内置独立练习工作台（`练习` 标签，无需打开 VS Code 即可开练）**：
  - **中文声调拼音叠排 + 等宽代码画布**：中文词库展示汉字 + 上下文声调 Unicode 拼音（支持一键盲打隐藏拼音），空格以纯净空白显示（无干扰中点），英文/数字/符号采用等宽清晰排版与实时光标反馈。
  - **真 3D 雕塑可按压 60% ANSI 机械键盘 + Three.js 3D 半透明动态双手**：CNC 倒角铝合金机身、立体 PBT 键帽裙边与微凹顶面高光，支持按压下沉 `3.8px` 与松开弹簧回弹的实时物理动画及轴下灯效；Three.js 3D 半透明双手按需懒加载，支持 4 款可解锁玻璃材质着色器（`frost` 霜白 / `aurora` 极光青璃 / `ember` 熔岩炽橙 / `obsidian_gold` 曜石流金）与单手聚焦显示，WebGL 异常自动降级。
  - **每日 7 阶段 AutoCoach 进度条 + 实时激励反馈**：顶部横向 7 阶段胶囊进度条支持点击重练与跳过、连击火焰徽章（`≥10` 连击脉冲）、实时 `+XP` 增长指示、5 套 WebAudio 合成机械轴音效（`沉闷 thock` / `清脆 click` / `轻柔 soft` / `麻将音 marble` / `提前段落茶轴 tactile`）、4 款可装配桌面主题（`porcelain` / `matcha` / `graphite` / `sunset`）、错手按 Shift 纠正提示与 CapsLock / 中文输入法检测横幅。
- **成长与游戏化激励中心（`成长` 标签，全部由真实 SQLite 统计实时驱动）**：
  - **7 大段位天梯与等级经验**：青铜键手 → 白银律动 → 黄金指法 → 铂金盲打 → 钻石行云 → 大师飞指（含 `III / II / I` 小段位）→ 宗师无影，搭配 3D 多面体金属段位徽章与流光动效。
  - **7 日循环打卡 + 连胜保护卡**：一键打卡领取递增经验与键力积分（第 7 日宝箱额外赠送连胜保护卡），新账号自带 1 张保护卡，漏打 1 天次日打卡自动抵扣守护连胜。
  - **每日/每周任务 + 10 项生涯里程碑 + 30 项多稀有度成就**：4 项每日任务 + 3 项每周任务实时追踪、6 大分类（速度突破 / 精准掌控 / 坚持打卡 / 十指专项 / 词库探索 / 隐藏彩蛋）× 4 种稀有度（普通 / 稀有 / 史诗 / 传说）成就图鉴。
  - **键力积分奖励库（18 件道具）**：用练习与任务赢取的键力积分兑换并装配 3D 手部材质、工作台主题、客制化轴体音效、段位徽章框，或重复兑换连胜保护卡。
- **分析监控与点击直达练习**：
  - **总览**：3D 键帽雕塑 Hero、今日击键与段位经验、7 日打卡条、每日任务卡片、CPM/WPM 切换、一次准确率、错字回退滞后、连续打卡、目标环、趋势曲线、365 天炽橙热力图，以及按每日目标时长动态缩放的**可点击训练处方**。
  - **指法分析**：等比例 ANSI 键盘错误率/平均延迟热力图、十指统计条、左右 Shift 组合键专项（含“可能漏按 Shift”）、高频最慢/易错二连键（Bigrams），支持一键启动「强化弱项」。
  - **词库**：全部 **16 大内置词库 + 动态「强化弱项」**（共 17 个）进度卡片、状态筛选与易错按键榜，点击任意词库卡片直接进入桌面练习。
  - **历史记录**：分页会话列表、词库与来源（桌面 / VS Code）筛选，点击展开逐行明细与一次/击键双准确率。
  - **设置与云端同步总控台**：配置远程同步地址、Bearer Token、设备名、完成练习/启动时自动同步、一键测试连接延迟与立即增量同步、查看离线待同步队列与多台已连接设备；另含主题、每日目标、开机自启、导出 CSV/JSON、SQLite 一致性备份与原子清空历史。

### 3. Windows 原生多设备云同步服务端（`sync-server/` → `stealth-type-server.exe`）
- **单文件 Rust 原生服务**：独立内嵌 SQLite（`cloud-sync.db`，WAL 模式），默认仅监听 `127.0.0.1:37890`，配合 **OpenSSH 本地端口转发隧道**跨多台 Windows 电脑加密同步，无需暴露公网端口、无需域名或 HTTPS 证书。
- **完全目录隔离与安全防护**：默认部署至 `C:\StealthTypeServer\{bin,data,logs}`，独立按天滚动日志 `server-YYYY-MM-DD.log`（绝不记录明文 Token）；首次启动自动生成 64 位十六进制随机 Bearer Token（常量时间校验）、拦截非空 `Origin`（`403`）、单次 4 MiB / 10,000 事件上限（`413`）与有界 4 线程工作池。
- **离线容错与 CRDT 合并**：桌面端每条本地/VS Code 事件自动原子写入 `sync_outbox`，断网离线零丢数据；恢复连通后按 `event_id` 幂等去重同步事件，并对签到、任务/成就领取、奖励解锁（集合并集）与装备/连胜保护卡（LWW）执行顺序无关 CRDT 合并。详见 [sync-server/deploy/README.md](sync-server/deploy/README.md) 与 [shared/contract.md](shared/contract.md)。

### 4. 16 大内置词库（7,080 条）+ 每日 7 阶段自动强化 + 动态「强化弱项」
- **每日 7 阶段自动强化（AutoCoach）**：按日期轮换多词库阶段，自动依次训练：**纯数字与回弹（`num-pure`、`num-ladder`） → 纯符号与回弹（`sym-pure`、`pinky-symbols`） → 右 Shift（`right-shift`） → 左 Shift（`left-shift`） → 强化弱项（`weak-drill`） → 英文与代码 → 中文与混打**，当天记住进度、次日开启新一轮，完成后进入自适应循环。
- **双端统一 SRS 弱项毕业**：VS Code 与桌面端共享 `events.jsonl` 与 `stats.db`，按**词组出现维度**追踪熟练度，易错词、弱键、弱二连键与弱手指自动聚合进 `weak-drill`，单个词组连续 3 次零失误全对自动毕业。
- **内置 16 大词库清单**（均通过单源校验脚本验证 100% 美式键盘可敲、零重复、纯手型 Shift 隔离与多音字声调校验）：
  - 专项指法：**纯数字**（240，仅 `0-9`）、**纯符号**（240，覆盖全部 32 个美式 ASCII 符号）、**数字回弹**（200）、**右小指符号**（200）、**右 Shift**（200，纯左半区 21 个上档键）、**左 Shift**（200，纯右半区 26 个上档键）。
  - 综合实战：**中文常用**（500）、**中文高频词**（1,000 组 / 4,000 词）、**诗词成语**（750 组 / 1,674 成语 + 192 诗句）、**中文技术**（350）、**英文常用**（450）、**英文高频词**（1,000 组 / 6,000 词）、**英文编程**（350）、**标点符号**（450，中英双语标点混排）、**数字与符号**（500）、**综合混打**（450）。
- **双端自定义词库**：将自定义 `.json` 放入 `%USERPROFILE%\.stealth-type\wordbanks\`，VS Code 与桌面软件均可自动加载（同 `id` 可覆盖内置词库，格式详见 [shared/contract.md](shared/contract.md)）。

## 快捷键

### VS Code 扩展
| 快捷键 | 功能 |
| --- | --- |
| `Alt+R` | 开始 / 结束当前文件指法练习（默认进入每日 7 阶段自动强化模式） |
| `Alt+W` | 一键进入「强化弱项」词典 |
| `Alt+T` | 切至手动模式并随机切换词库 |
| 点击右下角 `ST` 状态栏 | 开关练习 / 回到自动强化 / 手动选择词库 / 强化弱项 / 切换手指提示模式 / 启动桌面软件 |

### 桌面独立练习工作台（`monitor-app`）
| 快捷键 / 操作 | 功能 |
| --- | --- |
| `Esc` | 暂停 / 恢复练习（结算弹窗打开时关闭弹窗） |
| `Backspace` | 退格删除并修正红色错误字符 |
| `Enter`（完成结算时） | 自动强化模式进入下一阶段 / 手动模式开启新一轮练习 |
| 顶部工具栏与阶段条 | 切换自动强化 / 手动选词库 / 点击重练或跳过当前阶段 / 声调拼音显隐 / 3D 双手与单手聚焦 / 5 种机械轴音效 / CPM·WPM |

> 练习中文时请保持英文输入法，直接敲击无声调拼音字母（中文标点自动映射至标准美式键盘键位）。

## 下载与安装（v0.6.0）

前往 [Releases](https://github.com/GZ2z2z/stealth-type/releases) 下载 `v0.6.0` 产物：
1. 安装 VS Code 插件（可选，也可单独使用桌面软件练习）：
   ```bash
   code --install-extension stealth-type-0.6.0.vsix --force
   ```
2. 直接双击运行 `stealth-type-monitor.exe` 即可开始独立练习、查看成长进度或实时监控；若想从 VS Code 状态栏一键启动，可在 VS Code 设置中将 `stealthType.monitorPath` 指向该 `.exe`（留空时会自动探测常见路径）。
3. （可选）多设备云同步：将 `stealth-type-server.exe` 部署至自己的 Windows 服务器并建立 OpenSSH 本地隧道，详见 [sync-server/deploy/README.md](sync-server/deploy/README.md)。

## 从源码构建与验证

### 词库单源校验与同步（修改 `vscode-ext/wordbanks/*.json` 后必跑）
`vscode-ext/wordbanks/` 为唯一词库真源，`monitor-app/src-tauri/wordbanks/` 为其同步生成的带声调拼音紧凑 JSON：
```bash
uv run monitor-app/scripts/sync_wordbanks.py          # 校验并同步至 monitor-app
uv run monitor-app/scripts/sync_wordbanks.py --check  # 只读校验双端一致性与全部数据约束
```

### VS Code 插件（Node 22+）
```bash
cd vscode-ext
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm run package
```

### 桌面练习与监控软件（Node 22+、Rust MSVC、VS BuildTools、WebView2）
```bash
cd monitor-app
npm install
npm run typecheck
npm run lint
npm test
npm run build
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
cd .. && npx tauri build --no-bundle
```

### Windows 原生远程云同步服务端（Rust MSVC）
```bash
cd sync-server
cargo test
cargo clippy --all-targets -- -D warnings
cargo build --release
```

快速部署与双机 OpenSSH 隧道接入（详情见 [sync-server/deploy/README.md](sync-server/deploy/README.md)）：
```powershell
# 1. 目标 Windows 服务器（管理员 PowerShell）：安装开机自启计划任务 StealthTypeSyncServer
.\sync-server\deploy\install-windows-service.ps1 -SourceExe .\stealth-type-server.exe
Get-Content C:\StealthTypeServer\data\server-token.txt

# 2. 两台个人 Windows PC：建立自动重连加密隧道（本地 37890 -> 服务器 127.0.0.1:37890）
.\sync-server\deploy\start-ssh-tunnel.ps1 -Target "Administrator@<服务器IP>"
```

## 目录与数据说明

- `docs/`：设计文档与实现计划
- `shared/contract.md`：双端跨进程、成长系统与远程云同步完整数据契约（v0.6.0）
- `vscode-ext/`：VS Code 扩展源码与 **16 大源词库**（`wordbanks/*.json`，7,080 条）
- `monitor-app/`：Tauri 2 + React + Three.js 桌面练习、成长与监控软件源码
  - `monitor-app/scripts/sync_wordbanks.py`：词库校验与单源同步脚本
  - `monitor-app/src-tauri/wordbanks/`：同步生成的归一化带声调词库（由 Rust `include_str!` 嵌入）
  - `monitor-app/public/models/`：3D 半透明双手 GLB 模型资产
  - `monitor-app/public/fonts/`：离线内嵌 `Maple Mono CN` WOFF2 纤细圆体等宽字体子集
- `sync-server/`：独立 Windows 原生云同步服务端源码与 PowerShell 运维/隧道脚本（`deploy/`）
- 默认本地数据目录：`%USERPROFILE%\.stealth-type\`（可通过环境变量 `STEALTH_TYPE_HOME` 覆盖），包含 `events.jsonl`、`stats.db`、`daemon.json`、`reset-epoch`、`wordbanks/`、`exports/` 与 `backups/`。
- 本地实时推送接口与远程云同步服务端均默认仅绑定 `127.0.0.1`，采用随机 Bearer Token 常量时间鉴权，并强制校验 `Origin`（防跨站请求）与请求体/批次大小上限。

## 开源数据、字体与资产致谢

内置词库整合自以下开源数据集（均已完成脏词过滤、键盘拼音校验与多音字声调修正）：
- [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords)（MIT）：中英文高频日常词汇
- [fxsjy/jieba](https://github.com/fxsjy/jieba)（MIT）：中文词频参考
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)（MIT）：常用成语与拼音标注
- [lzw10168/sentence-structure](https://github.com/lzw10168/sentence-structure)（CC BY 4.0）：日常中英双语例句
- [mozillazg/pypinyin](https://github.com/mozillazg/python-pinyin)（MIT）：中文短句声调拼音生成

字体、3D 手势与渲染资产：
- [subframe7536/maple-font](https://github.com/subframe7536/maple-font)（SIL Open Font License 1.1，详见 [LICENSE-maple-mono.txt](monitor-app/public/fonts/LICENSE-maple-mono.txt)）：离线内嵌 `Maple Mono CN` 中英文等宽圆体字体
- [immersive-web/webxr-input-profiles](https://github.com/immersive-web/webxr-input-profiles)（MIT, Copyright (c) 2019 Amazon，详见 [LICENSE-webxr-hands.md](monitor-app/public/models/LICENSE-webxr-hands.md)）：桌面端 3D 双手骨骼 GLB 模型
- [mrdoob/three.js](https://github.com/mrdoob/three.js)（MIT）：WebGL 3D 手势渲染引擎

## License

[MIT](LICENSE)
