$ErrorActionPreference = "Stop"

$root    = (Get-Location).Path
$android = Join-Path $root "android"
$app     = Join-Path $android "app"
$gradle  = Join-Path $app "build.gradle"
$jks     = Join-Path $app "cminvoice-release.jks"
$props   = Join-Path $android "keystore.properties"
$alias   = "cminvoice"

if (-not (Test-Path $gradle)) { throw "Run this from the project root (android\app\build.gradle not found)." }

function ConvertFrom-SecureStringPlain([SecureString]$ss) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ss)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# --- 1. Find keytool ---
$keytool = $null
foreach ($c in @("$env:JAVA_HOME\bin\keytool.exe", "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe")) {
    if ($c -and (Test-Path $c)) { $keytool = $c; break }
}
if (-not $keytool) {
    $cmd = Get-Command keytool -ErrorAction SilentlyContinue
    if ($cmd) { $keytool = $cmd.Source }
}
if (-not $keytool) { throw "keytool not found. Install Android Studio or set JAVA_HOME." }

# --- 2. Create or reuse keystore ---
$pwd = $null
if (Test-Path $jks) {
    Write-Host "Keystore already exists, reusing it: $jks" -ForegroundColor Yellow
    $sec = Read-Host "Enter the existing keystore password" -AsSecureString
    $pwd = ConvertFrom-SecureStringPlain $sec
} else {
    $sec  = Read-Host "Choose a keystore password (min 6 chars)" -AsSecureString
    $sec2 = Read-Host "Repeat the password" -AsSecureString
    $p1 = ConvertFrom-SecureStringPlain $sec
    $p2 = ConvertFrom-SecureStringPlain $sec2
    if ($p1 -ne $p2) { throw "Passwords do not match." }
    $env:CM_KS_PASS = $p1
    try {
        & $keytool -genkeypair -storetype PKCS12 -keystore $jks -alias $alias `
            -keyalg RSA -keysize 2048 -validity 10000 `
            -storepass:env CM_KS_PASS -keypass:env CM_KS_PASS -dname "CN=CM Invoice, C=IN"
        if ($LASTEXITCODE -ne 0) { throw "keytool failed." }
    } finally {
        Remove-Item Env:\CM_KS_PASS -ErrorAction SilentlyContinue
    }
    $pwd = $p1
}

# --- 3. Write keystore.properties (ASCII, PKCS12 uses one password) ---
$esc = $pwd.Replace("\", "\\")
@(
    "storeFile=cminvoice-release.jks",
    "storePassword=$esc",
    "keyAlias=$alias",
    "keyPassword=$esc"
) | Set-Content -Path $props -Encoding ascii
Write-Host "Wrote $props"

# --- 4. Ensure .gitignore ignores secrets (anchored, skips commented lines) ---
$gi = Join-Path $android ".gitignore"
if (-not (Test-Path $gi)) { New-Item -ItemType File -Path $gi | Out-Null }
$giText = (Get-Content $gi -Raw)
if ($null -eq $giText) { $giText = "" }
foreach ($line in @("keystore.properties", "*.jks", "*.keystore", "*.bak")) {
    $pattern = "(?m)^\s*" + [regex]::Escape($line) + "\s*$"
    if ($giText -notmatch $pattern) { Add-Content -Path $gi -Value $line }
}

# --- 5. Build web assets + Capacitor sync ---
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "cap sync failed." }

# --- 6. Build APK + AAB safely ---
Push-Location $android
try {
    .\gradlew --stop
    .\gradlew assembleRelease
    if ($LASTEXITCODE -ne 0) { throw "assembleRelease failed." }
    .\gradlew bundleRelease
    if ($LASTEXITCODE -ne 0) { throw "bundleRelease failed." }
} finally {
    Pop-Location
}

# --- 7. Show release SHA-1 / SHA-256 without exposing password in CLI ---
Write-Host "`n=== Release SHA-1 (add to Android OAuth client) ===" -ForegroundColor Cyan
$env:CM_KS_PASS = $pwd
try {
    & $keytool -list -v -keystore $jks -alias $alias -storepass:env CM_KS_PASS | Select-String "SHA1|SHA-256"
} finally {
    Remove-Item Env:\CM_KS_PASS -ErrorAction SilentlyContinue
}

Write-Host "`nAPK: $app\build\outputs\apk\release\app-release.apk" -ForegroundColor Green
Write-Host "AAB: $app\build\outputs\bundle\release\app-release.aab" -ForegroundColor Green
Write-Host "BACK UP cminvoice-release.jks and your password somewhere safe." -ForegroundColor Yellow
