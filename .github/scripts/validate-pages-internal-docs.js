'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const siteDir = process.env.SEADAYS_PAGES_SITE_DIR || path.join(__dirname, '../..', '_site')
const rootEntries = fs.readdirSync(siteDir)

for (const name of ['docs', 'memory-bank', 'AGENTS.md', 'AGENTS.html']) {
  assert.ok(!rootEntries.includes(name), `${name} must not be served from Pages`)
}

console.log('validate-pages-internal-docs PASS')
