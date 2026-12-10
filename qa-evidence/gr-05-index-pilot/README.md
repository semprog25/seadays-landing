# GR-05 two-page indexing pilot

The production and PR base is `16d817208c217ce66a362e4d109a613b7f77f13d`. The readiness report records the historical holds, Search Console evidence and further URL-level clearance requirements. [PR194 release evidence](https://github.com/semprog25/seadays-landing/pull/194#issuecomment-7574774309) · [Approved readiness report](https://github.com/semprog25/seadays-landing/pull/194#issuecomment-7575024070)

| Guide | Authoritative changes |
| --- | --- |
| [Helsinki](https://seadays.app/ports/helsinki-finland/) | Link the Port of Helsinki's quay map at the arrival check and HSL's Suomenlinna guidance in the standard call. Set the description to “Check your Helsinki cruise quay, then choose a Market Square walk or the Suomenlinna ferry with time to return to your berth.” |
| [Halifax](https://seadays.app/ports/halifax-ns-canada/) | Link the Port of Halifax schedule at the arrival check and the Harbourwalk map in the short call. Keep the ship’s last-tender time as the return cutoff. Set the description to “Plan a Halifax shore day from your assigned pier. Walk the Harbourwalk and Pier 21, or allow time for the Citadel or Alderney ferry.” |

## Owner authorization and release scope

Sharan approved production indexing on 10 December 2026 at 13:21 CET for Helsinki and Halifax only, subject to successful final technical review. The [signed restore manifest](../../data/publish-gate-index-restore-manifest.json) records the exact authorization and two `IMPROVE` entries. The [release path guard](../../.github/ci-generation-release-guard.json) binds the full diff from PR194 production. The manifest is excluded from the Pages artifact.

With `PUBLISH_GATE_INDEX_RESTORE_APPLY=1`, `node scripts/apply-publish-gate.js` validates the complete manifest against the quality audit, historical restrictions, explicit denials, canonicals and current page eligibility. It applies the approved entries as a group and leaves the general quality sweep on its ordinary path. The PR contains both restored robots directives and the sitemap with the two added self-canonical URLs dated 2026-12-10. The normal Pages workflow builds those files directly. The temporary preview step, its runner helper and its pending manifest have been removed.

## Verification and rollback

- Normal catalogue and targeted writers preserve the links, HTML and social descriptions, self-canonicals, visible and structured FAQ pairs, and restored robots directives. Normal sitemap regeneration keeps the approved dates and the same 171 unique URLs. The explicit apply command is repeatable.
- Compare the normal hosted Pages artifact against PR194 production. Aalborg is the unchanged control. The other 310 improved ports remain noindex, with all 17 holds, five excluded aliases, seven explicit indexing denials and the separate Hamburg denial preserved.
- Rollback restores `noindex, follow` on these two guides and removes the two exact sitemap blocks. Keep the editorial changes and remove the active manifest from the rollback release so an explicit apply cannot reopen the two URLs. The output rollback recovers both edited, pre-restore guide files and the 169-URL production sitemap byte for byte.
- Wider source links, legacy internal packaging, the Tokyo quick fact, Edinburgh entry copy and the unsupported savings headline remain separate follow-ups. This candidate stops at independent technical review.
