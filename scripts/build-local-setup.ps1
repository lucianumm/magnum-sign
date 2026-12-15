#requires -Version 7.3
[CmdletBinding()]
param([string]$Release="artifacts/release-0.2.0",[switch]$Test)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Push-Location "$PSScriptRoot/.."
try {
  $source=(Resolve-Path -LiteralPath $Release).Path
  $manifest=Get-Content 'apps/extension/dist/manifest.json' -Raw | ConvertFrom-Json
  $version=$manifest.version
  if($version -ne '0.2.1'){throw 'O código fonte deste assistente é específico da versão 0.2.1.'}
  $zip=Join-Path $source "Magnum-Sign-$version-extensao.zip"
  $msi=Join-Path $source "Magnum-Sign-$version/MagnumSign-Core-x64.msi"
  $evidence=Get-Content (Join-Path $source 'inspecao/inspecao.json') -Raw | ConvertFrom-Json
  if (!$version -or $evidence.version -ne '0.2.0' -or $evidence.version -ne (Get-Content apps/extension/core.json -Raw | ConvertFrom-Json).version -or !$evidence.payloadMatches -or
      $evidence.sha256 -cne (Get-FileHash -LiteralPath $msi).Hash -or !(Test-Path -LiteralPath $zip)){
    throw 'O MSI e a extensão precisam corresponder ao pacote inspecionado.'
  }
  $msiHash=(Get-FileHash -LiteralPath $msi).Hash
  $zipHash=(Get-FileHash -LiteralPath $zip).Hash
  $expectedZip = $zipHash + '  ' + (Split-Path -Leaf $zip)
  if ($expectedZip -cnotin (Get-Content -LiteralPath "$source/SHA256-ZIP.txt")) {
    throw 'O ZIP da extensão diverge do pacote gerado.'
  }
  $dir=(New-Item -ItemType Directory -Force -Path 'artifacts/local-setup').FullName
  $net="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
  $files=@(Get-ChildItem -LiteralPath "$source/core" -File | Sort-Object Name)
  if($files.Count -eq 0 -or $files.Count -ne $evidence.fileCount){throw 'Publicação incompleta.'}
  $hashes=foreach($file in $files){
    $id=if ($file.Name -eq 'com.magnum.sign.json') {'HostManifest'} else {'F'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($file.Name))).Substring(0,24)}
    $sha=(Get-FileHash -LiteralPath $file.FullName).Hash
    if($sha -ne (Get-FileHash -LiteralPath "$source/inspecao/payload/File/$id").Hash){throw 'Arquivo divergente da inspeção MSI.'}
    $sha+'  '+$file.Name
  }
  $hashes|Set-Content "$dir/core.sha256" -Encoding utf8
  $options=@('/nologo','/platform:x64','/optimize+','/codepage:65001','/win32icon:assets\magnum-sign.ico','/win32manifest:installer\local\LocalSetup.manifest',
    "/r:$net\WPF\PresentationCore.dll","/r:$net\WPF\PresentationFramework.dll","/r:$net\WPF\WindowsBase.dll",
    '/r:System.Xaml.dll','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll',
    "/resource:$zip,extension.zip","/resource:$msi,core.msi","/resource:$dir\core.sha256,core.sha256",
    '/resource:apps\extension\public\icons\emblema.png,logo.png','/resource:installer\local\Window.xaml,window.xaml')
  if($Test){
    $sourceCode=(Get-Content installer\local\Setup.cs -Raw).Replace('@MSI_SHA256@',$msiHash).Replace('@EXTENSION_SHA256@',$zipHash)
    $generated=Join-Path $dir 'Setup.qa.cs'
    Set-Content -LiteralPath $generated -Value $sourceCode -Encoding utf8
    $qa="$dir/QA.exe"
    & "$net/csc.exe" @options /target:exe /define:QA "/out:$qa" $generated
    $qaDir=Join-Path $dir ('qa-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
    & $qa $qaDir "$source/core"
    Write-Host "Inspeção local: $qaDir"
  }
  $sourceCode=(Get-Content installer\local\Setup.cs -Raw).Replace('@MSI_SHA256@',$msiHash).Replace('@EXTENSION_SHA256@',$zipHash)
  $generated=Join-Path $dir 'Setup.release.cs'
  Set-Content -LiteralPath $generated -Value $sourceCode -Encoding utf8
  $exe="$dir/Instalar-Magnum-Sign-$version.exe"
  & "$net/csc.exe" @options /target:winexe "/out:$exe" $generated
  Get-FileHash -LiteralPath $exe | Select-Object -ExpandProperty Hash
} finally { Pop-Location }
