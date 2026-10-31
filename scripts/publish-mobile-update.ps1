param([switch]$Deploy)
$ErrorActionPreference='Stop'
$releaseRoot=Split-Path -Parent $PSScriptRoot
$releaseConfig=Get-Content -Raw -LiteralPath (Join-Path $releaseRoot 'mobile/app.json') | ConvertFrom-Json
$releaseOrigin=([Uri]$releaseConfig.expo.updates.url).GetLeftPart([UriPartial]::Authority)
if(!$releaseOrigin.StartsWith('https://')){throw 'Online releases require HTTPS'}
$env:EXPO_PUBLIC_API_URL=$releaseOrigin
$env:EXPO_PUBLIC_TEST_BUILD='0'
$env:NYUMBA_TEST_BUILD='0'
$env:CI='1'
Push-Location (Join-Path $releaseRoot 'mobile')
try {
  npm run typecheck
  if($LASTEXITCODE -ne 0){throw 'App type checking failed'}
  npx.cmd expo export --platform android --output-dir work/ota-export
  if($LASTEXITCODE -ne 0){throw 'Online bundle export failed'}
} finally { Pop-Location }
Push-Location $releaseRoot
try {
  node scripts/package-mobile-update.mjs
  if($LASTEXITCODE -ne 0){throw 'Signing or native compatibility check failed'}
  npm test
  if($LASTEXITCODE -ne 0){throw 'Release tests failed'}
  npm run build
  if($LASTEXITCODE -ne 0){throw 'Hosted assets build failed'}
  if($Deploy){
    npx.cmd wrangler deploy
    if($LASTEXITCODE -ne 0){throw 'Online release deployment failed'}
  } else { Write-Output 'Signed update prepared and checked. Review before deploying with npx wrangler deploy.' }
} finally { Pop-Location }
