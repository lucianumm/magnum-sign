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
if ($version -ne $manifest.version -or $version -ne $product.Version) { throw 'Versões divergentes entre o Core, o MSI e a extensão' }
$hashed = [Security.Cryptography.SHA256]::HashData([Convert]::FromBase64String($manifest.key))
$id = -join ([Convert]::ToHexString($hashed)[0..31] | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_,16)) })
if ($origin.Count -ne 1 -or $origin[0] -ne "chrome-extension://$id/" -or !(Select-String -SimpleMatch $origin[0] apps/native-host/MagnumSign.Host/Program.cs -Quiet)) { throw "O ID da extensão não confere com o host" }
if (!(Test-Path -LiteralPath "$core/MagnumSign.Host.exe") -or !(Test-Path -LiteralPath "$core/coreclr.dll")) { throw 'Publicação autocontida ausente' }
Copy-Item installer/com.magnum.sign.json $core
Copy-Item docs/LICENCAS.md "$core/LICENCAS.txt"
Copy-Item LICENSE "$core/AGPL-3.0.txt"
Copy-Item NOTICE "$core/Magnum-Sign-NOTICE.txt"
Copy-Item assets/Inter-OFL.txt $core
$nuget=(Get-Content 'apps/native-host/MagnumSign.Host/obj/project.assets.json' -Raw | ConvertFrom-Json -AsHashtable).packageFolders.Keys | Select-Object -First 1
$rootPackages = Get-Content 'apps/native-host/MagnumSign.Host/packages.lock.json' -Raw | ConvertFrom-Json -AsHashtable
$packages=$rootPackages.dependencies.Values | Select-Object -First 1
$names = @()
foreach($pkg in $packages.Keys){
    $version=$packages[$pkg].resolved
    if(!$version){continue}
    $names += "$pkg $version"
    $loc=Join-Path $nuget "$pkg/$version"
    if(Test-Path -LiteralPath $loc){
        Get-ChildItem -LiteralPath $loc -File | Where-Object Name -Match '^(license|notice|gnu-agpl|third-party)' | ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination "$core/$pkg-$($_.Name)"
        }
    }
}
$names | Set-Content "$core/DEPENDENCIAS.txt"
$runtime=(Get-Content "$core/MagnumSign.Host.runtimeconfig.json" -Raw|ConvertFrom-Json).runtimeOptions.includedFrameworks[0].version
Copy-Item "$nuget/microsoft.netcore.app.runtime.win-x64/$runtime/LICENSE.TXT" "$core/DOTNET-LICENSE.txt"
Copy-Item "$nuget/microsoft.netcore.app.runtime.win-x64/$runtime/THIRD-PARTY-NOTICES.TXT" "$core/DOTNET-NOTICES.txt"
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
