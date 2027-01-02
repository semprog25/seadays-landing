#!/usr/bin/env node
'use strict';

// Compatibility entry point. The sitemap describes published files, including
// the catalogue and reviewed website articles outside the current CMS feed.
const fs = require('node:fs');
const path = require('node:path');
const { buildSitemapXml } = require('./generateBlogs');
const { isSitemapEligible } = require('./lib/sitemapIndexability');
const { assertSitemapTransition } = require('./assert-generated-publication');

const root = path.join(__dirname, '..');
const file = path.join(root, 'sitemap.xml');
const { xml, count } = buildSitemapXml(root);
if (fs.existsSync(file)) {
  assertSitemapTransition(fs.readFileSync(file, 'utf8'), xml, url => isSitemapEligible(root, url));
}
fs.writeFileSync(file, xml);
console.log('Wrote sitemap.xml with', count, 'URLs');
