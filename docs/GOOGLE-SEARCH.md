# Google Search setup

Verified 10 November 2026 in the existing Search Console domain property `sc-domain:nyumba.dev`, owned by the existing Google account. No additional account, DNS ownership grant or paid SEO service was created.

## Confirmed Google state

- URL Inspection for `https://nyumba.dev/` reports **URL is on Google** and **Page is indexed**.
- Sitemap `https://nyumba.dev/sitemap.xml` was submitted successfully. Google reports **Success** and **2 discovered pages**.
- After publishing the changes, Request indexing completed successfully and Google confirmed that the homepage was added to its priority crawl queue. Do not repeatedly submit the same page: Google says this does not improve queue position.
- Indexing does not guarantee ranking for the generic word Nyumba, a particular position, or immediate refresh of the displayed title/snippet. Search results depend on Google's processing and ranking.

## Implementation

`index.html` provides the title **Nyumba | Rental Property Management Software in Uganda**, the existing factual service description, an apex HTTPS canonical, Open Graph/Twitter sharing metadata and Organization/WebSite JSON-LD identifying Nyumba and Uganda. No invented ratings, reviews or business registration claims are included.

The XML sitemap contains the canonical public homepage and `/privacy` only. Do not add private tenant pages, account controls, token links, statements, receipts or APK downloads. Last-modified dates are omitted rather than fabricated.

The public robots file references the sitemap, permits public content/assets and the public `/api/plans` catalogue required to render prices, and excludes account APIs, migrations and mobile update endpoints. Cloudflare may prepend its own managed content-signal notice; live verification confirmed that the sitemap and application rules remain present.

`shared/search-policy.mjs` is shared by the standalone server and Cloudflare frontend. Login, registration, role/activation/recovery queries, account APIs and downloads receive `X-Robots-Tag: noindex, nofollow`. These are discovery instructions; authentication remains the access control. Public home aliases declare `https://nyumba.dev/` as their canonical, while `/privacy.html` and `/privacy` declare the clean privacy URL. Existing Android service origins continue working.

Google can render the React marketing page. A fresh external rendered-page inspection confirmed that the public copy, headings, links, images, plans and questions are available. No crawler-specific private-data bypass was introduced.

## Release and validation

- Source implementation: `d1a57b9`; final deployed Worker `7f5af079-0257-4dee-b7e1-c02d2cca20bb` includes the public catalogue crawler exception.
- Full automated suite: 151 passed. Search-policy tests passed again after the robots exception.
- Production build passed. All 11 hosted-readiness checks passed.
- Live homepage, robots, sitemap and privacy returned 200; sitemap has XML content type. Account-entry/recovery pages and health API returned the intended noindex header. Both alternate home origins returned the apex canonical header.
- Local evidence is in ignored `work/search-live-checks.json`, `work/google-sitemap-success.png`, `work/google-indexing-requested.png` and `work/google-nyumba-indexed.png`.

For future changes, update only genuine public pages in the sitemap, deploy, verify the public URLs, and use Search Console URL Inspection for significant page updates. Google Search Console ownership and AdSense site approval are separate services; this search indexing confirmation does not imply AdSense approval.
