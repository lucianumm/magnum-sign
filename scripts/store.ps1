#requires -Version 7.3
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Stage)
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
    $draft = Join-Path $base 'extensao-rascunho'
    if (Test-Path -LiteralPath $draft) {throw 'O diretório de rascunho precisa ser novo.'}
    Copy-Item -LiteralPath "$bundle/extensao" -Destination $draft -Recurse
    $file = Join-Path $draft 'manifest.json'
    $manifest = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json -AsHashtable
    if (!$manifest.key -or $manifest.version -cne $version) { throw 'Identidade inicial inválida.' }
    $manifest.Remove('key')
    $manifest | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath $file -Encoding utf8
    $zip = Join-Path $folder "Magnum-Sign-$version-rascunho.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($draft,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $entry = $archive.GetEntry('manifest.json')
        if (!$entry) {throw 'Manifesto ausente na raiz.'}
        $reader = [IO.StreamReader]::new($entry.Open())
        try {$info = $reader.ReadToEnd() | ConvertFrom-Json} finally {$reader.Dispose()}
        if ($info.key -or $info.version -cne $version -or $info.manifest_version -ne 3) {throw 'Manifesto de rascunho inválido.'}
        foreach ($item in $archive.Entries) {
            if (!$item.Name -or $item.FullName -ceq 'manifest.json') {continue}
            if ($item.FullName -match '(^/|\\|:|(^|/)\.\.(/|$)|\.(exe|dll|msi|pdf|pem|key|p12|pfx|map|ps1|trx|log)$)') { throw 'Entrada imprópria para a loja.' }
            $stream = $item.Open()
            try { $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) } finally {$stream.Dispose()}
            if ((Get-FileHash -LiteralPath (Join-Path "$bundle/extensao" $item.FullName)).Hash -cne $hash) {throw 'Arquivo divergente do pacote testado.'}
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
    Write-Host "Rascunho inicial MV3 conferido. Não encaminhe à análise antes de vincular o ID da loja ao Core. $folder"
} finally { Pop-Location }
