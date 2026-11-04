# Website and workspace refresh — 4 November 2026

Published source commit `587086c` on the existing GitHub main branch and Cloudflare Worker version `474dd176-23b1-4a75-a1d0-cda8f3bd25f7`. All 11 hosted checks passed. The live interface hash matches the production build; corrected offline labels, shared pricing, fonts, offline worker and Android 0.8 download were verified. A live browser review confirmed that Internet required is absent and the offline guide and plan cards render correctly.

Restructured the public page around the Ugandan community image, cash-recording capabilities, a dedicated offline guide, shared monthly/annual plan comparison and a distinct Lifetime offer, followed by app installation and common questions. Removed the blanket Internet required labels: Plus/Pro/Lifetime support prepared offline entry; sign-in, initial setup and syncing need a connection, and official receipts follow sync. Plan cards are shared with the authenticated billing interface. Plans & Billing now uses separate Current plan, Explore plans, SMS credits and Billing history views; the landlord dashboard has a branded welcome panel and a direct current-plan shortcut. Colors/fonts, account controls, pricing and financial rules are preserved.

Validation used synthetic landlord records: desktop review, 390 px public/workspace overflow checks, mobile menu, billing section switching and annual-price switching. Website/APK routing and billing regression checks: 13 passed. No new dependencies, live payment actions or customer-record changes were introduced. The existing Android 0.8 loads the shared interface online.

# Current app download — 4 November 2026

The landing page now serves the verified Android 0.8.0 APK (code 9), adding encrypted offline-backup saving and JSON/CSV document picking with the same signing certificate and package. The 0.7 URLs remain available. The current version is still the shared website interface and opens directly to the app. Earlier design/release notes below describe the initial landing release.

# Website landing page — 2 November 2026

The public root opens a branded landing page in website browsers. The signed Android 0.7 APK identifies its WebView with `NyumbaAndroid/1 SharedWebsite/0.7`; that marker bypasses the landing page and opens the existing sign-in/account interface. This choice affects presentation only, never account authorization.

Website entry links use `/?view=login`, `/?view=register` and `/?view=login&role=tenant`. Existing verification and reset-token links bypass the landing page too. Completing password recovery still returns to sign-in. The website landing page does not wait for an account API request before rendering. A signed-in website visitor can choose “Use Nyumba online” to reopen their existing session.

## Design

Created and rendered with the MagicPath design plugin, project `468104048449556480`, component `468104051968577536`, revision `468104051968577537`. The implementation uses Nyumba's DM Sans/Manrope typography, navy/teal colours, off-white surfaces and restrained sage sections. Copy covers the existing manual-rent workflow, properties/units, tenant access, receipts, imports and deposits, with a concise installation FAQ. There are no invented customer totals, reviews or testimonials.

The phone graphic is an illustrative feature overview, not a physical-device screenshot. No real customer information is used in the page.

## Public app download

The download is the existing signed `ug.nyumba.mobile` 0.7.0 APK (version code 8), supporting Android 7+. Its signature, package, minimum SDK and compiled native-agent marker were verified before publication. It is served at `/downloads/nyumba-android-v0.7.0.apk` with the Android package MIME type and attachment disposition. Release size, SHA-256 and public signing-certificate fingerprint are available at `/downloads/nyumba-android-v0.7.0.json`. Only these two public download paths were added; signing keys, generated work folders and private data remain inaccessible.

This intentionally publishes a verified binary as a public website artifact. It does not publish signing material or require Play Store registration, a new hosting account or a paid plan.

## Image provenance

Tool: built-in `image_gen` (not the API/CLI fallback). Production asset: `public/assets/nyumba-community.webp`, 1536 × 1024, approximately 301 KB. Original generated PNG is preserved under the Codex generated-images directory. The web asset is an encoded copy for efficient delivery, with no visual alterations.

Workspace asset: `C:\Users\user\Documents\ChatGPT\Nyumba\public\assets\nyumba-community.webp`.

Generation prompt:

> Create a professional editorial website photograph, landscape 3:2 composition, for Nyumba, a rent record keeping tool for Ugandan landlords. Photorealistic-natural. A welcoming, tidy, modest residential rental courtyard in central Uganda near Kampala/Wakiso: a row of well-maintained single-storey cream plaster homes with deep terracotta red corrugated roofs, shaded verandas, simple muted teal doors, small garden with banana plants and tropical greenery, warm reddish earth path and light paving, soft late-afternoon light. Three Black Ugandan adults in tasteful everyday contemporary clothing naturally chatting near the veranda, comfortably living in their community, small within the architecture and not posing toward camera. Dignified, authentic, prosperous through care rather than luxury; realistic Ugandan residential architecture, no stereotypical safari imagery. Architectural editorial composition, rich natural tactile materials, subtle warm color grading, restrained greens, beautiful shadows, realistic skin and anatomy. Frame buildings and courtyard clearly, have a quiet upper-right area for layout crop. No words, text, logo, signage, watermark, screen, border or graphics. This is an illustrative brand image, not a photograph of actual clients.

## Checks

The production build and all 98 tests pass. New checks verify website/native routing, token-link bypasses, APK attachment headers, release hash and denial of unknown/private file paths. Browser review covers desktop and 390 px layouts, loaded imagery, mobile navigation, the download section and tenant sign-in. The public image is served from the same origin under the existing content-security policy. No customer records or account credentials were uploaded to the design plugin.

Published 2 November 2026 from source `03d8919`, Worker `55de22d6-e3fa-4bac-9b52-25d315531795`. All 11 hosted checks passed, and independent fetches confirmed the deployed JavaScript matches the build and both public binary/image hashes match their local originals. Hosting remains on the existing free plan.
