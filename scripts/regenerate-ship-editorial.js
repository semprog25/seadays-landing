#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  applyShipContentOverride,
  loadLandingCruiseContentOverrides,
} = require('./lib/landingCruiseContentOverrides');
const { buildShipEditorialOverview } = require('./lib/seoShipPortPages');
const { extractCanonicalHref, extractJsonLdScriptTagByType } = require('./lib/publishedPortHtmlPreserve');
const { isNoindexHtml, isRedirectStubHtml } = require('./lib/sitemapIndexability');

const ROOT = path.join(__dirname, '..');
const KEY_FACTS = '      <h2>Key facts</h2>';
const EDITORIAL_BLOCK = /      <h2>(?:Overview|Onboard planning)<\/h2><article class="seo-body">[\s\S]*?<\/article>\n/g;

function regenerateShipEditorial(html, slug, override) {
  const canonical = `https://seadays.app/ships/${slug}/`;
  const schemaTag = extractJsonLdScriptTagByType(html, 'WebPage');
  if (!schemaTag || isNoindexHtml(html) || isRedirectStubHtml(html)) {
    throw new Error(`Ship page is not eligible for this editorial release: ${slug}`);
  }
  const schema = JSON.parse(schemaTag.replace(/^<script[^>]*>|<\/script>$/g, ''));
  // The Solstice subject is not a Product. Verify its operator against the
  // published key facts and the page title instead of reading Product.brand.
  let cruiseLine = schema.about?.brand?.name;
  if (slug === 'celebrity-solstice' && schema.about?.['@type'] === 'Thing') {
    const lines = [...html.matchAll(/<dt>Cruise line<\/dt><dd>([^<]+)<\/dd>/g)];
    cruiseLine = lines.length === 1 && lines[0][1] === 'Celebrity Cruises' &&
      schema.about.name === 'Celebrity Solstice' && !schema.about.brand &&
      schema.name === 'Celebrity Solstice Cruise Ship Guide | Celebrity Cruises'
      ? lines[0][1] : null;
  }
  if (extractCanonicalHref(html) !== canonical || schema.url !== canonical ||
      schema.about?.url !== canonical || !schema.about.name || !cruiseLine ||
      html.indexOf(KEY_FACTS) === -1 || html.indexOf(KEY_FACTS) !== html.lastIndexOf(KEY_FACTS)) {
    throw new Error(`Unexpected published ship layout or identity for ${slug}`);
  }
  const ship = applyShipContentOverride({
    slug,
    name: schema.about.name,
    cruise_line: cruiseLine,
  }, override);
  const editorial = buildShipEditorialOverview(ship);
  if (!editorial) throw new Error(`No reviewed editorial overview for ${slug}`);
  const previous = [...html.matchAll(EDITORIAL_BLOCK)];
  if (previous.length > 1 || (previous.length === 1 && !html.includes(previous[0][0] + KEY_FACTS))) {
    throw new Error(`Unexpected overview placement for ${slug}`);
  }
  schema.description = editorial.description;
  const updatedSchemaTag = `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`;
  return html
    .replace(EDITORIAL_BLOCK, '')
    .replace(KEY_FACTS, () => `      ${editorial.html}\n${KEY_FACTS}`)
    .replace(schemaTag, () => updatedSchemaTag);
}

function main() {
  const overrides = loadLandingCruiseContentOverrides().ships;
  const reviewedSlugs = Object.keys(overrides).filter((slug) => overrides[slug].editorialOverview);
  const slugs = process.argv.length > 2 ? process.argv.slice(2) : reviewedSlugs;
  if (!slugs.length || new Set(slugs).size !== slugs.length) throw new Error('Expected distinct editorial ship slugs');
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  // Validate and render the complete batch before writing any file.
  const pages = slugs.map((slug) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !reviewedSlugs.includes(slug) ||
        !sitemap.includes(`<loc>https://seadays.app/ships/${slug}/</loc>`)) {
      throw new Error(`Ship has no reviewed editorial overview in the indexable cohort: ${slug}`);
    }
    const filename = path.join(ROOT, 'ships', slug, 'index.html');
    const before = fs.readFileSync(filename, 'utf8');
    return { filename, before, after: regenerateShipEditorial(before, slug, overrides[slug]) };
  });
  const changed = pages.filter(({ before, after }) => before !== after);
  for (const { filename, after } of changed) fs.writeFileSync(filename, after);
  console.log(`Rendered ${pages.length} reviewed ship profiles, ${changed.length} output files changed`);
}

if (require.main === module) main();
module.exports = { regenerateShipEditorial };
