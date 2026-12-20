$ErrorActionPreference = "Stop"
$url = "https://dotnetcli.blob.core.windows.net/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip"
$temp = Join-Path $env:TEMP "axion-dotnet-zip"
New-Item -ItemType Directory -Force -Path $temp | Out-Null
$length = 303609984
$chunks = 8
$chunkSize = [math]::Ceiling($length / $chunks)
Write-Host "Downloading .NET SDK 10.0.405 in $chunks parallel ranges..."
$processes = @()
for ($i = 0; $i -lt $chunks; $i++) {
    $start = $i * $chunkSize
    $end = [math]::Min($length - 1, $start + $chunkSize - 1)
    $part = Join-Path $temp "part$i.bin"
    $curlArgs = @("-sS", "-L", "--retry", "8", "--retry-all-errors", "--retry-delay", "2", "--max-time", "900", "-r", "$start-$end", "-o", $part, $url)
    $processes += Start-Process -FilePath "curl.exe" -ArgumentList $curlArgs -PassThru -WindowStyle Hidden
}
foreach ($process in $processes) { $process.WaitForExit(); if ($process.ExitCode -ne 0) { throw "curl chunk failed with exit code $($process.ExitCode)" } }
Write-Host "Combining chunks..."
$zipPath = Join-Path $temp "dotnet-sdk.zip"
$output = [System.IO.File]::Create($zipPath)
try {
    for ($i = 0; $i -lt $chunks; $i++) {
        $part = Join-Path $temp "part$i.bin"
        $input = [System.IO.File]::OpenRead($part)
        try { $input.CopyTo($output) } finally { $input.Dispose() }
    }
} finally { $output.Dispose() }
Write-Host "Extracting into local .dotnet..."
$dest = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.dotnet"))
New-Item -ItemType Directory -Force -Path $dest | Out-Null
& "$env:SystemRoot\System32\tar.exe" -xf $zipPath -C $dest
if ($LASTEXITCODE -ne 0) { throw "tar extraction failed with exit code $LASTEXITCODE" }
Write-Host "Done."
& (Join-Path $dest "dotnet.exe") --version
