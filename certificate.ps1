param([ipaddress]$Address)
$ErrorActionPreference='Stop'
$local=Join-Path $env:FLUX_DATA '.local'
$store='Cert:\CurrentUser\My'
$root=New-SelfSignedCertificate -Type Custom -Subject 'CN=Sway Local Root' -CertStoreLocation $store -KeyUsage CertSign -TextExtension '2.5.29.19={critical}{text}ca=1&pathlength=0' -NotAfter (Get-Date).AddYears(1)
try {
    $leaf=New-SelfSignedCertificate -Type Custom -Subject "CN=$Address" -Signer $root -CertStoreLocation $store -KeyExportPolicy Exportable -KeyUsage DigitalSignature,KeyEncipherment -TextExtension @("2.5.29.17={text}IPAddress=$Address",'2.5.29.37={text}1.3.6.1.5.5.7.3.1') -NotAfter (Get-Date).AddDays(90)
    try {
        [IO.File]::WriteAllBytes((Join-Path $local 'server.pfx'),$leaf.Export('Pfx',''))
        [IO.File]::WriteAllBytes((Join-Path $local 'sway-root.cer'),$root.RawData)
        Set-Content (Join-Path $local 'address') $Address.IPAddressToString -Encoding ascii
    } finally {Remove-Item -LiteralPath "$store\$($leaf.Thumbprint)" -DeleteKey}
} finally {Remove-Item -LiteralPath "$store\$($root.Thumbprint)" -DeleteKey}
