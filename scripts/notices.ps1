#requires -Version 7.3
param([Parameter(Mandatory)][string]$core, [Parameter(Mandatory)][string]$project, [Parameter(Mandatory)][string]$assembly)
$ErrorActionPreference = 'Stop'
Copy-Item docs/LICENCAS.md "$core/LICENCAS.txt"
Copy-Item LICENSE "$core/AGPL-3.0.txt"
Copy-Item NOTICE "$core/Magnum-Sign-NOTICE.txt"
Copy-Item assets/Inter-OFL.txt $core
$nuget=(Get-Content "$project/obj/project.assets.json" -Raw | ConvertFrom-Json -AsHashtable).packageFolders.Keys | Select-Object -First 1
$rootPackages = Get-Content "$project/packages.lock.json" -Raw | ConvertFrom-Json -AsHashtable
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
$runtime=(Get-Content "$core/$assembly.runtimeconfig.json" -Raw|ConvertFrom-Json).runtimeOptions.includedFrameworks[0].version
Copy-Item "$nuget/microsoft.netcore.app.runtime.win-x64/$runtime/LICENSE.TXT" "$core/DOTNET-LICENSE.txt"
Copy-Item "$nuget/microsoft.netcore.app.runtime.win-x64/$runtime/THIRD-PARTY-NOTICES.TXT" "$core/DOTNET-NOTICES.txt"
if ($assembly -eq 'MagnumSign.Desktop') {
    Copy-Item "$nuget/microsoft.windowsdesktop.app.runtime.win-x64/$runtime/LICENSE" "$core/WINDOWS-DESKTOP-LICENSE.txt"
}
