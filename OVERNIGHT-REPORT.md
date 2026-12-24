# Overnight Report — noindex Tier A (2026-12-25)

## Verdict: **PARTIAL**

Durable catalogue robots allowlist is wired; **6 of 16** approved Tier A **ports** were indexed and added to the sitemap. **All 9 approved ships** and **Oslo** failed the ≥800-word QA gate and were **not** indexed. Nothing deployed, pushed, or submitted to Google/AdSense.

---

## Phase -1 — Setup evidence

| Item | Value |
|------|--------|
| Clone path | `/Users/sharanestone/Semprog/seadays-landing-overnight-2026-12-25` |
| Remote URL | `https://github.com/semprog25/seadays-landing.git` |
| `main` at clone | `d0008c7764aa51af3fe7541f5b733499d64fabfc` |
| Branch | `fix/noindex-tier-a` |

---

## Phase 0 — Source-of-truth verification (no implementation if stale)

| Check | Result |
|-------|--------|
| Remote | `semprog25/seadays-landing` ✓ |
| Branch / clean tree | `fix/noindex-tier-a`, clean at start ✓ |
| `sitemap.xml` `<loc>` count | **180** |
| Catalogue robots (`index, follow` / `noindex, follow`) | **42** indexed · **649** noindex · **19** legacy `noindex,follow` (no space) |
| Celebrity Solstice | `index, follow` ✓ |
| Haugesund | `index, follow` ✓ |
| Wonder of the Seas | `noindex, follow` ✓ |
| Rome (Civitavecchia) | `noindex, follow` ✓ (pre–Tier A flip) |
| Stale-tree STOP | **Not triggered** (not ~800 URLs; catalogue not bulk `index, follow`) |

### Baseline tests (`npm run test:ci-channels`)

| Run | Outcome |
|-----|---------|
| Before `npm ci` | **Failed** early: `Cannot find module 'node-html-parser'` |
| After `npm ci` | **Failed** at `scripts/test-editorial-copy.js`: `qa-evidence/**/preview-local-only.html` paths treated as unexpected (hundreds under `qa-evidence/`). **Pre-existing on fresh `main` clone.** |
| Targeted (this work) | `node scripts/test-seo-remediation.js` — **pass** (incl. new invariants). `node scripts/test-sitemap-indexability.js` — **4 pass**. |

**Conservative decision:** Recorded pre-existing `test:ci-channels` failure; did not delete or rewrite `qa-evidence/`.

---

## Phase 1 — Durable robots owner

**Commit:** `08d5b3ddb` — `feat(seo): durable catalog robots allowlist`

| File | Role |
|------|------|
| `data/catalog-index-allowlist.json` | Ships/ports allowed `index, follow` (from on-disk meta at generation) |
| `scripts/lib/catalogRobots.js` | `resolveShipRobotsMeta` / `resolvePortRobotsMeta` |
| `scripts/buildCatalogIndexAllowlist.js` | Regenerates allowlist from disk + sitemap cross-check |
| `scripts/lib/seoShipPortPages.js` | Generator uses allowlist (not `adsenseIndexability` length gates) |
| `scripts/test-seo-remediation.js` | Generator meta smoke test |

---

## Phase 2 — Tier A allowlist expansion

**Commit:** `ae16258c7` — `fix(seo): index Tier A flagship ships and ports`

**QA-first:** Ran `scripts/qa-tier-a-pages.js` before flipping (≥800 visible words, title/description/H1, FAQ, canonical).

**Robots census:** indexed catalogue pages **42 → 48** (+6); only these HTML files flipped to `index, follow`:

- `ports/rome-civitavecchia-italy/index.html`
- `ports/athens-piraeus-greece/index.html`
- `ports/naples-italy/index.html`
- `ports/stockholm-sweden/index.html`
- `ports/kiel-germany/index.html`
- `ports/palma-de-mallorca-spain/index.html`

Allowlist `ports` array updated to match (13 ports total).

**No Phase 3 revert commit** (failures were not flipped).

---

## Phase 3 — Tier A QA gate (per page)

| Slug | Kind | Flip? | Reason if held |
|------|------|-------|----------------|
| queen-mary-2 | ship | **No** | 593 words (<800) |
| wonder-of-the-seas | ship | **No** | 643 words |
| harmony-of-the-seas | ship | **No** | 646 words |
| star-of-the-seas | ship | **No** | 611 words |
| msc-world-europa | ship | **No** | 631 words |
| disney-fantasy | ship | **No** | 614 words |
| disney-wonder | ship | **No** | 601 words |
| disney-magic | ship | **No** | 648 words |
| disney-dream | ship | **No** | 623 words |
| rome-civitavecchia-italy | port | **Yes** | QA pass (1064 words) |
| athens-piraeus-greece | port | **Yes** | 936 words |
| naples-italy | port | **Yes** | 818 words |
| stockholm-sweden | port | **Yes** | 849 words |
| oslo-norway | port | **No** | 545 words |
| kiel-germany | port | **Yes** | 805 words |
| palma-de-mallorca-spain | port | **Yes** | 976 words |

**Conservative decision:** Did not index on reputation; copy expansion is out of scope tonight (no body edits beyond link placements).

---

## Phase 4 — Sitemap (additive only)

**Commit:** `65d57c5f1` — `fix(seo): add Tier A pages to sitemap (additive only)`

| Metric | Value |
|--------|--------|
| Command | `node scripts/generateBlogs.js --sitemap-only` |
| Baseline URLs | 180 |
| Final URLs | **186** |
| Added | 6 Tier A port URLs only (see diff below) |
| Removed | **0** |

Added URLs:

- `https://seadays.app/ports/athens-piraeus-greece/`
- `https://seadays.app/ports/kiel-germany/`
- `https://seadays.app/ports/naples-italy/`
- `https://seadays.app/ports/palma-de-mallorca-spain/`
- `https://seadays.app/ports/rome-civitavecchia-italy/`
- `https://seadays.app/ports/stockholm-sweden/`

---

## Phase 5 — Internal links

**Commit:** `a0896b22c` — `fix(seo): internal links for Prestige, Beachcomber and Tier A pages`

| From | To | Change |
|------|-----|--------|
| `/ships/` | `/ships/seven-seas-prestige/` | **New** “New & upcoming ships” `article-card` spotlight (static HTML + `buildShipsIndexHtml` template) |
| `/ships/` | `/ships/margaritaville-at-sea-beachcomber/` | Same spotlight |
| `/ports/` | Six flipped Tier A ports | **Already** linked via directory cards / crawl lists (no HTML change) |

Prestige/Beachcomber page URLs and body copy untouched.

---

## Phase 6 — Tests

**Commit:** `f161965ce` — `test(seo): allowlist, sitemap and noindex invariants`

- Extended `scripts/test-seo-remediation.js`: allowlist ↔ sitemap ↔ robots, tail `noindex`, Prestige/Beachcomber links on ships index.
- Re-synced `data/catalog-index-allowlist.json` via `node scripts/buildCatalogIndexAllowlist.js` after sitemap included new ports.
- Helper for future runs: `scripts/qa-tier-a-pages.js` (Tier A word-count gate).

**New failures introduced by this branch:** None on `test-seo-remediation` / `test-sitemap-indexability`.

---

## Decisions without Sharan (conservative)

1. **Indexed only QA-passing ports (6/16)** — ships need substantive copy work before indexing.
2. **`npm ci` in clone** — required to run tests; no new dependencies added to `package.json`.
3. **Left `test-editorial-copy` / full `test:ci-channels` red** — pre-existing `qa-evidence` inventory mismatch; not in scope to fix tonight.
4. **No catalogue regen** — targeted HTML + allowlist edits only; generator behavior proven by unit test.
5. **ads.txt** — unchanged (report only).

---

## Risks

- **Ship Tier A** remains noindex until pages reach ~800+ words; regen will **not** accidentally index them (allowlist).
- **Oslo** similarly thin for Tier A.
- **Pre-existing CI channel failure** may block merge until `test-editorial-copy` / `qa-evidence` policy is clarified.

---

## Morning review — suggested next steps

1. Review this branch: `fix/noindex-tier-a` in `/Users/sharanestone/Semprog/seadays-landing-overnight-2026-12-25`.
2. Decide whether to **expand ship/Oslo copy** (editorial) before flipping remaining Tier A.
3. Run full `npm run test:ci-channels` after any `qa-evidence` / editorial-copy decision.
4. If approved: merge, deploy landing, then Search Console / indexing actions ( **not done overnight** ).

---

**Explicit:** Nothing deployed, nothing pushed, no Google Search Console or AdSense review requests.