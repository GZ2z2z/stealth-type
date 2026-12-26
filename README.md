# StealthType

把标准十指盲打练习藏进 VS Code 代码注释里，并配一款以石墨灰、橙色和立体键帽为视觉元素的 Windows 本地**独立练习 + 统计监控**桌面软件（Rust + Tauri 2 + React + Three.js）。

## 核心特性

### 1. VS Code 隐蔽指法扩展（`vscode-ext/`）
- **零改文件纯装饰渲染**：使用 VS Code 行内装饰伪元素渲染（惰性初始化 + 逐槽脏区 diff），不修改源代码、不产生脏标记、不触发 `files.autoSave`，鼠标天然无法选中或编辑。
- **隐蔽双行注释布局**：按下 `Alt+R` 后在光标行下方两行（不拆开当前行代码）显示伪装注释，自动适配主流语言注释符（`//`、`#`、`--`、`%`、`<!-- -->`、`/* */` 等）。
- **中英文精确对齐 + 柔和背景高光**：
  - 第 1 行：中文按拼音槽位宽度对齐、英文按正常单词显示；当前待敲汉字或英文单词柔和背景高光。
  - 第 2 行：已敲字母保留绿（一次敲对）/ 黄（错后修正）/ 红（实际敲错的字符，需自行按 `Backspace` 删除后重敲）底色；下一个待敲位置留空并以淡蓝底色提示，后续内容隐藏。
  - 行尾附十指指法提示与相对伸指方向箭头（如 `右5↗`、`右5↗2`、`左4↑2`，大写及 Shift 符号显示对侧小指组合 `右5+左2`），支持 `always` 常显 / `smart` 智能（停顿 900ms 或出错显示）/ `off` 隐藏三种模式。
- **零空闲干扰的键盘接管 + Windows 输入法守护**：
  - 仅在练习激活且光标位于第 2 行输入行时动态接管键盘，闲置时对 VSCodeVim / Neovim 零干扰。
  - Windows 下默认开启 `stealthType.autoSwitchEnglishKeyboard`：进入输入行时自动切至美式英文键盘（`0x0409`）防止按 Shift 误触中文输入法，离开输入行或退出时自动恢复（兼容 VS Code、Insiders、Cursor、Windsurf、VSCodium、Antigravity）。

### 2. Windows 桌面独立练习 + 监控软件（`monitor-app/`）
- **Rust + Tauri 2 + WebView2**：单文件独立 `.exe`，纯离线本地 SQLite（`rusqlite` bundled, WAL 模式）持久化存储，与 VS Code 共享全部练习记录与弱项进度。
- **内置独立练习工作台（`练习` 标签，无需打开 VS Code 即可开练）**：
  - **中文声调拼音叠排 + 等宽代码画布**：中文词库展示汉字 + 上下文声调 Unicode 拼音（支持一键盲打隐藏拼音），英文/数字/符号采用等宽清晰排版与实时光标反馈。
  - **交互式 60% ANSI 2D 键盘 + Three.js 3D 半透明动态双手**：实时高亮目标键位与对侧 Shift 键、演示十指伸展与敲击动画（键帽文字优先显示，提供双手、跟手、隐藏三档，跟手模式在组合键时显示双手，浅/深色主题自适应，WebGL 异常自动降级）。
  - **每日 7 阶段自动强化 + 实时教练提示**：内置 AutoCoach 每日轮换推进与手动跳过、按键音效（`thock` / `click` / `soft` 可调音量）、错手按 Shift 纠正提示、CapsLock / 中文输入法检测横幅与结算弹窗。
- **浅/深色自适应分析面板（点击直达练习）**：
  - **总览**：实时练习状态、今日击键、CPM/WPM 切换（与练习页同步）、一次准确率、错字回退滞后、连续打卡、目标环、趋势曲线、365 天日历热力图，以及按每日目标时长动态缩放的**可点击训练处方**。
  - **指法与按键**：等比例 ANSI 键盘错误率/平均延迟热力图、十指统计条、左右 Shift 组合键专项（含“可能漏按 Shift”）、高频最慢/易错二连键（Bigrams），支持一键启动「强化弱项」。
  - **词库统计**：全部 **16 大内置词库 + 动态「强化弱项」**（共 17 个）进度卡片、状态筛选与易错按键榜，点击任意词库卡片直接进入桌面练习。
  - **历史记录**：分页会话列表、词库与来源（桌面 / VS Code）筛选，点击展开逐行明细与一次/击键双准确率。
  - **设置**：跟随系统/浅色/深色主题、每日字符与时长目标、可选开机显示主窗口、导出 CSV/JSON、SQLite 一致性备份与原子清空历史（同步 `reset-epoch` 防复活）。

### 3. 16 大内置词库（7,080 条）+ 每日 7 阶段自动强化 + 动态「强化弱项」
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
| 顶部工具栏 | 切换自动强化 / 手动选词库 / 跳过当前自动强化阶段 / 重开本轮 / 声调拼音显隐 / 3D 手势模式 / 按键音效与音色 / CPM·WPM |

> 练习中文时请保持英文输入法，直接敲击无声调拼音字母（中文标点自动映射至标准美式键盘键位）。

## 安装本地构建（v0.6.0）

Windows x64 版扩展内含桌面程序。按下文步骤完成构建后，在 `vscode-ext` 目录安装。

```powershell
code --install-extension stealth-type-win32-x64-0.6.0.vsix --force
```

重新加载 VS Code 窗口后，可从右下角 `ST` 菜单启动监控软件。也可直接运行 `stealth-type-monitor.exe`。其他版本见 [Releases](https://github.com/GZ2z2z/stealth-type/releases)。

点击窗口右上角关闭按钮会先保存桌面练习的待写事件，然后退出进程，无托盘常驻。VS Code 练习仍会独立写入本地 `events.jsonl`，下次启动桌面程序时自动补录并去重。退出期间实时看板暂停刷新。开机自启独立设置，开启后会显示主窗口。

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
npm run lint
npm test
npm run build
npm run package
```

在 Windows x64 上，按下节步骤构建监控软件后，回到 `vscode-ext` 运行 `npm run package:win` 即可生成内含监控程序的 VSIX。扩展优先使用本机设置 `stealthType.monitorPath` 指定的完整文件路径，留空或文件不存在时会尝试随包程序。普通 `npm run package` 仍生成独立扩展。

### 桌面练习与监控软件（Node 22+、Rust MSVC、VS BuildTools、WebView2）
```bash
cd monitor-app
npm install
npm run lint
npm test
npm run build
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
cd .. && npx tauri build --no-bundle
```

## 目录与数据说明

- `docs/`：设计文档与实现计划
- `shared/contract.md`：双端跨进程数据与词库契约（v0.5.0）
- `vscode-ext/`：VS Code 扩展源码与 **16 大源词库**（`wordbanks/*.json`）
- `monitor-app/`：Tauri 2 + React + Three.js 桌面练习与监控软件源码
  - `monitor-app/scripts/sync_wordbanks.py`：词库校验与单源同步脚本
  - `monitor-app/src-tauri/wordbanks/`：同步生成的归一化带声调词库（由 Rust `include_str!` 嵌入）
  - `monitor-app/public/models/`：3D 半透明双手 GLB 模型资产
- 默认本地数据目录：`%USERPROFILE%\.stealth-type\`（可通过环境变量 `STEALTH_TYPE_HOME` 覆盖），包含 `events.jsonl`、`stats.db`、`daemon.json`、`reset-epoch`、`wordbanks/`、`exports/` 与 `backups/`。
- 实时推送接口仅绑定 `127.0.0.1`，采用每次启动随机生成的 Bearer token 常量时间鉴权，并校验 `Origin`（防跨站请求）与请求体大小上限。

## 开源数据与资产致谢

内置词库整合自以下开源数据集（均已完成脏词过滤、键盘拼音校验与多音字声调修正）：
- [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords)（MIT）：中英文高频日常词汇
- [fxsjy/jieba](https://github.com/fxsjy/jieba)（MIT）：中文词频参考
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)（MIT）：常用成语与拼音标注
- [lzw10168/sentence-structure](https://github.com/lzw10168/sentence-structure)（CC BY 4.0）：日常中英双语例句
- [mozillazg/pypinyin](https://github.com/mozillazg/python-pinyin)（MIT）：中文短句声调拼音生成

3D 手势与渲染资产：
- [immersive-web/webxr-input-profiles](https://github.com/immersive-web/webxr-input-profiles)（MIT, Copyright (c) 2019 Amazon，详见 [LICENSE-webxr-hands.md](monitor-app/public/models/LICENSE-webxr-hands.md)）：桌面端 3D 双手骨骼 GLB 模型
- [mrdoob/three.js](https://github.com/mrdoob/three.js)（MIT）：WebGL 3D 手势渲染引擎

## License

[MIT](LICENSE)
