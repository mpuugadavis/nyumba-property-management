> Legacy React Native client (0.6). The current Android 0.7 release renders the exact website interface; see [android-app/README.md](../android-app/README.md). Keep this source and runtime for existing 0.6 installations.

# Nyumba standalone Android

React Native / Expo release app, package ug.nyumba.mobile, version 0.6.0 (code 7), Android 7+. Login and application screens are bundled in the APK. No website-address setup or Expo Go is required. The compiled production address is https://nyumba-rent.mpuugadavis67.workers.dev.

Uses existing landlord accounts and the shared hosted records. Login sessions are stored using SecureStore. Includes properties/units, tenants, rent recording, immutable receipts and audited corrections, reports, private documents, profile and appearance/language settings. Receipts remain English. Share the actual PDF using the phone share sheet; the landlord selects the tenant and presses Send in WhatsApp.

## Build

From the repository run PowerShell: scripts/build-native-android.ps1 -ApiUrl https://nyumba-rent.mpuugadavis67.workers.dev

Requires Node 24, Java 21, Android SDK and the private Nyumba release signing material under android-app/work/signing. The script stages generated native files in a dedicated short build directory and verifies the signed APK. Never commit signing files, passwords, tokens, APKs or generated native directories. Output: mobile/builds/Nyumba-Android-standalone-v0.6.0.apk.

## Verification and limits

TypeScript check, Metro bundle, Android release compilation and APK signatures passed. Backend suite: 56 passing tests. Local Cloudflare integration exercises rent rounding, idempotency, PDFs, private documents and authentication. Physical-device install, printing and WhatsApp acceptance still need checking. Records require internet; no offline financial writes. Some longer Luganda prose remains English. Expo build tooling reports eight transitive advisories (five low, three high); these require a compatible upstream upgrade and are not resolved by forcing an SDK downgrade.

## Version 0.3.1

Website-matched navy/teal palette, bundled outline icons, fixed bottom navigation with More menu, compact dashboard and revised shared forms/cards. Recovery opens code entry after requesting an email, confirms the new password, and returns to login after saving. Eight-digit email-bound codes expire after 30 minutes; resend invalidates the previous code; attempts are rate-limited. Existing reset links remain supported. MagicPath design project: 467179356159098880. Phone-size previews exercise the same shared UI through React Native Web with synthetic fixtures; these are not physical-device screenshots.

## Exact website styling in 0.3.1

Source of truth: src/style.css, including its 720px mobile rules. mobile/src/website-tokens.json records the colours, text styles, card geometry and mobile spacing. DM Sans is used for body text and controls; Manrope for headings and metric figures. Nine static TrueType faces are embedded in Android assets/fonts by the release script. Explicit per-weight families avoid synthetic weight selection and work from Android 7 onward. No font request is needed at app startup. Font source URLs and both OFL licenses are included under assets/fonts. Font embedding follows https://docs.expo.dev/develop/user-interface/fonts/#using-this-method-in-an-existing-react.

Metric cards use the website white surface, 9px corners, 1px border, 14px/12px mobile padding, 10px grid gap and 21px Manrope values. Primary/secondary buttons, input colours, body/heading colours and dark-mode surfaces follow the website. The app retains native bottom navigation and system text scaling. Browser previews verify the same shared components; physical-device acceptance remains pending.


## Version 0.5.0

Estate receipt headers, family houses, early move-out, cash-first tenant registration, outstanding-tenant filters and printer settings. See docs/RELEASE-STATUS.md and docs/HARDWARE.md. Existing receipt snapshots remain unchanged.

## Version 0.6.0 — online updates

Install this APK once to enable signed updates from the existing free Cloudflare host. Compatible code changes download at launch and apply on the next full launch; Settings also provides a manual check. Android libraries, permissions, native fonts, runtime or signing changes require a new APK. Native compatibility is fenced by runtime plus the publisher fingerprint. Private update keys stay under ignored android-app/work/update-signing; only the public certificate ships. See docs/ANDROID-UPDATES.md for publication and rollback. Device acceptance of a downloaded update remains pending.

## Property controls online update

Property deletion now requires the landlord password, hides the property from current lists and occupancy, and retains cash records and immutable receipts. Active or future assignments block deletion. Unit counts and explicit ranges (S001 to S010) are available at property creation and on existing property cards. Duplicate and mismatched ranges are rejected. This is a compatible signed update for the existing 0.6.0 APK, with no new native runtime.
