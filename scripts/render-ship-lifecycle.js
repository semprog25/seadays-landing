'use strict';
// Hand-written guide. Refresh only the three delimited regions, never the catalogue.
const fs = require('node:fs');
const path = require('node:path');
const { render } = require('./lib/shipLifecycle');
const slug = 'seven-seas-prestige';
const file = path.join(__dirname, '..', 'ships', slug, 'index.html');
function refresh(html) {
  const parts = render(slug);
  if (!parts.body.includes('<table>')) throw Error('Review the maiden itinerary before retiring the preview');
  for (const [name, content] of Object.entries(parts)) {
    const start = '<!-- lifecycle:' + name + ' -->';
    const end = '<!-- /lifecycle:' + name + ' -->';
    if (html.split(start).length !== 2 || html.split(end).length !== 2 || html.indexOf(end) < html.indexOf(start)) {
      throw Error('Expected a single lifecycle slot for ' + name);
    }
    html = html.slice(0, html.indexOf(start) + start.length) + content + html.slice(html.indexOf(end));
  }
  return html;
}
if (require.main === module) {
  const before = fs.readFileSync(file, 'utf8');
  const after = refresh(before);
  if (process.argv.includes('--check')) require('node:assert/strict').equal(after, before);
  else if (before !== after) fs.writeFileSync(file, after);
}
module.exports = { refresh };
