#requires -Version 7.3
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Pasta)
$ErrorActionPreference='Stop'
$root = (Resolve-Path -LiteralPath $Pasta).Path
$entries = @(Get-Content -LiteralPath "$root/SHA256SUMS.txt" -Encoding utf8)
$seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($entry in $entries) {
    if ($entry -cnotmatch '^([A-F0-9]{64})  (.+)$') { throw 'Linha de inventário inválida.' }
    $expected = $Matches[1]
    $file = $Matches[2]
    if (!$seen.Add($file) -or $file -match '[:\\]|(^/)|((^|/)\.\.?(/|$))') {throw 'Caminho duplicado ou inseguro no inventário'}
    $path = Join-Path $root $file
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -cne $expected) {throw "Falha de integridade em $file"}
}
foreach ($item in (Get-ChildItem -LiteralPath $root -Force -Recurse)) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Vínculo de arquivos não permitido no pacote'}
    $path=[IO.Path]::GetRelativePath($root,$item.FullName).Replace('\','/')
    if (!$item.PSIsContainer -and $path -cne 'SHA256SUMS.txt' -and !$seen.Contains($path)) {throw "Arquivo inesperado em $path"}
}
foreach($file in @('MagnumSign-Core-x64.msi','extensao/manifest.json','extensao/index.html','extensao/background.js','extensao/popup.js','extensao/fonts/inter.woff2','extensao/licenses/inventario.txt','core.ps1','LEIA-ME.txt')) {
    if (!$seen.Contains($file)) {throw "Arquivo ausente: $file"}
}
$manifest = Get-Content -Raw -LiteralPath "$root/extensao/manifest.json" | ConvertFrom-Json
$permissions = @('activeTab','alarms','downloads','nativeMessaging','storage')
if ($manifest.manifest_version -ne 3 -or $manifest.externally_connectable -or $manifest.content_scripts -or
    $manifest.host_permissions -or $manifest.optional_host_permissions -or
    (Compare-Object -ReferenceObject $permissions -DifferenceObject $manifest.permissions)) {throw 'Permissões ou manifesto inesperados'}
if (!(Get-ChildItem -Path "$root/extensao/assets/pdf.worker*.mjs") -or
    (Get-ChildItem -Path "$root/extensao/*" -Recurse -File -Include *.p12,*.pfx,*.key,*.exe,*.dll,*.pdf,*.map,*.msi,*.pem,fluxo.json)) {throw 'Confira o pacote da extensão'}
Write-Host "Integridade dos $($seen.Count) arquivos confirmada. Confira também o hash externo do ZIP."
