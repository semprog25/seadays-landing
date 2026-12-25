# Tier A held enrichment report (2026-12-25)

## Verdict

**All 10 held pages pass QA (≥800 visible words), are `index, follow`, and are allowlisted + sitemap-listed.**  
Clone: `/Users/sharanestone/Semprog/seadays-landing-ships-2026-12-25` · branch `fix/noindex-tier-a-ships` · remote `https://github.com/semprog25/seadays-landing.git` (main @ PR #265 lineage).

**Nothing pushed, merged, deployed, or submitted for AdSense / Search Console.**

## Phase 0 (source-of-truth)

| Check | Result |
|-------|--------|
| `sitemap.xml` URL count (baseline) | **186** |
| `data/catalog-index-allowlist.json` + `scripts/lib/catalogRobots.js` | Present |
| Rome `index,follow` | OK |
| QM2 + Oslo `noindex,follow` (baseline) | OK |
| Prestige / Beachcomber spotlight on `/ships/` | OK |
| `node scripts/test-seo-remediation.js` | Pass (after flip updates) |
| `node scripts/test-sitemap-indexability.js` | Pass |
| `npm run test:ci-channels` (qa-evidence / `test-editorial-copy.js`) | **Pre-existing fail** (unexpected files under `qa-evidence/`); not fixed per scope |

### Baseline vs final QA word counts (`scripts/qa-tier-a-pages.js`)

| Slug | Baseline | Final | QA | Notes |
|------|----------|-------|-----|-------|
| queen-mary-2 | 593 | 1528 | pass | |
| wonder-of-the-seas | 643 | 1506 | pass | |
| harmony-of-the-seas | 646 | 1484 | pass | |
| star-of-the-seas | 611 | 1441 | pass | |
| msc-world-europa | 631 | 1464 | pass | |
| disney-fantasy | ~628 | 1422 | pass | |
| disney-wonder | ~601 | 1387 | pass | |
| disney-magic | ~648 | 1441 | pass | |
| disney-dream | ~605 | 1405 | pass | |
| oslo-norway | 545 | 844 | pass | |

**Held:** none.

## Per-page sources (primary URLs in copy ledger)

Sources are stored per entity in `data/landing-cruise-content-overrides.json` (`sourcesUsed`) and/or `scripts/lib/tierAHeldEditorialContent.js`. Representative claims verified against:

| Slug | Primary sources |
|------|-----------------|
| queen-mary-2 | [Cunard QM2](https://www.cunard.com/en-gb/cruise-ships/queen-mary-2), [Cunard FAQ](https://www.cunard.com/en-gb/faq) |
| wonder-of-the-seas | [RCCL Wonder](https://www.royalcaribbean.com/cruise-ships/wonder-of-the-seas), [Port Canaveral](https://www.portcanaveral.com/) |
| harmony-of-the-seas | [RCCL Harmony](https://www.royalcaribbean.com/cruise-ships/harmony-of-the-seas) |
| star-of-the-seas | [RCCL Star](https://www.royalcaribbean.com/cruise-ships/star-of-the-seas), [RCCL things to do](https://www.royalcaribbean.com/cruise-ships/star-of-the-seas/things-to-do) — deployment labeled per official ship page |
| msc-world-europa | [MSC World Europa](https://www.msccruises.com/cruise/ships/msc-world-europa) |
| disney-fantasy / wonder / magic / dream | [Disney Cruise Line](https://disneycruise.disney.go.com/) ship pages (distinct copy per hull) |
| oslo-norway | [Port of Oslo](https://www.oslohavn.no/en/), [Visit Oslo](https://www.visitoslo.com/en/), [Ruter](https://ruter.no/en), [MUNCH](https://www.munchmuseet.no/en/), [National Museum](https://www.nasjonalmuseet.no/en/) |

## Regeneration proof

- Ships: `node scripts/regenerate-ship-editorial.js queen-mary-2` → **0 output files changed**; QA word count unchanged.
- Oslo: `apply-tier-a-held-editorial.js` deletes stale `ports/oslo-norway/index.html` before regen so port preserve layer does not block **noindex→index**; fresh page emits `index, follow`.

## Phase 3 — flip

- **Allowlist:** +9 ships, +1 port (`oslo-norway`) → 44 ships / 14 ports in `data/catalog-index-allowlist.json`.
- **Sitemap:** **186 → 196** (+10 URLs, **0 removed**). Added locs:
  - `/ships/disney-dream/`, `disney-fantasy/`, `disney-magic/`, `disney-wonder/`, `harmony-of-the-seas/`, `msc-world-europa/`, `queen-mary-2/`, `star-of-the-seas/`, `wonder-of-the-seas/`
  - `/ports/oslo-norway/`
- **Internal links:** No hub redesign; held ships already linked from `/ships/` directory; Oslo from port catalogue.

## Tests (post-change)

| Test | Result |
|------|--------|
| `node scripts/test-seo-remediation.js` | Pass |
| `node scripts/test-sitemap-indexability.js` | Pass |
| `npm run test:ci-channels` | Fail (pre-existing qa-evidence inventory) |

## Decisions without Sharan

- Oslo port regen: remove existing HTML before `regenerate-port-pages` when graduating (documented in `apply-tier-a-held-editorial.js`) because `mergePublishedPortHtmlPreservation` blocks noindex→index.
- Star paragraph edit: avoid dangling “about.” sentence tail rejected by `cleanPortCopy`.
- CI sitemap count assertions: **196** in `.github/scripts/test-port-day-planner.js` and `test-blog-structured-text.js`.

## Risks

- Subagent-drafted prose should get Saili fact spot-check (especially Star deployment, Disney distinctions, QM2 liner specifics).
- Oslo 844 QA words is above gate but thinner than ships; margin is smaller if QA methodology tightens.

## Next step for Sharan / Saili

Review this report + diff on `fix/noindex-tier-a-ships`, then approve **merge and deploy** (not done in this task).