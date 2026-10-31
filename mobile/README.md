# Nyumba standalone Android

React Native / Expo release app, package ug.nyumba.mobile, version 0.2.0 (code 2), Android 7+. Login and application screens are bundled in the APK. No website-address setup or Expo Go is required. The compiled production address is https://nyumba-rent.mpuugadavis67.workers.dev.

Uses existing landlord accounts and the shared hosted records. Login sessions are stored using SecureStore. Includes properties/units, tenants, rent recording, immutable receipts and audited corrections, reports, private documents, profile and appearance/language settings. Receipts remain English. Share the actual PDF using the phone share sheet; the landlord selects the tenant and presses Send in WhatsApp.

## Build

From the repository run PowerShell: scripts/build-native-android.ps1 -ApiUrl https://nyumba-rent.mpuugadavis67.workers.dev

Requires Node 24, Java 21, Android SDK and the private Nyumba release signing material under android-app/work/signing. The script stages generated native files in a dedicated short build directory and verifies the signed APK. Never commit signing files, passwords, tokens, APKs or generated native directories. Output: mobile/builds/Nyumba-Android-standalone-v0.2.0.apk.

## Verification and limits

TypeScript check, Metro bundle, Android release compilation and APK signatures passed. Backend suite: 40 passing tests. Local Cloudflare integration exercises rent rounding, idempotency, PDFs, private documents and authentication. Physical-device install, printing and WhatsApp acceptance still need checking. Records require internet; no offline financial writes. Some longer Luganda prose remains English. Expo build tooling reports eight transitive advisories (five low, three high); these require a compatible upstream upgrade and are not resolved by forcing an SDK downgrade.
