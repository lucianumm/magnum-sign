#requires -Version 7.3
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Stage)
$ErrorActionPreference = 'Stop'
$stageDir = (Resolve-Path -LiteralPath $Stage).Path
Push-Location "$PSScriptRoot/.."
try {
    $v = (Get-Content apps/extension/dist/manifest.json -Raw | ConvertFrom-Json).version
    $release = Join-Path $stageDir "Magnum-Sign-$v"
    $release = (New-Item -ItemType Directory -Path $release -ErrorAction Stop).FullName
    $msi = Join-Path $stageDir 'instalador/MagnumSign-Core-x64.msi'
    $verified = Get-Content -LiteralPath "$stageDir/inspecao/inspecao.json" -Raw | ConvertFrom-Json
    if (!$verified.payloadMatches -or $verified.sha256 -cne (Get-FileHash -LiteralPath $msi).Hash -or $verified.version -ne (Get-Content apps/extension/core.json -Raw | ConvertFrom-Json).version) {throw 'MSI não corresponde à inspeção'}
    Copy-Item -LiteralPath $msi -Destination $release
    Copy-Item -LiteralPath apps/extension/dist -Destination "$release/extensao" -Recurse
    Copy-Item -LiteralPath scripts/core.ps1,scripts/check-bundle.ps1 -Destination $release
    Copy-Item -LiteralPath 'docs/INICIO.txt' -Destination "$release/LEIA-ME.txt"
    New-Item -ItemType Directory -Path "$release/documentacao","$release/licencas" | Out-Null
    Copy-Item -LiteralPath docs/MANUAL.md,docs/PROTOCOLO.md,docs/PRIVACIDADE.md,docs/CERTIFICADOS.md,docs/PADES.md,docs/COMPATIBILIDADE.md,docs/LICENCAS.md -Destination "$release/documentacao"
    Copy-Item -LiteralPath LICENSE -Destination "$release/licencas"
    Get-ChildItem "$stageDir/core" -File | Where-Object Extension -In '.txt','.md' | Copy-Item -Destination "$release/licencas"
    Copy-Item -LiteralPath "$stageDir/inspecao/inspecao.json" -Destination "$release/documentacao"
    $lines = foreach($file in (Get-ChildItem -LiteralPath $release -File -Force -Recurse | Sort-Object FullName)){
        (Get-FileHash -LiteralPath $file.FullName).Hash+'  '+[IO.Path]::GetRelativePath($release,$file.FullName).Replace('\','/')
    }
    $lines | Set-Content "$release/SHA256SUMS.txt" -Encoding utf8
    & "$PSScriptRoot/check-bundle.ps1" -Pasta $release
    $zip = "$release-win-x64.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($release,$zip,[IO.Compression.CompressionLevel]::Optimal,$true)
    [IO.Compression.ZipFile]::CreateFromDirectory("$release/extensao","$release-extensao.zip",[IO.Compression.CompressionLevel]::Optimal,$false)
    $arc = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $n=0
        foreach($entry in $arc.Entries) {
            if (!$entry.Name) {continue}
            $stream=$entry.Open()
            try { $hash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
            finally {$stream.Dispose()}
            if ((Get-FileHash -LiteralPath (Join-Path $stageDir $entry.FullName)).Hash -ne $hash) {throw 'ZIP inconsistente'}
            $n++
        }
        if ($n -ne $lines.Count + 1) {throw 'O ZIP omitiu arquivos'}
    } finally { $arc.Dispose() }
    Get-FileHash -LiteralPath $zip,"$release-extensao.zip" | ForEach-Object {$_.Hash+'  '+(Split-Path -Leaf $_.Path)} | Set-Content "$stageDir/SHA256-ZIP.txt" -Encoding utf8
    Write-Host "Distribuição de avaliação verificada em $zip"
} finally {Pop-Location}
