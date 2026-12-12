# WEBSITE-UX-02 Ships and Ports directory discovery

Production baseline is PR203 merge f5071fd0f9c8840cf15efc1422c63e3df6584a21, with the reviewed tree 100cdee6d727417f097a1b8e6e9a37ea3aab1ca7. The [owner work order](https://github.com/semprog25/seadays-landing/pull/203#issuecomment-7630466062) limits the changes to reproduced website usability defects. The existing UX Redesign Handoff and Master Tasks 47–48 supply the approved search, filter and keyboard scope. PR121–122 already supplied the Ports directory and combobox design. PR162, PR167, PR172 and the December editorial releases supply the protected photo, guide and publication baseline.

## Production gate

Before opening the directory work, [the fresh PR203 smoke](https://github.com/semprog25/seadays-landing/pull/203#issuecomment-7630551767) returned 200 for each of the 11 targeted pages and their changed stylesheet. All matched the reviewed artifact byte for byte. Verified five corrected transport rows, three article navigation labels, one recommendation title and alt, static Press contact, and nine responsive measurements. The tracker closes PR203's passenger-facing scope in row 94 and records the verified sub-scope in rows 35 and 42. The CMS and historical in-body title follow-up remain open.

## Reproduced defects and fixes

| Surface | Production result | Candidate result |
| --- | --- | --- |
| Ships search under Ponant | Le Laperouse returned zero because the name was lowercased without folding accents and the slug retained hyphens. | The same query returns Le Lapérouse and its existing guide. Uses the established Ports search normalization for name, line and slug. |
| Ships cruise-line shortcuts | A tablist contained pressed filter buttons with no tabs or tab panels. | A labeled group retains the existing pressed buttons and native keyboard behavior. |
| Ports search | Reykjavík became reykjav k since browser normalization dropped the accented character. The URL stored the transformed match query. | A single shared normalizer matches Reykjavik from accented and plain input. The URL, visible result label, and Back navigation preserve the entered spelling. Existing plain search URLs continue to resolve. |
| Ports keyboard and Back | Escape followed by an arrow key reopened the popup visually while aria-expanded remained false. Tab left the popup open. History restoration opened the popup on its own. | One expanded state controls both DOM visibility and ARIA. Arrow keys reopen with a valid active option, Tab closes without trapping focus, and history restores the result with the popup dismissed. |

The only published directory HTML edits are the two generated inline client blocks and the Ships filter-group role. Both inline blocks match their source builders byte for byte. Catalogue content, guide and download hrefs, images, credits, canonicals, robots directives, structured data and all guide files match the verified base outside that scope.

## Independent review correction

The [independent review](https://github.com/semprog25/seadays-landing/pull/204#issuecomment-7633437525) identified cached document restoration as a separate path from the earlier fresh-document checks. Real Chrome Back navigation after both a suggestion click and Enter produced pageshow.persisted=true on the reviewed head, with the popup still open. On the corrected candidate both restores still reported persisted=true, and the popup, ARIA active descendant and selected option were cleared. The accented query, bookable filter and URL were preserved. The hosted regression also exercises persisted and ordinary pageshow events, including reopening suggestions on demand.

The shared directory search helper is a Node build input already embedded in both generated clients. Its source file is excluded from Jekyll and guarded by the existing artifact validator. The correction targets that one helper path.

## Scheduled generation reconciliation, 12 December 2026

The two scheduled runs advanced Git main to 0995e563. Pages deployment 8479491081 and 98 fresh HTTPS responses identify f5071fd0 as the deployed baseline. The responses match the saved PR203 review archive byte for byte. GitHub lists zero downloadable artifacts on the production deployment run.

The [path and hash ledger](verification.json) accounts for all 95 scheduled paths. Four existing recommendations retain the generated calculator title and image alt because both match the canonical article heading. Their targets, images, excerpts and order are identical to the deployed recommendations. The reconciliation restores the verified inline and More to Read rankings, structured summaries, homepage excerpt, Flåm spelling and sitemap bytes. It preserves the PR203 navigation, existing canonical and robots values, and the 171-URL sitemap.

The two directory outputs, runtime code, tests and packaging correction from the last reviewed head retain their exact bytes. The release manifest binds the 112-path diff from Git main and the 21-path Git diff from deployed production. Hosted check and artifact comparisons are recorded on PR204.

## Acceptance and evidence

- The [browser record](verification.json) includes the fresh PR203 hashes, discovery baseline and candidate results. Candidate journeys passed in Chrome at 320, 390 and 1280 CSS pixels. Ships operator plus text search and Ports search led to the existing guides and their existing SeaDays download destination. Mobile used taps and desktop Ports used Enter. Back restored the results in a fresh document. The test deliberately disabled back/forward caching and declined consent within isolated browser contexts. External requests were blocked.
- The focused hosted harness covers the same two spelling cases, Ships filter grouping, Ports region-to-country selection, Escape/Arrow/Tab behavior and query restoration at 320 and 1280 px. This is Chromium keyboard and accessibility-state verification. Physical devices and screen readers remain outside this verification.
- The initial hosted Chrome test passed a relative Pages output directory to its HTTP helper. It now resolves that path before serving. Directory runtime bytes were unaffected.
- Existing directory, region/country, Ships filter/progressive/photo, reviewed generation and Pages publication checks passed. The baseline regression fails on the original accent-free ship query. No app, CMS, publication flags or affiliate configuration changes.
- The [exact release manifest](release-manifest.json) binds the approved base and the candidate paths and hashes. The 171 sitemap URLs, three planning tools, 86 blog ad placements, existing advertising hold and disabled CMP are preserved. Review remains at the draft gate.
