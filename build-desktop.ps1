$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$out=Join-Path $PSScriptRoot 'dist/Sway'
New-Item -Force -Type Directory $out | Out-Null
$framework="$env:windir/Microsoft.NET/Framework64/v4.0.30319"
$wpf="$framework/WPF"
& "$framework/csc.exe" /nologo /optimize+ /target:winexe "/out:$out/Sway.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll Desktop.cs
if($LASTEXITCODE){throw 'Desktop compilation failed'}
& "$framework/csc.exe" /nologo /optimize+ /target:library /reference:System.Xaml.dll "/out:$out/SwayGradient.dll" "/reference:$wpf/WindowsBase.dll" "/reference:$wpf/PresentationCore.dll" "/reference:$wpf/PresentationFramework.dll" EnergyOrb.cs
if($LASTEXITCODE){throw 'Gradient renderer compilation failed'}
Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination $out
foreach($name in 'server.js','media.js','phone.js','motion.js','index.html','style.css','certificate.ps1','overlay.ps1'){
    Copy-Item -LiteralPath $name -Destination $out
}
robocopy node_modules "$out/node_modules" /E /NFL /NDL /NJH /NJS /NP | Out-Null
if($LASTEXITCODE -ge 8){throw 'Could not copy runtime dependencies'}
$license=Join-Path (Split-Path (Get-Command node.exe).Source) 'LICENSE'
if(Test-Path $license){Copy-Item $license (Join-Path $out 'NODE-LICENSE.txt')}
exit 0

