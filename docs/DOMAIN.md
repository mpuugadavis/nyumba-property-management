# Production domain

Nyumba is served at https://nyumba.dev and https://www.nyumba.dev by the existing `nyumba-rent` Cloudflare Worker. Cloudflare manages DNS and HTTPS on its Free plan. Nameservers are `anahi.ns.cloudflare.com` and `sage.ns.cloudflare.com`.

Name.com registration cost $0 for the first year. The current renewal date is 10 November 2027 and the displayed renewal price is US$22.99. Auto-renewal is disabled; renew manually before expiry to keep the domain. WHOIS privacy remains enabled.

`PUBLIC_ORIGIN` is https://nyumba.dev for account/recovery links. `ADDITIONAL_APP_ORIGINS` explicitly allows www.nyumba.dev and the original workers.dev address. The existing Android APK still uses that original service address, so it remains enabled and is not redirected. All addresses share the same existing ledger and private storage. Cookies remain scoped to their host; users may need to sign in on the new website.

Validation: 144 tests passed; all 11 hosted checks passed on each of the three addresses. HTTPS validation was enabled throughout. The APK downloaded from the new domain matches the existing release SHA256 `bb4e94fa27f5dc2b76f8ed907ad252a056c34540f471869cb82064fb19861041`. Production rejected foreign-origin writes and retained both approved app origins. Only the two registrar parking A records for the root/www were replaced; no application records were migrated or deleted.
