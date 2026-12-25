# Tier B overnight report (2025-12-25)

## Verdict

**20 ports graduated** (flip-only): QA already passed on existing public port guides; allowlist + fresh `index, follow` HTML + additive sitemap.  
**Not merged or deployed** — branch `fix/noindex-tier-b-batch1` for morning review.

## Census

- **629** noindex catalogue pages (ships + ports, excl. allowlist, redirect stubs, aliases).
- **Baseline sitemap:** 196 (production post PR #266).
- **Top-40 list:** committed in `data/tier-b-census.json` and `PROGRESS.md` (ranked by visible word count).

## Graduated pages (baseline → final words, overlap)

All **flip-only** (no new editorial module sentences); overlap **0%** new copy vs prior branch state.

| Batch | Port | Baseline | Final | QA |
|-------|------|----------|-------|-----|
| 1 | cozumel-mexico | 1126 | 1126 | pass |
| 1 | istanbul-turkey | 1109 | 1109 | pass |
| 1 | barcelona-spain | 1072 | 1072 | pass |
| 1 | dubai-united-arab-emirates | 1034 | 1034 | pass |
| 1 | doha-qatar | 982 | 982 | pass |
| 2 | abu-dhabi-united-arab-emirates | 974 | 974 | pass |
| 2 | hamburg-germany | 967 | 967 | pass |
| 2 | copenhagen-denmark | 966 | 966 | pass |
| 2 | amsterdam-netherlands | 906 | 906 | pass |
| 2 | santorini-greece | 901 | 901 | pass |
| 3 | marigot-st-maarten | 898 | 898 | pass |
| 3 | nassau-bahamas | 896 | 896 | pass |
| 3 | beirut-lebanon | 886 | 886 | pass |
| 3 | marseille-provence-france | 881 | 881 | pass |
| 3 | genoa-italy | 872 | 872 | pass |
| 4 | southampton-united-kingdom | 862 | 862 | pass |
| 4 | dubrovnik-croatia | 856 | 856 | pass |
| 4 | vigo-spain | 837 | 837 | pass |
| 4 | malaga-spain | 834 | 834 | pass |
| 4 | aruba-oranjestad-aruba | 816 | 816 | pass |

**Sources:** existing `public-port-guides.json` / port overrides on disk (no fabricated claims added this run).

## Held (not flipped)

| Slug | Reason |
|------|--------|
| dammam-saudi-arabia | QA fail: literal `undefined` in HTML (825 words) |

## Sitemap

- **196 → 216** (+20 URLs, **0 removed**).
- All 20 new locs are allowlisted ports with `index, follow` on disk.

## Tests

- `node scripts/test-seo-remediation.js` — pass (barcelona now index; `nice-france` noindex exemplar).
- `node scripts/test-sitemap-indexability.js` — pass.
- `test:ci-channels` / qa-evidence — **pre-existing fail** (unchanged, not fixed).

## Tooling added

- `scripts/tier-b-census.js`
- `scripts/tier-b-qa-page.js`
- `scripts/tier-b-flip-batch.js`

## Next step (morning)

1. Saili spot-check 2–3 flipped ports on branch artifact (word count + berth/transport sections).
2. Sharan merge + deploy **once** (single PR).
3. Monitor GSC for 36 Tier A+B indexable catalogue pages over 3–7 days.
4. **Do not** request AdSense review until top-100 ports programme milestone.