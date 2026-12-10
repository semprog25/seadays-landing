'use strict'

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

function validateFixture(t, files) {
  const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-pages-internal-docs-'))
  t.after(() => fs.rmSync(siteDir, { recursive: true, force: true }))
  for (const file of files) {
    const target = path.join(siteDir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, 'fixture')
  }
  const result = spawnSync(process.execPath, [path.join(__dirname, 'validate-pages-internal-docs.js')], {
    encoding: 'utf8',
    env: { ...process.env, SEADAYS_PAGES_SITE_DIR: siteDir },
  })
  if (result.error) throw result.error
  return result
}

for (const file of [
  'docs/editorial-quality-standard.md',
  'docs/nested/index.html',
  'memory-bank/activeContext.md',
  'memory-bank/activeContext.html',
  'AGENTS.md',
  'AGENTS.html',
]) {
  test(`blocks an artifact containing ${file}`, (t) => {
    const result = validateFixture(t, ['index.html', file])
    const [blockedEntry] = file.split('/')
    assert.equal(result.status, 1, result.stderr)
    assert.ok(result.stderr.includes(`${blockedEntry} must not be served from Pages`), result.stderr)
  })
}

test('accepts a clean artifact with similar public path names', (t) => {
  const result = validateFixture(t, ['index.html', 'docs-guide/index.html', 'memory-bank-guide/index.html'])
  assert.equal(result.status, 0, result.stderr)
})

for (const file of [
  'data/blog-body-overrides/the-rise-of-digital-nomads-on-cruise-ships-hype-reality-and-wifi-economics.html',
  'data/publish-gate-index-restore-manifest.json',
]) {
  test(`blocks an artifact containing ${file}`, (t) => {
    const result = validateFixture(t, ['index.html', file])
    assert.equal(result.status, 1, result.stderr)
    assert.ok(result.stderr.includes(`${file} must not be served from Pages`), result.stderr)
  })
}
