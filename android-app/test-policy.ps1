$ErrorActionPreference = 'Stop'
$testBuild = Join-Path $PSScriptRoot ('work\policy-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $testBuild | Out-Null
& javac.exe -encoding UTF-8 -d $testBuild (Join-Path $PSScriptRoot 'app\src\main\java\ug\nyumba\mobile\SitePolicy.java') (Join-Path $PSScriptRoot 'tests\SitePolicyTest.java')
if ($LASTEXITCODE -ne 0) { throw 'Android policy test compilation failed' }
& java.exe -cp $testBuild SitePolicyTest
if ($LASTEXITCODE -ne 0) { throw 'Android policy checks failed' }
