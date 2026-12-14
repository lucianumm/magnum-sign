#requires -Version 7.3
[CmdletBinding()]
param(
    [string]$Python = 'python',
    [switch]$PrepararNavegador,
    [string]$Stage
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (![Environment]::Is64BitProcess -or !$IsWindows) {throw 'Use Windows x64 e PowerShell 7.3 ou posterior.'}
$previous = @{}
foreach($entry in @('MAGNUM_TEST_ARTIFACTS','MAGNUM_TEST_PDF','MAGNUM_SHOTS','MAGNUM_STORE_ART','MAGNUM_FLOW_FIXTURE','MAGNUM_FLOW_DIST','DOTNET_ROLL_FORWARD')){
    $previous[$entry] = [Environment]::GetEnvironmentVariable($entry)
}
Push-Location "$PSScriptRoot/.."
try {
    if (!$Stage) {$Stage = "artifacts/release-$(Get-Date -Format yyyyMMdd-HHmmss)"}
    if (Test-Path -LiteralPath $Stage) {throw 'Escolha uma pasta nova para manter os pacotes anteriores separados.'}
    $base=(New-Item -ItemType Directory -Path $Stage).FullName
    Write-Host "Pasta de compilação: $base"
    $env:MAGNUM_TEST_ARTIFACTS=(New-Item -ItemType Directory -Path "$base/pdf-test").FullName
    $env:MAGNUM_TEST_PDF=Join-Path $env:MAGNUM_TEST_ARTIFACTS 'original.pdf'
    $env:MAGNUM_SHOTS=Join-Path $base 'ui'
    $env:MAGNUM_FLOW_FIXTURE=Join-Path $base 'fluxo.json'
    Remove-Item Env:MAGNUM_FLOW_DIST -ErrorAction SilentlyContinue
    $env:DOTNET_ROLL_FORWARD='Major'
    dotnet tool restore
    dotnet restore MagnumSign.slnx --locked-mode -p:WarningsAsErrors=NU1901%3BNU1902%3BNU1903%3BNU1904
    Push-Location apps/extension
    try {
        npm.cmd ci --ignore-scripts --no-fund
        npm.cmd run build
        npm.cmd test
        npm.cmd audit
        if ($PrepararNavegador) {npx.cmd --no-install playwright install chromium --no-shell}
    } finally {Pop-Location}
    dotnet test MagnumSign.slnx -c Release --no-restore -v:q --logger trx --results-directory "$base/testes"
    & $Python apps/native-host/MagnumSign.Tests/validate_samples.py $env:MAGNUM_TEST_ARTIFACTS
    dotnet package list --project MagnumSign.slnx --vulnerable --include-transitive --no-restore --format json | Set-Content "$base/nuget.json" -Encoding utf8
    $audit=Get-Content "$base/nuget.json" -Raw|ConvertFrom-Json
    if ($audit.projects.frameworks.topLevelPackages.vulnerabilities -or $audit.projects.frameworks.transitivePackages.vulnerabilities) {throw 'Revise as vulnerabilidades NuGet antes do empacotamento.'}
    Push-Location apps/extension
    try {
        npm.cmd run e2e
        npm.cmd run test:flow
        $env:MAGNUM_STORE_ART = Join-Path $base 'previas'
        npm.cmd run store:art
    } finally {Pop-Location}
    # Restaure também o runtime autocontido em máquinas sem cache, com os mesmos locks da solução.
    dotnet publish apps/native-host/MagnumSign.Host -c Release -r win-x64 --self-contained true -p:RestoreLockedMode=true -p:WarningsAsErrors=NU1901%3BNU1902%3BNU1903%3BNU1904 -p:DebugType=None -o "$base/core" -v:q
    & "$PSScriptRoot/package.ps1" -CoreDirectory "$base/core" -Destination "$base/instalador"
    & "$PSScriptRoot/verify-installer.ps1" -Msi "$base/instalador/MagnumSign-Core-x64.msi" -CoreDirectory "$base/core" -Evidence "$base/inspecao"
    & "$PSScriptRoot/distribute.ps1" -Stage $base
} finally {
    Pop-Location
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
}
