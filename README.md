# StealthType

把标准十指盲打练习藏进 VS Code 代码注释里，并配一款 Apple 审美的 Windows 本地监控软件（Rust + Tauri 2）。

## 特性

### 1. VS Code 扩展（`vscode-ext/`）
- **零改文件纯装饰渲染**：使用 VS Code 行内装饰伪元素渲染，不修改源代码、不产生脏标记、不触发 `files.autoSave`，鼠标天然无法选中或编辑。
- **隐蔽双行注释布局**：按下 `Alt+R` 后在光标行下方两行（不拆开当前行代码）显示伪装注释，自动适配当前语言注释符（`//`、`#`、`--`、`%`、`<!-- -->`、`/* */`）。
- **中英文精确对齐 + 柔和背景高光**：
  - 第 1 行：中文按拼音槽位宽度对齐、英文按正常单词显示；当前待敲汉字或英文单词柔和背景高光（不使用 `[]`/`【】`）。
  - 第 2 行：已敲字母保留绿（一次敲对）/ 黄（错后修正）/ 红（实际敲错的字符，需自行按 `Backspace` 删除后重敲）底色；下一个待敲位置留空并以淡蓝底色高光提示（不提前露出字母），后续内容隐藏。
  - 行尾附十指指法提示：`左1`小指、`左2`无名指、`左3`中指、`左4`食指、`左5`拇指、`右1`拇指、`右2`食指、`右3`中指、`右4`无名指、`右5`小指，大写及 Shift 符号显示对侧小指组合（如 `右5+左2`）。
- **光标作用域隔离**：仅光标位于第 2 行输入行时接管键盘，点击其他代码行完全正常编码。
- **16 大静态词库（2,955 条）+ 默认每日 7 阶段自动强化模式 + 动态「强化弱项」词典**：
  - 按 `Alt+R` 默认开启**自动强化模式**，无需手动切换，每日自动依次训练：**纯数字/回弹（`num-pure`、`num-ladder`） → 纯符号/回弹（`sym-pure`、`pinky-symbols`） → 右 Shift 专项（`right-shift`） → 左 Shift 专项（`left-shift`） → 强化弱项（`weak-drill`） → 英文与代码 → 中文与混打**，当天跨窗口记住进度、次日自动开启新一轮，完成 7 阶段后进入自适应循环。
  - 点击右下角 `ST` 菜单时，**纯数字（80 条，仅 `0-9`）**、**纯符号（80 条，覆盖全部 32 个美式键盘 ASCII 符号）**排在最顶部，方便先单独练熟。
  - 行尾手指提示支持**相对伸指方向箭头**（如 `右5↗`、`右5↗2`、`右5↗3`、`左4↑2`），方便不低头找 `[] \ / ' - =` 与顶排数字。
  - 其余内置词库：中文常用（216）、中文高频词（450 组 / 1,800 词）、诗词成语（372 组 / 900 成语 + 72 诗句）、中文技术（112）、英文常用（158）、英文高频词（500 组 / 3,000 词）、英文编程（109）、标点符号（219）、数字与符号（237）、综合混打（182），支持 `%USERPROFILE%\.stealth-type\wordbanks\` 自定义 JSON 扩充。

### 2. Windows 桌面监控软件（`monitor-app/`）
- **Rust + Tauri 2 + WebView2**：单文件独立 `.exe`（约 11 MB），纯离线本地 SQLite（`rusqlite` bundled）持久化存储。
- **Apple 质感浅/深色自适应 UI**：
  - **总览**：实时练习状态、今日击键、CPM/WPM 切换、一次准确率、连续打卡、目标环、趋势曲线、365 天热力图。
  - **指法与按键**：ANSI 键盘错误率/平均延迟热力图、十指统计条、Shift 组合键专项（含“可能漏按 Shift”）。
  - **词库统计**：10 大词库进度与高频易错按键榜。
  - **历史记录**：会话列表及点击展开逐行明细。
  - **设置**：跟随系统/浅色/深色、每日目标、最小化到托盘、开机自启、导出 CSV/JSON、SQLite 备份与清空历史（含 `reset-epoch` 防复活同步）。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Alt+R` | 开始 / 结束当前文件指法练习（默认进入每日 7 阶段自动强化模式） |
| `Alt+W` | 一键进入「强化弱项」词典（易错词、弱键、弱二连键与弱手指，每 5 行自动进化） |
| `Alt+T` | 切至手动模式并随机切换词库 |
| 点击右下角 `ST` 状态栏 | 开关练习 / 回到自动强化 / 手动选择词库 / 强化弱项 / 切换手指提示模式 / 启动监控 `.exe` |

> 练习中文时请保持英文输入法，直接敲击无声调拼音字母（中文标点自动映射至标准美式键盘键位）。

## 下载与安装

前往 [Releases](https://github.com/GZ2z2z/stealth-type/releases) 下载最新版本产物：
1. 安装 VS Code 插件：
   ```bash
   code --install-extension stealth-type-0.4.2.vsix --force
   ```
2. 直接双击运行 `stealth-type-monitor.exe`；若想在 VS Code 状态栏一键启动，请在 VS Code 设置中将 `stealthType.monitorPath` 指向该 `.exe` 路径。

## 从源码构建

### VS Code 插件
```bash
cd vscode-ext
npm install
npm test
npm run package
```

### 桌面监控软件（需 Node 22+、Rust MSVC、VS BuildTools、WebView2）
```bash
cd monitor-app
npm install
npm run lint
npm run build
cd src-tauri && cargo test
cd .. && npx tauri build --no-bundle
```

## 目录与数据说明

- `docs/`：设计文档与实现计划
- `shared/contract.md`：双端跨进程数据契约
- `vscode-ext/`：VS Code 扩展源码与 8 大词库
- `monitor-app/`：Tauri 2 + React 监控软件源码
- 默认本地数据目录：`%USERPROFILE%\.stealth-type\`（可通过环境变量 `STEALTH_TYPE_HOME` 覆盖），包含 `events.jsonl`、`stats.db`、`daemon.json` 与 `reset-epoch`。
- 实时推送接口仅绑定 `127.0.0.1` 并使用每次启动随机生成的 Bearer token 鉴权。

## 词库数据致谢

内置词库整合自以下开源数据集（均已过滤脏词与噪音并完成键盘拼音校验）：
- [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords)（MIT）：中英文高频日常词汇
- [fxsjy/jieba](https://github.com/fxsjy/jieba)（MIT）：中文词频参考
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)（MIT）：常用成语与拼音标注
- [lzw10168/sentence-structure](https://github.com/lzw10168/sentence-structure)（CC BY 4.0）：日常中英双语例句
- [mozillazg/pypinyin](https://github.com/mozillazg/python-pinyin)（MIT）：中文短句拼音生成

## License

[MIT](LICENSE)
