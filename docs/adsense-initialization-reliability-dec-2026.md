# AdSense initialization reliability

Scope approved in the [PR 180 owner comment](https://github.com/semprog25/seadays-landing/pull/180#issuecomment-7550151116). Reproduced on production baseline `334ee77959c465d3cb5497993a81bd8047d80520` with mocked browser events, timers and AdSense. No real ad requests or impressions were generated.

## Before and after

| Deterministic scenario | Reviewed baseline | Candidate |
| --- | --- | --- |
| First initialization, two more grant synchronizations, then script success | One script and three pushes for one slot | One script and one push |
| First initialization, one further grant synchronization, then script error | One script and one push even though loading failed | One script and zero pushes |

The baseline treated a script element and a queue with a `push` method as proof that AdSense had loaded. The HTML head can create that queue before the library runs, and the runtime also created a queue while starting the script. Repeated synchronization could therefore initialize slots before load, while the initial callback still ran independently on load. The CMP revocation control also applies a denial locally while the CMP can still report its previous grant.

The ad runtime now keeps one loader promise for the current document. It observes load and error, checks the vendor readiness signal and finishes within eight seconds if the browser reports neither. The same check permits reuse of an already ready CMP head script at the expected Google URL. A load event with only a pending queue fails closed. The `loaded` property is an observed library signal, so absence of that signal also fails closed. A failure stays terminal until a new page load. [Readiness signal implementation discussion](https://stackoverflow.com/questions/4869154/how-to-detect-adblock-on-my-website)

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

All 25 mocked tests passed. They cover absent, malformed, analytics-only and rejected consent, explicit grant, concurrent and repeated grant, existing CMP head loaders, blocked insertion, silent blocks, loader errors and timeout, load without readiness, withdrawal before and after readiness, regrant, reload, and a vendor push that throws. Tests include both a consent-authority change without a new sync event and an actual analytics withdrawal while the CMP still returns the previous grant.

The static inventory has 86 article pages with a single manual mid-article placement, all on the same publisher `ca-pub-3084834499411817` and unit `4330928521`. No homepage or feature-page placements were found. No generated HTML, override data, sitemap, robots, ads.txt, consent UI or earlier editorial outputs are in the diff. The active 42-path editorial manifest remains untouched.

The existing `test-site-layout.js` passed the ad-slot CSS assertion that slots occupy no space until marked ready. Its broader footer assertion reports archived QA previews without the public footer. It walks the same HTML and CSS inputs as the baseline, and its test and dependencies are unchanged by this candidate. See the draft PR for the hosted checks.

## Dependencies outside initialization

A successful load and mocked push demonstrate readiness and idempotence. Actual ad serving still depends on Google's site approval, policy eligibility, ads.txt crawler authorization, applicable consent signals and auction outcomes. The December audit reported **Needs attention / Low value content** with a November 11 status date. This implementation did not reopen the AdSense console or the support case. The committed ads.txt has the correct existing publisher record, while Google’s crawler recognition is a separate console status. [Google site and ads.txt statuses](https://support.google.com/adsense/answer/12170222?hl=en)

The Google CMP remains inactive in the reviewed production configuration. Publication and Google-certified CMP/TCF verification remain separate before enabling it where required. [Google CMP requirements](https://support.google.com/adsense/answer/13554116?hl=en) · [SeaDays activation prerequisites](GOOGLE_CMP_INTEGRATION.md)
