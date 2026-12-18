param(
    [Parameter(Mandatory = $true)]
    [string]$ImagePath
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
    $_.GetGenericArguments().Length -eq 1 -and $_.GetParameters().Length -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
if (-not $asTask) { throw 'Windows OCRの非同期処理を初期化できません' }

function Wait-Operation($operation, [type]$resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    return $task.GetAwaiter().GetResult()
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage(
    (New-Object Windows.Globalization.Language('ja'))
)
if (-not $engine) { throw 'Windowsの日本語OCRが利用できません' }
$file = Wait-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
$stream = Wait-Operation ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
    $decoder = Wait-Operation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    if ($decoder.PixelWidth -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or
        $decoder.PixelHeight -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or
        ([long]$decoder.PixelWidth * [long]$decoder.PixelHeight) -gt 25000000) {
        throw '画像が大きすぎます。2500万画素以下にしてください'
    }
    $bitmap = Wait-Operation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
        $result = Wait-Operation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $jaSpacePattern = '(?<=[\p{IsHiragana}\p{IsKatakana}\p{IsCJKUnifiedIdeographs}])[\t ]+(?=[\p{IsHiragana}\p{IsKatakana}\p{IsCJKUnifiedIdeographs}])'
        $lines = @()
        $textLines = @()
        foreach ($line in $result.Lines) {
            $cleanedText = $line.Text -replace $jaSpacePattern, ''
            $textLines += $cleanedText
            $words = @()
            $minX = [double]::PositiveInfinity
            $minY = [double]::PositiveInfinity
            $maxX = [double]::NegativeInfinity
            $maxY = [double]::NegativeInfinity
            foreach ($word in $line.Words) {
                $rect = $word.BoundingRect
                $wx = [Math]::Round([double]$rect.X, 1)
                $wy = [Math]::Round([double]$rect.Y, 1)
                $ww = [Math]::Round([double]$rect.Width, 1)
                $wh = [Math]::Round([double]$rect.Height, 1)
                if ($wx -lt $minX) { $minX = $wx }
                if ($wy -lt $minY) { $minY = $wy }
                if (($wx + $ww) -gt $maxX) { $maxX = $wx + $ww }
                if (($wy + $wh) -gt $maxY) { $maxY = $wy + $wh }
                $words += @{
                    text = $word.Text
                    x = $wx
                    y = $wy
                    width = $ww
                    height = $wh
                }
            }
            if ($words.Count -eq 0) {
                $minX = 0; $minY = 0; $maxX = 0; $maxY = 0
            }
            $lines += @{
                text = $cleanedText
                x = [Math]::Round($minX, 1)
                y = [Math]::Round($minY, 1)
                width = [Math]::Round([Math]::Max(0, $maxX - $minX), 1)
                height = [Math]::Round([Math]::Max(0, $maxY - $minY), 1)
                words = @($words)
            }
        }
        $text = $textLines -join "`n"
        [Console]::Out.Write((ConvertTo-Json -Compress -Depth 6 -InputObject @{ text = $text; lines = @($lines) }))
    } finally {
        $bitmap.Dispose()
    }
} finally {
    $stream.Dispose()
}
