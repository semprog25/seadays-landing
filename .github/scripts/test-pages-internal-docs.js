'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { validatePagesInternalDocs } = require('./validate-pages-internal-docs')
const {
  reportsAndResearch,
  editorialSources,
} = require('../../qa-evidence/legacy-internal-packaging/removed-artifact-paths.json')

function makeFixture(t, files) {
  const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-pages-internal-docs-'))
  t.after(() => fs.rmSync(siteDir, { recursive: true, force: true }))
  for (const file of files) {
    const target = path.join(siteDir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, 'fixture')
  }
  return siteDir
}

for (const [file, blocked] of [
  ['docs/editorial-quality-standard.md', 'docs'],
  ['docs/nested/index.html', 'docs'],
  ['memory-bank/activeContext.md', 'memory-bank'],
  ['memory-bank/activeContext.html', 'memory-bank'],
  ['AGENTS.md', 'AGENTS.md'],
  ['AGENTS.html', 'AGENTS.html'],
  ['data/publish-gate-index-restore-manifest.json', 'data/publish-gate-index-restore-manifest.json'],
  ...reportsAndResearch.map(file => [file, file]),
  ...editorialSources.map(file => [file, file.startsWith('data/blog-body-overrides/') ? 'data/blog-body-overrides' : file]),
  ['data/blog-body-overrides/future-fragment.html', 'data/blog-body-overrides'],
  ['scripts/lib/directorySearch.js', 'scripts/lib/directorySearch.js'],
]) {
  test(`blocks an artifact containing ${file}`, (t) => {
    const siteDir = makeFixture(t, ['index.html', file])
    assert.throws(() => validatePagesInternalDocs(siteDir), {
      message: `${blocked} must not be served from Pages`,
    })
  })
}

test('allows public pages and data beside exact exclusions', (t) => {
  const siteDir = makeFixture(t, [
    'index.html',
    'docs-guide/index.html',
    'memory-bank-guide/index.html',
    'data/public-port-guides.json',
    'data/public-port-terminals.json',
    'data/reports/fact-cache/port-helsinki-finland.json',
    'data/reports/other-catalogue-data.json',
    'blog/the-rise-of-digital-nomads-on-cruise-ships-hype-reality-and-wifi-economics/index.html',
    'ports/helsinki-finland/index.html',
    'ports/halifax-ns-canada/index.html',
    'sitemap.xml',
  ])
  assert.doesNotThrow(() => validatePagesInternalDocs(siteDir))
})
