Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot

$Public = Join-Path $Root "public"

if (-not (Test-Path $Public)) {
    New-Item -ItemType Directory -Path $Public | Out-Null
}

function New-AppIcon {
    param(
        [int]$Size,
        [string]$Output
    )

    $Bitmap = New-Object System.Drawing.Bitmap(
        $Size,
        $Size
    )

    $Graphics = [System.Drawing.Graphics]::FromImage(
        $Bitmap
    )

    $Graphics.SmoothingMode = `
        [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    $Graphics.TextRenderingHint = `
        [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $Dark = [System.Drawing.ColorTranslator]::FromHtml(
        "#12346b"
    )

    $Blue = [System.Drawing.ColorTranslator]::FromHtml(
        "#245ed0"
    )

    $Green = [System.Drawing.ColorTranslator]::FromHtml(
        "#4ade80"
    )

    $White = [System.Drawing.Color]::White

    $BlueBrush = New-Object System.Drawing.SolidBrush(
        $Blue
    )

    $GreenBrush = New-Object System.Drawing.SolidBrush(
        $Green
    )

    $WhiteBrush = New-Object System.Drawing.SolidBrush(
        $White
    )

    $DarkBrush = New-Object System.Drawing.SolidBrush(
        $Dark
    )

    $Graphics.Clear($Dark)

    $Graphics.FillEllipse(
        $BlueBrush,
        [float]($Size * 0.13),
        [float]($Size * 0.13),
        [float]($Size * 0.74),
        [float]($Size * 0.74)
    )

    $Graphics.FillEllipse(
        $WhiteBrush,
        [float]($Size * 0.32),
        [float]($Size * 0.19),
        [float]($Size * 0.36),
        [float]($Size * 0.36)
    )

    $CenterX = $Size * 0.5
    $CenterY = $Size * 0.37
    $Radius = $Size * 0.075

    $Points = @()

    for ($i = 0; $i -lt 5; $i++) {
        $Angle = (
            -90 + ($i * 72)
        ) * [Math]::PI / 180

        $X = $CenterX + (
            $Radius * [Math]::Cos($Angle)
        )

        $Y = $CenterY + (
            $Radius * [Math]::Sin($Angle)
        )

        $Points += [System.Drawing.PointF]::new(
            [float]$X,
            [float]$Y
        )
    }

    $Graphics.FillPolygon(
        $DarkBrush,
        [System.Drawing.PointF[]]$Points
    )

    $Pen = New-Object System.Drawing.Pen(
        $Dark,
        [float]($Size * 0.009)
    )

    for ($i = 0; $i -lt 5; $i++) {
        $Angle = (
            -90 + ($i * 72)
        ) * [Math]::PI / 180

        $OuterX = $CenterX + (
            $Size * 0.17 * [Math]::Cos($Angle)
        )

        $OuterY = $CenterY + (
            $Size * 0.17 * [Math]::Sin($Angle)
        )

        $Graphics.DrawLine(
            $Pen,
            [float]$Points[$i].X,
            [float]$Points[$i].Y,
            [float]$OuterX,
            [float]$OuterY
        )
    }

    $Font = [System.Drawing.Font]::new(
        "Arial",
        [float]($Size * 0.16),
        [System.Drawing.FontStyle]::Bold,
        [System.Drawing.GraphicsUnit]::Pixel
    )

    $Format = New-Object System.Drawing.StringFormat

    $Format.Alignment = `
        [System.Drawing.StringAlignment]::Center

    $Format.LineAlignment = `
        [System.Drawing.StringAlignment]::Center

    $Rectangle = [System.Drawing.RectangleF]::new(
        0,
        [float]($Size * 0.53),
        [float]$Size,
        [float]($Size * 0.22)
    )

    $Graphics.DrawString(
        "L4K",
        $Font,
        $WhiteBrush,
        $Rectangle,
        $Format
    )

    $Graphics.FillRectangle(
        $GreenBrush,
        [float]($Size * 0.34),
        [float]($Size * 0.75),
        [float]($Size * 0.32),
        [float]($Size * 0.025)
    )

    $Bitmap.Save(
        $Output,
        [System.Drawing.Imaging.ImageFormat]::Png
    )

    $Graphics.Dispose()
    $Bitmap.Dispose()
    $Font.Dispose()
    $Format.Dispose()
    $Pen.Dispose()

    $BlueBrush.Dispose()
    $GreenBrush.Dispose()
    $WhiteBrush.Dispose()
    $DarkBrush.Dispose()

    Write-Host "Created: $Output" -ForegroundColor Green
}

New-AppIcon `
    -Size 192 `
    -Output (Join-Path $Public "icon-192.png")

New-AppIcon `
    -Size 512 `
    -Output (Join-Path $Public "icon-512.png")

Write-Host ""
Write-Host "Learning4Kids icons created successfully."
