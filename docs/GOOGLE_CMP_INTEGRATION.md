# Google Privacy & messaging (CMP) integration

**Status:** Code present, **disabled in production** (`window.__SEADAYS_GOOGLE_CMP_INTEGRATION__` is not set to `true` on any page).

## Architecture

| Layer | Role |
|-------|------|
| `scripts/lib/googleCmpHeadBootstrap.js` | Flag-gated head: `googlefc.callbackQueue`, `pauseAdRequests`, official `adsbygoogle.js` loader |
| `scripts/lib/seadaysGoogleCmp.js` and `tcfDecision.js` | Shared authority rules and IAB TC string validation |
| `scripts/lib/googleCmpBridge.js` | Persistent TCF listener, Google Consent Mode readiness, revocation and cached-page restoration. `npm run build:cmp` generates the self-hosted browser asset. |
| `assets/js/seadays-analytics.js` | Custom banner when `NOT_APPLICABLE`; defers localStorage in regulated regions |
| `assets/js/seadays-ads.js` | Unpauses `pauseAdRequests` only when SeaDays ad consent + TCF rules pass; slot fill unchanged |

**Google loader (documented):** Published European regulations messages deploy via the **AdSense tag** (`adsbygoogle.js` with your `ca-pub-…`), not the account meta alone. When the integration flag is on, the shared head snippet loads that tag early with `pauseAdRequests=1` so the CMP can run **before** any slot `push({})`.

The shared head defaults all four Consent Mode signals to denied. In regulated visits Google Privacy & messaging owns updates for each configured purpose. SeaDays reads Google's four decisions, gates its own analytics independently, and requires all three advertising grants for a manual placement. An unresolved or unconfigured purpose cannot grant its corresponding permission. The local banner can write only after all four Google values explicitly report non-applicability and Google's successful TCF callback confirms `gdprApplies: false`. On loss of local authority, an outstanding local grant is retired once while authority is unresolved.

The bridge subscribes at `CONSENT_API_READY` and reads the Google values after `CONSENT_MODE_DATA_READY`. Regulated decisions require a completed event, Google's CMP ID, a service-specific TCF v2 string with the disclosed vendors segment, and consistent signals for the requested permissions. An ad grant also requires Google vendor 755, consent for purposes 1, 3 and 4, and the applicable legal basis for 2, 7, 9 and 10 including publisher restrictions. The pinned IAB decoder runs locally. No vendor list download is required. [Google API](https://developers.google.com/funding-choices/fc-api-docs) · [Google publisher integration](https://support.google.com/adsense/answer/9804260) · [IAB implementation](https://github.com/InteractiveAdvertisingBureau/iabtcf-es)

A displayed CMP or a settings request closes the SeaDays gate immediately. A completed user action can reopen it after Google handlers finish dispatching. An unavailable revocation UI leaves the gate closed. A restored page obtains a fresh subscription. Pending, invalid and failed responses keep the custom banner hidden.

## Activation prerequisites (owner)

1. The 9 December 2026 investigation verified publication and assignment to seadays.app. The advertising Consent Mode setting was off. Delivery of the standard and limited variants and the disclosed vendor list still require staging verification. [Recorded dashboard evidence](https://github.com/semprog25/seadays-landing/pull/181#issuecomment-7552645513)
2. Verify both account-level Consent Mode settings for advertising and analytics before staging. Confirm actual message delivery, granular Google tag updates, vendor disclosures and revocation with ad requests blocked. [AdSense Consent Mode settings](https://support.google.com/adsense/answer/16053245)
3. Set flag **only on test/staging** first:

```html
<script>window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ = true;</script>
```

Must appear **before** the shared SeaDays analytics head block (so the gated bootstrap runs). Then run `npm run inject-analytics` if static HTML predates the bootstrap snippet.

4. QA: first visit, accept/reject/customize, return visit, revocation (`googlefc.showRevocationMessage` via Cookie settings when regulated), CMP blocked (fail closed).
5. Production: enable flag only after QA; never enable without published CMP.

## Rollback

1. Remove or set `window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ = false`.
2. Unpublish or pause European regulations message in AdSense (owner).
3. Revert deploy to prior commit if needed.

## Tests

```bash
npm run build:cmp
node --test scripts/test-consent-cmp-integration.js scripts/test-adsense-initialization.js
node scripts/test-google-cmp-head-bootstrap.js
npm run test-seo-remediation
npm run test-site-layout
```

## Staging checks

- Revocation UI copy and TCF vendor list match SeaDays privacy policy (policy pages unchanged in this PR).
- Local homepage browser tests must neutralize the canonical redirect to `https://seadays.app/` or they will read **production** CSP, not the served file (`scripts/test-csp-funding-choices-browser-local.js`).
- **Meta CSP** on the four GitHub Pages root files must include **`frame-src`** for Funding Choices UI frames (same hosts as `_headers`); script/connect alone is not enough.
