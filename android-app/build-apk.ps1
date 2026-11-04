param(
  [string]$SdkRoot = "$env:LOCALAPPDATA\Android\Sdk",
  [string]$Destination = "",
  [switch]$CreateSigningKey,
  [string]$SigningDirectory = ""
)
$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
if(!$Destination){
  [xml]$releaseManifest=Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'app\src\main\AndroidManifest.xml')
  $releaseVersion=$releaseManifest.manifest.GetAttribute('versionName','http://schemas.android.com/apk/res/android')
  if($releaseVersion -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid Android release version'}
  $Destination=Join-Path $projectRoot ('artifacts\Nyumba-Android-website-matched-v'+$releaseVersion+'.apk')
}
$toolsRoot = Join-Path $SdkRoot 'build-tools\36.0.0'
$installedPlatform=Get-ChildItem -LiteralPath (Join-Path $SdkRoot 'platforms') -Directory | Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'android.jar')} | Sort-Object Name -Descending | Select-Object -First 1
if(!$installedPlatform){throw 'Install an Android SDK platform before building.'}
$androidJar=Join-Path $installedPlatform.FullName 'android.jar'
$javaBin = Split-Path (Get-Command javac.exe -ErrorAction Stop).Source
$env:JAVA_HOME = Split-Path $javaBin
foreach ($required in @($androidJar, (Join-Path $toolsRoot 'aapt2.exe'), (Join-Path $toolsRoot 'd8.bat'), (Join-Path $toolsRoot 'zipalign.exe'), (Join-Path $toolsRoot 'apksigner.bat'))) {
  if (!(Test-Path -LiteralPath $required)) { throw "Missing Android build tool: $required" }
}
function Run-Checked([string]$program, [string[]]$arguments) {
  & $program @arguments
  if ($LASTEXITCODE -ne 0) { throw "Build step failed: $program" }
}
# New build directories avoid stale classes and never delete user data.
$buildRoot = Join-Path $projectRoot ('work\build-' + [guid]::NewGuid().ToString('N'))
$generated = Join-Path $buildRoot 'generated'
$classes = Join-Path $buildRoot 'classes'
$dex = Join-Path $buildRoot 'dex'
foreach ($directory in @($generated, $classes, $dex, (Split-Path $Destination))) {
  New-Item -ItemType Directory -Force -Path $directory | Out-Null
}
$resources = Join-Path $buildRoot 'resources.zip'
$unsigned = Join-Path $buildRoot 'unsigned.apk'
$aligned = Join-Path $buildRoot 'aligned.apk'
$manifestPath = Join-Path $buildRoot 'AndroidManifest.xml'
$manifestText = Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'app\src\main\AndroidManifest.xml')
# AGP uses namespace/applicationId; standalone AAPT2 requires a package in its input.
$manifestText.Replace('<manifest ', '<manifest package="ug.nyumba.mobile" ') | Set-Content -LiteralPath $manifestPath -Encoding utf8
Run-Checked (Join-Path $toolsRoot 'aapt2.exe') @('compile', '--dir', (Join-Path $projectRoot 'app\src\main\res'), '-o', $resources)
Run-Checked (Join-Path $toolsRoot 'aapt2.exe') @('link', '-o', $unsigned, '-I', $androidJar, '--manifest', $manifestPath, '--java', $generated, $resources)
$sources = @(Get-ChildItem -LiteralPath (Join-Path $projectRoot 'app\src\main\java') -Filter '*.java' -Recurse | ForEach-Object FullName)
$sources += @(Get-ChildItem -LiteralPath $generated -Filter '*.java' -Recurse | ForEach-Object FullName)
$bootClasspath = (Join-Path $toolsRoot 'core-lambda-stubs.jar') + [IO.Path]::PathSeparator + $androidJar
Run-Checked (Join-Path $javaBin 'javac.exe') (@('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', $bootClasspath, '-d', $classes) + $sources)
$classJar = Join-Path $buildRoot 'classes.jar'
Run-Checked (Join-Path $javaBin 'jar.exe') @('cf', $classJar, '-C', $classes, '.')
Run-Checked (Join-Path $toolsRoot 'd8.bat') @('--lib', $androidJar, '--min-api', '24', '--output', $dex, $classJar)
Run-Checked (Join-Path $javaBin 'jar.exe') @('uf', $unsigned, '-C', $dex, 'classes.dex')
Run-Checked (Join-Path $toolsRoot 'zipalign.exe') @('-f', '4', $unsigned, $aligned)
$signing = if($SigningDirectory){(Resolve-Path -LiteralPath $SigningDirectory).Path}else{Join-Path $projectRoot 'work\signing'}
New-Item -ItemType Directory -Force -Path $signing | Out-Null
$key = Join-Path $signing 'nyumba-release.p12'
$passwordFile = Join-Path $signing 'signing-password.txt'
if (!(Test-Path -LiteralPath $key)) {
  if (!$CreateSigningKey) { throw 'Restore the existing private signing files to android-app/work/signing. Use -CreateSigningKey only for a new installation identity; a new key cannot update an existing installed APK.' }
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  $passwordBytes = New-Object byte[] 32
  $random.GetBytes($passwordBytes)
  $random.Dispose()
  [Convert]::ToBase64String($passwordBytes) | Set-Content -LiteralPath $passwordFile -Encoding ascii
  $env:NYUMBA_ANDROID_SIGNING_PASSWORD = (Get-Content -Raw -LiteralPath $passwordFile).Trim()
  Run-Checked (Join-Path $javaBin 'keytool.exe') @('-genkeypair', '-storetype', 'PKCS12', '-keystore', $key, '-storepass:env', 'NYUMBA_ANDROID_SIGNING_PASSWORD', '-keypass:env', 'NYUMBA_ANDROID_SIGNING_PASSWORD', '-alias', 'nyumba', '-dname', 'CN=Nyumba,O=Nyumba,C=UG', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000')
}
$env:NYUMBA_ANDROID_SIGNING_PASSWORD = (Get-Content -Raw -LiteralPath $passwordFile).Trim()
try {
  Run-Checked (Join-Path $toolsRoot 'apksigner.bat') @('sign', '--ks', $key, '--ks-key-alias', 'nyumba', '--ks-pass', 'env:NYUMBA_ANDROID_SIGNING_PASSWORD', '--key-pass', 'env:NYUMBA_ANDROID_SIGNING_PASSWORD', '--out', $Destination, $aligned)
} finally { Remove-Item Env:NYUMBA_ANDROID_SIGNING_PASSWORD -ErrorAction SilentlyContinue }
Run-Checked (Join-Path $toolsRoot 'apksigner.bat') @('verify', '--verbose', $Destination)
Run-Checked (Join-Path $toolsRoot 'zipalign.exe') @('-c', '4', $Destination)
((Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash + "  " + (Split-Path $Destination -Leaf)) | Set-Content -LiteralPath ($Destination+".sha256.txt") -Encoding ascii
Write-Output "APK created: $Destination"
Get-FileHash -LiteralPath $Destination -Algorithm SHA256 | Select-Object Hash
