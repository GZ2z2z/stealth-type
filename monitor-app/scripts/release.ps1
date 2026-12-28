<#
.SYNOPSIS
    Fast local signed release publisher for StealthType Windows desktop.

.DESCRIPTION
    Reuses local warm Rust target/release cache to build, minisign-sign,
    generate rate-limit-free latest.json, tag, and publish to GitHub Releases.

.EXAMPLE
    .\monitor-app\scripts\release.ps1 -Version 1.0.1 -DryRun
    .\monitor-app\scripts\release.ps1 -Version 1.0.1 -Notes "Fix minor UI issue"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$')]
    [string]$Version,

    [string]$Repo = 'GZ2z2z/stealth-type',
    [string]$KeyPath = (Join-Path $env:USERPROFILE '.tauri\stealth-type.key'),
    [string]$Notes = '',
    [switch]$SkipTests,
    [switch]$AllowDirty,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$monitorDir = Resolve-Path (Join-Path $scriptDir '..')
$repoRoot = Resolve-Path (Join-Path $monitorDir '..')
$tauriDir = Join-Path $monitorDir 'src-tauri'
$syncServerDir = Join-Path $repoRoot 'sync-server'
$tag = "v$Version"

Write-Host "==> StealthType local release: $tag ($Repo)" -ForegroundColor Cyan

# 1. Verify signing key exists without ever printing its contents
if (-not (Test-Path $KeyPath)) {
    throw "Signing key not found at: $KeyPath"
}

# 2. Verify gh CLI authentication
gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
    throw "GitHub CLI is not authenticated. Run 'gh auth login' first."
}

# 3. Verify all four desktop & sync-server manifests match -Version
$pkgVer = (Get-Content -Raw (Join-Path $monitorDir 'package.json') | ConvertFrom-Json).version
$tauriVer = (Get-Content -Raw (Join-Path $tauriDir 'tauri.conf.json') | ConvertFrom-Json).version
$cargoText = Get-Content -Raw (Join-Path $tauriDir 'Cargo.toml')
if ($cargoText -notmatch '(?m)^version\s*=\s*"([^"]+)"') {
    throw "Could not parse version from monitor-app/src-tauri/Cargo.toml"
}
$cargoVer = $Matches[1]
$syncCargoText = Get-Content -Raw (Join-Path $syncServerDir 'Cargo.toml')
if ($syncCargoText -notmatch '(?m)^version\s*=\s*"([^"]+)"') {
    throw "Could not parse version from sync-server/Cargo.toml"
}
$syncCargoVer = $Matches[1]
if ($pkgVer -ne $Version -or $tauriVer -ne $Version -or $cargoVer -ne $Version -or $syncCargoVer -ne $Version) {
    throw "Version mismatch! Expected=$Version | package.json=$pkgVer | tauri.conf.json=$tauriVer | Cargo.toml=$cargoVer | sync-server=$syncCargoVer"
}
Write-Host "    Manifests OK: $Version"

# 4. Check git cleanliness
Push-Location $repoRoot
try {
    $dirty = git status --porcelain
    if ($dirty -and -not $AllowDirty -and -not $DryRun) {
        throw "Working tree has uncommitted changes. Commit them first or pass -AllowDirty."
    }
    if ($dirty) {
        Write-Host "    Warning: working tree has uncommitted changes." -ForegroundColor Yellow
    }
} finally {
    Pop-Location
}

if ($DryRun) {
    Write-Host "==> [DryRun] Checks passed. Would:" -ForegroundColor Green
    Write-Host "    1. Run desktop & sync-server tests (unless -SkipTests)"
    Write-Host "    2. Run 'npx tauri build' with key at $KeyPath and build stealth-type-server.exe"
    Write-Host "    3. Generate direct-URL latest.json for $tag"
    Write-Host "    4. Create/push tag $tag and publish GitHub Release (including stealth-type-server.exe) with --latest"
    return
}

# 5. Optional tests
if (-not $SkipTests) {
    Write-Host "==> Running frontend checks & tests..."
    Push-Location $monitorDir
    try {
        npm run typecheck
        npm run lint
        npm test
    } finally {
        Pop-Location
    }
    Write-Host "==> Running Rust tests (desktop + sync-server)..."
    Push-Location $tauriDir
    try {
        cargo test --release
    } finally {
        Pop-Location
    }
    Push-Location $syncServerDir
    try {
        cargo test --release
    } finally {
        Pop-Location
    }
}

# 6. Build and sign NSIS installer + sync-server (uses warm local target/release cache + bundled rust-lld)
Write-Host "==> Building signed NSIS installer and stealth-type-server.exe..."
$prevKey = $env:TAURI_SIGNING_PRIVATE_KEY
$prevPwd = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
$prevLinker = $env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER
try {
    $sysroot = (rustc --print sysroot).Trim()
    $rustLld = Join-Path $sysroot 'lib\rustlib\x86_64-pc-windows-msvc\bin\rust-lld.exe'
    if (Test-Path $rustLld) {
        $env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = $rustLld
        Write-Host "    Linker: rust-lld.exe"
    }
    $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw $KeyPath
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
    Push-Location $monitorDir
    try {
        npx tauri build
    } finally {
        Pop-Location
    }
    Push-Location $syncServerDir
    try {
        cargo build --release
    } finally {
        Pop-Location
    }
} finally {
    $env:TAURI_SIGNING_PRIVATE_KEY = $prevKey
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $prevPwd
    if ($null -eq $prevLinker) {
        Remove-Item Env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER -ErrorAction SilentlyContinue
    } else {
        $env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = $prevLinker
    }
}

# 7. Locate artifacts & stage portable exe + direct-URL latest.json
$releaseDir = Join-Path $tauriDir 'target\release'
$nsisDir = Join-Path $releaseDir 'bundle\nsis'
$setupName = "StealthType_${Version}_x64-setup.exe"
$setupPath = Join-Path $nsisDir $setupName
$sigPath = "$setupPath.sig"
$plainPath = Join-Path $releaseDir 'stealth-type-monitor.exe'
$syncServerPath = Join-Path $syncServerDir 'target\release\stealth-type-server.exe'

foreach ($p in @($setupPath, $sigPath, $plainPath, $syncServerPath)) {
    if (-not (Test-Path $p)) {
        throw "Expected build artifact not found: $p"
    }
}

$stageDir = Join-Path $env:TEMP "st-release-$Version"
if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

$portableName = 'stealth-type-monitor_windows_x64.exe'
$portableStage = Join-Path $stageDir $portableName
Copy-Item -Path $plainPath -Destination $portableStage -Force

$sigText = (Get-Content -Raw $sigPath).Trim()
$directUrl = "https://github.com/$Repo/releases/download/$tag/$setupName"
$releaseNotes = if ([string]::IsNullOrWhiteSpace($Notes)) {
    "StealthType Windows 桌面端 $tag。`n`n- NSIS 安装包（$setupName）支持应用内自动远程更新（minisign 签名校验）。`n- 从 v0.6.2 及更早单文件便携版迁移时，请先手动运行一次安装包。"
} else {
    $Notes
}
$pubDate = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$latestObj = [ordered]@{
    version   = $Version
    notes     = $releaseNotes
    pub_date  = $pubDate
    platforms = [ordered]@{
        'windows-x86_64'      = [ordered]@{
            signature = $sigText
            url       = $directUrl
        }
        'windows-x86_64-nsis' = [ordered]@{
            signature = $sigText
            url       = $directUrl
        }
    }
}
$latestPath = Join-Path $stageDir 'latest.json'
[System.IO.File]::WriteAllText(
    $latestPath,
    ($latestObj | ConvertTo-Json -Depth 6),
    [System.Text.UTF8Encoding]::new($false)
)

# 8. Publish GitHub Release first (atomically creates remote tag & uploads latest.json)
# so the tag-triggered Actions workflow sees latest.json immediately and skips duplicate build.
$notesPath = Join-Path $stageDir 'notes.md'
[System.IO.File]::WriteAllText($notesPath, $releaseNotes, [System.Text.UTF8Encoding]::new($false))
Push-Location $repoRoot
try {
    $targetSha = (git rev-parse HEAD).Trim()
} finally {
    Pop-Location
}

gh release view $tag -R $Repo *> $null
if ($LASTEXITCODE -eq 0) {
    Write-Host "==> Updating existing release $tag..."
    gh release upload $tag $setupPath $sigPath $latestPath $portableStage $syncServerPath -R $Repo --clobber
    gh release edit $tag -R $Repo --notes-file $notesPath --latest
} else {
    Write-Host "==> Creating GitHub Release $tag at $targetSha..."
    gh release create $tag $setupPath $sigPath $latestPath $portableStage $syncServerPath `
        -R $Repo `
        --target $targetSha `
        --title "StealthType $tag" `
        --notes-file $notesPath `
        --latest
}

Push-Location $repoRoot
try {
    git fetch origin --tags --quiet
} finally {
    Pop-Location
}

Remove-Item -Recurse -Force $stageDir
Write-Host "==> Published $tag! Clients will auto-detect update via latest.json." -ForegroundColor Green
