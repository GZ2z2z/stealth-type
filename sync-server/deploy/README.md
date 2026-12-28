# StealthType Remote Sync Server（Windows 原生 + SSH 隧道部署指南）

`stealth-type-server` 是 StealthType 的独立多设备云同步服务端（v1.4.1）：

- **单文件原生二进制**：Rust + 内嵌 SQLite（WAL 模式），无运行时依赖，资源占用极低。
- **完全隔离**：默认部署在 `C:\StealthTypeServer\{bin,data,logs}`，使用独立的 `cloud-sync.db` 与按天滚动日志 `server-YYYY-MM-DD.log`，不干扰服务器上的其他服务。
- **零公网端口暴露**：默认仅监听 `127.0.0.1:37890`，由客户端通过 OpenSSH 本地端口转发加密接入，无需开放防火墙端口、无需域名和 HTTPS 证书。
- **内置安全防护**：64 位十六进制随机 Bearer Token（常量时间校验）、拒绝非空 `Origin`（防浏览器 CSRF）、单请求 4 MiB / 10,000 事件上限与有界 4 线程工作池。

---

[下载服务端和配套脚本](https://github.com/GZ2z2z/stealth-type/releases/latest)。使用发布包时可以跳过编译。请为两台电脑分别配置公钥和设备名称，避免直接复制含设备 ID 的数据库。启用同步前请先备份两端数据，核对清空历史的状态。

## 1. 本地编译 `stealth-type-server.exe`

在开发机（Windows）进入 `sync-server` 目录并编译 Release 版本：

```powershell
cd C:\src\stealth-type\sync-server
cargo build --release
```

编译产物位于：

```text
C:\src\stealth-type\sync-server\target\release\stealth-type-server.exe
```

---

## 2. 通过 SSH / SCP 上传到目标 Windows 服务器

确保目标 Windows 服务器已启用 **OpenSSH Server**（可通过 `ssh <user>@<host>` 正常登录），然后在本地执行：

```powershell
# 在远程服务器创建临时上传目录
ssh Administrator@<服务器IP> "powershell -Command New-Item -ItemType Directory -Path C:\Temp\stealth-sync -Force"

# 上传服务端二进制与安装脚本
scp C:\src\stealth-type\sync-server\target\release\stealth-type-server.exe Administrator@<服务器IP>:C:/Temp/stealth-sync/
scp C:\src\stealth-type\sync-server\deploy\install-windows-service.ps1 Administrator@<服务器IP>:C:/Temp/stealth-sync/
```

---

## 3. 在目标服务器安装并启动 Windows 后台服务

通过 SSH（或远程桌面）在目标服务器上以**管理员 PowerShell** 运行安装脚本：

```powershell
cd C:\Temp\stealth-sync
.\install-windows-service.ps1 -SourceExe .\stealth-type-server.exe
```

脚本会自动完成以下操作：
1. 创建 `C:\StealthTypeServer\bin`、`data`、`logs` 三个独立目录；
2. 复制 `stealth-type-server.exe` 至 `C:\StealthTypeServer\bin\`；
3. 注册名为 `StealthTypeSyncServer` 的 Windows 计划任务（开机自启、`NT AUTHORITY\SYSTEM` 运行、异常退出每 1 分钟自动重试最多 999 次）；
4. 立即启动并校验 `http://127.0.0.1:37890/api/v1/health`。

### 获取自动生成的同步 Token

首次启动时，服务端会自动生成 64 位十六进制加密随机 Token，写入 `C:\StealthTypeServer\data\server-token.txt`（不会明文写入滚动日志）：

```powershell
Get-Content C:\StealthTypeServer\data\server-token.txt
```

将该 Token 安全复制给需要同步的个人电脑即可。

---

## 4. 在两台 Windows PC 上连接 SSH 隧道并配置同步

### 第一步（推荐）：配置 SSH 密钥免密登录

如果尚未配置免密登录，在每台 Windows PC 上生成一次密钥并将公钥追加到服务器：

```powershell
ssh-keygen -t ed25519
# 将 $env:USERPROFILE\.ssh\id_ed25519.pub 的内容添加到服务器的
# C:\ProgramData\ssh\administrators_authorized_keys（管理员账号）
# 或 %USERPROFILE%\.ssh\authorized_keys（普通用户）
```

### 第二步：建立 SSH 隧道（桌面端内置或脚本）

> **推荐**：StealthType 桌面端（v1.4.1+）的「设置 / 云同步」已**内置 SSH 加密隧道**选项（自动随应用管理生命周期与清理进程），无需长期手动打开命令行窗口。

如需使用外部独立隧道脚本，在两台 Windows PC 上分别运行 `start-ssh-tunnel.ps1`：

```powershell
cd C:\src\stealth-type\sync-server\deploy
.\start-ssh-tunnel.ps1 -Target "Administrator@<服务器IP>"
```

若使用指定私钥或非默认 SSH 端口：

```powershell
.\start-ssh-tunnel.ps1 -Target "Administrator@<服务器IP>" -SshPort 2222 -IdentityFile "$env:USERPROFILE\.ssh\id_ed25519"
```

隧道建立后，本机可通过浏览器或 PowerShell 验证连通性（无 `Origin` 头）：

```powershell
Invoke-RestMethod http://127.0.0.1:37890/api/v1/health
```

### 第三步：在 StealthType 桌面端启用云同步

在两台 PC 的 StealthType 桌面端「设置 / 云同步」中填写：

- **服务器地址**：`http://127.0.0.1:37890`
- **认证 Token**：粘贴服务器 `server-token.txt` 中的 64 位密钥
- **设备名称**：分别命名（如 `公司电脑`、`家里电脑`）

点击「测试连接」显示 `authenticated: true` 后，即可点击「立即同步」或开启练习完成及每分钟自动同步。两台设备的击键/行记录、每日签到、任务/成就领取、商店解锁、外观装备与连胜保护卡都会按幂等去重与 CRDT/LWW 规则自动合并。

---

## 5. 常用运维命令（在目标服务器执行）

```powershell
# 查看服务任务状态
Get-ScheduledTask -TaskName StealthTypeSyncServer | Get-ScheduledTaskInfo

# 重启同步服务
Stop-ScheduledTask -TaskName StealthTypeSyncServer
Start-ScheduledTask -TaskName StealthTypeSyncServer

# 查看今日独立日志
Get-Content "C:\StealthTypeServer\logs\server-$(Get-Date -Format 'yyyy-MM-dd').log" -Tail 50 -Wait

# 方案 A（推荐）：运行中执行 SQLite 在线热备份（自动包含已提交的 WAL 数据）
sqlite3 C:\StealthTypeServer\data\cloud-sync.db ".backup 'C:\StealthTypeServer\data\cloud-sync-backup.db'"

# 方案 B：停服后同时备份主库与全部 WAL 关联文件（切勿只复制 cloud-sync.db，否则可能丢失 -wal 中未 checkpoint 的数据）
Stop-ScheduledTask -TaskName StealthTypeSyncServer
Wait-Process -Name 'stealth-type-server' -Timeout 10 -ErrorAction SilentlyContinue
$backupDir = "C:\StealthTypeServer\backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
foreach ($f in @('cloud-sync.db', 'cloud-sync.db-wal', 'cloud-sync.db-shm')) {
    $src = Join-Path 'C:\StealthTypeServer\data' $f
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $backupDir $f) -Force
    }
}
Start-ScheduledTask -TaskName StealthTypeSyncServer

# 卸载计划任务（默认保留 data 与 logs 目录）
.\install-windows-service.ps1 -Uninstall
```

---

## 6. 环境变量与命令行参数参考

| 命令行参数 | 环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `--bind` | `STEALTH_SYNC_BIND` | `127.0.0.1:37890` | HTTP 监听地址 |
| `--data-dir` | `STEALTH_SYNC_DATA_DIR` | `<exe目录>\data` | SQLite 数据库与 Token 文件目录 |
| `--log-dir` | `STEALTH_SYNC_LOG_DIR` | `<exe目录>\logs` | 独立按天滚动日志目录 |
| `--token` | `STEALTH_SYNC_TOKEN` | 自动读写 `<data-dir>\server-token.txt` | Bearer 认证密钥 |
