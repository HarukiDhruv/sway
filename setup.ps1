param([ipaddress]$Address = '127.0.0.1')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$ssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
if (!$ssl) { $ssl = 'C:/Program Files/Git/usr/bin/openssl.exe' }
if (!(Test-Path $ssl)) { throw 'Install OpenSSL or Git for Windows.' }
if (Test-Path .local) { throw 'Certificate directory already exists. Use start.ps1 with the configured address.' }
New-Item -ItemType Directory .local | Out-Null
$ip=$Address.IPAddressToString
Set-Content .local/address $ip -Encoding ascii
Set-Content .local/empty.cnf '# Local configuration' -Encoding ascii
Set-Content .local/leaf.cnf "basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=IP:$ip" -Encoding ascii
& $ssl req -new -x509 -config .local/empty.cnf -newkey rsa:2048 -nodes -days 365 -subj '/CN=Sway Local Root' -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign' -keyout .local/root.key -out .local/root.crt
if ($LASTEXITCODE) { throw 'Root certificate generation failed' }
& $ssl req -new -config .local/empty.cnf -newkey rsa:2048 -nodes -subj "/CN=$ip" -keyout .local/server.key -out .local/server.csr
if ($LASTEXITCODE) { throw 'Key generation failed' }
& $ssl x509 -req -in .local/server.csr -CA .local/root.crt -CAkey .local/root.key -CAcreateserial -days 90 -extfile .local/leaf.cnf -out .local/server.crt
if ($LASTEXITCODE) { throw 'Certificate signing failed' }
Remove-Item -LiteralPath .local/root.key
& $ssl x509 -in .local/root.crt -outform DER -out .local/sway-root.cer
if ($LASTEXITCODE) { throw 'Certificate export failed' }
npm.cmd ci
if ($LASTEXITCODE) { throw 'Dependency installation failed' }
