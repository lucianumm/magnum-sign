#requires -Version 7.3
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Stage,[switch]$Rascunho)
$ErrorActionPreference = 'Stop'
$base = (Resolve-Path -LiteralPath $Stage).Path
Push-Location "$PSScriptRoot/.."
try {
    $version = (Get-Content apps/extension/public/manifest.json -Raw | ConvertFrom-Json).version
    $bundle = Join-Path $base "Magnum-Sign-$version"
    & "$PSScriptRoot/check-bundle.ps1" -Pasta $bundle
    $folder = Join-Path $base 'Chrome-Web-Store'
    if (Test-Path -LiteralPath $folder) { throw 'O material desta versão já existe. Use uma compilação nova.' }
    $null = New-Item -ItemType Directory -Path $folder
    $source = Join-Path $bundle 'extensao'
    $manifest = Get-Content "$source/manifest.json" -Raw | ConvertFrom-Json -AsHashtable
    $contract = Get-Content apps/extension/core.json -Raw | ConvertFrom-Json
    if (!$manifest.key -or $manifest.version -cne $version) { throw 'Identidade inicial inválida.' }
    $hash = [Security.Cryptography.SHA256]::HashData([Convert]::FromBase64String($manifest.key))
    $id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
    $report = Get-Content "$bundle/documentacao/inspecao.json" -Raw | ConvertFrom-Json
    if ($id -cne $contract.extensionId -or $report.origin -cne "chrome-extension://$id/" -or
        $report.version -ne $contract.version) { throw 'Origem ou Core incompatível com a extensão.' }
    if ($Rascunho) {
        $draft = Join-Path $base 'extensao-rascunho'
        if (Test-Path -LiteralPath $draft) {throw 'O diretório de rascunho precisa ser novo.'}
        Copy-Item -LiteralPath $source -Destination $draft -Recurse
        $manifest.Remove('key')
        $manifest | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath "$draft/manifest.json" -Encoding utf8
        $source = $draft
        $zip = Join-Path $folder "Magnum-Sign-$version-rascunho.zip"
    } else {
        $zip = Join-Path $folder "Magnum-Sign-Chrome-Web-Store-$version.zip"
    }
    [IO.Compression.ZipFile]::CreateFromDirectory($source,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $entry = $archive.GetEntry('manifest.json')
        if (!$entry) {throw 'Manifesto ausente na raiz.'}
        $reader = [IO.StreamReader]::new($entry.Open())
        try {$info = $reader.ReadToEnd() | ConvertFrom-Json} finally {$reader.Dispose()}
        if ($info.key -cne $manifest.key -or $info.version -cne $version -or $info.manifest_version -ne 3) {throw 'Manifesto inválido.'}
        $expected = @(Get-ChildItem -LiteralPath $source -File -Recurse -Force)
        if (@($archive.Entries | Where-Object Name).Count -ne $expected.Count) { throw 'Pacote incompleto.' }
        foreach ($item in $archive.Entries) {
            if (!$item.Name) {continue}
            if ($item.FullName -match '(^/|\\|:|(^|/)\.\.(/|$)|\.(exe|dll|msi|pdf|pem|key|p12|pfx|map|ps1|trx|log)$)') { throw 'Entrada imprópria para a loja.' }
            $stream = $item.Open()
            try { $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) } finally {$stream.Dispose()}
            if ((Get-FileHash -LiteralPath (Join-Path $source $item.FullName)).Hash -cne $hash) {throw 'Arquivo divergente do pacote testado.'}
        }
    } finally { $archive.Dispose() }
    Copy-Item -LiteralPath docs/LOJA.md,docs/PRIVACIDADE.md,docs/PUBLICACAO.md -Destination $folder
    Copy-Item -LiteralPath 'docs/loja' -Destination "$folder/imagens" -Recurse
    $checks = [ordered]@{'01-inicio'=1280,800;'02-editor'=1280,800;'03-personalizacao'=1280,800;
        'icone-128'=128,128;'banner-440x280'=440,280;'banner-1400x560'=1400,560}
    foreach($key in $checks.Keys) {
        $bytes = [IO.File]::ReadAllBytes("$folder/imagens/$key.png")
        if ([Convert]::ToHexString($bytes[0..7]) -ne '89504E470D0A1A0A' -or
            [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes,16)) -ne $checks[$key][0] -or
            [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes,20)) -ne $checks[$key][1]) { throw "Imagem inválida: $key" }
    }
    $code = (Get-FileHash -LiteralPath $zip).Hash
    "$code  $(Split-Path -Leaf $zip)" | Set-Content "$folder/SHA256.txt" -Encoding utf8
    if ($Rascunho) { Write-Host "Rascunho sem chave para cadastro inicial. $zip" }
    else { Write-Host "Atualização MV3 conferida para o item $id. $zip" }
} finally { Pop-Location }
