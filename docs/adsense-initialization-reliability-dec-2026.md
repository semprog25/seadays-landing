# AdSense initialization reliability

Scope approved in the [PR 180 owner comment](https://github.com/semprog25/seadays-landing/pull/180#issuecomment-7550151116). Reproduced on production baseline `334ee77959c465d3cb5497993a81bd8047d80520` with mocked browser events, timers and AdSense. No real ad requests or impressions were generated.

## Before and after

| Deterministic scenario | Reviewed baseline | Candidate |
| --- | --- | --- |
| First initialization, two more grant synchronizations, then script success | One script and three pushes for one slot | One script and one push |
| First initialization, one further grant synchronization, then script error | One script and one push even though loading failed | One script and zero pushes |

The baseline treated a script element and a queue with a `push` method as proof that AdSense had loaded. The HTML head can create that queue before the library runs, and the runtime also created a queue while starting the script. Repeated synchronization could therefore initialize slots before load, while the initial callback still ran independently on load. The CMP revocation control also applies a denial locally while the CMP can still report its previous grant.

The ad runtime keeps one loader promise for the current document. It observes browser load and error events and settles within eight seconds if neither arrives. Successful load also requires a vendor-installed `push` handler. An already completed CMP head loader can be reused when its URL matches and the API has taken over the queue. An ordinary array queue, an existing script tag and a load event with only the pending queue all fail closed. A failure stays terminal until a new page load. [Google asynchronous ad unit code](https://support.google.com/adsense/answer/9183243?hl=en) · [Browser script lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement)

## PR 181 correction

The [independent review and owner approval](https://github.com/semprog25/seadays-landing/pull/181#issuecomment-7550448305) identified two problems at `6312c32cafcdf2e62934d81a903b627e64825573`. The updated fixtures reproduced both before the correction.

| Scenario | Previous draft | Corrected draft |
| --- | --- | --- |
| The loader installs its `push` API and fires `load` without a `loaded` property. | Zero pushes. | One push for the eligible slot. |
| Advertising consent is explicit and the existing policy calls for non-personalized ads. | The preference is absent at script insertion. | The queue contains `requestNonPersonalizedAds=1` at insertion. |

Read-only retrieval of Google's generic [public loader](https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js) on December 9 returned HTTP 200 and 209,030 bytes. SHA-256 `7a75840a16cd4faed33dafa55d3f0ad7c40ffccb94244b49dcb10bd059605fd3`. The request omitted a publisher ID, cookies and referrer. Static inspection confirmed that the script installs a replacement `push` function, copies the queue's non-personalized and pause settings into the active API, and exposes `pauseAdRequests` as a setter without a getter. No vendor JavaScript was executed. The correction uses the documented queue and browser lifecycle, with the observed takeover distinguishing the active public `push` API from ordinary array enqueueing. It does not depend on the incidental `loaded` property.

The current consent authority determines the non-personalized preference before a runtime-owned script is inserted. After asynchronous readiness the runtime checks consent and preference again. The existing CMP head remains opt-in and pre-paused. Once readiness and consent both hold, the runtime writes the documented resume setting through the setter without relying on readback. A subsequent withdrawal invalidates any pending initialization. [Google publisher privacy and pause settings](https://support.google.com/adsense/answer/7670312?hl=en)

The current consent attempt is checked again after loading and before each slot initialization. Withdrawal hides slots and invalidates the outstanding attempt. A later grant can initialize still-unattempted slots from the same successful loader. A slot gets at most one push attempt per document, including when the vendor call throws. A browser reload starts fresh. Withdrawal prevents subsequent initialization. Requests that were already transmitted are outside this control.

The analytics runtime uses the last applied advertising decision as an additional gate on its existing consent resolver. This closes the window during CMP withdrawal while retaining the existing UI, GA4 code and authority rules. CMP configuration and activation remain as reviewed.

## Reproduce and verify

```sh
node --test scripts/test-adsense-initialization.js
node scripts/test-google-cmp-head-bootstrap.js
node scripts/test-consent-cmp-integration.js
node scripts/test-adsense-indexability.js
node scripts/test-seo-remediation.js
node scripts/test-ci-classify-generation.js
node scripts/test-ci-generation-release-guard.js
node scripts/assert-pages-deploy-publication-gate.js
node scripts/assert-batch03-ocho-rios-pages-release-binding.js
```

All 29 mocked tests passed, including the original 25 scenarios. They cover absent, malformed, analytics-only and rejected consent, explicit grant, concurrent and repeated grant, existing CMP head loaders, blocked insertion, silent blocks, loader errors and timeout, load without readiness, withdrawal before and after readiness, regrant, reload, and a vendor push that throws. Tests include both a consent-authority change without a new sync event and an actual analytics withdrawal while the CMP still returns the previous grant.

The static inventory has 86 article pages with a single manual mid-article placement, all on the same publisher `ca-pub-3084834499411817` and unit `4330928521`. No homepage or feature-page placements were found. No generated HTML, override data, sitemap, robots, ads.txt, consent UI or earlier editorial outputs are in the diff. The active 42-path editorial manifest remains untouched.

The existing `test-site-layout.js` passed the ad-slot CSS assertion that slots occupy no space until marked ready. Its broader footer assertion reports archived QA previews without the public footer. It walks the same HTML and CSS inputs as the baseline, and its test and dependencies are unchanged by this candidate. See the draft PR for the hosted checks.

## Dependencies outside initialization

A successful load and mocked push demonstrate readiness and idempotence. Actual ad serving still depends on Google's site approval, policy eligibility, ads.txt crawler authorization, applicable consent signals and auction outcomes. The December audit reported **Needs attention / Low value content** with a November 11 status date. This implementation did not reopen the AdSense console or the support case. The committed ads.txt has the correct existing publisher record, while Google’s crawler recognition is a separate console status. [Google site and ads.txt statuses](https://support.google.com/adsense/answer/12170222?hl=en)

The Google CMP remains inactive in the reviewed production configuration. Publication and Google-certified CMP/TCF verification remain separate before enabling it where required. [Google CMP requirements](https://support.google.com/adsense/answer/13554116?hl=en) · [SeaDays activation prerequisites](GOOGLE_CMP_INTEGRATION.md)
