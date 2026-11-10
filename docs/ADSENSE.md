# Google AdSense

Publisher: `ca-pub-7160254651478679`; display unit `1314553762` (Nyumba Free overview).

Only the authenticated landlord Overview mounts the placement, and only while no modal is open. `canShowAdSense` requires the server-returned effective Nyumba Free plan, `ad_free=false`, `ads_eligible=true`, an online browser and absence of the existing NyumbaAndroid WebView marker. Plus, Pro, Lifetime, tenant and administrator interfaces are excluded. A configured direct sponsor takes precedence so there is never a second placement.

The single manual horizontal banner is 90px high. No Auto ads, pop-ups, interstitials, receipt ads or advertising on account-entry/landing pages. The visitor explicitly chooses to load Google advertising; that choice is not persisted. Hide ad removes its slot. Google's own geographic consent message must also be configured in AdSense; the local choice does not replace a certified CMP. No tenant values are passed as ad parameters. Google advertising remains third-party code and can use device/browser information as disclosed in `/privacy.html`.

Verification uses the public account meta tag and `/ads.txt`, not a globally loaded ad script. Both production servers explicitly allow these files and `/privacy.html`. CSP admits specified Google advertising/CMP hosts without adding inline-script or eval permissions. No secrets are required for this integration.

Google must mark nyumba.dev Ready before it serves live inventory. A published integration or submitted review is not proof of approval or a filled ad. Do not click your own ads or repeatedly request impressions as a test. Never expose private tenant pages or supply a landlord's credentials to Google's crawler to obtain approval. The existing Android APK intentionally does not load AdSense: a future native release needs Google's supported WebView ads integration or another supported app ad product.

Verification: `npm test`, `npm run build`, public `/ads.txt` and verification meta tag checks, and authenticated synthetic Free/paid placement checks without loading real Google advertising.
