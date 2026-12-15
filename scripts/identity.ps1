#requires -Version 7.3
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-p]{32}$')][string]$Id,
    [Parameter(Mandatory)][string]$PublicKey
)
# Recebe apenas a chave pública de Pacote na Chrome Web Store.
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    if ($PublicKey -match 'PRIVATE|SECRET') { throw 'Forneça apenas a chave pública do item.' }
    $key = $PublicKey.Replace('-----BEGIN PUBLIC KEY-----','').Replace('-----END PUBLIC KEY-----','') -replace '\s',''
    $der = [Convert]::FromBase64String($key)
    $rsa = [Security.Cryptography.RSA]::Create()
    try {
        $bytesRead = 0
        $rsa.ImportSubjectPublicKeyInfo($der,[ref]$bytesRead)
        if ($bytesRead -ne $der.Length -or $rsa.KeySize -lt 2048) {throw 'Chave pública inválida.'}
    } finally { $rsa.Dispose() }
    $hash = [Security.Cryptography.SHA256]::HashData($der)
    $actual = -join ([Convert]::ToHexString($hash)[0..31] | ForEach-Object { [char](97+[Convert]::ToInt32([string]$_,16)) })
    if ($actual -cne $Id) {throw 'O identificador não corresponde à chave pública da loja.'}
    $manifest = 'apps/extension/public/manifest.json'
    $rules = 'installer/com.magnum.sign.json'
    $hostFile = 'apps/native-host/MagnumSign.Host/Program.cs'
    $oldKey = (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).key
    $origins = (Get-Content -LiteralPath $rules -Raw | ConvertFrom-Json).allowed_origins
    $origin = "chrome-extension://$Id/"
    if ($origins.Count -ne 1 -or !$oldKey -or $origins[0] -cnotmatch '^chrome-extension://[a-p]{32}/$') {throw 'A origem antiga não é única.'}
    $oldOrigin = $origins[0]
    $items = [ordered]@{}
    foreach ($name in @($manifest,$rules,$hostFile,'apps/extension/core.json','docs/PROTOCOLO.md','docs/INICIO.txt')) {
        $path = (Resolve-Path -LiteralPath $name).Path
        $content = [IO.File]::ReadAllText($path)
        $from = if($name -eq $manifest){$oldKey}else{ $oldOrigin.Split('/')[2] }
        $to = if($name -eq $manifest){$key}else{ $Id }
        if (!$content.Contains($from)) { throw "Identidade divergente em $name" }
        $items[$path] = $content.Replace($from,$to)
    }
    if ($PSCmdlet.ShouldProcess($origin,'Vincular a extensão, o manifesto nativo e o Core a esta origem única')) {
        foreach ($file in $items.Keys) {[IO.File]::WriteAllText($file,$items[$file])}
        Write-Host "Origem $origin vinculada. Atualize a versão e recompile o produto antes da distribuição."
    }
} finally {Pop-Location}
