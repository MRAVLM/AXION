# Publishes the AXION Runtime Host (AxionHost) self-contained for win-x64 and copies it to
# engine-dist/win-x64 and desktop/src-tauri/resources/engine.
$ErrorActionPreference = "Stop"

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$project = Join-Path $repoRoot "engine\KeylessAgent\src\UI\ImanSoftware.KeylessAgent.Host\AxionHost.csproj"
$localDotnet = Join-Path $repoRoot ".dotnet\dotnet.exe"
$publishDir = Join-Path $repoRoot "engine\KeylessAgent\src\UI\ImanSoftware.KeylessAgent.Host\bin\Release\net10.0\win-x64\publish"
$engineDist = Join-Path $repoRoot "engine-dist\win-x64"
$resources = Join-Path $repoRoot "desktop\src-tauri\resources\engine"

$dotnet = $localDotnet
if (-not (Test-Path $dotnet)) {
    $cmd = Get-Command dotnet -ErrorAction SilentlyContinue
    if (-not $cmd) {
        throw "The .NET SDK was not found. Install .NET 10 SDK or run scripts/download-local-dotnet.ps1."
    }
    $dotnet = $cmd.Source
}

$env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"
$version = & $dotnet --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch "^10\.") {
    throw "A .NET 10 SDK is required. Found: '$version' from $dotnet. Run scripts/download-local-dotnet.ps1 for a local SDK."
}
Write-Host "Using .NET SDK $version ($dotnet)"

& $dotnet restore $project -r win-x64 --nologo
if ($LASTEXITCODE -ne 0) { throw "dotnet restore failed with exit code $LASTEXITCODE" }

& $dotnet publish $project -c Release -r win-x64 --self-contained true --no-restore --nologo
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }

if (-not (Test-Path (Join-Path $publishDir "AxionHost.exe"))) {
    throw "Publish output not found at $publishDir"
}

foreach ($target in @($engineDist, $resources)) {
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Copy-Item -Path (Join-Path $publishDir "*") -Destination $target -Recurse -Force
    Get-ChildItem -Path $target -Recurse -File -Include *.pdb, *.xml | Remove-Item -Force
    $files = (Get-ChildItem -Path $target -Recurse -File).Count
    Write-Host "Copied $files files to $target"
}

# Bundle the zero-build mobile web app next to the host and in the Tauri resources.
$remoteSource = Join-Path $repoRoot "remote"
$remoteTargets = @(
    (Join-Path $engineDist "remote"),
    (Join-Path $repoRoot "desktop\src-tauri\resources\remote")
)
foreach ($target in $remoteTargets) {
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Copy-Item -Path (Join-Path $remoteSource "*") -Destination $target -Recurse -Force
    $files = (Get-ChildItem -Path $target -Recurse -File).Count
    Write-Host "Copied $files remote web files to $target"
}

Write-Host "AXION Runtime Host published successfully."
