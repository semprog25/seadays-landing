# Offline editorial importer

Use Node 22.13+ and the landing repository's locked dependencies. This tool is under `docs/` because that tree is excluded from GitHub Pages. It uses the website catalogue, alias list, canonical and robots extractors, sitemap tests and checked-in HTML. It never runs site generation, writes editorial overrides, or connects to a service. There is no production mode.

## Run

Keep both input files and every output in a private directory outside the checkout. Use a clean working tree at the reviewed revision or a descendant changing only this tool. Run from the repository root. Set MASTER and PLAN to the absolute paths of the reviewed Markdown and private JSON decisions. REVIEW must be an existing private directory. Use a fresh output name for every preview.

```sh
node --test docs/content-import/importer.test.js
node docs/content-import/cli.js inventory "$MASTER" "$PLAN" > "$REVIEW/inventory.json"
node docs/content-import/cli.js validate "$MASTER" "$PLAN" > "$REVIEW/manifest.json"
node docs/content-import/cli.js preview "$MASTER" "$PLAN" "$REVIEW/drafts"
node docs/content-import/cli.js rehearse "$MASTER" "$PLAN" "$REVIEW"
```

Inventory and validation emit JSON to standard output. Source positions are one-based inclusive lines. SHA-256 covers original UTF-8 bytes including line endings. Merge-map rows are distinct from article bodies. Combine every source, mapSource and nonContent span in line order to reconstruct the complete source from the original file. Never render nonContent or import raw instructions.

## Decision contract

Treat the plan as a trusted, independently reviewed input. Confirm its checksum and evidence before running. A hash binds bytes and cannot establish factual accuracy. For a new revision, start with the reviewed baseline SHA, deployed SHA, masterSHA256 and sitemapSHA256. Supply productionDelta as a map of divergent routes to true, openPRs as routes to PR number arrays, and blockers as routes to review reasons. Retain the F01 arithmetic hold. Inventory needs these fields. Use its source and baseline hashes to bind the five fixed pages in the plan.

Validation also requires evidence and pages. Evidence keys resolve to objects containing label, url, sha256 of source response, checked date and findings. Each page has either a hold reason alone or sourceSHA256, baselineSHA256, heading, withheld and an ordered blocks array. A block binds a line and evidence keys to either an exact quote or an editor's revision. See the synthetic fixtures in importer.test.js. Only reviewed blocks render. The untouched remainder stays on hold. Never use a draft as evidence of publication approval.

An explicit hold skips a page. Invalid input fails the run. Review any source update, new identity, new template marker or unsupported directive before updating the contract. The draft renderer escapes text and checks paragraph count, order and content through the DOM. It avoids the legacy capped array path. Undo removes one exact fragment and verifies the entire restored file. Rehearsal acts only on disposable copies.

## Review

The resulting HTML preserves the original scripts, metadata, assets and links. Keep it private. Inspect using a browser with intercepted requests that serves only the selected HTML and required static assets, blocks tracking and external scripts, and allows only reviewed image requests. Do not serve the review directory. Compare against the same baseline with identical viewport, colour preference and consent state. Check real photo dimensions after layout settles. Never enable indexing or deployment from this tool.

## Complete section replacement rehearsal

The original CLI remains available for additive reviews. The separate replacement command consumes its accepted private manifest and an external review plan. It uses only the five pilot entries and checks their current page hashes. The output directory must be new and outside the checkout. The comparison report also belongs outside the repository.

```sh
node --test docs/content-import/*.test.js
node docs/content-import/replace.js "$REVIEW/manifest.json" "$MASTER" "$REPLACEMENT_PLAN" "$REVIEW/new-pages" > "$REVIEW/comparison.json"
```

The plan records the prior manifest SHA-256, evidence and five route decisions. Each route binds its original HTML hash in before, records retained components in preserved, identifies gaps in missing and maps proposed line ranges in proposed. Each substantive source line needs exactly one disposition with a reason. Every editable group needs copy, status, reason and sources. The group selectors are specific to these templates. Do not extend the route list without checking the new page structure and editorial permissions.

Supply text per existing paragraph or list item. Use @0, @1 and subsequent markers for existing inline elements in order. The ship overview takes an ordered array of title and paragraphs records. For a profile without a narrative overview, the lead is rewritten and the overview is created before Key facts. For a profile with one, the article is replaced in place. The website's structured specifications remain separate. Only the matching FAQ answer or article body mirrors in JSON-LD change.

The renderer checks the exact source line hashes, templates, DOM text and order. The reviewer must still establish factual support and resolve semantic overlap. The command renders twice, verifies exact equality, tests inverse edits on temporary files and then writes isolated copies. A visible report of missing or withheld material is required even if everything passes. No output from either importer is a publication decision.

## Reviewed private previews

For the second review pass, add a top-level `review` object keyed by every pilot route to the external plan. Each entry supplies the following fields.

- `holds` lists unresolved claims with status `hold`, a reason and excluded phrases. An optional `preserve` string must remain in the original quantity in the HTML.
- `note` contains an optional reader-facing caveat, or an empty string.
- `anchors` maps existing article headings to new fragment IDs. Use an empty object for other templates.
- `links` is an ordered list of proposed self-links, including related links outside the article. Each rule records the current href, label and placement in `current`, a `future` fragment or canonical sitemap route, and a reason. No links are retargeted and no redirects are created.

The renderer lists cited primary evidence by check date, synchronises the main structured description with the first paragraph and estimates article reading time at 200 words per minute including headings. Author and publication dates stay unchanged. Review source hosts before extending the allowlist. Section citations may refer to preserved baseline guidance. Each page must also cite primary evidence. Reviewers must check the actual claims, dates and response digests independently. Phrase checks catch listed holds and repeated ten-word sequences, including across pages. They cannot establish factual accuracy or detect every paraphrase.

Omitting the entire review object reproduces the original replacement run for comparison. Keep both plans and all outputs outside the checkout.

## Ranked port batches

Use the same replacement command and external paths. A batch plan additionally requires a registered scope, the full review object and findings keyed by route. The scope registry binds a prior inventory digest, a closed priority interval, expected source batch, permitted primary hosts per rank and any accepted candidate hashes. Rank only by integer priority. Never select by file or document order. The initial approval is CONTENT-003A, ranks 1–20. Existing inventory holds and publication restrictions remain in force.

A finding covers one inventory note with its original line, flags and expanded counts. Record supported, partial or withheld, the reason and the cited evidence IDs. Check each amount, exception and season on lines with multiple flags. Unsupported claims must stay out of reader copy. Document catalogue conflicts and mark the affected page blocked in the private handoff even if rendering succeeds.

For compact guides use the three existing transport definitions in order. Other templates retain their own terminal cards. Supply exactly the nonempty groups found in the pinned page. The importer validates all internal destinations and fragments against the checkout and rejects link changes. Test protected markup and consent in a request-intercepted browser before distributing a private review package. No production command is enabled.

### Terminal coverage

Never infer the number of passenger buildings from the number of guide cards. For new port batches the coverage check runs after rendering. Without reviewed inventory, label any card count “Selected terminal guides”. To claim an official total, bind a reviewed inventory to the route in the scope registry and supply an official HTTPS source with check date and response SHA-256, the authority total, the official IDs and the ordered card titles, IDs and kinds. A mixed directory of piers and buildings can use a documented building count without claiming full membership. Cite the same authority on the page. A conflict blocks the new candidate until a private catalogue overlay has been reviewed.

The original CONTENT-003A plan is retained for exact historical replay using its input digest. Altered inputs cannot use that replay path. Apply corrections to separate private copies and retain the prior hashes and inverse edits. Never change the catalogue or an approved preview to satisfy a coverage assertion.

### Practical details and geography

For each reviewed port, record the decisions a visitor relies on before consolidating sections. Check entrance addresses, access limits, transfer changes, booking restrictions and the distinction between berths and passenger buildings. Recheck dated claims with the operator. Bind verified details to a specific subject, visible block and exact primary references in `practical-rules.json`. Update the rule and evidence together when guidance changes. The automated checks catch missing phrases and citations. They cannot establish accuracy or detect every contradiction.

A terminal title change requires a fresh review of its role. Remove inherited Primary labels when reclassifying a card. Keep terminal coverage separate from a claim that a particular facility is primary. The original CONTENT-003B decisions remain replayable by exact digest for comparison. Apply the same checks to private corrections against the unchanged website and the parent preview.

Follow the repository photography authority order. Preserve existing owner selections and approvals. For a new selection or an explicitly requested review, record the route, provider ID, resolved source page, actual asset digest, creator, licence version, attribution and changes. Compare the image with the source description and identifiable landmarks. Use published coordinates when available. Missing coordinates alone never invalidate owner approval. If evidence conflicts, retain the original binding and document the proposed replacement for the owner's decision. Label nearby towns accurately in both alt text and visible captions. Check the image, rights links, page metadata and structured image reference together at both widths. Keep unapproved imagery outside the published tree.
