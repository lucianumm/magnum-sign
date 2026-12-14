#requires -Version 7.3
[CmdletBinding()]
param([string]$Stage = 'artifacts/desktop')
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$oldVersion = $env:VITE_DESKTOP_VERSION
$oldRollForward = $env:DOTNET_ROLL_FORWARD
Push-Location "$PSScriptRoot/.."
try {
    if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Use o Windows x64.' }
    if (Test-Path -LiteralPath $Stage) { throw 'Use uma pasta vazia nova para a publicação.' }
    $out = (New-Item -ItemType Directory -Path $Stage).FullName
    $version = ([xml](Get-Content apps/desktop/MagnumSign.Desktop.csproj -Raw)).Project.PropertyGroup.Version
    $env:VITE_DESKTOP_VERSION = $version
    $env:DOTNET_ROLL_FORWARD = 'Major'
    $bundle = Join-Path $out 'editor.zip'
    $desktop = Join-Path $out 'app'
    dotnet tool restore
    Push-Location apps/extension
    try {
        npm.cmd run build:desktop
        if (Test-Path dist-desktop/manifest.json) { throw 'O projeto Desktop não deve conter o manifesto do Chrome.' }
        [IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path dist-desktop).Path, $bundle)
    } finally { Pop-Location }
    dotnet publish apps/desktop -c Release -r win-x64 --self-contained true -p:RestoreLockedMode=true -p:DebugType=None "-p:DesktopAssets=$bundle" -o $desktop -v:q
    & "$PSScriptRoot/notices.ps1" -core $desktop -project apps/desktop -assembly MagnumSign.Desktop
    $expected = (Get-Content apps/extension/public/manifest.json -Raw | ConvertFrom-Json).version
    if ([Reflection.AssemblyName]::GetAssemblyName("$desktop/MagnumSign.Host.dll").Version.ToString(3) -ne $expected) {
        throw 'O Core e o editor não correspondem.'
    }

    $files = [Collections.Generic.List[string]]::new()
    $refs = [Collections.Generic.List[string]]::new()
    $source = @{}
    $xml = '<Include xmlns="http://wixtoolset.org/schemas/v4/wxs">'
    $files.Add($xml)
    $refs.Add($xml)
    function Get-DesktopId([string]$name) {
        $bytes = [Text.Encoding]::UTF8.GetBytes($name)
        return 'D' + [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).Substring(0,24)
    }
    function Add-DesktopDirectory([string]$folder) {
        $relative = [IO.Path]::GetRelativePath($desktop,$folder)
        $id = Get-DesktopId $relative
        $guidBytes = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes("MagnumSign.Desktop/$relative"))
        $guid = [Guid]::new([byte[]]$guidBytes[0..15])
        $files.Add(('<Component Id="C{0}" Guid="{1}" Bitness="always64">' -f $id,$guid))
        $files.Add(('<RegistryValue Root="HKCU" Key="Software\Lumen Axis\Magnum Sign Desktop" Name="{0}" Type="integer" Value="1" KeyPath="yes" />' -f $id))
        $files.Add(('<RemoveFolder Id="R{0}" On="uninstall" />' -f $id))
        $refs.Add(('<ComponentRef Id="C{0}" />' -f $id))
        foreach ($item in (Get-ChildItem -LiteralPath $folder -File | Sort-Object Name)) {
            if ($item.Name -in 'MagnumSign.Host.exe','MagnumSign.Host.runtimeconfig.json','MagnumSign.Host.deps.json' -or $item.Extension -eq '.xml') {continue}
            if ($item.Extension -notin '.dll','.exe','.json','.txt','.md' -or $item.Name -notmatch '^[\w.\-]+$') {
                throw "Arquivo inesperado no Desktop $($item.Name)"
            }
            $key = if ($item.Name -eq 'MagnumSign.Desktop.exe') {'DesktopExe'} else {Get-DesktopId "$relative/$($item.Name)"}
            $source[$key] = $item.FullName
            $files.Add(('<File Id="{0}" Source="{1}" />' -f $key,[Security.SecurityElement]::Escape($item.FullName)))
        }
        $files.Add('</Component>')
        foreach ($sub in (Get-ChildItem -LiteralPath $folder -Directory | Sort-Object Name)) {
            $dirId = Get-DesktopId "$relative/$($sub.Name)"
            $files.Add(('<Directory Id="{0}" Name="{1}">' -f $dirId,[Security.SecurityElement]::Escape($sub.Name)))
            Add-DesktopDirectory $sub.FullName
            $files.Add('</Directory>')
        }
    }
    Add-DesktopDirectory $desktop
    $files.Add('</Include>')
    $refs.Add('</Include>')
    $files | Set-Content "$out/DesktopFiles.wxi" -Encoding utf8
    $refs | Set-Content "$out/DesktopRefs.wxi" -Encoding utf8
    $msi = Join-Path $out "Magnum-Sign-Desktop-$version-x64.msi"
    dotnet tool run wix -- build installer/Desktop.wxs -d "DesktopVersion=$version" -arch x64 -i $out -intermediatefolder "$out/obj" -pdbtype none -o $msi
    dotnet tool run wix -- msi validate $msi *> "$out/ice.log"
    $other = Get-Content "$out/ice.log" | Where-Object {$_ -match 'warning WIX' -and $_ -notmatch 'ICE91:'}
    if ($other) { throw "Revise a validação em $out/ice.log" }
    dotnet tool run wix -- msi decompile $msi -o "$out/product.wxs" -x "$out/payload"
    if ((Get-ChildItem -LiteralPath "$out/payload/File" -File).Count -ne $source.Count) {throw 'Quantidade de arquivos divergente.'}
    foreach ($key in $source.Keys) {
        if ((Get-FileHash -LiteralPath $source[$key]).Hash -ne (Get-FileHash -LiteralPath "$out/payload/File/$key").Hash) {
            throw "Conteúdo divergente no MSI para $key"
        }
    }
    (Get-FileHash -LiteralPath $msi).Hash + '  ' + (Split-Path -Leaf $msi) | Set-Content "$out/SHA256-Desktop.txt"
    Write-Host "Desktop $version para Windows x64, $($source.Count) arquivos conferidos em $msi"
} finally {
    $env:VITE_DESKTOP_VERSION = $oldVersion
    $env:DOTNET_ROLL_FORWARD = $oldRollForward
    Pop-Location
}
