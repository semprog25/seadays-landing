# Landing photography handoff

## Generation classifier fix candidate, 1 December 2026

The blog and port classifiers reproduced the same fail-closed error on the 378-path [PR #170](https://github.com/semprog25/seadays-landing/pull/170) merge diff at `35a9ad05`. The neutral Viator banner was already present and the shared `scripts/generateBlogs.js` path matched its recovery allowlist. [PR #159](https://github.com/semprog25/seadays-landing/pull/159) confirmed the other side of that matcher. Its three allowlisted paths selected guarded port regeneration, and the output guard blocked a generated ship index change.

`scripts/lib/ciGenerationReleaseGuard.js` now recognizes the complete committed ship photography output from its review manifest before generation classification. Both #170 replays select `skip` with empty generation arguments. The #159 replay still selects `--ports-only`. The focused release guard, classifier, generation mode, AIDA release guard and Viator banner suites passed. The candidate is local for approval.

## Ship photography candidate, 1 December 2026

The local ship photography candidate is based on website `main` at `36bce1da`. The selection in `data/owner-reviewed-ship-photography.json` binds 184 exact WebPs from app tag `seadays-ship-photography-baseline-20261201` (`2d81f6cc`) to the existing directory and guide routes. Each guide carries the source, photographer, licence and crop disclosure. Carnival Encounter uses the shared SeaDays placeholder.

The local Pages preview and Chromium verified all 184 card and guide bindings. Baseline comparisons matched the 11 AIDA originals, the four retained originals, and the Albatros directory record and guide. The local candidate awaits owner approval.

## Port photography

PR #168 deployed at `bda48581` on 2026-11-29. All 391 live directory bindings matched the release, with 367 photographed. Eight detail images and their credit links were verified. The [follow-up contact sheet](../qa-evidence/port-photo-replacements-20261129/index.html) adds 20 delegated replacements in a separate candidate for 387/391. Adabya lacks a suitable verified contemporary image. Nice, Costa Maya and Curaçao remain policy holds. The candidate also lets desktop image credits wrap beneath the hero. Earlier human decisions remain in their original ledger.

On 2026-11-29, SD-UX-02 reviewed the 276 eligible placeholders against landing main at `2ebc6a3f`. The draft restores 38 frozen owner selections and adds 217 delegated selections. The candidate displays 367 of 391 directory cards with photographs. The remaining 24 include 18 earlier assignments, three researched destinations and three intentional holds. The 21 source aliases already resolve to existing cards.

The [contact sheets and outstanding cases](../qa-evidence/port-photo-delegated-20261129/index.html) and [decision ledger](../qa-evidence/port-photo-delegated-20261129/review-ledger.json) record the exact sources. The focused verifier in that directory checks every changed directory card and detail hero against the baseline. Publication requires a separate release decision.
