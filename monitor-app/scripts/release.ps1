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
if ($PSVersionTable.PSVersion.Major -ge 7) {
    $PSNativeCommandUseErrorActionPreference = $true
}

function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments
    )
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Native command failed (exit $LASTEXITCODE): $FilePath $($Arguments -join ' ')"
    }
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$monitorDir = Resolve-Path (Join-Path $scriptDir '..')
$repoRoot = Resolve-Path (Join-Path $monitorDir '..')
$tauriDir = Join-Path $monitorDir 'src-tauri'
$syncServerDir = Join-Path $repoRoot 'sync-server'
$vscodeDir = Join-Path $repoRoot 'vscode-ext'
$tag = "v$Version"
$isPrerelease = $Version -match '-'
$publishFlag = if ($isPrerelease) { '--prerelease' } else { '--latest' }

Write-Host "==> StealthType local release: $tag ($Repo)" -ForegroundColor Cyan

# 1. Verify signing key exists without ever printing its contents
if (-not (Test-Path $KeyPath)) {
    throw "Signing key not found at: $KeyPath"
}

# 2. Verify gh CLI authentication
$prevNativePref = if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference } else { $null }
if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $false }
try {
    gh auth status *> $null
    $ghAuthCode = $LASTEXITCODE
} finally {
    if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $prevNativePref }
}
if ($ghAuthCode -ne 0) {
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
    if ($LASTEXITCODE -ne 0) {
        throw "git status failed (exit $LASTEXITCODE)."
    }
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
    Write-Host "    1. Run wordbank check, desktop/vscode-ext checks, Rust tests & clippy (unless -SkipTests)"
    Write-Host "    2. Run 'npx tauri build' with key at $KeyPath and build stealth-type-server.exe"
    Write-Host "    3. Generate direct-URL latest.json for $tag"
    Write-Host "    4. Verify both VSIX packages and HEAD on origin, upload all 7 assets to a draft, and publish with $publishFlag"
    return
}

# 5. Optional CI-parity checks & tests
if (-not $SkipTests) {
    Write-Host "==> Verifying wordbank single-source consistency..."
    Push-Location $repoRoot
    try {
        Invoke-Native uv run monitor-app/scripts/sync_wordbanks.py --check
    } finally {
        Pop-Location
    }
    Write-Host "==> Running desktop frontend checks & tests..."
    Push-Location $monitorDir
    try {
        Invoke-Native npm run typecheck
        Invoke-Native npm run lint
        Invoke-Native npm test
    } finally {
        Pop-Location
    }
    Write-Host "==> Running VS Code extension checks & tests..."
    Push-Location $vscodeDir
    try {
        Invoke-Native npm run typecheck
        Invoke-Native npm run lint
        Invoke-Native npm test
    } finally {
        Pop-Location
    }
    Write-Host "==> Running Rust tests & clippy (desktop + sync-server)..."
    Push-Location $tauriDir
    try {
        Invoke-Native cargo test --release
        Invoke-Native cargo clippy --all-targets -- -D warnings
    } finally {
        Pop-Location
    }
    Push-Location $syncServerDir
    try {
        Invoke-Native cargo test --release
        Invoke-Native cargo clippy --all-targets -- -D warnings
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
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($sysroot)) {
        throw "Failed to determine Rust sysroot."
    }
    $rustLld = Join-Path $sysroot 'lib\rustlib\x86_64-pc-windows-msvc\bin\rust-lld.exe'
    if (Test-Path $rustLld) {
        $env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = $rustLld
        Write-Host "    Linker: rust-lld.exe"
    }
    $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw $KeyPath
    if ([string]::IsNullOrEmpty($env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD)) {
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
    }
    Push-Location $monitorDir
    try {
        Invoke-Native npx tauri build
    } finally {
        Pop-Location
    }
    Push-Location $syncServerDir
    try {
        Invoke-Native cargo build --release
    } finally {
        Pop-Location
    }
} finally {
    if ($null -eq $prevKey) {
        Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
    } else {
        $env:TAURI_SIGNING_PRIVATE_KEY = $prevKey
    }
    if ($null -eq $prevPwd) {
        Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    } else {
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $prevPwd
    }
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

# 8. Verify both extensions before creating the draft.
$packages = @(& (Join-Path $scriptDir 'package-extensions.ps1'))
if ($packages.Count -ne 2) { throw 'Expected universal and Windows VSIX packages.' }
$notesPath = Join-Path $stageDir 'notes.md'
[System.IO.File]::WriteAllText($notesPath, $releaseNotes, [System.Text.UTF8Encoding]::new($false))
Push-Location $repoRoot
try {
    $targetSha = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($targetSha)) {
        throw "Failed to resolve HEAD commit SHA."
    }
    Invoke-Native git fetch origin --quiet
    $containingRefs = @(git branch -r --contains $targetSha)
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to verify whether origin contains $targetSha."
    }
    $onOrigin = $containingRefs | Where-Object { $_ -match '^\s*origin/' }
    if (-not $onOrigin) {
        throw "HEAD commit ($targetSha) is not present on origin. Push it before publishing a release."
    }
} finally {
    Pop-Location
}

$prevNativePref = if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference } else { $null }
if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $false }
try {
    gh release view $tag -R $Repo *> $null
    $releaseExists = ($LASTEXITCODE -eq 0)
} finally {
    if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $prevNativePref }
}

if (-not $releaseExists) {
    Write-Host "==> Creating draft GitHub Release $tag at $targetSha..."
    Invoke-Native gh release create $tag `
        -R $Repo `
        --target $targetSha `
        --title "StealthType $tag" `
        --notes-file $notesPath `
        --draft
} else {
    Write-Host "==> Updating existing release $tag..."
}

Write-Host "==> Uploading all 7 release assets for $tag..."
Invoke-Native gh release upload $tag $setupPath $sigPath $latestPath $portableStage $syncServerPath $packages[0] $packages[1] -R $Repo --clobber
Invoke-Native gh release edit $tag -R $Repo --notes-file $notesPath --draft=false $publishFlag

Push-Location $repoRoot
try {
    Invoke-Native git fetch origin --tags --quiet
} finally {
    Pop-Location
}

Remove-Item -Recurse -Force $stageDir
Write-Host "==> Published $tag ($publishFlag)! Clients will auto-detect update via latest.json." -ForegroundColor Green
