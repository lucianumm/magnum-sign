#requires -Version 7.3
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Msi,
 [Parameter(Mandatory)][string]$CoreDirectory,
 [Parameter(Mandatory)][string]$Evidence
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$msiPath = (Resolve-Path -LiteralPath $Msi).Path
$core = (Resolve-Path -LiteralPath $CoreDirectory).Path
$folder = (New-Item -ItemType Directory -Path $Evidence -ErrorAction Stop).FullName
$env:DOTNET_ROLL_FORWARD='Major'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    dotnet tool run wix -- msi validate $msiPath *> "$folder/ice.log"
    if ($LASTEXITCODE -ne 0) { throw 'Validação ICE falhou' }
    $warnings = @(Get-Content "$folder/ice.log" | Where-Object { $_ -match 'warning WIX' })
    # A primeira edição da loja migra o Core de desenvolvimento sem alterar
    # a versão exigida pelo pacote 0.2.0 que foi enviado ao Chrome.
    $migration = @($warnings | Where-Object {$_ -match 'ICE61:.*\(0\.2\.0 0\.2\.0\)\s*$'})
    $other = @($warnings | Where-Object {$_ -notmatch 'ICE91:' -and $_ -notin $migration})
    if ($other.Count -gt 0) { throw "Há outros avisos em $folder/ice.log" }
    dotnet tool run wix -- msi decompile $msiPath -o "$folder/product.wxs" -x "$folder/payload"
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível recuperar o conteúdo do MSI' }
    $db = [xml](Get-Content "$folder/product.wxs" -Raw)
    $pkg = $db.Wix.Package
    $dir = $pkg.StandardDirectory.Directory
    $registry = @($dir.Component.RegistryValue)
    $manifest = Get-Content 'apps/extension/public/manifest.json' -Raw | ConvertFrom-Json
    if ($migration.Count -and ($migration.Count -ne 1 -or $pkg.Version -ne '0.2.0' -or $pkg.MajorUpgrade.AllowSameVersionUpgrades -ne 'yes')) {
        throw 'Migração de edição inesperada no MSI.'
    }
    if ($pkg.Scope -ne 'perUser' -or $pkg.Version -ne (Get-Content apps/extension/core.json -Raw | ConvertFrom-Json).version -or $pkg.StandardDirectory.Id -ne 'LocalAppDataFolder' -or
        $dir.Name -ne 'Magnum Sign Core' -or $dir.Component.Bitness -ne 'always64' -or
        $pkg.UpgradeCode -ne '{44F75985-F986-408B-B6A7-194498C4CC77}' -or !$pkg.MajorUpgrade -or !$dir.Component.RemoveFolder) {
        throw 'Escopo, arquitetura, atualização, remoção ou pasta inesperados no MSI'
    }
    if ($registry.Count -ne 1 -or $registry[0].Root -ne 'HKCU' -or
        $registry[0].Key -ne 'Software\Google\Chrome\NativeMessagingHosts\com.magnum.sign' -or
        $registry[0].Value -cne '[#HostManifest]' -or $registry[0].KeyPath -ne 'yes') {
        throw 'Registro do host diverge da política'
    }
    $files = @($dir.Component.File)
    $original = @(Get-ChildItem -LiteralPath $core -File)
    if ($files.Count -ne $original.Count -or $files.Count -ne @($files.Name|Sort-Object -Unique).Count) {throw 'Lista de arquivos inconsistente'}
    foreach ($f in $files) {
        if ($f.Name -notmatch '^[\w.\-]+$' -or $f.Id -notmatch '^\w+$') {throw 'Caminho inválido'}
        $a = (Get-FileHash -LiteralPath "$core/$($f.Name)").Hash
        $b = (Get-FileHash -LiteralPath "$folder/payload/File/$($f.Id)").Hash
        if ($a -cne $b) {throw "SHA-256 divergente no MSI para $($f.Name)"}
    }
    $native = Get-Content -LiteralPath "$folder/payload/File/HostManifest" -Raw | ConvertFrom-Json
    $hash = [Security.Cryptography.SHA256]::HashData([Convert]::FromBase64String($manifest.key))
    $id = -join ([Convert]::ToHexString($hash)[0..31] | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_,16)) })
    if ($native.name -cne 'com.magnum.sign' -or $native.type -cne 'stdio' -or
        $native.path -cne 'MagnumSign.Host.exe' -or $native.allowed_origins.Count -ne 1 -or
        $native.allowed_origins[0] -cne "chrome-extension://$id/") {throw 'Manifesto nativo inválido'}
    $summary = [ordered]@{version=$pkg.Version; fileCount=$files.Count; sha256=(Get-FileHash -LiteralPath $msiPath).Hash;
        origin=$native.allowed_origins[0]; scope=$pkg.Scope; ice91=($warnings.Count - $migration.Count); ice61=$migration.Count; otherWarnings=$other.Count;
        payloadMatches=$true; installedByThisCheck=$false}
    $summary | ConvertTo-Json | Set-Content "$folder/inspecao.json" -Encoding utf8
    Write-Host "MSI $($pkg.Version) verificado. $($files.Count) arquivos idênticos, registro HKCU, origem $id. ICE91 de escopo por usuário $($summary.ice91). ICE61 de migração $($summary.ice61)."
} finally { Pop-Location }
