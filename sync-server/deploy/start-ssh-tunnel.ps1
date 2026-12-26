<#
.SYNOPSIS
    启动自动重连的 OpenSSH 本地端口转发隧道，将本机 37890 端口映射到远程 Windows 同步服务器。

.DESCRIPTION
    使用 Windows 内置 OpenSSH 客户端执行：
      ssh -N -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -L 37890:127.0.0.1:37890 <user>@<host>
    连接断开时自动等待重连，按 Ctrl+C 退出。

.EXAMPLE
    .\start-ssh-tunnel.ps1 -Target "Administrator@203.0.113.10"

.EXAMPLE
    .\start-ssh-tunnel.ps1 -Target "my-win-server" -IdentityFile "$env:USERPROFILE\.ssh\id_ed25519"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Target,

    [int]$LocalPort = 37890,
    [int]$RemotePort = 37890,
    [int]$SshPort = 22,
    [string]$IdentityFile = '',
    [int]$ReconnectDelaySec = 5
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$sshCmd = Get-Command 'ssh' -ErrorAction SilentlyContinue
if ($null -eq $sshCmd) {
    throw '未找到 OpenSSH 客户端 (ssh.exe)。请在 Windows「可选功能」中启用 OpenSSH 客户端。'
}

if ($ReconnectDelaySec -lt 1) {
    $ReconnectDelaySec = 1
}

$forwardSpec = "127.0.0.1:${LocalPort}:127.0.0.1:${RemotePort}"
$sshArgs = @(
    '-N',
    '-p', "$SshPort",
    '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3',
    '-o', 'ExitOnForwardFailure=yes',
    '-L', $forwardSpec
)

if (-not [string]::IsNullOrWhiteSpace($IdentityFile)) {
    $sshArgs += @('-i', $IdentityFile)
}
$sshArgs += $Target

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host "StealthType SSH 同步隧道已启动" -ForegroundColor Cyan
Write-Host "  本地地址 : http://127.0.0.1:$LocalPort"
Write-Host "  远程目标 : $Target (127.0.0.1:$RemotePort)"
Write-Host "  按 Ctrl+C 可随时停止隧道"
Write-Host '============================================================' -ForegroundColor Cyan

while ($true) {
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$ts] 正在建立 SSH 隧道 -> $Target ..." -ForegroundColor Green

    & $sshCmd.Source @sshArgs
    $exitCode = $LASTEXITCODE

    $tsEnd = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Warning "[$tsEnd] SSH 隧道已断开 (退出码: $exitCode)，将在 ${ReconnectDelaySec} 秒后自动重连..."
    Start-Sleep -Seconds $ReconnectDelaySec
}
