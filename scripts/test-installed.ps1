#requires -Version 7.3
# Isolated Windows test. Explicit opt-in only. Does not sign, export, or modify any certificate.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Pasta,[Parameter(Mandatory)][switch]$Temporario,[string]$MsiAnterior)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$Temporario) {throw 'Requer autorização para instalação temporária.'}
$folder=(Resolve-Path -LiteralPath $Pasta).Path
$root=(Resolve-Path "$PSScriptRoot/..").Path
$msi=Join-Path $folder 'MagnumSign-Core-x64.msi'
$previous = $null
if($MsiAnterior){
    $previous=(Resolve-Path -LiteralPath $MsiAnterior).Path
    $known = @{
        'D719EA33063A4CC16CF1B259AF8D727563E691B04EA16A391F04FEE38D96F11C' = '0.1.0'
        'ED7B16911305F0C0B9E9760C1633B40544984706D0FD5CDDE92B9BED53781F99' = '0.1.3'
        '98B34553415488F7EA7DFF785F44E3917194EC4A6D2B3E0BB85C34761E58A175' = '0.2.0'
    }
    $previousVersion = $known[(Get-FileHash -LiteralPath $previous).Hash]
    if (!$previousVersion) {throw 'MSI anterior diferente do inventário original.'}
}
$dest=Join-Path $env:LOCALAPPDATA 'Magnum Sign Core'
$registration='Software\Google\Chrome\NativeMessagingHosts\com.magnum.sign'
$markers=@("HKCU:\$registration","HKLM:\$registration",'HKLM:\Software\WOW6432Node\Google\Chrome\NativeMessagingHosts\com.magnum.sign','HKCU:\Software\WOW6432Node\Google\Chrome\NativeMessagingHosts\com.magnum.sign',$dest)
function Test-MagnumExisting {
    foreach($item in $markers){if(Test-Path -LiteralPath $item){return $true}}
    foreach($key in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall')){
        if(Test-Path -LiteralPath $key){
            $found=Get-ChildItem -LiteralPath $key | Where-Object {$_.GetValue('DisplayName') -eq 'Magnum Sign Core'}
            if ($found) {return $true}
        }
    }
    return $false
}
function Invoke-MagnumWindowsInstaller([string]$Option,[string]$Path) {
    $p=Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList @($Option,('"'+$Path+'"'),'/qn','/norestart') -WindowStyle Hidden -Wait -PassThru
    if($p.ExitCode -notin @(0,1605)) {throw "Windows Installer falhou ($Option), código $($p.ExitCode)."}
    if($Option -eq '/i' -and $p.ExitCode) {throw 'Instalação anterior falhou.'}
}
if (Test-MagnumExisting) {throw 'Há uma instalação ou um registro anterior. Teste interrompido antes de qualquer alteração.'}
if (!(Test-Path -LiteralPath "$env:MAGNUM_TEST_ARTIFACTS/double.pdf")) {throw 'Gere o PDF duplo de teste primeiro.'}
$env:MAGNUM_INSTALLED_EXTENSION = Join-Path $folder 'extensao'
$started=$false
$legacy=$false
try {
    if ($previous) {
        $legacy=$true
        Invoke-MagnumWindowsInstaller '/i' $previous
        if([Reflection.AssemblyName]::GetAssemblyName("$dest/MagnumSign.Host.dll").Version.ToString(3) -ne $previousVersion){throw 'Versão anterior incorreta.'}
        Write-Host "Versão $previousVersion instalada para o teste de atualização."
    }
    Push-Location "$root/apps/extension"
    try {
        $scenario = if ($previous) { 'forbidden' } else { 'missing' }
        node e2e/installation.mjs $scenario
    } finally { Pop-Location }
    $started=$true
    & "$PSScriptRoot/core.ps1" -Pasta $folder -Acao Instalar -Silencioso
    & "$PSScriptRoot/core.ps1" -Pasta $folder -Acao Verificar
    Push-Location "$root/apps/extension"
    try {
        npm.cmd run test:host
        & "$PSScriptRoot/core.ps1" -Pasta $folder -Acao Reparar -Silencioso
        npm.cmd run test:host
    }
    finally {Pop-Location}
} finally {
    Remove-Item Env:MAGNUM_INSTALLED_EXTENSION -ErrorAction SilentlyContinue
    if ($started -and (Test-MagnumExisting)) {
        try { & "$PSScriptRoot/core.ps1" -Pasta $folder -Acao Remover -Silencioso }
        catch { Invoke-MagnumWindowsInstaller '/x' $msi }
    }
    if ($legacy -and (Test-MagnumExisting)) {Invoke-MagnumWindowsInstaller '/x' $previous}
    if (Test-MagnumExisting) {throw 'Verifique o estado da remoção temporária do Core.'}
    Write-Host 'Pasta do Core, registro do Chrome e entrada de desinstalação ausentes após o teste.'
}
