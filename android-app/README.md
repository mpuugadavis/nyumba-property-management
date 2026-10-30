# Nyumba Android application

An installable Java Android client for the existing Nyumba backend, using Android WebView for the shared React interface. It is an APK, not a browser shortcut. The small APK loads the screens from your server rather than bundling a duplicate database or frontend. It works on Android 8.0 (API 26) or newer with an up-to-date Android System WebView.

## Connect after hosting

1. Install the signed APK on your phone and open **Nyumba**.
2. Enter the root HTTPS address of the deployed Nyumba service, without a path, such as `https://your-nyumba-domain.com`.
3. The app checks `/api/health` identifies the service as Nyumba, then opens the sign-in screen.
4. Sign in with an account in the hosted database. Desktop records must be migrated into that hosted database separately; they are not embedded in the APK.

Before hosting exists the setup screen works, but live accounts and records cannot be loaded. The computer-only `127.0.0.1:4173` address is deliberately rejected. An Android phone's localhost refers to the phone itself. Configure **PUBLIC_ORIGIN** on the backend to the hosted HTTPS address so password-reset emails use a working public link.

The same Node backend, session cookies, tenant isolation, calculations and English PDF generation are used by the website and Android app. Host the full backend on durable storage; a static-only frontend cannot serve the app. Brevo/R2 credentials remain exclusively on the backend. No credentials, database, ID photos, signing key or `.env` file are in the APK.

## Phone features

- Hosted sign-in, properties, tenants, manually recorded rent and receipts through the existing interface.
- **Share PDF on WhatsApp** opens Android's native PDF share chooser when the hosted server includes this update. Choose WhatsApp, select the tenant and tap Send. **Download PDF** on a receipt also opens that chooser.
- Private document uploads use Android's document picker for JPG, PNG and PDF; existing backend consent, size and owner checks still apply. Downloads of identity documents, reports and exports use Android's save-file picker.
- **More → Print this page** opens Android printing. The receipt's existing print stylesheet is used. Actual printer compatibility is not verified.
- Android Back dismisses Nyumba dialogs/menus, goes back within the site or leaves the app.
- **More → Change website** changes the server address. Connecting to a different server clears the previous cookies and WebView storage.
- Website language/dark preferences remain available. Rent request identities persist in the app's private WebView storage across app restarts so a pending request can be looked up before retrying. This is draft recovery, not offline financial synchronisation.

The app requires internet for live data. It never processes payments or automatically sends WhatsApp messages. No delivery is claimed when a share chooser closes.

## Security boundaries

Only HTTPS server origins are accepted; certificate errors are cancelled and cleartext/mixed content is blocked. There is no JavaScript-to-native bridge. Authenticated native downloads cannot redirect or forward cookies to another origin, are bounded to 20 MB, and receipts must start with a PDF signature. Other sites open only after a user prompt. No contacts, SMS, phone, location, camera or broad storage permission is requested; only Internet permission appears in the APK.

Receipt sharing uses a private read-only content provider and temporary per-file read grants. It can serve only randomly named receipt PDFs from the receipt cache. Files older than 24 hours are cleaned when the workspace next opens; Android may clear the cache sooner. App backup is disabled in the manifest. These are implementation controls, not a claim of an independent security certification.

## Build and signing

The checked build route uses the official Android SDK CLI tools directly, without additional runtime libraries:

```powershell
.\android-app\test-policy.ps1
.\android-app\build-apk.ps1 -SdkRoot "$env:LOCALAPPDATA\Android\Sdk"
```

Requires Java (tested with JDK 21), SDK platform `android-36` and Build Tools `36.0.0`. `build-apk.ps1` compiles resources with AAPT2, Java classes with javac, DEX with D8, then aligns/signs/verifies the APK. Standard Android Studio/Gradle project files are also provided; the manual SDK build is the route verified in this workspace. No Gradle wrapper is bundled.

The app is signed with a private RSA key in `android-app/work/signing/nyumba-release.p12`; its password is kept separately in `signing-password.txt` in that ignored directory. Back up both privately and restrict access. Neither is published to GitHub or distributed with the APK. **Future updates must use this same key**. Restoring these two files into the same private directory on another build machine preserves update identity. The build refuses to silently generate a replacement key. `-CreateSigningKey` is only for a deliberate new installation identity, not routine updates.

The APK is a signed preview for direct installation. Play Store submission would additionally need an app bundle/release pipeline, store listing, privacy/data-safety declarations and phone acceptance. No store listing or publication has been made.

## Verification record

- APK compiled, aligned and passed APK signature verification (v2/v3).
- Compiled manifest inspected: package `ug.nyumba.mobile`, min API 26, target API 36, launcher activity and Internet-only permission.
- 26 pure Java checks cover HTTPS origin validation and rejection of cross-origin authenticated download destinations.
- Existing web/backend tests and frontend production build remain part of acceptance.
- No Android device/emulator installation, live hosted sign-in, real WhatsApp PDF attachment, identity upload or physical printing was verified in this environment. These remain mandatory phone acceptance checks before a production rollout; compilation alone does not prove them.

After hosting, test on a phone: connect; sign in; check owner isolation; register a synthetic tenant/room; preview/save rent once; reopen the same receipt; share PDF manually; test consented synthetic document upload/download/delete; request/reset a password; close/reopen the app with a pending draft; test network loss and recovery. Avoid using real financial entries as test fixtures.

Official implementation references: [Android WebView](https://developer.android.com/develop/ui/views/layout/webapps/webview), [AAPT2](https://developer.android.com/tools/aapt2), [D8](https://developer.android.com/tools/d8), [secure file sharing](https://developer.android.com/training/secure-file-sharing/share-file), [APK signing](https://developer.android.com/tools/apksigner).
