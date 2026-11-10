# Google AdSense

Publisher: `ca-pub-7160254651478679`; display unit `1314553762` (Nyumba Free overview).

Only the authenticated landlord Overview mounts the placement, and only while no modal is open. `canShowAdSense` requires the server-returned effective Nyumba Free plan, `ad_free=false`, `ads_eligible=true`, an online browser and absence of the existing NyumbaAndroid WebView marker. Plus, Pro, Lifetime, tenant and administrator interfaces are excluded. A configured direct sponsor takes precedence so there is never a second placement.

The single manual horizontal banner is 90px high. No Auto ads, pop-ups, interstitials, receipt ads or advertising on account-entry/landing pages. The visitor explicitly chooses to load Google advertising; that choice is not persisted. Hide ad removes its slot. Google's own geographic consent message must also be configured in AdSense; the local choice does not replace a certified CMP. No tenant values are passed as ad parameters. Google advertising remains third-party code and can use device/browser information as disclosed in `/privacy.html`.

Verification uses the public account meta tag and `/ads.txt`, not a globally loaded ad script. Both production servers explicitly allow these files and `/privacy.html`. CSP admits specified Google advertising/CMP hosts without adding inline-script or eval permissions. No secrets are required for this integration.

Google must mark nyumba.dev Ready before it serves live inventory. A published integration or submitted review is not proof of approval or a filled ad. Do not click your own ads or repeatedly request impressions as a test. Never expose private tenant pages or supply a landlord's credentials to Google's crawler to obtain approval. The existing Android APK intentionally does not load AdSense: a future native release needs Google's supported WebView ads integration or another supported app ad product.

Verification: `npm test`, `npm run build`, public `/ads.txt` and verification meta tag checks, and authenticated synthetic Free/paid placement checks without loading real Google advertising.

Release 10 November 2026: Google accepted the site review request; the authoritative site status is **Getting ready**, not Ready. The European regulations message **Nyumba advertising privacy** is published for nyumba.dev with the privacy URL https://nyumba.dev/privacy, teal primary colour, and Consent / Do not consent / Manage options. Refusal is enabled for all covered regions. AdSense settings report 198 common ad partners. The overview provides a Privacy and cookie settings control through Google's supported callback queue once its consent API is ready.

148 full-suite checks passed; the added clean-URL/public-file regression and existing site-entry checks passed separately. Production build passed. All eleven hosted-readiness checks passed on nyumba.dev, www.nyumba.dev and the workers.dev Android origin. Live ads.txt and both privacy URL forms return 200. The Free synthetic review confirmed one placement and zero Google scripts before consent; tenant management contains no placement. No real ad impression or click was generated for testing.

Final deployed Worker: `f2719216-d770-49ef-add0-415c731867be`; main bundle `/assets/index-D5abojez.js`. The live bundle contains the final privacy choices control and `/api/health` returns 200. Google accepted the review request on 10 November 2026 at 19:01 EAT. At the final dashboard check, ads.txt still showed Google's earlier Not found crawl result even though the live text file returns the correct publisher line with HTTP 200; Google must re-crawl it. Review/approval and filled ad delivery remain unverified external outcomes.
