# StealthType 桌面端远程自动更新设计

> 状态：已确认（2026-12-26） · 范围：仅 `monitor-app` 桌面端

## 目标与非目标

- **目标**：将 StealthType 桌面端（`monitor-app`）从免安装单文件切换为 Windows NSIS `currentUser` 安装包，接入 Tauri v2 官方 `tauri-plugin-updater`（minisign 签名校验），并通过 GitHub Actions 在推送 `v*` tag 时自动构建、签名、生成 `latest.json` 并发布到 GitHub Releases（`GZ2z2z/stealth-type`）。
- **兼容要求**：NSIS `currentUser` 模式默认安装到 `%LOCALAPPDATA%\StealthType\stealth-type-monitor.exe`，与 `vscode-ext/src/monitorLauncher.ts` 现有查找路径一致；`v0.6.2` 及更早免安装用户需手动安装一次新的 NSIS 版，此后即可在客户端内远程升级。
- **非目标**：不修改 `vscode-ext` 功能代码、不修改 `sync-server`、不新增自建镜像/代理通道、不放宽 WebView CSP（更新网络请求走 Rust IPC）。

## 方案选择

| 方案 | 权衡 | 结论 |
| --- | --- | --- |
| **A. NSIS + `tauri-plugin-updater` + GitHub Releases + `tauri-action@v1`** | Tauri 2 原生支持、minisign 签名安全、Windows `passive` 进度条自动安装重启；老单文件用户首次需手动装一次 NSIS 版 | **采用** |
| B. 保留单文件 `.exe` + 自定义自替换脚本 | 无迁移步骤，但需自行维护签名验证、文件占用、目录权限与异常回滚 | 放弃 |
| C. 经由 `sync-server` / SSH 隧道分发 | 国内网络更稳、可做主动通知，但增加服务端存储与分发维护成本 | 放弃 |

## 详细设计

1. **minisign 签名密钥**
   - 使用 `tauri signer generate --ci` 在仓库外 `%USERPROFILE%\.tauri\stealth-type.key`（无密码）和 `%USERPROFILE%\.tauri\stealth-type.key.pub` 生成密钥对。
   - 私钥绝不提交仓库、绝不打印到日志或对话；通过 `gh secret set` 写入 `GZ2z2z/stealth-type` 的 `TAURI_SIGNING_PRIVATE_KEY`（`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 设为空或省略，工作流里按空字符串兼容传递）。
   - 公钥写入 `monitor-app/src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`。

2. **Tauri 后端与打包配置（`monitor-app/src-tauri/`）**
   - `Cargo.toml` 新增 `tauri-plugin-updater = "2"`。
   - `src/lib.rs` 注册 `.plugin(tauri_plugin_updater::Builder::new().build())`。
   - `capabilities/default.json` 新增 `"updater:default"`。
   - `tauri.conf.json`：
     - `bundle.active`: `true`
     - `bundle.targets`: `["nsis"]`
     - `bundle.createUpdaterArtifacts`: `true`
     - `bundle.windows.nsis.installMode`: `"currentUser"`
     - `plugins.updater.pubkey`: 生成的 minisign 公钥
     - `plugins.updater.endpoints`: `["https://github.com/GZ2z2z/stealth-type/releases/latest/download/latest.json"]`
     - `plugins.updater.windows.installMode`: `"passive"`
   - 保持 `app.security.csp` 不变。

3. **桌面前端更新体验（`monitor-app/src/`）**
   - 安装 `@tauri-apps/plugin-updater`。
   - 新增纯工具/状态模块 `monitor-app/src/utils/updater.ts`（版本对比展示、下载进度百分比计算、错误文案友好化、可测逻辑）及 `monitor-app/test/updater.test.ts`。
   - `App.tsx`：
     - 维护 `updateState`（`idle | checking | available | up-to-date | downloading | installed | error`）、当前版本（`getVersion()`）、待升级 `Update` 引用、下载字节/总字节与错误信息。
     - Tauri 环境下应用启动后延迟静默检查一次（失败不弹窗不打扰练习）；浏览器预览模式走安全降级（提示仅桌面端可用）。
     - 发现新版本时在顶栏显示低调但可见的「可升级 vX.Y.Z」入口按钮（点击跳转到设置页软件更新卡片），不强行遮挡练习画布。
   - `SettingsView.tsx`：
     - 新增「软件更新」卡片（复用现有纯浅色/纯碳黑极性、`Maple Mono CN`、零滚动条及 `.settings-group` / `.sync-hero-card` 风格），显示当前版本号、更新源说明、`检查更新` 按钮、新版本发布说明、下载进度条及 `立即下载并安装` 按钮。
     - 安装时调用 `update.downloadAndInstall(onEvent)`；在 Windows NSIS 下插件会自动退出旧进程、运行 `passive` 安装包并重新启动新版本。

4. **GitHub Actions 自动发布流（`.github/workflows/release.yml`）**
   - 触发条件：`push.tags: ['v*']` 与 `workflow_dispatch`（手动触发时需指定 tag 或仅做构建验证）。
   - 环境：`windows-latest`、`permissions: contents: write`。
   - 步骤：检出代码 → 安装 Node.js（LTS / 22）与 Rust stable → `monitor-app` 执行 `npm ci` → 校验 tag（去掉前导 `v`）与 `monitor-app/package.json`、`monitor-app/src-tauri/tauri.conf.json`、`monitor-app/src-tauri/Cargo.toml` 版本一致 → 运行前端 `typecheck / lint / test` 与 Rust `cargo test` → 调用 `tauri-apps/tauri-action@v1`（`projectPath: monitor-app`、`uploadUpdaterJson: true`、`updaterJsonPreferNsis: true`、`uploadUpdaterSignatures: true`、`uploadPlainBinary: true`、`tagName: ${{ github.ref_name }}`、`releaseName: StealthType v__VERSION__`、`releaseDraft: false`、`prerelease: false`）。
   - 注意：`uploadPlainBinary: true` 继续附带单文件 `stealth-type-monitor.exe` 避免旧链接 404；同时上传 NSIS `*-setup.exe`、`.sig` 与 `latest.json`。

5. **文档与发版收尾**
   - 更新 `README.md` 与 `docs/PROJECT_HANDOVER.md`：主下载链接说明切换为 NSIS 安装包（并注明单文件旧版本需手动装一次 NSIS 后才支持自动升级），补上 `git tag vX.Y.Z && git push origin vX.Y.Z` 发版步骤和 Secrets 维护说明。
   - 本次任务不自动修改版本号为新版或推送 tag 到 GitHub；所有变更留待用户确认并自行发版。

## 验证标准

- `monitor-app`：`npm run typecheck`、`npm run lint`、`npm test`、`npm run build` 全通过。
- `monitor-app/src-tauri`：`cargo test`、`cargo clippy --all-targets -- -D warnings` 全通过。
- 使用本机私钥环境变量执行 `npx tauri build` 成功生成 NSIS `*-setup.exe` 与 `.sig` 签名文件（随后清理或仅保留本地构建产物不入库）。
- YAML 语法校验 `.github/workflows/release.yml` 合法，且 `gh secret list` 显示已存在 `TAURI_SIGNING_PRIVATE_KEY`。
- 确认仓库内无私钥文件、无敏感信息泄露（`git status` / `git diff` 检查）。
