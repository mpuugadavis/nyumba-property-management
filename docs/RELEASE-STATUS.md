# Release 0.6.0 — online updates

Android version 0.6.0 (code 7) adds a signed self-hosted Expo Updates client, exact native-runtime matching, background checks, next-launch application, embedded fallback and Settings checks. The public update manifest and immutable hashed assets are served by the existing free Cloudflare Worker. No paid EAS subscription is used. All 51 automated tests pass; physical-phone update acceptance remains pending. See ANDROID-UPDATES.md.

# Release 0.5.0 — 31 October 2026

Android version 0.5.0 (code 6) uses the hosted Nyumba service and opens directly to login. The website and app use the website colour tokens and bundled DM Sans / Manrope fonts.

Cash recording calculates coverage from the monthly rental rate, continuing a returning tenant's previous end date. Registration with a room opens cash recording immediately. Outstanding rent is shown as a tenant count with separate filters and sorting. Properties include full family houses. Early move-out frees a unit while preserving cash records and original receipts.

Estate names are captured at signup and editable in profile. New receipt snapshots use the estate header; historical receipts retain their original details. Receipts have professional English wording, amount in words, coverage dates, balance/Nil and signature space.

Printer setup supports A4, 58 mm and 80 mm through standard print services and PDF sharing to compatible printer apps. Brand-specific drivers are supplied by the printer manufacturer. No physical printer was connected for acceptance testing.

Validation: 47 automated tests passed, web production build passed, Android release build and APK signatures verified. Synthetic browser checks covered registration, cash calculations, house vacancy, receipt layout and balance filters. Physical Android installation, printer output and WhatsApp sending remain device acceptance checks. No real tenant financial records were changed during testing.

Hosting stays on the existing free Cloudflare service. No paid messaging API is used. Internet access is required for shared records.
