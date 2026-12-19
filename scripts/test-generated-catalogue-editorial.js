'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('node-html-parser');
const { createCatalogueEditorialGuard } = require('./lib/generatedCatalogueEditorial');

const guides = require('../data/public-port-guides.json').byAppPortId;
const terminals = require('../data/public-port-terminals.json').byPortId;
const ships = require('../data/landing-cruise-content-overrides.json').ships;
const check = createCatalogueEditorialGuard(guides, terminals, ships);
const boston = 'ports/boston-ma-united-states/index.html';
const singapore = 'ports/singapore-singapore/index.html';
const breeze = 'ships/carnival-breeze/index.html';
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function edit(html, selector, text) {
  const page = parse(html);
  const target = page.querySelector(selector);
  assert.ok(target, selector);
  target.set_content(text);
  return page.toString();
}

function editSchema(html, type, change) {
  const page = parse(html);
  const script = page.querySelectorAll('script[type="application/ld+json"]')
    .find(node => JSON.parse(node.rawText)['@type'] === type);
  const record = JSON.parse(script.rawText);
  change(record);
  script.set_content(JSON.stringify(record));
  return page.toString();
}

test('reject changed shore plans, arrival guidance and visible or structured FAQ answers with the same cards', () => {
  const before = read(boston);
  for (const [selector, label] of [
    ['.pg-call-plan-body', /shorePlans/],
    ['#getting-there dd', /arrival/],
    ['.pg-qa-card p', /questions/],
  ]) {
    const after = edit(before, selector, 'Unreviewed replacement text.');
    assert.equal(parse(before).querySelectorAll(selector).length, parse(after).querySelectorAll(selector).length);
    assert.throws(() => check(boston, before, after), label);
  }
  const after = editSchema(before, 'FAQPage', record => { record.mainEntity[0].acceptedAnswer.text = 'Replaced.'; });
  assert.throws(() => check(boston, before, after), /faq/);
  assert.throws(() => check(boston, before, edit(after, '.pg-qa-card p', 'Replaced.')), /questions/);
  const terminalPage = read(singapore);
  assert.throws(() => check(singapore, terminalPage, edit(terminalPage, '.pg-terminal-card-title', 'Other terminal')), /terminals/);
});

test('accept a reviewed port edit and cover a newly recorded landing slug on its first generation', () => {
  const before = read(boston);
  const guide = structuredClone(guides.boston);
  guide.thingsToDo.shortCall += ' Reviewed plan revision.';
  guide.gettingThere.fromTerminal += ' Reviewed arrival revision.';
  guide.travelerQuestions[0].a += ' Reviewed answer revision.';
  let after = edit(before, '.pg-call-plan-body', guide.thingsToDo.shortCall);
  after = edit(after, '#getting-there dd', guide.gettingThere.fromTerminal);
  after = edit(after, '.pg-qa-card p', guide.travelerQuestions[0].a);
  after = editSchema(after, 'FAQPage', record => { record.mainEntity[0].acceptedAnswer.text = guide.travelerQuestions[0].a; });
  const reviewed = createCatalogueEditorialGuard({ boston: guide }, {}, {});
  reviewed(boston, before, after);
  assert.throws(() => reviewed(boston, before, edit(after, '.pg-qa-card p', guides.boston.travelerQuestions[0].a)), /questions/);

  guide.researchImport.landing_slug = 'new-reviewed-destination';
  const future = createCatalogueEditorialGuard({ newGuide: guide }, {}, {});
  const file = 'ports/new-reviewed-destination/index.html';
  future(file, '', after);
  assert.throws(() => future(file, '', before), /shorePlans/);
});

test('ship paragraphs and WebPage description follow the reviewed overview independently', () => {
  const before = read(breeze);
  const changedText = 'Unreviewed ship planning text.';
  assert.throws(() => check(breeze, before, edit(before, 'article.seo-body p', changedText)), /editorialOverview/);
  assert.throws(() => check(breeze, before, editSchema(before, 'WebPage', record => { record.description = changedText; })), /WebPage description/);
  const ship = structuredClone(ships['carnival-breeze']);
  ship.editorialOverview[0] += ' Reviewed planning revision.';
  const after = editSchema(edit(before, 'article.seo-body p', ship.editorialOverview[0]), 'WebPage',
    record => { record.description = ship.editorialOverview.join(' '); });
  createCatalogueEditorialGuard({}, {}, { 'carnival-breeze': ship })(breeze, before, after);
});

test('ignore equivalent inline markup, entities, indentation and unrelated page content', () => {
  const port = read(boston);
  const source = guides.boston.thingsToDo.shortCall;
  const formatted = edit(port, '.pg-call-plan-body', source.replace('Follow the', '\n <em>Follow</em>&nbsp;the'));
  check(boston, port, edit(formatted, 'footer', 'Updated footer.'));
  const ship = read(breeze);
  const overview = ships['carnival-breeze'].editorialOverview[0];
  const styled = edit(ship, 'article.seo-body p', overview.replace('sea day', '<strong>sea</strong>   day'));
  check(breeze, ship, edit(styled, 'footer', 'Updated footer.'));
});

test('voyage decisions survive publication with sources, return plans and matching sitemap entries', () => {
  const plans = require('../data/cruise-decision-guides.json');
  const { buildDecisionGuide } = require('./lib/cruiseDecisionGuides');
  const { isShipDetailIndexable } = require('./lib/adsenseIndexability');
  const map = read('sitemap.xml');
  assert.equal(buildDecisionGuide('unlisted-voyage', String), '');
  for (const [slug, plan] of Object.entries(plans)) {
    const ship = ships[slug];
    const route = (ship ? 'ships/' : 'ports/') + slug + '/';
    const html = read(route + 'index.html');
    const page = parse(html);
    const canonical = 'https://seadays.app/' + route;
    assert.equal(page.querySelector('link[rel=canonical]').getAttribute('href'), canonical);
    assert.equal(page.querySelectorAll('#trip-decision').length, 1, slug);
    const decision = page.querySelector('#trip-decision');
    assert.equal(decision.querySelector('h2').textContent, plan.heading);
    assert.deepEqual(decision.querySelectorAll('li').map(li => li.textContent), plan.steps);
    assert.deepEqual(decision.querySelectorAll('a').map(a => a.getAttribute('href')), plan.links.map(link => link[1]));
    assert.ok(plan.links.some(([, href]) => href.startsWith('https://')), slug);
    const indexed = page.querySelector('meta[name=robots]').getAttribute('content') === 'index, follow';
    assert.equal(map.includes('<loc>' + canonical + '</loc>'), indexed, slug);
    if (plan.awaitingIndexReview) assert.equal(indexed, false, slug);
    if (ship) {
      check(route + 'index.html', html, html);
      assert.equal(indexed, !plan.awaitingIndexReview && isShipDetailIndexable({ ...ship, slug }), slug);
      if (!ship.operatorSpecifications) continue;
      const { applyShipContentOverride } = require('./lib/landingCruiseContentOverrides');
      const fact = applyShipContentOverride({ slug }, ship);
      assert.ok(plan.links.some(link => link[1] === ship.operatorSpecifications.source));
      const data = page.querySelectorAll('script[type="application/ld+json"]').map(s => JSON.parse(s.rawText));
      const specs = data.find(record => record['@type'] === 'WebPage').about.additionalProperty;
      const expected = { 'Gross tonnage': fact.tonnage, 'Passenger capacity': fact.capacity, Length: fact.length, Beam: fact.beam };
      for (const [label, value] of Object.entries(expected)) {
        assert.equal(specs.find(prop => prop.name === label).value, value, slug + ' ' + label);
        const field = page.querySelectorAll('.seo-keyfacts dt').find(dt => dt.textContent === label);
        assert.ok(field.nextElementSibling.textContent.startsWith(value.toLocaleString('en-US')), label);
      }
    } else {
      assert.ok(page.querySelector('.port-jump a[href="#trip-decision"]'), slug);
      assert.ok(decision.textContent.includes(plan.example), slug);
    }
  }
});
