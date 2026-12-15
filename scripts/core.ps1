#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess,ConfirmImpact='Medium')]
param(
    [Parameter(Mandatory)][ValidateSet('Instalar','Reparar','Remover','Verificar')][string]$Acao,
    [string]$Pasta = $PSScriptRoot,
    [switch]$Silencioso
)
$ErrorActionPreference = 'Stop'
if (![Environment]::Is64BitOperatingSystem -or ![Environment]::Is64BitProcess -or [Environment]::OSVersion.Version.Major -lt 10){
    throw 'Execute no Windows 10 ou 11 com o PowerShell de 64 bits.'
}
$folder = (Resolve-Path -LiteralPath $Pasta).Path
$msi = Join-Path $folder 'MagnumSign-Core-x64.msi'
$manifest = Join-Path $folder 'extensao\manifest.json'
$dest = Join-Path $env:LOCALAPPDATA 'Magnum Sign Core'
$reg = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.magnum.sign'
$nativeFile = Join-Path $dest 'com.magnum.sign.json'
$listing = Join-Path $folder 'SHA256SUMS.txt'
function Assert-MagnumChecksum([string]$Name) {
    $match = @(Get-Content -LiteralPath $listing -Encoding UTF8 | Where-Object {$_.Length -gt 66 -and $_.Substring(66) -ceq $Name})
    $file = Join-Path $folder $Name
    if ($match.Count -ne 1 -or $match[0].Substring(0,64) -ne (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) {
        throw "O arquivo $Name diverge do inventario. Obtenha outra copia da fonte de confianca."
    }
}
function Read-MagnumRegistration {
    if (Test-Path -LiteralPath $reg) { return (Get-Item -LiteralPath $reg).GetValue('') }
    return $null
}
function Assert-MagnumInstallation {
    if ((Read-MagnumRegistration) -ne $nativeFile) { throw 'Registro nativo ausente ou incorreto.' }
    $native = Get-Content -LiteralPath $nativeFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $meta = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $dig = $sha.ComputeHash([Convert]::FromBase64String($meta.key)) } finally { $sha.Dispose() }
    $id = -join ($dig[0..15] | ForEach-Object {[char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15))})
    $exe = Join-Path $dest 'MagnumSign.Host.exe'
    if ($native.name -cne 'com.magnum.sign' -or $native.type -cne 'stdio' -or $native.path -cne 'MagnumSign.Host.exe' -or
        $native.allowed_origins.Count -ne 1 -or $native.allowed_origins[0] -cne "chrome-extension://$id/" -or
        !(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Manifesto, origem ou executavel invalido.' }
    $version = [Reflection.AssemblyName]::GetAssemblyName((Join-Path $dest 'MagnumSign.Host.dll')).Version.ToString(3)
    Assert-MagnumChecksum 'documentacao/inspecao.json'
    $report = Get-Content -LiteralPath (Join-Path $folder 'documentacao\inspecao.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($version -ne $report.version -or $report.origin -cne $native.allowed_origins[0]) { throw 'Core instalado diverge do pacote verificado.' }
    Write-Host "Magnum Sign Core $version instalado para o usuario. Origem $id."
}
Assert-MagnumChecksum 'MagnumSign-Core-x64.msi'
Assert-MagnumChecksum 'extensao/manifest.json'
if ($Acao -eq 'Verificar') { Assert-MagnumInstallation; return }
$active = Read-MagnumRegistration
if ($active -and $active -ne $nativeFile) { throw 'Registro existente aponta para outro local. Operacao interrompida.' }
if ($Acao -eq 'Instalar' -and !$active -and (Test-Path -LiteralPath $dest)) {
    throw 'A pasta de destino ja existe sem registro confirmado. Verifique a instalacao anterior ou use Reparar.'
}
$flag = @{Instalar='/i';Reparar='/famus';Remover='/x'}[$Acao]
if (!$PSCmdlet.ShouldProcess('Magnum Sign Core (usuario atual)', $Acao)) {return}
$ui = if ($Silencioso) { '/qn' } else { '/passive' }
$process = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList @($flag, ('"'+$msi+'"'), $ui, '/norestart') -WindowStyle Hidden -Wait -PassThru
if ($process.ExitCode -eq 3010) {Write-Warning 'Windows solicitou reinicializacao antes da verificacao.';return}
if ($process.ExitCode -ne 0) {throw "Windows Installer devolveu o codigo $($process.ExitCode)."}
if ($Acao -eq 'Remover') {
    if ((Read-MagnumRegistration) -or (Test-Path -LiteralPath "$dest\MagnumSign.Host.exe")) {throw 'Remocao incompleta. Feche o Chrome e confira o estado do Windows Installer.'}
    Write-Host 'Componente removido. A extensao e documentos pessoais seguem no computador.'
} else { Assert-MagnumInstallation }
