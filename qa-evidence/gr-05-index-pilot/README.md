# GR-05 two-page indexing pilot

The production and PR base is `16d817208c217ce66a362e4d109a613b7f77f13d`. The two entries in [restore-manifest.json](restore-manifest.json) reflect the independently reviewed draft scope. The historical holds, Search Console evidence and further URL-level clearance requirements are recorded in the readiness report. [PR194 release evidence](https://github.com/semprog25/seadays-landing/pull/194#issuecomment-7574774309) · [Approved readiness report](https://github.com/semprog25/seadays-landing/pull/194#issuecomment-7575024070)

| Guide | Authoritative changes |
| --- | --- |
| [Helsinki](https://seadays.app/ports/helsinki-finland/) | Link the Port of Helsinki's quay map at the arrival check and HSL's Suomenlinna guidance in the standard call. Set the description to “Check your Helsinki cruise quay, then choose a Market Square walk or the Suomenlinna ferry with time to return to your berth.” |
| [Halifax](https://seadays.app/ports/halifax-ns-canada/) | Link the Port of Halifax schedule at the arrival check and the Harbourwalk map in the short call. Keep the ship’s last-tender time as the return cutoff. Set the description to “Plan a Halifax shore day from your assigned pier. Walk the Harbourwalk and Pier 21, or allow time for the Citadel or Alderney ferry.” |

## Candidate and owner sign-off

The regular catalogue and targeted writers consume the two guide records and search descriptions. The committed HTML retains `noindex, follow` on both pages and the committed sitemap contains 169 URLs. The draft restore manifest has two `IMPROVE` entries dated 2026-12-10 and empty owner approval fields. The generated PR review artifact uses the existing restore classification, content and indexability checks, robots helper and sitemap helper. Its two guides have `index, follow` and self-canonicals, and the sitemap adds only those canonicals for a total of 171.

The Pages review step runs only on `pull_request`, before review artifact upload. It checks the baseline sitemap and source/output binding, evaluates page quality and historic restrictions, rejects explicit indexing denials, and checks that reversing both edits returns the site to its pre-restore bytes. Its pending manifest lives under the existing Pages exclusions. Production apply requires an owner-signed active manifest at `data/publish-gate-index-restore-manifest.json` and `PUBLISH_GATE_INDEX_RESTORE_APPLY=1`. Production clearance requires a separate owner decision and review of the exact signed release scope.

## Verification and rollback

- Regenerate using the normal ports catalogue and the targeted port writer. Compare both guides' official links, HTML and social descriptions, self-canonicals, visible and structured FAQ pairs, and preserved robots directives. Repeat each writer from the same authoritative records.
- Build the stock Pages site. To reproduce the isolated artifact locally, run `GITHUB_EVENT_NAME=pull_request node .github/scripts/prepare-gr-05-indexing-review.js` with that fresh `_site` and production apply disabled. Run the existing Pages output and publication-binding checks.
- Verify the artifact against the PR194 production artifact. Aalborg is the unchanged control. The other 310 improved guides remain noindex, with all 17 holds, five excluded aliases and seven explicit indexing denials preserved. The separate Hamburg denial also remains.
- A rollback removes the two exact sitemap blocks and applies `noindex, follow` to those two pages. It retains the editorial edits, reproduces the 169-URL pre-restore sitemap byte for byte, and recovers both committed HTML files. Verify the three resulting hashes against the committed versions.
- The [exact-path generation guard](../../.github/ci-generation-release-guard.json) binds the draft diff. The draft stops at independent technical review. Wider source links, legacy internal packaging, the Tokyo quick fact, Edinburgh entry copy and the unsupported savings headline are tracked separately in the readiness report.
