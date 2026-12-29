<div align="center">
  <img src="docs/images/mark.svg" width="76" alt="">
  <h1>StealthType</h1>
  <p><strong>看清手指该放哪，练准每一次击键。</strong></p>
  <p>Windows 桌面盲打练习软件 · 中文拼音与英文混打 · 3D 手型指引 · 十指分析</p>
  <p>
    <a href="https://github.com/GZ2z2z/stealth-type/releases/latest"><strong>下载 Windows 桌面版（推荐 NSIS 安装包）</strong></a>
    &nbsp; · &nbsp; <a href="https://github.com/GZ2z2z/stealth-type/releases/latest/download/stealth-type-monitor_windows_x64.exe">单文件便携版</a>
    &nbsp; · &nbsp; <a href="CHANGELOG.md">更新日志</a>
    &nbsp; · &nbsp; <a href="sync-server/deploy/README.md">多机同步</a>
  </p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/night.png">
    <img src="docs/images/practice.png" width="100%" alt="中文练习。两行汉字和带调拼音下方，立体键盘和半透明双手指向下一个键。">
  </picture>
  <p><sub>16 套精选词库 + 25 套扩展词库　 /　 8 大段位　 /　 108 组多阶段成就　 /　 商店 188 件商品</sub></p>
</div>

## 第一次练习

1. 在 Windows x64 上打开 [GitHub Releases](https://github.com/GZ2z2z/stealth-type/releases/latest) 下载并安装最新的 NSIS 安装包（`*-setup.exe`）。桌面版可独立离线使用，无需注册，并支持在「设置 → 软件更新」内通过 GitHub Releases（minisign 签名校验）远程自动升级。`v0.6.2` 及更早单文件便携版用户请先手动安装一次 NSIS 版，后续即可自动升级。若系统缺少 WebView2，请先安装 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。
2. 在 **练习** 页选择「中文常用」，切到英文输入法。看到「你」和 `nǐ`，直接敲 `ni`。不必输入声调，也无需选字。
3. 跟着亮起的键帽和手指练完一组。用 <kbd>Backspace</kbd> 纠错，<kbd>Esc</kbd> 暂停，结算时按 <kbd>Enter</kbd> 继续。

第一次练习可以常开双手和指法提示。熟悉键位之后换成「智能」，只在停顿或出错时看提示。想练盲打时，还可以单独关掉拼音。

### 练习新体验与全局快捷键

- **Zen 专注模式**（<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>）：隐藏外围干扰元素，聚焦当前行与下一行预览。
- **全局快捷键**：<kbd>Ctrl</kbd>+<kbd>1..6</kbd> 快速切换顶栏主视图，<kbd>Tab</kbd>+<kbd>Enter</kbd> 快速开始/重开当前练习，<kbd>Ctrl</kbd>+<kbd>M</kbd> 一键静音。
- **多元模式**：支持限时冲刺（`15s` / `30s` / `60s`）、3 心精准生存、PB 影子/配速光标、英文朗读与默写模式，以及 **AutoCoach 2.0 自适应闭环**。
- **扩展词库**：桌面端和 VS Code 扩展共用 16 套精选词库和 25 套扩展词库。VS Code 中运行「StealthType: 手动选择词库」，可按名称搜索托福、雅思、四级、六级等，也可选「全面测试」随机练习 20 题。首次选择时在本地抽题，无需连接桌面端或同步服务器。
- **自定义练习**：桌面端支持中英文自定义文本导入、按词断行及混淆专练。

## 从一组练习到下一组

| 今天练多少 | 哪根手指最容易出错 |
| :--- | :--- |
| [![总览页的每日进度、连胜与速度趋势](docs/images/overview.png)](docs/images/overview.png) | [![指法分析页的热力图和左右手对比](docs/images/fingers.png)](docs/images/fingers.png) |
| **总览**　看目标完成率、连续练习天数和速度变化。用实体键盘敲 W、E、R 或回车，右侧键帽会跟着按下。 | **指法分析**　在错误率和平均延迟之间切换，找到容易混淆的键和指法，再直接开始强化练习。 |
| [![词库页按练习进度浏览专项词库](docs/images/library.png)](docs/images/library.png) | [![历史记录按来源和词库筛选](docs/images/history.png)](docs/images/history.png) |
| **词库**　从中文高频词、英文编程到数字回弹、左右 Shift 和符号混打。也可以交给每日七阶段自动训练。 | **历史记录**　按练习来源和词库回看速度、准确率、纠错次数与有效时长。 |

比如，输入 `@ # $` 时经常停顿，可以先看热力图，再进「右 Shift」练习。右手小指保持 Shift，左手依次敲数字键。下一次回到分析页，对照这些键的平均延迟。

## 成长与个性化

在「商店 → 键盘音色」试听 24 套音色，含 12 套原有音色和 12 套合成拟音。练习页的音色按钮可以轮换已解锁音色。「设置 → 声音与音量」提供总音量、键盘、练习、界面、奖励五项独立调节和静音。音量偏好保存在本机。

从 v1.3.0 起，段位与晋级门槛已重新校准，历史 XP 与已通过的晋级考试均予保留，补足 RP 后自动晋升。成就无限轮回阶段改为无通胀声望奖励；商店积分独立结算，兑换商品不会扣除 RP。

<table>
<tr><td width="50%"><a href="docs/images/growth.png"><img src="docs/images/growth.png" alt="成长页展示晋级条件、任务和里程碑"></a></td><td width="50%"><a href="docs/images/exam.png"><img src="docs/images/exam.png" alt="钻石晋级考试包含多词库综合输入"></a></td></tr>
<tr><td><strong>成长</strong>　从青铜 III 出发，练习、签到、完成任务和达成里程碑都能积累经验。</td><td><strong>晋级考试</strong>　达到段位分门槛后解锁专属试题，完成整套并同时达到速度与一次准确率要求才能晋级。</td></tr>
<tr><td><a href="docs/images/achievements.png"><img src="docs/images/achievements.png" alt="成就页按分类和稀有度展示独立勋章"></a></td><td><a href="docs/images/shop.png"><img src="docs/images/shop.png" alt="商店里用立体键帽试玩特效"></a></td></tr>
<tr><td><strong>成就</strong>　108 组多阶段成就记录速度、准确度与坚持（无限轮回阶段改为无通胀声望奖励）。按类别或稀有度查看下一项目标。</td><td><strong>商店</strong>　共 188 件商品，含 60 款按键特效、60 把键盘、24 套音色、14 款手部材质、14 款桌面主题、12 款动态段位框和 4 款道具。点击「只看新品」可筛选新增的 94 件商品。</td></tr>
</table>

<details>
<summary><strong>查看七场晋级考试的速度、准确率与段位分要求</strong></summary>

| 目标 | 所需 RP | 题数 | CPM | WPM | 一次准确率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 白银 | 5,000 | 4 | 100 | 20 | 88% |
| 黄金 | 15,000 | 5 | 140 | 28 | 91% |
| 铂金 | 35,000 | 6 | 185 | 37 | 93% |
| 钻石 | 80,000 | 6 | 230 | 46 | 94.5% |
| 大师 | 160,000 | 8 | 290 | 58 | 95.5% |
| 宗师 | 300,000 | 8 | 360 | 72 | 96.5% |
| 王者 | 500,000 | 10 | 450 | 90 | 97.5% |

青铜为入门初始段位（`0` RP）。[CHI 2018 实体键盘研究](https://userinterfaces.aalto.fi/136Mkeystrokes/resources/chi-18-analysis.pdf#page=5)中参与者平均约 51.56 WPM，最快达到 120 WPM 以上。这里按五个输入字符折算一词。以上为本项目针对拼音、英文、数字、符号和 Shift 混合练习重新校准的门槛。各段位题型见 [交接手册](docs/PROJECT_HANDOVER.md)。

</details>

## 在两台电脑间同步

[![设置页的自建云同步、设备列表和偏好设置](docs/images/settings.png)](docs/images/settings.png)

默认只在本机保存数据。需要在家和办公室接着练时，可以在自己的 Windows 服务器上运行 [stealth-type-server.exe](https://github.com/GZ2z2z/stealth-type/releases/latest/download/stealth-type-server.exe)（与桌面端对齐至 `1.4.0`）。桌面端已内置 **SSH 加密隧道**，每台电脑通过 SSH 隧道连接自己的服务器，填入同一个服务令牌，并分别设置设备名称。

- **同步范围**　练习会话、逐键和完成行记录、签到、任务奖励、考试成绩、商品与装备。`sync_outbox` 仅在启用同步时入队，并在推送确认后自动清理；自定义词库文件需要另行复制。
- **同步时机**　可以手动同步，也可以启用启动同步、完成练习同步和每分钟增量同步。桌面程序关闭后不再运行，离线练习记录会在下次同步时上传。
- **隐私**　上传的练习事件包含题目、目标字符和实际输入。请只连接自己信任的服务器，妥善保管令牌和数据库备份。桌面客户端与服务端版本统一对齐为 `1.4.0`。

[部署与连接指南 →](sync-server/deploy/README.md)　·　[事件格式与合并规则 →](shared/contract.md)

## 本地数据与备份

默认目录为 `%USERPROFILE%\.stealth-type\`，可用 `STEALTH_TYPE_HOME` 指定其他目录。桌面端设置页可以导出报告、备份数据库。更换设备时请先备份。

| 文件 | 用途 |
| --- | --- |
| `events.jsonl` | 本机练习日志（支持自动安全轮转）。桌面端会补录关闭期间的扩展练习 |
| `stats.db` | 历史、指法统计、成长、装备、同步配置与按需队列（仅启用同步时入队并在确认后清理） |
| `wordbanks/` | 自定义 JSON 词库，同名 ID 可覆盖内置词库 |
| `backups/` 和 `exports/` | 数据库快照和导出报告 |

> [!WARNING]
> 「清空历史」会删除打字记录，启用同步时还会影响其他设备。只想重新挑战段位时，请使用[仅重置成长](docs/PROJECT_HANDOVER.md#仅重置成长)，保留历史、商店积分和装备。

## 可选扩展 · 在 VS Code 里练习

如果平时写代码，可以安装 [Windows x64 扩展](https://github.com/GZ2z2z/stealth-type/releases/download/v0.6.2/stealth-type-win32-x64-0.6.2.vsix)（当前扩展包版本 `0.6.2`，与桌面端 `v1.4.0` 共享本地数据目录与事件协议）。在扩展面板的「…」菜单选择「从 VSIX 安装」。Windows 安装包已包含桌面程序，点击状态栏的 **ST** 即可打开。手动指定路径时，将 `stealthType.monitorPath` 指向可执行文件。

练习内容以两行注释样式显示，使用编辑器装饰绘制，不写入源文件，并采用洗牌袋轮换避免小词库连续重复。绿色表示一次正确，黄色表示纠正过，红色表示需要退格重打。若检测到 VSCodeVim / Neovim 等扩展占用了 `type` 命令，扩展会友好提示并安全清理状态而不会崩溃。练习结束后，桌面端会把这一组计入同一份历史。

| 快捷键 | 操作 |
| --- | --- |
| <kbd>Alt</kbd> + <kbd>R</kbd> | 开始或结束当前文件中的练习 |
| <kbd>Alt</kbd> + <kbd>W</kbd> | 强化弱项 |
| <kbd>Alt</kbd> + <kbd>T</kbd> | 切到手动模式并更换词库 |

## 开发与贡献

桌面端采用 Tauri 2、React、TypeScript、Three.js 和 Rust，数据存储使用 SQLite。Windows 构建环境需要 Node.js 22+、Rust MSVC、Visual Studio C++ Build Tools 和 WebView2。以下命令从仓库根目录运行。

<details>
<summary><strong>构建桌面端、同步服务与可选扩展</strong></summary>

```powershell
# 桌面端
Set-Location monitor-app
npm ci
npm run typecheck
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run tauri -- build --no-bundle
Set-Location ..

# 自建同步服务
cargo test --manifest-path sync-server/Cargo.toml
cargo build --release --manifest-path sync-server/Cargo.toml

# Windows 扩展内嵌上面构建的桌面程序
Set-Location vscode-ext
npm ci
npm run typecheck
npm run lint
npm test
npm run package:win
Set-Location ..

# 使用 uv 校验双端词库
uv run monitor-app/scripts/sync_wordbanks.py --check
```

内置词库源文件位于 `vscode-ext/wordbanks/`。修改后执行 `uv run monitor-app/scripts/sync_wordbanks.py` 生成带声调拼音的桌面词库。更多细节见[项目手册](docs/PROJECT_HANDOVER.md)。

</details>

<sub>本文截图取自软件预览模式，使用演示数据。点击图片可查看原图。</sub>

## 开源数据、字体与资产致谢

内置词库整合自以下开源数据集（均已完成脏词过滤、键盘拼音校验与多音字声调修正）：
- [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords)（MIT）：中英文高频日常词汇
- [fxsjy/jieba](https://github.com/fxsjy/jieba)（MIT）：中文词频参考
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)（MIT）：常用成语与拼音标注
- [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT)（MIT）：英汉释义与考试/词频分级标签
- [chinese-poetry/chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)（MIT）：唐诗三百首与宋词三百首语料
- [quotable-io/data](https://github.com/quotable-io/data)（源自 MIT 项目 `lukePeavey/quotable`）：英文名言 Quotes 语料
- [lzw10168/sentence-structure](https://github.com/lzw10168/sentence-structure)（CC BY 4.0）：日常中英双语例句
- [mozillazg/pypinyin](https://github.com/mozillazg/python-pinyin)（MIT）：中文短句声调拼音生成

字体、3D 手势与渲染资产：
- [subframe7536/maple-font](https://github.com/subframe7536/maple-font)（SIL Open Font License 1.1，详见 [LICENSE-maple-mono.txt](monitor-app/public/fonts/LICENSE-maple-mono.txt)）：离线内嵌 `Maple Mono CN` 中英文等宽圆体字体
- [immersive-web/webxr-input-profiles](https://github.com/immersive-web/webxr-input-profiles)（MIT, Copyright (c) 2019 Amazon，详见 [LICENSE-webxr-hands.md](monitor-app/public/models/LICENSE-webxr-hands.md)）：桌面端 3D 双手骨骼 GLB 模型
- [mrdoob/three.js](https://github.com/mrdoob/three.js)（MIT）：WebGL 3D 手势渲染引擎
- [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji)（[MIT](monitor-app/public/icons/achievements/LICENSE-fluent-emoji.txt)）提供成就图标。

## License

[MIT](LICENSE)
