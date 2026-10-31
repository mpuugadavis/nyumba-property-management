param([string]$ApiUrl='', [string]$BuildRoot='D:\nyw', [switch]$TestBuild, [switch]$AllowUnconfigured)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
$sourceMobile=Join-Path $projectRoot 'mobile'
if(!$ApiUrl -and !$AllowUnconfigured){throw 'Provide the hosted HTTPS API URL, or explicitly use -AllowUnconfigured for a login-screen preview.'}
if($ApiUrl){$uri=[Uri]$ApiUrl;if(!$uri.IsAbsoluteUri -or $uri.UserInfo -or $uri.AbsolutePath -ne '/' -or $uri.Query -or $uri.Fragment -or ($uri.Scheme -ne 'https' -and !($TestBuild -and $uri.Scheme -eq 'http'))){throw 'Use a root HTTPS service address. HTTP requires an explicit test build.'}}
$buildPath=[IO.Path]::GetFullPath($BuildRoot).TrimEnd('\','/')
if($buildPath.Length -gt 32 -or $buildPath -eq [IO.Path]::GetPathRoot($buildPath).TrimEnd('\','/')){throw 'Choose a dedicated short build folder.'}
$marker=Join-Path $buildPath '.nyumba-native-build'
if((Test-Path -LiteralPath $buildPath) -and !(Test-Path -LiteralPath $marker)){throw 'Build folder is not marked as a Nyumba workspace.'}
New-Item -ItemType Directory -Force -Path $buildPath | Out-Null
Set-Content -LiteralPath $marker -Value 'Dedicated Nyumba React Native build workspace'
$previousDependencyHash=if(Test-Path -LiteralPath (Join-Path $buildPath 'package-lock.json')){(Get-FileHash -LiteralPath (Join-Path $buildPath 'package-lock.json') -Algorithm SHA256).Hash}else{''}
$previousMobileConfig=if(Test-Path -LiteralPath (Join-Path $buildPath 'app.json')){Get-Content -Raw -LiteralPath (Join-Path $buildPath 'app.json')}else{''}
Copy-Item -LiteralPath (Join-Path $sourceMobile 'package.json'),(Join-Path $sourceMobile 'package-lock.json') -Destination $buildPath -Force
foreach($file in @('App.tsx','index.ts','tsconfig.json','app.json','app.config.js')){Copy-Item -LiteralPath (Join-Path $sourceMobile $file) -Destination (Join-Path $buildPath $file) -Force}
foreach($folder in @('src','assets','certs')){& robocopy (Join-Path $sourceMobile $folder) (Join-Path $buildPath $folder) /E /XJ /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null;if($LASTEXITCODE -gt 7){throw "Could not prepare $folder"}}
if($previousDependencyHash -ne (Get-FileHash -LiteralPath (Join-Path $buildPath 'package-lock.json') -Algorithm SHA256).Hash -or !(Test-Path -LiteralPath (Join-Path $buildPath 'node_modules\expo\package.json')) -or !(Test-Path -LiteralPath (Join-Path $buildPath 'node_modules\expo-updates\package.json'))){Push-Location $buildPath;try{npm ci;if($LASTEXITCODE -ne 0){throw 'Native dependencies failed to install'}}finally{Pop-Location}}
$sdk=if($env:ANDROID_HOME){$env:ANDROID_HOME}elseif(Test-Path 'D:\WeweHostaAndroidTools\sdk'){'D:\WeweHostaAndroidTools\sdk'}else{'C:\Users\user\AppData\Local\Android\Sdk'}
$env:ANDROID_HOME=$sdk
$javaBin=Split-Path (Get-Command javac.exe).Source
$env:JAVA_HOME=Split-Path $javaBin
if(Test-Path 'D:\WeweHostaAndroidTools\gradle-cache'){$env:GRADLE_USER_HOME='D:\WeweHostaAndroidTools\gradle-cache'}
$env:CI='1'
$env:EXPO_PUBLIC_API_URL=$ApiUrl.TrimEnd('/')
$env:EXPO_PUBLIC_TEST_BUILD=if($TestBuild){'1'}else{'0'}
$env:NYUMBA_TEST_BUILD=$env:EXPO_PUBLIC_TEST_BUILD
$env:JAVA_TOOL_OPTIONS='-Djava.net.preferIPv4Stack=true'
Push-Location $buildPath
try{
 npm run typecheck;if($LASTEXITCODE -ne 0){throw 'Native type checking failed'}
 $android=Join-Path $buildPath 'android'
 $fingerprintFile=Join-Path $android '.nyumba-native-inputs.sha256'
 $nativeInputs=@('app.json','app.config.js','package.json','package-lock.json')
 $fingerprint=($nativeInputs | ForEach-Object {(Get-FileHash -LiteralPath (Join-Path $buildPath $_) -Algorithm SHA256).Hash}) -join ':'
 $oldFingerprint=if(Test-Path -LiteralPath $fingerprintFile){(Get-Content -Raw -LiteralPath $fingerprintFile).Trim()}else{''}
 $versionOnlyChange=$false
 $oldParts=$oldFingerprint.Split(':');$newParts=$fingerprint.Split(':')
 if($previousMobileConfig -and $oldParts.Length -eq 4 -and (($oldParts[1..3] -join ':') -eq ($newParts[1..3] -join ':'))){
  $priorConfig=$previousMobileConfig | ConvertFrom-Json
  $nextConfig=Get-Content -Raw app.json | ConvertFrom-Json
  $priorConfig.expo.version='';$nextConfig.expo.version=''
  $priorConfig.expo.android.versionCode=0;$nextConfig.expo.android.versionCode=0
  $versionOnlyChange=(($priorConfig | ConvertTo-Json -Depth 50 -Compress) -eq ($nextConfig | ConvertTo-Json -Depth 50 -Compress))
 }
 if(($fingerprint -ne $oldFingerprint -and !$versionOnlyChange) -or !(Test-Path -LiteralPath (Join-Path $android 'app\build.gradle'))){
  npx.cmd expo prebuild --platform android --no-install;if($LASTEXITCODE -ne 0){throw 'Native Android generation failed'}
  Set-Content -LiteralPath $fingerprintFile -Value $fingerprint
 }else{Write-Output 'Native configuration unchanged apart from release version; reusing its build cache.';Set-Content -LiteralPath $fingerprintFile -Value $fingerprint}
 Set-Content -LiteralPath (Join-Path $android 'local.properties') -Value ('sdk.dir='+$sdk.Replace('\','/'))
 $appGradle=Join-Path $android 'app\build.gradle'
 $releaseConfig=Get-Content -Raw app.json | ConvertFrom-Json
 $releaseVersion=[string]$releaseConfig.expo.version;$releaseCode=[int]$releaseConfig.expo.android.versionCode
 if($releaseVersion -notmatch '^\d+\.\d+\.\d+$' -or $releaseCode -lt 1){throw 'Invalid Android release version'}
 $gradleText=Get-Content -Raw -LiteralPath $appGradle
 $gradleText=$gradleText -replace 'versionCode\s+\d+',('versionCode '+$releaseCode)
 $gradleText=$gradleText -replace 'versionName\s+"[^"]+"',('versionName "'+$releaseVersion+'"')
 Set-Content -LiteralPath $appGradle -Value $gradleText
 # React Native Android resolves local font families from native assets/fonts.
 $fontAssets=Join-Path $android 'app\src\main\assets\fonts'
 New-Item -ItemType Directory -Force -Path $fontAssets | Out-Null
 Get-ChildItem -LiteralPath (Join-Path $sourceMobile 'assets\fonts') -File | Copy-Item -Destination $fontAssets -Force
 $pathSetting='android { defaultConfig { externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=240" } } } }'
 if(!(Select-String -LiteralPath $appGradle -SimpleMatch 'CMAKE_OBJECT_PATH_MAX' -Quiet)){Add-Content -LiteralPath $appGradle -Value $pathSetting}
 Push-Location $android
 try{
  $gradle=if(Test-Path 'D:\WeweHostaAndroidTools\gradle\gradle-9.4.1\bin\gradle.bat'){'D:\WeweHostaAndroidTools\gradle\gradle-9.4.1\bin\gradle.bat'}else{Join-Path $android 'gradlew.bat'}
  & $gradle :app:assembleRelease --no-daemon --max-workers=2 --console=plain '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a'
  if($LASTEXITCODE -ne 0){throw 'Standalone Android build failed'}
 }finally{Pop-Location}
 $unsigned=Join-Path $android 'app\build\outputs\apk\release\app-release.apk'
 $signing=Join-Path $projectRoot 'android-app\work\signing'
 $key=Join-Path $signing 'nyumba-release.p12'
 $password=Join-Path $signing 'signing-password.txt'
 if(!(Test-Path -LiteralPath $key) -or !(Test-Path -LiteralPath $password)){throw 'Restore the private Nyumba signing identity before creating an update APK.'}
 $env:NYUMBA_ANDROID_SIGNING_PASSWORD=(Get-Content -Raw -LiteralPath $password).Trim()
 $tools=Join-Path $sdk 'build-tools\36.0.0'
 $out=Join-Path $sourceMobile 'builds';New-Item -ItemType Directory -Force -Path $out | Out-Null
 $target=Join-Path $out ('Nyumba-Android-standalone-v'+$releaseVersion+'.apk')
 & (Join-Path $tools 'apksigner.bat') sign --ks $key --ks-key-alias nyumba --ks-pass env:NYUMBA_ANDROID_SIGNING_PASSWORD --key-pass env:NYUMBA_ANDROID_SIGNING_PASSWORD --out $target $unsigned
 if($LASTEXITCODE -ne 0){throw 'APK signing failed'}
 & (Join-Path $tools 'apksigner.bat') verify --verbose $target;if($LASTEXITCODE -ne 0){throw 'APK signature verification failed'}
 & (Join-Path $tools 'aapt.exe') dump badging $target | Select-Object -First 9
 $bundle=& (Join-Path $javaBin 'jar.exe') tf $target
 if(!($bundle -contains 'assets/index.android.bundle')){throw 'APK is missing its embedded application bundle'}
 if(!($bundle -contains 'lib/arm64-v8a/libreactnative.so')){throw 'APK is missing ARM64 React Native runtime'}
 $hash=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
 ($hash+'  '+(Split-Path $target -Leaf)) | Set-Content -LiteralPath ($target+'.sha256.txt') -Encoding ascii
 Write-Output "Standalone APK with embedded screens: $target"
 Write-Output ('Hosted API configured: '+[bool]$ApiUrl)
}finally{Remove-Item Env:NYUMBA_ANDROID_SIGNING_PASSWORD -ErrorAction SilentlyContinue;Pop-Location}
