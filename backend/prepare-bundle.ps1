param(
    [string]$Python = (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'),
    [string]$FfmpegRoot = (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build'),
    [string]$Model = (Join-Path $env:USERPROFILE '.cache\huggingface\hub\models--Systran--faster-whisper-small\snapshots\536b0662742c02347bc0e980a01041f333bce120')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$output = Join-Path $root 'src-tauri\resources\analysis'
$archive = Join-Path ([System.IO.Path]::GetTempPath()) ("chord-sheet-python-{0}.zip" -f [guid]::NewGuid())
$sha256 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
$modelSha256 = '3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671'

if (Test-Path -LiteralPath $output) { throw "Output already exists: $output" }
foreach ($file in @($Python, (Join-Path $FfmpegRoot 'bin\ffmpeg.exe'), (Join-Path $FfmpegRoot 'bin\ffprobe.exe'), (Join-Path $FfmpegRoot 'LICENSE'))) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Required file not found: $file" }
}
foreach ($file in @('config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Model $file) -PathType Leaf)) { throw "Model file not found: $file" }
}
if ((Get-FileHash -LiteralPath (Join-Path $Model 'model.bin') -Algorithm SHA256).Hash -ne $modelSha256) {
    throw 'Speech model hash does not match'
}
if ((& $Python --version) -notmatch '^Python 3\.12\.') {
    throw 'Python 3.12 is required to build the bundle'
}

try {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) {
        throw 'Python archive hash does not match'
    }
    New-Item -ItemType Directory -Path $output | Out-Null
    $runtime = Join-Path $output 'python'
    Expand-Archive -LiteralPath $archive -DestinationPath $runtime
    @('python312.zip', '.', 'site-packages', '..', 'import site') |
        Set-Content -LiteralPath (Join-Path $runtime 'python312._pth') -Encoding ASCII
    & $Python -m pip install --target (Join-Path $runtime 'site-packages') -r (Join-Path $PSScriptRoot 'requirements-bundle.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Failed to prepare analysis server dependencies' }
    $backend = New-Item -ItemType Directory -Path (Join-Path $output 'backend')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'main.py'), (Join-Path $PSScriptRoot 'audioclear.py'), (Join-Path $PSScriptRoot 'server.py'), (Join-Path $PSScriptRoot 'ocr.ps1') -Destination $backend.FullName
    $ffmpeg = New-Item -ItemType Directory -Path (Join-Path $output 'ffmpeg')
    Copy-Item -LiteralPath (Join-Path $FfmpegRoot 'bin\ffmpeg.exe'), (Join-Path $FfmpegRoot 'bin\ffprobe.exe'), (Join-Path $FfmpegRoot 'LICENSE') -Destination $ffmpeg.FullName
    $modelOutput = New-Item -ItemType Directory -Path (Join-Path $output 'model')
    foreach ($file in @('config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt')) {
        Copy-Item -LiteralPath (Join-Path $Model $file) -Destination $modelOutput.FullName
    }
    $env:CHORD_SHEET_CACHE_DIR = [System.IO.Path]::GetTempPath()
    & (Join-Path $runtime 'python.exe') -B -c 'import backend.main, backend.audioclear, uvicorn, librosa, faster_whisper, yt_dlp, yt_dlp_ejs, requests, pip'
    if ($LASTEXITCODE -ne 0) { throw 'Failed to import bundled Python dependencies' }
    Write-Output "Analysis server bundle prepared: $output"
} finally {
    if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
}
