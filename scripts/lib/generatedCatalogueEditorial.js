'use strict';

const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { parse } = require('node-html-parser');
const { buildPhase1GuideHtml, cityLabel, collectPortFaqItems, hasRichThingsToDo } = require('./portGuideSections');
const { allPorts } = require('./appCruiseDataset');
const { buildSlugToAppPortIdMap, isProtectedEditorialGuide } = require('./publicPortGuideAdapter');
const { isPortSeoRedirectSlug } = require('./portSeoRedirects');
const { buildSeoPortRecords, buildShipEditorialOverview } = require('./seoShipPortPages');
const { applyShipContentOverride } = require('./landingCruiseContentOverrides');
const { shouldPreservePassengerEditorialBody } = require('./publishedPortHtmlPreserve');

const normalize = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const texts = (root, selector) => root.querySelectorAll(selector).map(node => normalize(node.textContent));

function structuredRecords(root, type) {
  return root.querySelectorAll('script[type="application/ld+json"]')
    .map(script => JSON.parse(script.rawText)).filter(record => record['@type'] === type);
}

function portCopy(root) {
  return {
    lead: texts(root, '.pg-lead-guide'),
    shorePlans: root.querySelectorAll('#things-to-do').map(section => ({
      text: normalize(section.structuredText),
      blocks: texts(section, 'p, li, h3'),
    })),
    arrival: texts(root, '#getting-there dt, #getting-there dd, #getting-there li'),
    terminals: root.querySelectorAll('#getting-there .pg-terminal-card').map(card =>
      card.querySelectorAll('.pg-terminal-card-title, .pg-terminal-card-desc, .pg-meta')
        .filter(node => !node.querySelector('button')).map(node => normalize(node.textContent))),
    questions: root.querySelectorAll('#traveler-questions .pg-qa-card').map(card => texts(card, 'h3, p')),
  };
}

function faqAnswers(root) {
  return structuredRecords(root, 'FAQPage').map(record => record.mainEntity.map(question =>
    [normalize(question.name), normalize(question.acceptedAnswer.text)]));
}

function assertPortEditorial(before, after, port, guide, terminals) {
  if (isPortSeoRedirectSlug(port.slug) || (!isProtectedEditorialGuide(guide) && !hasRichThingsToDo(guide))) {
    assert.ok(!shouldPreservePassengerEditorialBody(after, before, guide), 'Port call plans removed: ' + port.slug);
    return;
  }
  const candidate = parse(after);
  const actual = { ...portCopy(candidate), faq: faqAnswers(candidate) };
  const expected = portCopy(parse(buildPhase1GuideHtml({ port, guide, terminals })));
  const visible = new Set(expected.questions.map(([question]) => question));
  const faq = collectPortFaqItems(guide, cityLabel(port.name), port.slug)
    .filter(item => visible.has(normalize(item.q))).map(item => [normalize(item.q), normalize(item.a)]);
  expected.faq = faq.length ? [faq] : [];

  // Older published guides can contain preserved copy from an earlier renderer.
  // A changed editorial field must agree with today's source, even on a rebase.
  const authored = Array.isArray(guide.travelerQuestions);
  const prior = !authored && before && parse(before);
  const previous = prior && { ...portCopy(prior), faq: faqAnswers(prior) };
  for (const [field, value] of Object.entries(actual)) {
    if (previous && isDeepStrictEqual(value, previous[field])) continue;
    assert.deepEqual(value, expected[field], port.slug + ' ' + field);
  }
}

function shipOverview(root) {
  return root.querySelectorAll('h2').filter(heading => /^(Overview|Onboard planning)$/.test(normalize(heading.textContent)))
    .map(heading => {
      const body = heading.nextElementSibling;
      assert.ok(body?.tagName === 'ARTICLE' && body.classList.contains('seo-body'), 'Missing ship editorial body');
      return { heading: normalize(heading.textContent), text: normalize(body.structuredText), paragraphs: texts(body, 'p') };
    });
}

function assertShipEditorial(after, slug, override) {
  if (!override?.editorialOverview?.length) return;
  const page = parse(after);
  const records = structuredRecords(page, 'WebPage');
  assert.equal(records.length, 1, slug + ' WebPage');
  const [record] = records;
  const ship = applyShipContentOverride({ slug, name: record.about?.name, cruise_line: record.about?.brand?.name }, override);
  const expected = buildShipEditorialOverview(ship);
  assert.deepEqual(shipOverview(page), shipOverview(parse(expected.html)), slug + ' editorialOverview');
  assert.equal(normalize(record.description), normalize(expected.description), slug + ' WebPage description');
}

function createCatalogueEditorialGuard(guides, terminals, ships) {
  const ports = buildSeoPortRecords(allPorts);
  const bySlug = new Map(ports.map(port => [port.slug, port]));
  // A newly reviewed guide can precede the next bundled catalogue snapshot.
  for (const guide of Object.values(guides)) {
    const slug = guide.researchImport?.landing_slug;
    if (slug && !bySlug.has(slug)) bySlug.set(slug, { slug, name: guide.portName, country: guide.country });
  }
  const ids = buildSlugToAppPortIdMap([...bySlug.values()], null, guides);
  return (file, before, after) => {
    const match = /^(ports|ships)\/([^/]+)\/index\.html$/.exec(file);
    if (!match) return;
    const [, kind, slug] = match;
    if (kind === 'ships') return assertShipEditorial(after, slug, ships[slug]);
    const id = ids[slug];
    const port = { ...bySlug.get(slug), slug, appPortId: id };
    assertPortEditorial(before, after, port, guides[id], terminals[id] || []);
  };
}

module.exports = { createCatalogueEditorialGuard };
