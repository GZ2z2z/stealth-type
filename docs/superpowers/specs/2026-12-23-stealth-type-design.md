# StealthType 设计文档

日期：2026-12-23  
工作区：`d:\tools\stealth-type\`  
状态：待用户最终批准

## 1. 意图与背景（Intent & Why）

在 VS Code 日常写代码的环境中，以“伪装成代码注释”的方式隐蔽练习标准十指盲打。采用与用户现有 `b4dman-stealth-novel-reader` 一致的**零改文件纯装饰方案**，不修改原代码、不触发 `files.autoSave`、鼠标天然无法选中或编辑；通过快捷键随时开始/结束、随机切换多类别词库；同时通过独立的 Apple 审美 Windows `.exe` 监控软件（Rust + Tauri 2）长期记录、可视化并分析所有打字数据。

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **VS Code 隐蔽指法练习插件**：
   - `Alt+R` 开始/结束练习；`Alt+T` 随机切换词库（不连续重复当前词库）。
   - **零改文件纯装饰渲染（与 `stealth-novel-reader` 同款）**：按 `Alt+R` 时固定在当前光标所在代码行的**下两行**（第 `L+1` 行为题面、第 `L+2` 行为输入行），**绝不修改文档内容、绝不拆开当前代码行、绝不触发 `files.autoSave`**；鼠标天然无法选中或编辑装饰文本。
   - **空行与有代码行的兼容**：第 `L+1` / `L+2` 行为空行或纯缩进行时，直接贴合缩进渲染成逼真注释（如图 2/3）；若某行已有代码，则在该行代码尾部加空格后追加注释装饰（不遮挡、不修改原代码，用户自己在空行处开启效果最佳）；若文件下方不足两行，给出轻量状态栏提示。
   - 启动后自动将光标移到第 `L+2` 行（空白行移至缩进位，非空白行移至行尾），准备接管输入。
   - 按当前语言自动适配注释语法（`//`、`#`、`--`、`%`、以及块注释语言如 `/* ... */` / `<!-- ... -->`）。
   - **第 1 行（题面）**：中文按拼音宽度与第 2 行精确对齐显示；英文单词正常带空格显示；当前正在敲的汉字或英文单词同步柔和背景高光（不使用 `[]`/`【】`）。
   - **第 2 行（输入行，方式 A）**：已敲过的字母保留显示并带背景状态色（绿色=一次敲对、红色=当前敲错、黄色=错后修正）；**未敲部分仅额外露出紧挨着的下一个待敲字母**（淡蓝背景色，不使用 `[]`/`【】`），后续字母隐藏；行尾紧跟手指提示（如 `左2`、`右2`、`右5+左2`）。
   - **原地重敲**：敲错时当前字母标红停在原地，无需退格，直接补敲正确键后变黄并推进到下一个。
   - **作用域隔离**：仅光标在第 `L+2` 行（输入行）且无跨行选区时接管键盘；点击其他代码行或按上下方向键离开第 `L+2` 行，键盘立即完全归还正常编辑。
   - **丰富词库**：内置 8 大词库（中文常用/文学诗词/编程术语、英文高频/编程表达、中英文标点、数字与符号、综合混打），中文附带预校对多音字准确无声调拼音。
2. **独立监控软件（Rust + Tauri 2 Windows `.exe`）**：
   - Apple 审美（macOS / Apple Health / Screen Time 质感：毛玻璃圆角卡片、柔和留白、清晰排版层级、浅/深色跟随系统与手动切换、丝滑微动效）。
   - 离线本地 SQLite 长期落盘统计，支持系统托盘常驻、实时同步刷新与开机自启（可选）。
   - 覆盖总览（今日指标/目标环/曲线/365 天热力图）、键盘与十指（`左1`–`左5`、`右1`–`右5`）错误与延迟热力图、词库维度统计、会话历史明细、设置与数据导出/备份/清空。
3. **无损实时数据链路**：即使 `.exe` 监控软件未启动，VS Code 插件也完整保存全部练习记录；一旦打开监控软件，自动补齐历史并实时刷新当前敲击指标。

### 非目标（Non-Goals）
- 不支持云同步、账号登录或多人排行（纯本地隐私优先）。
- 不接入中文输入法（IME）候选词上屏，练习时保持英文输入法直接敲无声调拼音字母与映射的 ASCII 标点键。
- 不支持 macOS / Linux 打包发布（当前仅面向本机 Windows 构建 `.exe` 与 `.vsix`）。
- 不改动用户现有的 VS Code 全局设置（如主题、字体、`files.autoSave`）。

### 反目标（Anti-Goals）
- 修改或污染源代码：绝不向用户代码文件写入任何字符或换行，绝不产生脏标记或 Git diff。
- 破坏正常编码：光标不在第 `L+2` 行时不得拦截任何按键；点击或拖选普通代码行不得受干扰。
- 使用括号标记当前字母：禁止使用 `[]`、`【】` 包裹待敲字母或题面高亮。
- 引入易随 VS Code 升级崩溃的原生 Node C++ 插件（如 `better-sqlite3`）。

## 3. 约束与环境现状

### 已确认的本机环境
- OS：Windows（PowerShell 7）
- VS Code：`1.151.1`（`D:\Microsoft VS Code\bin\code.cmd`）
  - 用户 `keybindings.json` 无 `Alt+R` / `Alt+T` 冲突。
  - 用户 `settings.json` 当前为 `"files.autoSave": "onFocusChange"`、`"workbench.colorTheme": "Visual Studio Light"`（暖白背景 `#f8f6f0`）、红色光标 `#e51400`、`JetBrains Mono` 16px、`lineHeight: 26`、`letterSpacing: 0.5`。纯装饰零改文件方案彻底规避了 `onFocusChange` 自动存盘冲突；同时浅色配色将针对暖白纸感背景做护眼低饱和调校。
- Node：`v22.19.0` + `npm` / `npx`
- Rust：`stable-x86_64-pc-windows-msvc` (`1.100.0`)
- Visual Studio Build Tools：已安装 **2022 BuildTools** 与 **2019 BuildTools**（含 `Microsoft.VisualStudio.Component.VC.Tools.x86.x64`）
- WebView2 Runtime：`159.0.4402.72`
- 注：`@tauri-apps/cli`、`@vscode/vsce` 尚未全局安装，构建阶段通过项目 `devDependencies` / `npx` 或 `cargo` 安装即可。

### VS Code API 边界
1. **纯装饰不撑开新行**：与 `stealth-novel-reader` 相同，`TextEditorDecorationType` 的 `after`/`before` 不会把下面代码往下推，因此直接锚定在已存在的第 `L+1`、`L+2` 行上（零文档修改、零脏标记、天然不可选中）。
2. **快捷键冲突细节**：VS Code 默认 `Alt+R` 在查找输入框聚焦时用于切换正则搜索，因此插件 `alt+r` 绑定在 `editorTextFocus && !findInputFocussed`；`alt+t` 绑定在 `editorTextFocus`。
3. **Shift 键识别限制**：VS Code `type` 命令只接收最终输出字符（如 `"s"` 或 `"S"`），不提供原始 Shift 键按下事件，因此主十指统计按目标基础键归因，Shift 组合键另设专项卡片。

## 4. 技术方案选型（Approaches）

| 方案 | 描述 | 权衡 | 结论 |
|------|------|------|------|
| 方案 1：VS Code 插件 + .NET 10 WPF/WebView2 | C# 壳套 WebView2，SQLite 落盘 | 构建快，但运行多一层 .NET 宿主，体积偏大 | 未选 |
| **方案 2：VS Code 插件 + Rust / Tauri 2（已选）** | TypeScript 插件 + Tauri 2（Rust + WebView2 + `rusqlite` bundled）+ React/Vite Apple 审美前端 | `.exe` 体积最小、内存最低、启动快、单实例托盘稳；本机已具备 VS2022 C++ BuildTools、Rust 1.100 和 WebView2 159 | **用户选定** |
| 方案 3：VS Code 插件 + Python PyWebView + PyInstaller | Python 套 WebView2 打包 | 体积 50–80MB+，启动较慢，偶发杀软误报 | 未选 |

## 5. 系统架构与详细设计

目录布局：
```text
d:\tools\stealth-type\
  docs\superpowers\specs\2026-12-23-stealth-type-design.md
  shared\                    # 数据契约示例 JSON 与词库规范
  vscode-ext\                # VS Code 扩展（TypeScript -> .vsix）
    src\
      extension.ts           # 入口、命令注册、事件监听、状态栏
      session.ts             # 练习会话状态机、原地重敲、行推进、指标计算
      anchorTracker.ts       # 锚点行追踪（借鉴 stealth-novel-reader line-delta 平移）
      renderer.ts            # 纯装饰伪元素渲染、背景色块、CJK/拼音槽位对齐
      commentSyntax.ts       # 按 languageId 映射行/块注释语法
      fingerMap.ts           # 十指编号（左1..左5 / 右1..右5）及 Shift 组合规则
      wordbanks.ts           # 内置词库加载 + 用户扩展词库扫描 + 不重复随机切换
      telemetry.ts           # events.jsonl 原子追加 + reset-epoch 检测 + 127.0.0.1 推送
      keyCapture.ts          # 仅第 L+2 行生效的键盘接管（type / Backspace / Enter / Tab）
    wordbanks\               # 8 个内置词库 JSON
    package.json
  monitor-app\               # Tauri 2 桌面监控应用（Rust + React/TS/Vite）
    src\                     # Apple 审美前端（总览 / 指法键盘 / 词库 / 历史 / 设置）
    src-tauri\               # Rust 后端（SQLite、JSONL 增量入库、127.0.0.1 HTTP、托盘、单实例）
```

### 5.1 插件交互与视觉规范

1. **启动与锚点位置（用户已拍板，纯装饰零改文件）**：
   - 假设用户在行 `L`（例如 `static bool parse_csv_doubles(...)`）按 `Alt+R`：
   - 第 `L+1` 行渲染题面注释装饰，第 `L+2` 行渲染输入行注释装饰，继承行 `L` 的视觉缩进（空白行用前导空格或 `margin-left`，有代码行在行尾加间距追加），原文件字节**零修改**。
   - 空白行视觉效果：
     ```c
     static bool parse_csv_doubles(const char *s, double *out, uint8_t count)
     //这   只   是   一  个  测   试。
     //zhezhis   左2
     {
     ```
   - 若 `L+2 >= document.lineCount`（下方不足两行），状态栏提示 `请在代码行下方留出至少 2 行` 且不启动会话。
   - 若在练习中按 `Alt+R`：立即清空所有装饰、结束会话并写入 `session_end` 事件，原文件全程无修改。
   - 光标定位：启动后光标移至第 `L+2` 行（空白行移到 `0` 或缩进末尾，非空白行移到行尾）；后续用户在第 `L+1` / `L+2` 行**上方**增删代码行时，`anchorTracker.ts` 按 `onDidChangeTextDocument` 的 `lineDelta` 自动平移 `anchorLine`。

2. **第 1 行对齐与高光规则**：
   - **中文 `zh`**：拼音**连续敲击，字与字之间不加空格**；中文标点映射为标准美式键盘 ASCII 键（`，`→`,`、`。`→`.`、`！`→`!`、`？`→`?`、`；`→`;`、`：`→`:`、`、`→`\`、`（`→`(`、`）`→`)`、`“`/`”`→`"`、`‘`/`’`→`'`、`—`→`-`、`《`→`<`、`》`→`>`、`【`→`[`、`】`→`]`）。
     - **零额外空格精准对齐**：每个字/标点作为一个 `token`，定义槽位宽度 `slotCh = max(topDisplayCols, targetKeyLen)`（全角中文/标点占 `2ch`，ASCII 占 `1ch`）。第 1 行将该 `token` 渲染在固定宽度的行内居中装饰块中；第 2 行对应字母序列占据相同视觉总宽度（多余宽度以纯视觉 `margin-right` / `padding-right` 补齐，**不要求用户敲额外空格**）。
     - 当前待敲汉字或标点在第 1 行同步显示柔和背景高光（无括号）。
   - **英文/数字/标点 `en`**：按单词 + 单空格渲染，第 2 行目标就是精确 ASCII 字符 + 空格，天然 `1ch` 一一对齐；当前正在敲的整个单词在第 1 行同步显示柔和背景高光（无括号）。
   - **综合混打 `mixed`（我的默认约定）**：使用统一 `tokens` 数组，`kind` 为 `"zh" | "en" | "num" | "punct" | "space"`。`zh`/`punct` 按 `slotCh` 对齐且无强制空格、单字高光；`en`/`num` 整词高光，相邻 `en`/`num` 之间以正常 `space` token（需敲空格）分隔；汉字与英文/数字交界处仅保留视觉小间隙，不强制敲空格。

3. **第 2 行状态色与显示（方式 A，无 `[]`/`【】`）**：
   - **仅显示**：`已敲部分（0..cursor-1）` + `紧挨着的下一个待敲字符（cursor）`；`> cursor` 全部隐藏。
   - **配色**（自动适配 Light / Dark 主题，暖白背景调校）：
     - 一次敲对（`correct`）：柔和浅绿背景（如 Light `#d8f5d0` + `#1e5f23`）。
     - 敲错修正后（`corrected`）：柔和琥珀/浅黄背景（如 Light `#fde6b0` + `#7a4f01`）。
     - 当前待敲尚未出错（`pending`）：柔和浅蓝背景（如 Light `#cde4ff` + `#134e9b`）。
     - 当前待敲刚敲错（`error`，原地重敲停在此处）：柔和浅红/粉背景（如 Light `#ffd4d8` + `#9e1c2b`）。
     - 第 1 行当前字/词高光：极柔和浅蓝或浅琥珀背景（不刺眼、无括号）。
   - **手指提示**：紧跟当前待敲字符右侧留 `2–3ch` 间距，以淡灰注释风格伪元素显示（如 `左2`、`右2`、`右5+左2`）。

4. **十指编号映射（用户已拍板）**：
   - 左手从左到右：`左1` 小指（`` ` `` `1` `q` `a` `z`、左 Shift）、`左2` 无名指（`2` `w` `s` `x`）、`左3` 中指（`3` `e` `d` `c`）、`左4` 食指（`4` `5` `r` `t` `f` `g` `v` `b`）、`左5` 拇指（Space）。
   - 右手从左到右：`右1` 拇指（Space，默认提示 `右1`）、`右2` 食指（`6` `7` `y` `u` `h` `j` `n` `m`）、`右3` 中指（`8` `i` `k` `,`）、`右4` 无名指（`9` `o` `l` `.`）、`右5` 小指（`0` `-` `=` `p` `[` `]` `\` `;` `'` `/`、右 Shift）。
   - **Shift 组合键**（大写字母及 `!@#$%^&*()_+{}|:"<>?~`）：对侧手小指 + 目标键手指，例如 `S` → `右5+左2`，`K` → `左1+右3`，`!` → `右5+左1`。

5. **键盘接管与光标隔离**：
   - 维护上下文键 `stealthType.active` 与 `stealthType.onInputLine`（仅当 `active && 当前编辑器 === 锚点编辑器 && 单光标位于第 L+2 行 && 选区为空` 时为 `true`）。
   - `type` 命令在 `stealthType.onInputLine === true` 时截获输入进入练习状态机，**否则立即透传 `default:type`**（零副作用、零延迟）。
   - 在 `stealthType.onInputLine === true` 时吞掉 `backspace` / `deleteLeft` / `enter` / `tab`，防止误改注释下方原本的代码。
   - 用户点击其他代码行或按上下方向键离开第 `L+2` 行，键盘立刻归还正常编辑；再点回第 `L+2` 行自动恢复接管。

6. **会话生命周期与多窗口（我的默认约定）**：
   - 每个 VS Code 窗口同时最多活跃 1 个练习位置：切走标签页时挂起键盘接管、保持原标签页装饰以便切回续练；在另一文件按 `Alt+R` 会先结束前一文件会话再开新会话；关闭锚点文档时自动结束该会话。
   - 练习中按 `Alt+T` 随机切换词库：**结束当前词库会话并自动开启新词库会话**（保证 SQLite 中 `sessions` 与 `bank_id` 一一对应，历史记录清晰无歧义）；未开启练习时按 `Alt+T` 仅切换默认词库供下次 `Alt+R` 使用。
   - 同一行敲完最后一个按键立刻无缝切换为当前词库的下一行，记录 `line_complete`。
   - 状态栏右下角提供低调微状态项（`ST · 词库名 · CPM`，点击可开关练习或一键启动监控 `.exe`）。

### 5.2 统计口径约定（我的默认约定，供核对）

1. **速度与字数单位**：统一以 **ASCII 有效击键数 (`charCount = targetText.length`)** 计算 `CPM`、`WPM`（`WPM = CPM / 5`）、`今日字数` 与每日目标环，确保 8 大词库（中文拼音/英文/数字/标点/混打）可汇总可对比；中文与混打行另附 `hanziCount` 作次要参考。
2. **闲置暂停过滤**：相邻两键间隔超过 `5000ms` 的时长不计入有效打字耗时。
3. **原地重敲准确率**：
   - `totalKeystrokes` = 有效击键尝试总数（错敲 + 敲对）
   - `errorCount` = **错误按键总次数**（同一位置连续错 3 次计为 3）
   - `correctedCount` = **曾出错并最终修正的位置数**（同一位置错 3 次只计 1）
   - `firstTryCorrect = charCount - correctedCount`
   - 主 `accuracy` = **一次准确率**（`firstTryCorrect / charCount`）；详情同时展示“击键准确率”（`charCount / totalKeystrokes`）与“一次对 / 修正后 / 错敲次数”。
4. **Shift 组合键归因**：主十指热力条按目标基础键手指 (`finger`) 归因（不因无法探测原始 Shift 键而扭曲小指数据）；Shift 组合键独立展示在“Shift 组合键专项统计”中，当目标为大写/Shift 符号且实际敲下对应非 Shift 键（如目标 `S` 实敲 `s`）时标记“可能漏按 Shift”。

### 5.3 词库体系

内置 8 个词库（置于 `vscode-ext/wordbanks/*.json`），同时自动扫描合并 `%USERPROFILE%\.stealth-type\wordbanks\*.json` 支持自定义扩充：
1. `zh-common` — 中文常用短句（100+ 条）
2. `zh-literature` — 中文散文名句 / 成语诗词（70+ 条）
3. `zh-tech` — 中文编程与工程术语短句（60+ 条）
4. `en-common` — 英文高频单词与实用短句（100+ 条）
5. `en-tech` — 英文编程词汇与注释短句（70+ 条）
6. `punct-zh-en` — 中英文标点专项（50+ 条）
7. `numbers-symbols` — 数字、日期、IP、表达式与符号专项（50+ 条）
8. `mixed-all` — 中英数标点综合混打（60+ 条）

词库 JSON 统一结构：
```json
{
  "id": "zh-common",
  "name": "中文常用",
  "mode": "zh",
  "items": [
    {
      "tokens": [
        { "display": "这", "keys": "zhe", "kind": "zh" },
        { "display": "。", "keys": ".", "kind": "punct" }
      ]
    }
  ]
}
```
英文/标点/数字词库也允许简化写作 `{ "text": "static bool parse(int n)" }`，由 `wordbanks.ts` 统一归一化为 `tokens`。

### 5.4 数据契约与实时同步

数据根目录：`%USERPROFILE%\.stealth-type\`（支持环境变量 `STEALTH_TYPE_HOME` 覆盖测试）。

- **持久事件流 `events.jsonl`**（VS Code 扩展唯一必写目标，零原生依赖，单行换行原子追加支持多窗口并发）：
  - 每条含唯一 `id`（UUID）、`ts`（毫秒时间戳）、`sessionId`、`type`、`epoch`（与 `reset-epoch` 对齐）：
    - `session_start`：`bankId`, `bankName`, `languageId`
    - `keystroke`：`expected`, `actual`, `correct`, `wasCorrected`, `finger`, `shiftFinger`, `possibleShiftMiss`, `latencyMs`, `bankId`, `lineId`, `idx`
    - `line_complete`：`bankId`, `promptText`, `targetText`, `charCount`, `hanziCount`, `totalKeystrokes`, `errorCount`, `correctedCount`, `durationMs`, `cpm`, `wpm`, `accuracy`, `keystrokeAccuracy`
    - `session_end`：`durationMs`, `totalChars`, `totalKeystrokes`, `errorCount`, `correctedCount`, `avgCpm`, `avgWpm`, `accuracy`, `keystrokeAccuracy`
  - 内存缓冲每 `150ms` 或满 `10` 条、或行完成/会话结束时异步追加落盘。
- **实时本机推送（`127.0.0.1`）**：
  - Tauri `.exe` 启动时绑定 `127.0.0.1`（优先 `37821`，占用自动换端口），生成随机 `token` 写入 `daemon.json`（退出时删除）。
  - 插件批量 flush 时携带 `Authorization: Bearer <token>` 异步 `POST /ingest`（超时 500ms，失败静默忽略）。
  - Rust 后端校验 token 后 `INSERT OR IGNORE` 写入 SQLite 并立即向前端 emit `stats-updated`。
  - 同时 Rust 后端启动时及每 1s 轻量检测 `events.jsonl` 文件大小/偏移变化，确保监控后开也能无损补齐全部记录。
- **清空历史协议（我的默认约定）**：
  - 监控软件执行“清空历史”时：清空 `stats.db` 全表、截断 `events.jsonl`、将 `events_offset` 归零，并递增写入 `~/.stealth-type/reset-epoch`。
  - VS Code 插件每次 flush 前读取 `reset-epoch`，若大于当前内存 epoch，则丢弃旧缓冲并重置内存统计计数器，防止旧历史复活。

### 5.5 SQLite 数据表（`stats.db`）

由 Tauri Rust 后端（`rusqlite` bundled）维护：
- `meta(key TEXT PRIMARY KEY, value TEXT)`
- `sessions(id TEXT PRIMARY KEY, started_at INTEGER, ended_at INTEGER, duration_ms INTEGER, bank_id TEXT, bank_name TEXT, language_id TEXT, total_chars INTEGER, total_keystrokes INTEGER, error_count INTEGER, corrected_count INTEGER, avg_cpm REAL, avg_wpm REAL, accuracy REAL, keystroke_accuracy REAL)`
- `keystrokes(id TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, bank_id TEXT, line_id TEXT, idx INTEGER, expected TEXT, actual TEXT, correct INTEGER, was_corrected INTEGER, finger TEXT, shift_finger TEXT, possible_shift_miss INTEGER, latency_ms INTEGER)`
- `lines(id TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, bank_id TEXT, prompt_text TEXT, target_text TEXT, char_count INTEGER, hanzi_count INTEGER, total_keystrokes INTEGER, error_count INTEGER, corrected_count INTEGER, duration_ms INTEGER, cpm REAL, wpm REAL, accuracy REAL, keystroke_accuracy REAL)`
- 索引：`keystrokes(ts)`, `keystrokes(expected)`, `keystrokes(finger)`, `lines(ts)`, `lines(bank_id)`, `sessions(started_at)`。

### 5.6 监控软件 UI 设计（Apple 审美，离线 React + Vite + Tauri 2）

视觉语言：
- 色彩：Apple System Light / Dark 双色体系（浅色 `#F5F5F7` 画布 + `#FFFFFFCC` 卡片，深色 `#0E0E10` 画布 + `#1C1C1ECC` 卡片；主强调色 `#007AFF`，成功 `#34C759`，修正 `#FF9500`，错误 `#FF3B30`）。
- 质感：大圆角（16–20px）、极细半透明描边、毛玻璃侧栏、轻柔和阴影、`tabular-nums` 等宽数字、`cubic-bezier(0.22, 1, 0.36, 1)` 平滑动效。
- 字体：`"-apple-system", "BlinkMacSystemFont", "SF Pro Display", "PingFang SC", "Microsoft YaHei UI", sans-serif`。
- 窗口：默认 `1180×760`（最小 `920×620`），关闭按钮默认最小化到系统托盘。

页面结构（左侧毛玻璃导航栏 + 右侧内容区）：
1. **总览（Overview）**：实时会话状态胶囊、4 张 KPI 大卡（今日击键数、平均 WPM/CPM、一次准确率、连续打卡天数）、Apple Activity Ring 每日目标环、近 7/30/90 天速度与准确率双平滑曲线、365 天每日练习热力图。
2. **指法与按键（Fingers & Keys）**：标准 ANSI 键盘可视化热力图（可切“错误率 / 平均延迟”着色，悬停看详情）+ 十指（`左1`–`左5` / `右1`–`右5`）横向条形图 + Shift 组合键专项统计卡（含“可能漏按 Shift”占比）；支持近 7 天 / 30 天 / 全部筛选。
3. **词库统计（Wordbanks）**：8 大词库卡片网格（练习量、速度、准确率、最近练习），以及高频易错字/词排行。
4. **历史记录（History）**：按时间倒序的会话列表，点击展开逐行明细（一次对 / 修正后 / 错敲次数 / 击键准确率）。
5. **设置（Settings）**：外观模式（跟随系统 / 浅色 / 深色）、每日目标、关闭行为（托盘常驻 / 退出）、开机自启开关、打开数据目录、导出 CSV/JSON、备份数据库、清空历史（二次确认）。

## 6. 留给实现者决定的细节
- VS Code 插件打包方式（`npx @vscode/vsce package`）与前端图表库选型（轻量 SVG/Recharts，离线可用、动效顺滑）。
- Tauri 窗口标题栏具体实现（原生简洁或自绘毛玻璃无边框拖拽区）。
- 应用与托盘几何图标设计（SVG -> `.ico`）。
- 8 大词库的具体文案编撰及多音字校验脚本。
- Rust crates 具体小版本选择（Tauri 2、`rusqlite` bundled、`tiny_http` / `axum`、`tauri-plugin-single-instance`、`tauri-plugin-autostart`、`uuid`、`serde_json`）。

## 7. 验证与交付标准
1. **VS Code 插件**：
   - TypeScript 编译通过，单元测试覆盖状态机（原地重敲/黄绿红蓝、方式 A 截断、槽位宽度对齐、10 指映射含 Shift、`mixed` token 解析、词库随机不重复、注释语法映射、行号平移、`reset-epoch` 同步）。
   - 成功打包 `stealth-type-0.1.0.vsix` 并安装到 VS Code 验证：纯装饰零改文件（`isDirty === false`）、不触发 `files.autoSave`、仅第 `L+2` 行劫持键盘、无 `[]`/`【】`、行尾 `左2`/`右2` 显示正常、正常写入 `events.jsonl`。
2. **监控 `.exe`**：
   - `cargo test` 覆盖 JSONL 幂等入库、去重、统计聚合、Shift/手指归类、offset 重置、`reset-epoch` 清空历史。
   - 前端 `oxlint` 与 `npm run build` 零错误。
   - 成功构建独立发布版 `.exe`（`stealth-type-monitor.exe`），用真实与模拟数据端到端验证历史补齐、实时 HTTP 刷新、重启不丢不重、五页浅/深色 Apple 审美视觉效果。
