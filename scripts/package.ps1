#requires -Version 7.2
[CmdletBinding()]
param([Parameter(Mandatory)][string]$CoreDirectory, [Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot '..')
$env:DOTNET_ROLL_FORWARD = 'Major'
$core = (Resolve-Path -LiteralPath $CoreDirectory).Path
$out = New-Item -ItemType Directory -Force -Path $Destination
$stage = Join-Path (Split-Path -Parent $core) 'wix'
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$origin = (Get-Content installer/com.magnum.sign.json -Raw | ConvertFrom-Json).allowed_origins
$manifest = Get-Content apps/extension/public/manifest.json -Raw | ConvertFrom-Json
$product = ([xml](Get-Content installer/Product.wxs -Raw)).Wix.Package
$version = [Reflection.AssemblyName]::GetAssemblyName((Join-Path $core 'MagnumSign.Host.dll')).Version.ToString(3)
if ($version -ne (Get-Content apps/extension/core.json -Raw | ConvertFrom-Json).version -or $version -ne $product.Version) { throw 'Versões divergentes entre o Core, o MSI e core.json' }
$hashed = [Security.Cryptography.SHA256]::HashData([Convert]::FromBase64String($manifest.key))
$id = -join ([Convert]::ToHexString($hashed)[0..31] | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_,16)) })
if ($origin.Count -ne 1 -or $origin[0] -ne "chrome-extension://$id/" -or !(Select-String -SimpleMatch $origin[0] apps/native-host/MagnumSign.Host/Program.cs -Quiet)) { throw "O ID da extensão não confere com o host" }
if (!(Test-Path -LiteralPath "$core/MagnumSign.Host.exe") -or !(Test-Path -LiteralPath "$core/coreclr.dll")) { throw 'Publicação autocontida ausente' }
Copy-Item installer/com.magnum.sign.json $core
& "$PSScriptRoot/notices.ps1" -core $core -project apps/native-host/MagnumSign.Host -assembly MagnumSign.Host
if(Get-ChildItem -LiteralPath $core -Directory){throw 'Subpastas inesperadas na publicação do Core.'}
$include=@('<Include xmlns="http://wixtoolset.org/schemas/v4/wxs">')
foreach($file in (Get-ChildItem -LiteralPath $core -File | Sort-Object Name)){
    if($file.Name -notmatch '^[\w.\-]+$' -or $file.Extension -notin '.dll','.exe','.json','.txt','.md'){throw "Arquivo de publicação inesperado: $($file.Name)"}
    $identifier = if($file.Name -eq 'com.magnum.sign.json'){'HostManifest'}else{'F'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($file.Name))).Substring(0,24)}
    $include += ('<File Id="{0}" Source="{1}" />' -f $identifier,[Security.SecurityElement]::Escape($file.FullName))
}
$include += '</Include>'
$include | Set-Content "$stage/CoreFiles.wxi" -Encoding utf8
dotnet tool run wix -- build installer/Product.wxs -arch x64 -i $stage -intermediatefolder "$stage/obj" -pdbtype none -o "$out/MagnumSign-Core-x64.msi"
if ($LASTEXITCODE) { throw 'Erro ao criar MSI' }
Get-FileHash "$out/MagnumSign-Core-x64.msi" -Algorithm SHA256
