> Current Android 0.7 uses the actual website interface. Website updates appear on a fresh app launch, with no separate screen export or Check for updates button. The instructions below apply only to the legacy 0.6 React Native client. Native wrapper/hardware changes still require a signed APK.

# Nyumba Android online updates

Install Nyumba Android 0.6.0 once over the existing app. It keeps the same application identity and connects to the same hosted records. Keep the old app installed while installing this upgrade.

Small compatible updates download when Nyumba opens online and apply on the next full launch. The app does not restart an open rent form. You can also open More → Settings → App updates → Check for updates. Close and reopen the app after the download message. Without connectivity, the installed or previously downloaded screens still open; access to shared tenant records requires internet.

A new APK is still needed for native Android libraries, permissions, bundled native fonts, runtime upgrades or signing-certificate changes. App screen changes must be exported and published through the update workflow; editing website code alone does not update native app screens. Server and receipt PDF changes are available immediately through the hosted service.

Updates are signed with Nyumba's private update key. The app checks the signature and asset hashes and accepts only its matching native runtime. Expo's normal recovery protections and embedded startup bundle remain enabled. No forced mid-session restart is used.

Hosting uses the existing Cloudflare free service and its quotas. No paid EAS Update subscription was enabled. Normal phone data costs apply.

Release validation covers signatures, asset integrity, runtime selection, Android release compilation and APK signing. Actual update download/application on a physical phone remains an acceptance check.

## Publishing a small Android update

1. Keep the native runtime unchanged. Edit native app TypeScript screens and compatible assets.
2. In `mobile`, run `npm run typecheck` and set `EXPO_PUBLIC_API_URL` to the production HTTPS origin; set `EXPO_PUBLIC_TEST_BUILD=0`.
3. Run `npx expo export --platform android --output-dir work/ota-export`.
4. From the repository root, run `node scripts/package-mobile-update.mjs`. It refuses a changed native fingerprint and signs the exact manifest with the private local key under `android-app/work/update-signing`. Never commit that private key.
5. Run `npm test` and `npm run build`. Review the generated release. Commit the public immutable assets, signed manifest, and history; keep every previously published asset available.
6. Deploy with `npx wrangler deploy`. Test download and next-launch application on the supported phone before announcing success.

The timestamp must be later than the embedded APK bundle or the installed update. To roll back, export the known-good TypeScript revision with the same native configuration and sign it as a NEW update with a later timestamp. Do not just point at an older manifest; clients prefer newer timestamps. Runtime lines are retained separately in `cloud/mobile-releases.json`.

For native changes, assign a new `runtimeVersion`, seal its baseline using `node scripts/package-mobile-update.mjs --seal-runtime`, build and verify the corresponding new APK, then export/package/deploy its first update. Sealing is for APK releases, not a way to bypass compatibility checks for small updates. Back up the APK signing identity and update-signing key privately; certificate validity is ten years from creation.

The release helper scripts/publish-mobile-update.ps1 sets the correct production environment, exports, signs and checks the update. It prepares only by default. Pass -Deploy to also publish after the checks. Preserve the public assets and release history in source control.
