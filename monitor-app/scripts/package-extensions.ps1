# Run from either release entry point, after the Windows desktop build.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$ext = Join-Path $root 'vscode-ext'
$version = (Get-Content -Raw (Join-Path $ext 'package.json') | ConvertFrom-Json).version
$outDir = Join-Path $ext 'dist/pools'
$desktop = Join-Path $root 'monitor-app/src-tauri/target/release/stealth-type-monitor.exe'
$desktopVersion = (Get-Content -Raw (Join-Path $root 'monitor-app/package.json') | ConvertFrom-Json).version
if ((Get-Item -LiteralPath $desktop).VersionInfo.ProductVersion -ne $desktopVersion) {
    throw "Build the Windows desktop binary for $desktopVersion before packaging the extension."
}

function Compare-VsixEntry($Archive, [string]$Name, [string]$File) {
    $entry = $Archive.GetEntry("extension/$Name")
    if (!$entry -or !$entry.Length) { throw "Missing or empty VSIX file: $Name" }
    $stream = $entry.Open()
    try {
        if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $File).Hash) {
            throw "VSIX file differs from build: $Name"
        }
    } finally { $stream.Dispose() }
}

foreach ($target in 'package', 'package:win') {
    $win = $target -eq 'package:win'
    $suffix = if ($win) { '-win32-x64' } else { '' }
    $path = Join-Path $ext "stealth-type$suffix-$version.vsix"
    npm --prefix $ext run $target | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$target failed" }
    $zip = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        Compare-VsixEntry $zip 'package.json' (Join-Path $ext 'package.json')
        Compare-VsixEntry $zip 'dist/extension.js' (Join-Path $ext 'dist/extension.js')
        $banks = @(Get-ChildItem (Join-Path $ext 'wordbanks') -Filter '*.json' -File)
        if ($banks.Count -ne 16) { throw 'Unexpected static wordbank count' }
        foreach ($bank in $banks) { Compare-VsixEntry $zip "wordbanks/$($bank.Name)" $bank.FullName }
        $catalog = Join-Path $outDir 'catalog.json'
        Compare-VsixEntry $zip 'dist/pools/catalog.json' $catalog
        $pools = Get-Content -Raw -LiteralPath $catalog | ConvertFrom-Json
        if ($pools.Count -ne 25 -or $pools.id -notcontains 'en-toefl' -or
            @($pools.source | Sort-Object -Unique).Count -ne 7) { throw 'Incomplete desktop pool catalog' }
        foreach ($pool in $pools) {
            $idx = "$($pool.id).idx"
            Compare-VsixEntry $zip "dist/pools/$idx" (Join-Path $outDir $idx)
            if ($pool.size -le 0 -or $zip.GetEntry("extension/dist/pools/$idx").Length -ne 4 * $pool.size) {
                throw "Invalid pool index: $idx"
            }
        }
        foreach ($source in ($pools.source | Sort-Object -Unique)) {
            Compare-VsixEntry $zip "dist/pools/$source.rows" (Join-Path $outDir "$source.rows")
        }
        if ($win) {
            Compare-VsixEntry $zip 'dist/stealth-type-monitor.exe' $desktop
        } elseif ($zip.GetEntry('extension/dist/stealth-type-monitor.exe')) {
            throw 'Unexpected Windows executable in universal VSIX'
        }
    } finally { $zip.Dispose() }
    Write-Host "Verified $path (16 curated banks and 25 expansion banks)"
    Write-Output $path
}
