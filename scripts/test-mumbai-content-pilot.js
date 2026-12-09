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
const { byAppPortId: guides } = JSON.parse(read('data/public-port-guides.json'));
const overrides = JSON.parse(read('data/landing-cruise-content-overrides.json'));
const sitemap = read('sitemap.xml');
const indianSource = 'https://indianvisaonline.gov.in/evisa/';

function readJsonLd(html, type) {
  const script = extractJsonLdScriptTagByType(html, type);
  assert.ok(script, type);
  return JSON.parse(script.replace(/^<script[^>]*>|<\/script>$/g, ''));
}

const cases = [
  { slug: 'mumbai-india', id: 'mumbai', city: 'Mumbai', source: indianSource, portName: /Mumbai Seaport/ },
  { slug: 'chennai-india', id: 'chennai', city: 'Chennai', source: indianSource, portName: /Chennai Seaport/ },
  { slug: 'kochi-india', id: 'kochi', city: 'Kochi', source: indianSource, portName: /Cochin Seaport \(Kochi\)/ },
  {
    slug: 'shanghai-china',
    id: 'shanghai',
    city: 'Shanghai',
    source: 'https://en.nia.gov.cn/n147413/c160701/content.html',
    portName: /Shanghai visa-free/,
  },
];

for (const { slug, id, city, source, portName } of cases) {
  const guide = guides[id];
  const html = read('ports/' + slug + '/index.html');
  const canonical = 'https://seadays.app/ports/' + slug + '/';
  assert.equal(extractCanonicalHref(html), canonical);
  assert.equal(extractRobotsContent(html), 'noindex, follow');
  assert.ok(!sitemap.includes('<loc>' + canonical + '</loc>'));
  assert.equal(guide.politics.visaRequirements, '');
  assert.equal(guide.politics.entrySourceUrl, source);

  const destination = readJsonLd(html, 'TouristDestination');
  assert.equal(destination.url, canonical);
  const lead = guide.portInfo.description;
  assert.ok(html.includes('<p class="pg-prose pg-lead-guide">' + escapeHtml(lead) + '</p>'));
  assert.ok(destination.description.startsWith(lead));

  const customMeta = overrides.ports[slug]?.metaDescription;
  if (customMeta) {
    for (const attribute of ['name="description"', 'property="og:description"', 'property="twitter:description"']) {
      assert.ok(html.includes(attribute + ' content="' + escapeHtml(customMeta) + '"'), attribute);
    }
  }

  const entry = html.match(/<section\b[^>]*id="entry-requirements"[^>]*>[\s\S]*?<\/section>/i)?.[0];
  assert.ok(entry, slug);
  const entryAnswer = guide.politics.entryRequirements;
  assert.match(entryAnswer, portName);
  assert.equal(entry.split(escapeHtml(entryAnswer)).length - 1, 1);
  assert.ok(entry.includes('href="' + source + '"'));

  const faq = readJsonLd(html, 'FAQPage').mainEntity;
  const entryQuestion = 'What are the entry or visa requirements for ' + city + '?';
  const weatherQuestion = 'When is the best time to visit ' + city + ' on a cruise?';
  const transportQuestion = 'What transport options are available from the ' + city + ' cruise port?';
  assert.deepEqual(faq.map(({ name }) => name), id === 'chennai'
    ? [entryQuestion, weatherQuestion]
    : [transportQuestion, entryQuestion, weatherQuestion]);
  assert.equal(faq.find(({ name }) => name === entryQuestion).acceptedAnswer.text, entryAnswer);
  for (const { name, acceptedAnswer } of faq) {
    assert.ok(html.includes('<h3>' + escapeHtml(name) + '</h3><p>' + escapeHtml(acceptedAnswer.text) + '</p>'));
  }

  const passengerHtml = html.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
  assert.ok(passengerHtml, slug);
  assert.ok(!containsInternalResearchLeak(passengerHtml.replace(/<[^>]*>/g, ' ')));
  assert.doesNotMatch(html, /\bunverified\b|\bnot verified\b|oversize LOA|9\.75 m|50,000 tons|2,253 m|600 m|11 m draft|visa required for most|transit visa available/i);
  assert.equal(refreshPreservedPortAnswers(html), html, slug + ' preservation must keep the published answers');

  if (id === 'mumbai') {
    assert.equal(guide.researchImport.owner_indexing_authorized, false);
    assert.equal(destination.description, lead);
  }
  if (id === 'shanghai') {
    assert.match(entryAnswer, /two or more.+15 days.+Chinese travel agency.+the same ship/);
  } else {
    assert.match(entryAnswer, /approved e-Visa/);
  }

  console.log(slug + ': entry source, FAQ and JSON-LD parity, research wording and indexing PASS');
}
