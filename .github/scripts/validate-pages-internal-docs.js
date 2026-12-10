'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const siteDir = process.env.SEADAYS_PAGES_SITE_DIR || path.join(__dirname, '../..', '_site')
const rootEntries = fs.readdirSync(siteDir)

for (const name of ['docs', 'memory-bank', 'AGENTS.md', 'AGENTS.html']) {
  assert.ok(!rootEntries.includes(name), `${name} must not be served from Pages`)
}

const newEditorialSource = 'data/blog-body-overrides/the-rise-of-digital-nomads-on-cruise-ships-hype-reality-and-wifi-economics.html'
assert.ok(!fs.existsSync(path.join(siteDir, newEditorialSource)), `${newEditorialSource} must not be served from Pages`)

console.log('validate-pages-internal-docs PASS')
