# WEBSITE-SEO-02 recommendation stability

[PR208 production smoke](https://github.com/semprog25/seadays-landing/pull/208#issuecomment-7695443633) verified the reviewed Git tree at `fdeab9c2d44711ec6302ce0945ff9963b2387d72`. The two GitHub archives contained 3,203 matching paths. The existing catalogue fixture's generated stylesheet revision was the sole archive byte difference. All 103 requested live responses matched the review artifact. They included every repaired Article field, all 86 ad placements and the 171-URL sitemap. Serving and CMP were disabled. [Per-response evidence](pr208-production-smoke.json)

The natural PR206 run had changed card order or selection on 87 pages and inline lists on 48. PR207 restored the reviewed blocks. Earlier PR199 and PR204 reconciliations recorded the same feed dependence and preserved corroborated same-target title and alt changes. PR208 closed the separate structured-text defect. [PR199 ledger](../gr-11-cruise-budget/generated-reconciliation.json) · [PR204 ledger](../website-ux-02/verification.json) · [PR207 ledger](../gr-15a-release/reconciliation.json) · [PR208 ledger](../website-seo-01/verification.json)

The versioned [recommendation baseline](../../data/blog-body-overrides/recommendations.json) binds 112 canonical articles to that exact publication. Each record contains the ordered card, inline and same-topic lists, with slugs indexed through the same file's route keys. It contains no card or article copy. Generation reuses those sections from the checked-in pages and checks their resolved target order against the baseline. A missing CMS row leaves the checked-in target in place. A missing or held published route, inconsistent order or conflicting decision stops generation and identifies the affected route. New articles continue to use the normal recommendation renderer until their ordered recommendations are approved and captured.

Apply approved title corrections through `titleBySourceSlug` or the reviewed body metadata. Add a dedicated approved image description under `recommendationAltBySlug` in `data/blog-article-corrections.json`. Authored inline prose labels stay intact on same-target title changes. Use `data/blog-canonical-clusters.json` or an existing approved slug rename for a replacement. A replacement must have an eligible checked-in canonical destination. For a retirement with no replacement, record the explicit decision reference in `retiredRecommendations` in the same corrections file. The generator removes that slot without filling it. A search indexing hold by itself requires resolution before the target can change.

The release makes the reviewed first six cards visible before JavaScript. It points 16 links through four existing redirect stubs directly to their canonical destinations, preserving their slots and approved link or card copy. The `-1` cases had matching canonical and refresh tags in PR208. Existing repeated canonical destinations keep their reviewed slots. Article bodies, Article JSON-LD, images, ads, consent controls, CSP, sitemap, navigation and indexing metadata retain their approved bytes apart from the listed recommendation edits. [Exact manifests and per-article hashes](verification.json)

For an approved publication update, capture the committed order from the exact publication Git object and review the baseline diff alongside the editorial decision. The capture command prints only the record and rejects an unresolved target. The scheduled job never refreshes this record.

```sh
node .github/scripts/capture-blog-recommendations.js <approved-publication-commit> > /tmp/recommendations.json
```

The targeted tests cover partial and reordered feeds, ambiguous titles, approved label and alt changes, canonical replacement, retirement without replacement, unresolved routes, repeat rendering and new articles. The Pages browser check opens a reviewed page twice each at mobile and desktop widths and compares the six visible hrefs with the approved order.

## Final output validation

The [independent review](https://github.com/semprog25/seadays-landing/pull/209#issuecomment-7695917618) found a gap between pre-generation validation and the later safe-push. The existing final publication assertion now uses the same recommendation resolver and decision sources on the exported candidate, including after rebase. It checks canonical eligibility and order, requires the deterministic card layout, and fails if any approved recommendation change would still rewrite the final page. The check is read-only.

A local replay showed that the previous final assertion accepted an article whose reordered cards already failed the generation resolver. The revised CLI rejects reordered cards, missing card limits, restored shuffle markup, held targets and outstanding canonical, title or alt decisions. A separate local Git fixture passes generation validation and rebases cleanly onto a newly approved retirement. The actual safe-push rejects the rebased tree and leaves the fixture remote at the newer main commit.

All 112 article files match the previous reviewed head byte for byte. The refresh adds only the existing publication assertion to the exact Git path list and records the expected three-file artifact delta from the previous review build. [Exact manifests](verification.json)
