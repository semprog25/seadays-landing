'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const legacyReportStems = [
  'PR81_FINAL_REVIEW',
  'STAGE44_BLOCKER_DIAGNOSIS',
  'STAGE49_RELEASE_REVIEW',
  'STAGE50_BUNDLE_RECONCILIATION',
  'STAGE50_GATEWAY_FACT_CHECK',
  'STAGE50_RELEASE_DECISION',
  'STAGE51_PHU_MY_FACTUAL',
  'STAGE53_RELEASE_REVIEW',
  'STAGE54_EXCLUSION_RECONCILIATION',
  'STAGE54_GATEWAY_REVIEW',
  'STAGE54_RELEASE_DECISION',
  'STAGE55_SCOPE_DECISION',
  'STAGE59_TRIESTE_FACTUAL_CLEARANCE',
  'STAGE59_TRIESTE_POLICY_EXCEPTION',
  'STAGE60_TRIESTE_POLICY_CLEARANCE',
  'STAGE61_BULK_50_RELEASE',
  'STAGE62_NEEDS_REVIEW_25_REPORT',
  'STAGE63_50_PORT_REPORT',
  'data/reports/PHASE_1_CORRECTION_PASS_REPORT',
  'data/reports/PHASE_1_PORT_CORRECTION_REPORT',
  'data/reports/PORT_GUIDE_COMPLETENESS_AUDIT',
  'data/reports/PORT_MAPPING_AUDIT',
]

const internalPaths = [
  'docs',
  'memory-bank',
  'AGENTS.md',
  'AGENTS.html',
  'data/blog-body-overrides',
  'scripts/lib/directorySearch.js',
  'scripts/lib/blogRecommendations.js',
  'blog-content-batch-29-seo-2026.md',
  'blog-content-batch-29-seo-2026.html',
  'data/publish-gate-index-restore-manifest.json',
  'research/ports/v2026-11-09-repair48/README.md',
  'research/ports/v2026-11-09-repair48/index.html',
  ...legacyReportStems.flatMap(stem => [`${stem}.md`, `${stem}.html`]),
]

function validatePagesInternalDocs(siteDir) {
  assert.ok(fs.statSync(siteDir).isDirectory(), `Expected a Pages output directory at ${siteDir}`)
  for (const entry of internalPaths) {
    assert.ok(!fs.existsSync(path.join(siteDir, entry)), `${entry} must not be served from Pages`)
  }
}

if (require.main === module) {
  const siteDir = process.env.SEADAYS_PAGES_SITE_DIR || path.join(__dirname, '../..', '_site')
  validatePagesInternalDocs(siteDir)
  console.log('validate-pages-internal-docs PASS')
}

module.exports = { validatePagesInternalDocs }
