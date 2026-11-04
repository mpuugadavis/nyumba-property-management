# Android 0.8.0 — offline backup integration

The website remains the sole interface renderer. Version code 9 uses the existing package and signing identity, supports the same Android 7+ baseline and adds encrypted JSON backup saving through Android's document-save dialog plus JSON/CSV file picking. The bridge accepts only a bounded Nyumba encrypted envelope, no file paths, arbitrary URLs or account credentials. Install over 0.7 to retain private app storage. Offline preparation and passphrase setup are described in ../docs/OFFLINE.md. The latest verified public APK is public/downloads/nyumba-android-v0.8.0.apk; the 0.7 download remains available for compatibility.

The build script accepts -SigningDirectory to reference the existing private signing identity without copying it into source. Never publish that directory.

# Nyumba Android — shared website interface

Current release: **0.7.0 (code 8)**, package **ug.nyumba.mobile**, Android 7+ with Android System WebView.

This release renders the actual production website at https://nyumba-rent.mpuugadavis67.workers.dev. The web React/TypeScript frontend and its CSS are the single source for every screen. There is no separate app header, bottom navigation, dashboard, card design, font mapping or website-address setup. The site keeps its normal responsive mobile layout. No website source or design was changed for this release.

Install over the existing Nyumba app, without uninstalling. Finish any open rent entry before updating, then sign in with the same landlord credentials. The previous React Native sign-in token is not imported into the WebView cookie store; all saved property and financial records remain on the same server. Internet is required to load the interface and records.

Website changes appear on the next fresh app launch through HTTPS. No separate native screen export or Expo update is needed for 0.7. Native Android/hardware changes still need a newly signed APK. The 0.6 React Native client and signed update channel remain in the repository for existing installations; they are not the current app renderer.

## Device integration

- Receipt PDF sharing opens Android's share sheet. Select WhatsApp, choose the tenant and press Send. No messaging API is used.
- The website's Print / Save PDF button sends its selected server PDF to Android PrintManager. A4, 58 mm and 80 mm sizes come from the PDF's actual dimensions. Compatible printer services or PDF printer apps are still required. No direct proprietary Bluetooth/USB driver is claimed.
- Private uploads use the system document picker. Report/document downloads and exports use Android's Save dialog. No broad storage, camera or microphone permission is requested.
- Downloads forward session cookies only to the fixed HTTPS Nyumba origin and only for allowed file endpoints. Redirects are not followed. TLS failures are cancelled. The small JavaScript bridge exposes only receipt printing and system-bar theme colour, not credentials, general file access or arbitrary navigation.
- Android Back closes the website's open dialog/menu before leaving. Private WebView storage keeps the website's rent request identity across process restarts.

## Build

Run: powershell -ExecutionPolicy Bypass -File android-app/build-apk.ps1 -SdkRoot D:/WeweHostaAndroidTools/sdk -Destination android-app/artifacts/Nyumba-Android-website-matched-v0.8.0.apk

Requires Java, Android SDK/build-tools 36.0.0 and a complete installed SDK platform. The script selects an installed platform containing android.jar, compiles Java/D8, aligns the APK and signs it with the existing private identity under android-app/work/signing. Never commit signing files, generated build directories or unverified APKs. The approved public website download is `public/downloads/nyumba-android-v0.7.0.apk`, with its verified hash and public certificate fingerprint in the adjacent JSON release record. Do not create a replacement key for an app upgrade.

## Verification

56 backend/regression tests and 46 Android origin/download-policy checks passed. Java/AAPT2/D8 compilation, APK alignment, signatures, application ID/version/minimum SDK and signing-certificate continuity with 0.6 were checked. The website was reviewed at phone width with synthetic records; its body and headings resolve to DM Sans and Manrope. The receipt print link was checked against the native selector. No Android phone/emulator was connected: on-device installation/rendering, file-picker, PDF sharing and physical printing remain acceptance checks. Browser previews are not physical-device screenshots.

References: [Android WebView](https://developer.android.com/develop/ui/views/layout/webapps/webview), [custom PDF printing](https://developer.android.com/training/printing/custom-docs), [secure file sharing](https://developer.android.com/training/secure-file-sharing/share-file).
