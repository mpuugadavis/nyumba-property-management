$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$recoveryDir=Join-Path $PSScriptRoot '../backups'
New-Item -ItemType Directory -Path $recoveryDir -Force | Out-Null
$recoveryPath=Join-Path $recoveryDir 'nyumba-cloud-recovery.dpapi'
$rsa=[System.Security.Cryptography.RSA]::Create(3072)
try {
 if(Test-Path -LiteralPath $recoveryPath){
  $protected=[IO.File]::ReadAllBytes($recoveryPath)
  $private=[Security.Cryptography.ProtectedData]::Unprotect($protected,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $used=0
  $rsa.ImportPkcs8PrivateKey($private,[ref]$used)
 }else{
  $private=$rsa.ExportPkcs8PrivateKey()
  $protected=[Security.Cryptography.ProtectedData]::Protect($private,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  [IO.File]::WriteAllBytes($recoveryPath,$protected)
 }
 $payload=@{CLOUD_BACKUP_PRIVATE_KEY=$rsa.ExportPkcs8PrivateKeyPem();CLOUD_BACKUP_PUBLIC_KEY=$rsa.ExportSubjectPublicKeyInfoPem()}|ConvertTo-Json -Compress
 $start=[Diagnostics.ProcessStartInfo]::new()
 $start.FileName=(Get-Command node).Source
 $start.ArgumentList.Add((Join-Path $PSScriptRoot '../node_modules/wrangler/bin/wrangler.js'))
 $start.ArgumentList.Add('secret');$start.ArgumentList.Add('bulk')
 $start.WorkingDirectory=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
 $start.UseShellExecute=$false;$start.CreateNoWindow=$true
 $start.RedirectStandardInput=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
 $process=[Diagnostics.Process]::Start($start)
 $process.StandardInput.Write($payload);$process.StandardInput.Close()
 $outputTask=$process.StandardOutput.ReadToEndAsync();$errorTask=$process.StandardError.ReadToEndAsync()
 $process.WaitForExit()
 $payload=$null
 if($process.ExitCode -ne 0){throw 'Protected cloud backup key provisioning failed. Existing service was not reconfigured.'}
 Write-Output 'Backup encryption keys stored as Cloudflare secrets. Recovery copy protected by this Windows user account.'
} finally {if($private){[Array]::Clear($private,0,$private.Length)};$rsa.Dispose()}
