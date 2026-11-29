# Port photography verification, 29 November 2026

Production baseline `bda48581707233dfb9f2c010e402580b59d96946` contains [PR #168](https://github.com/semprog25/seadays-landing/pull/168). The [Pages deployment](https://github.com/semprog25/seadays-landing/actions/runs/46307946714) succeeded. All 391 live directory bindings matched the release. The eight detail pages in [the live check](published-168.json) returned HTTP 200, with matching hero file digests and credit links.

The [two replacement sheets](index.html) use the same local assets as the candidate. Of 101 distinct destination/source pairs, 20 were selected by delegated visual review and 81 were passed over. Photographer, source, selected licence, modifications, applicable ShareAlike terms and depicted location are recorded for each selected file. The earlier source records and human approval history are in the [published ledger](../port-photo-delegated-20261129/review-ledger.json).

Run `node qa-evidence/port-photo-replacements-20261129/verify.cjs` from the landing checkout. The previous batch verifier describes its own release snapshot. Regeneration was also checked in memory with the committed port guides and the normal directory, detail and published-page preservation functions. Across 275 reviewed assets, all bindings survived. All 20 new location captions and their descriptive directory text survived regeneration.

At a 956 CSS-pixel viewport in Chrome, the live Crotone credit began 8 pixels below the clipped figure. With the candidate stylesheet, the entire caption ended at the bottom of the figure and the same 1280-pixel source loaded. The shared rule expands captioned figures vertically while retaining the height cap on the photograph.
