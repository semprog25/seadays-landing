'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { escapeHtml } = require('./lib/portGuideSections');
const { containsInternalResearchLeak } = require('./lib/publicGuideCopySanitize');
const {
  extractCanonicalHref,
  extractJsonLdScriptTagByType,
  extractRobotsContent,
  refreshPreservedPortAnswers,
} = require('./lib/publishedPortHtmlPreserve');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { byAppPortId: { mumbai } } = JSON.parse(read('data/public-port-guides.json'));
const overrides = JSON.parse(read('data/landing-cruise-content-overrides.json'));
const html = read('ports/mumbai-india/index.html');
const canonical = 'https://seadays.app/ports/mumbai-india/';
const readJsonLd = (type) => {
  const script = extractJsonLdScriptTagByType(html, type);
  assert.ok(script, type);
  return JSON.parse(script.replace(/^<script[^>]*>|<\/script>$/g, ''));
};

assert.equal(extractCanonicalHref(html), canonical);
assert.equal(extractRobotsContent(html), 'noindex, follow');
assert.ok(!read('sitemap.xml').includes('<loc>' + canonical + '</loc>'));
assert.equal(mumbai.researchImport.owner_indexing_authorized, false);
assert.equal(mumbai.politics.visaRequirements, '');
assert.equal(mumbai.politics.entrySourceUrl, 'https://indianvisaonline.gov.in/evisa/');

const lead = mumbai.portInfo.description;
assert.ok(html.includes('<p class="pg-prose pg-lead-guide">' + escapeHtml(lead) + '</p>'));
const destination = readJsonLd('TouristDestination');
assert.equal(destination.description, lead);
assert.equal(destination.url, canonical);

const meta = escapeHtml(overrides.ports['mumbai-india'].metaDescription);
for (const attribute of ['name="description"', 'property="og:description"', 'property="twitter:description"']) {
  assert.ok(html.includes(attribute + ' content="' + meta + '"'), attribute);
}

const entry = html.match(/<section\b[^>]*id="entry-requirements"[^>]*>[\s\S]*?<\/section>/i)?.[0];
assert.ok(entry);
const entryAnswer = mumbai.politics.entryRequirements;
assert.equal(entry.split(escapeHtml(entryAnswer)).length - 1, 1);
assert.ok(entry.includes('href="' + mumbai.politics.entrySourceUrl + '"'));

const faq = readJsonLd('FAQPage');
assert.deepEqual(faq.mainEntity.map(({ name }) => name), [
  'What transport options are available from the Mumbai cruise port?',
  'What are the entry or visa requirements for Mumbai?',
  'When is the best time to visit Mumbai on a cruise?',
]);
const entryItems = faq.mainEntity.filter(({ name }) => /entry or visa/i.test(name));
assert.equal(entryItems.length, 1);
assert.equal(entryItems[0].acceptedAnswer.text, entryAnswer);
for (const item of faq.mainEntity) {
  assert.ok(html.includes('<h3>' + escapeHtml(item.name) + '</h3><p>' + escapeHtml(item.acceptedAnswer.text) + '</p>'));
}

const passengerHtml = html.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
assert.ok(passengerHtml);
assert.ok(!containsInternalResearchLeak(passengerHtml.replace(/<[^>]*>/g, ' ')));
assert.doesNotMatch(html, /\bunverified\b|oversize LOA|9\.75 m|50,000 tons|visa required for most/i);
assert.equal(refreshPreservedPortAnswers(html), html, 'preservation must retain the official link and FAQ parity');

console.log('Mumbai pilot: source, entry link, visible and structured FAQ, metadata, source hygiene and indexing parity PASS');
