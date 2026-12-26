<#
.SYNOPSIS
    安装、更新或卸载 StealthType Remote Sync Server（Windows 原生计划任务服务）。

.DESCRIPTION
    在目标 Windows 服务器上创建完全独立的目录结构（默认 C:\StealthTypeServer\{bin,data,logs}），
    复制 stealth-type-server.exe，并注册名为 StealthTypeSyncServer 的 Windows 计划任务：
      - 开机自启（AtStartup），以 NT AUTHORITY\SYSTEM 后台运行
      - 异常退出自动重启（RestartCount = 999，RestartInterval = 1 分钟）
      - 仅绑定 127.0.0.1:37890（供 OpenSSH 本地端口转发访问，不暴露公网端口）
      - 数据与按天滚动日志完全独立，与服务器其他业务零干扰

.EXAMPLE
    .\install-windows-service.ps1 -SourceExe .\stealth-type-server.exe

.EXAMPLE
    .\install-windows-service.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [string]$InstallDir = 'C:\StealthTypeServer',
    [string]$SourceExe = '',
    [string]$Bind = '127.0.0.1:37890',
    [string]$TaskName = 'StealthTypeSyncServer',
    [string]$Token = '',
    [switch]$Uninstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请使用「以管理员身份运行」的 PowerShell 执行此脚本。'
    }
}

function Stop-ExistingService {
    param(
        [string]$Name,
        [string]$TargetExePath
    )

    $existingTask = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
    if ($null -ne $existingTask) {
        if ($existingTask.State -eq 'Running') {
            Write-Host "[1/5] 正在停止已有任务 $Name ..."
            Stop-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 1
        }
    }

    $normalizedTarget = $TargetExePath.ToLowerInvariant()
    Get-Process -Name 'stealth-type-server' -ErrorAction SilentlyContinue | ForEach-Object {
        try {
            $procPath = $_.Path
            if ($procPath -and $procPath.ToLowerInvariant() -eq $normalizedTarget) {
                Write-Host "      结束旧进程 PID=$($_.Id) ..."
                Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
            }
        } catch {
            # Ignore inaccessible processes
        }
    }
    Start-Sleep -Milliseconds 500
}

Assert-Administrator

$binDir = Join-Path $InstallDir 'bin'
$dataDir = Join-Path $InstallDir 'data'
$logDir = Join-Path $InstallDir 'logs'
$targetExe = Join-Path $binDir 'stealth-type-server.exe'
$tokenFile = Join-Path $dataDir 'server-token.txt'

if ($Uninstall) {
    Stop-ExistingService -Name $TaskName -TargetExePath $targetExe
    $existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($null -ne $existingTask) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "已卸载计划任务: $TaskName" -ForegroundColor Green
    } else {
        Write-Host "未找到计划任务: $TaskName" -ForegroundColor Yellow
    }
    Write-Host "数据目录与日志目录已保留（如需彻底清理请手动删除）:"
    Write-Host "  数据: $dataDir"
    Write-Host "  日志: $logDir"
    exit 0
}

if ([string]::IsNullOrWhiteSpace($SourceExe)) {
    $candidates = @(
        (Join-Path $PSScriptRoot 'stealth-type-server.exe'),
        (Join-Path (Split-Path $PSScriptRoot -Parent) 'target\release\stealth-type-server.exe'),
        (Join-Path (Get-Location).Path 'stealth-type-server.exe')
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $SourceExe = $candidate
            break
        }
    }
}

if ([string]::IsNullOrWhiteSpace($SourceExe) -or -not (Test-Path -LiteralPath $SourceExe -PathType Leaf)) {
    throw "未找到 stealth-type-server.exe，请通过 -SourceExe 指定二进制路径。"
}

Stop-ExistingService -Name $TaskName -TargetExePath $targetExe

Write-Host "[2/5] 创建独立目录结构: $InstallDir\{bin,data,logs}"
New-Item -ItemType Directory -Path $binDir -Force | Out-Null
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

$resolvedSource = (Resolve-Path -LiteralPath $SourceExe).Path
if ($resolvedSource.ToLowerInvariant() -ne $targetExe.ToLowerInvariant()) {
    Write-Host "[3/5] 复制二进制到 $targetExe"
    Copy-Item -LiteralPath $resolvedSource -Destination $targetExe -Force
} else {
    Write-Host "[3/5] 二进制已在目标位置: $targetExe"
}

if (-not [string]::IsNullOrWhiteSpace($Token)) {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tokenFile, ($Token.Trim() + "`n"), $utf8NoBom)
    Write-Host "      已将自定义 Token 写入 $tokenFile"
}

Write-Host "[4/5] 注册 Windows 计划任务: $TaskName"
$arguments = "--bind $Bind --data-dir `"$dataDir`" --log-dir `"$logDir`""
$action = New-ScheduledTaskAction -Execute $targetExe -Argument $arguments -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Description 'StealthType Remote Cloud Sync Server (loopback-only SQLite sync daemon)' `
    -Force | Out-Null

Write-Host "[5/5] 启动服务并执行健康检查 ..."
Start-ScheduledTask -TaskName $TaskName

$healthUrl = "http://$Bind/api/v1/health"
$healthy = $false
$healthResp = $null
for ($attempt = 0; $attempt -lt 15; $attempt++) {
    Start-Sleep -Milliseconds 400
    try {
        $healthResp = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 -ErrorAction Stop
        if ($healthResp.ok -eq $true) {
            $healthy = $true
            break
        }
    } catch {
        # Wait for process startup
    }
}

Write-Host ''
if ($healthy) {
    Write-Host 'StealthType Sync Server 安装并启动成功！' -ForegroundColor Green
    Write-Host "  版本       : $($healthResp.version)"
    Write-Host "  监听地址   : http://$Bind (仅本机回环，需通过 SSH 隧道访问)"
    Write-Host "  数据库     : $(Join-Path $dataDir 'cloud-sync.db')"
    Write-Host "  日志目录   : $logDir (按天滚动 server-YYYY-MM-DD.log)"
    Write-Host "  Token 文件 : $tokenFile"
    Write-Host ''
    Write-Host '查看客户端同步 Token（仅首次配置客户端时读取，切勿泄露）：' -ForegroundColor Cyan
    Write-Host "  Get-Content `"$tokenFile`""
} else {
    Write-Warning "计划任务已注册并尝试启动，但 $healthUrl 暂未响应。请检查日志目录：$logDir"
}
