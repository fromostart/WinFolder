# Generate assets/icon.png, assets/tray.png and assets/icon.ico (rounded blue tile + white check).

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$assets = Join-Path $root 'assets'
if (-not (Test-Path $assets)) { New-Item -ItemType Directory -Path $assets | Out-Null }

function New-IconBitmap {
    param([int]$Size)

    $bmp = New-Object System.Drawing.Bitmap -ArgumentList $Size, $Size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [int]($Size * 0.06)
    $radius = [int]($Size * 0.22)
    $rect = New-Object System.Drawing.Rectangle -ArgumentList $pad, $pad, ($Size - $pad * 2), ($Size - $pad * 2)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2

    $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
    $path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
    $path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
    $path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush -ArgumentList @(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 10, 132, 255),
        [System.Drawing.Color]::FromArgb(255, 0, 92, 220),
        [single]45
    )
    $g.FillPath($brush, $path)

    $pen = New-Object System.Drawing.Pen -ArgumentList ([System.Drawing.Color]::White), ([float]($Size * 0.11))
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

    $points = @(
        (New-Object System.Drawing.Point -ArgumentList ([int]($Size * 0.28)), ([int]($Size * 0.52))),
        (New-Object System.Drawing.Point -ArgumentList ([int]($Size * 0.44)), ([int]($Size * 0.68))),
        (New-Object System.Drawing.Point -ArgumentList ([int]($Size * 0.74)), ([int]($Size * 0.34)))
    )
    $g.DrawLines($pen, $points)

    $pen.Dispose()
    $brush.Dispose()
    $path.Dispose()
    $g.Dispose()
    return $bmp
}

$large = New-IconBitmap -Size 256
$large.Save((Join-Path $assets 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)

$small = New-IconBitmap -Size 32
$small.Save((Join-Path $assets 'tray.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# Build a 256x256 ICO that embeds the PNG (offset = 6 + 16 = 22).
$pngBytes = [System.IO.File]::ReadAllBytes((Join-Path $assets 'icon.png'))
$icoPath = Join-Path $assets 'icon.ico'
$header = [byte[]](0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0)
$lengthBytes = [System.BitConverter]::GetBytes([UInt32]$pngBytes.Length)
$offsetBytes = [System.BitConverter]::GetBytes([UInt32]22)
$icoBytes = New-Object byte[] (22 + $pngBytes.Length)
[System.Array]::Copy($header, 0, $icoBytes, 0, 14)
[System.Array]::Copy($lengthBytes, 0, $icoBytes, 14, 4)
[System.Array]::Copy($offsetBytes, 0, $icoBytes, 18, 4)
[System.Array]::Copy($pngBytes, 0, $icoBytes, 22, $pngBytes.Length)
[System.IO.File]::WriteAllBytes($icoPath, $icoBytes)

$large.Dispose()
$small.Dispose()
Write-Output 'icons generated'
