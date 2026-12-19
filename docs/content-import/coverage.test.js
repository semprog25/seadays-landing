'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { parse } = require('node-html-parser');
const { checkCoverage, terminalFact } = require('./coverage');
const { selectBatch } = require('./batch');
const { sourcesFor } = require('./review');

const source = { url: 'https://port.example/directory', checked: '2024-02-29', sha256: 'a'.repeat(64) };
const cards = ['A', 'B'].map(id => ({ id, kind: 'terminal', title: 'Terminal ' + id }));
const inventory = { total: 3, official: ['A', 'B', 'C'], source, cards };
function page([label, value], items = cards, link = source.url) {
  return parse('<section id="quick-facts"><dl><div><dt>' + label + '</dt><dd>' + value +
    '</dd></div></dl></section><section id="getting-there">' +
    items.map(c => '<details class="pg-terminal-card"><span class="pg-terminal-card-title">' +
      c.title + '</span></details>').join('') + '</section><aside data-research><a href="' + link +
    '">Directory</a></aside>');
}

test('reject a partial inventory described as an official total', () => {
  const fact = ['Cruise terminals', '3 listed · 2 covered here'];
  assert.deepEqual(terminalFact(inventory), fact);
  checkCoverage(page(fact), inventory);
  for (const bad of [['Terminals', '2'], ['Cruise terminals', '3 listed · all covered here']]) {
    assert.throws(() => checkCoverage(page(bad), inventory), /Misleading/);
  }
});

test('match actual cards and identities even if the counts agree', () => {
  const full = { ...inventory, total: 2, official: ['A', 'B'] };
  const fact = ['Cruise terminals', '2 listed · all covered here'];
  checkCoverage(page(fact), full);
  assert.throws(() => checkCoverage(page(fact, cards.slice(1)), full), /drift/);
  assert.throws(() => checkCoverage(page(fact, [...cards].reverse()), full), /drift/);
  assert.throws(() => terminalFact({ ...full, official: ['A', 'C'] }), /Unlisted/);
  assert.throws(() => terminalFact({ ...full, official: ['A', 'A'] }), /Incomplete/);
  assert.throws(() => terminalFact({ ...full, cards: [cards[0], { ...cards[1], id: 'A' }] }), /Repeated/);
});

test('pier references cannot inflate building coverage', () => {
  const mixed = { total: 2, source, cards: [cards[0], { title: 'Pier 2', id: '2', kind: 'pier' }] };
  const fact = ['Cruise terminals', '2 buildings · 2 selected terminal and pier guides'];
  checkCoverage(page(fact, mixed.cards), mixed);
  assert.throws(() => checkCoverage(page(['Cruise terminals', '2 listed · all covered here'], mixed.cards), mixed));
});

test('require an evidence record and the matching reader-facing citation', () => {
  assert.throws(() => checkCoverage(page(terminalFact(inventory), cards, 'https://other.example'), inventory), /citation/);
  for (const bad of [{ url: 'http://port.example' }, { checked: '2023-02-29' }, { sha256: '' }]) {
    assert.throws(() => terminalFact({ ...inventory, source: { ...source, ...bad } }));
  }
});

test('without an official total allow only a clearly labelled local guide count', () => {
  checkCoverage(parse('<section id="quick-facts"><dt>Port type</dt></section>'));
  checkCoverage(localGuide(mapped('Terminal A', 'a') + mapped('Terminal B', 'b')));
  assert.throws(() => checkCoverage(page(['Selected terminal guides', '3'])), /Unverified/);
  assert.throws(() => checkCoverage(page(['Terminals', '2'])), /Unverified/);
  assert.throws(() => checkCoverage(page(['Terminals', '0'], [])), /Unverified/);
});

const selected = ['Selected terminal guides', '2'];

function localGuide(markup, count = 2) {
  return parse('<section id="quick-facts"><dl><div><dt>Selected terminal guides</dt><dd>' +
    count + '</dd></div></dl></section><section id="getting-there">' + markup + '</section>');
}

function mapped(title, slug) {
  return '<details class="pg-terminal-card"><summary><span class="pg-terminal-card-title">' +
    title + '</span></summary><button data-terminal-map-slug="' + slug + '">Show on map</button></details>';
}

const miamiD = mapped('PortMiami Cruise Terminal D', 'portmiami-terminal-d');

test('two copies of Miami Terminal D cannot count as two local guides', () => {
  assert.throws(() => checkCoverage(localGuide(miamiD + miamiD)), /Duplicate/);
});

test('reject normalized title collisions even with distinct identities', () => {
  const other = mapped('  PORTMIAMI&nbsp; Cruise  Terminal ｄ ', 'another-slug');
  assert.throws(() => checkCoverage(localGuide(miamiD + other)), /Duplicate terminal title/);
});

test('reject repeated map identities even when titles differ', () => {
  const other = mapped('Different heading', '  PORTMIAMI-TERMINAL-D  ');
  assert.throws(() => checkCoverage(localGuide(miamiD + other)), /Duplicate terminal identity/);
});

test('reject missing, blank or ambiguous titles without an inventory', () => {
  for (const title of ['', '<span class="pg-terminal-card-title">&nbsp; </span>',
    '<span class="pg-terminal-card-title">First</span><span class="pg-terminal-card-title">Second</span>']) {
    assert.throws(() => checkCoverage(localGuide('<details class="pg-terminal-card" ' +
      'data-terminal-id="A">' + title + '</details>', 1)), /title/);
  }
});

test('reject absent or blank local identifiers', () => {
  assert.throws(() => checkCoverage(page(selected)), /identity/);
  assert.throws(() => checkCoverage(localGuide(mapped('Only guide', '   '), 1)), /identity/);
});

test('normalize reviewed titles independently from official IDs', () => {
  const renamed = [cards[0], { ...cards[1], title: ' terminal   a ' }];
  assert.throws(() => terminalFact({ ...inventory, cards: renamed }), /Duplicate terminal title/);
});

test('reject case-only collisions in the official register even outside selected cards', () => {
  assert.throws(() => terminalFact({ ...inventory, official: ['A', 'B', 'a'] }), /Incomplete/);
  assert.throws(() => terminalFact({ ...inventory, official: ['A', 'B', ' B '] }), /Incomplete/);
});

test('reject case and whitespace variants in reviewed card IDs, including mixed guides', () => {
  for (const id of ['a', ' A ', '  a  ']) {
    const mixed = [cards[0], { ...cards[1], id }, { id: '10', kind: 'pier', title: 'Pier 10' }];
    assert.throws(() => terminalFact({ total: 3, source, cards: mixed }), /Repeated/);
  }
});

test('photo title IDs and map slugs refer to the same identity across templates', () => {
  const photo = '<article class="pg-terminal-card"><h3 class="pg-terminal-card-title" ' +
    'id="pg-terminal-portmiami-terminal-d-title">Pier photo</h3>' +
    '<button data-terminal-map-slug="portmiami-terminal-d">Map</button></article>';
  checkCoverage(localGuide(photo, 1));
  assert.throws(() => checkCoverage(localGuide(photo + miamiD)), /Duplicate terminal identity/);
});

test('reject blank reviewed identities', () => {
  for (const id of [undefined, '', '  ']) {
    assert.throws(() => terminalFact({ ...inventory, cards: [{ ...cards[0], id }] }));
  }
});

test('reject duplicate explicit card attributes with different labels', () => {
  const tagged = (title, id) => '<details class="pg-terminal-card" data-terminal-id="' + id +
    '"><summary class="pg-terminal-card-title">' + title + '</summary></details>';
  assert.throws(() => checkCoverage(localGuide(tagged('One', 'x') + tagged('Two', ' X '))), /Duplicate/);
});

// Direct validation of new candidates, independent of the historical plan digest.
// The test registry is local to these fixtures. Use the actual batch host policy.
test('route-bound inventories and a local-only guide use the non-replay checks', () => {
  const miami = '/ports/miami-fl-united-states/';
  const piraeus = '/ports/athens-piraeus-greece/';
  const local = '/ports/galveston-tx-united-states/';
  const routes = new Map([[1, miami], [4, local], [7, piraeus]]);
  const rows = Array.from({ length: 20 }, (_, i) => ({
    priority: i + 1, route: routes.get(i + 1) || '/ports/fixture-' + i + '/',
    batch: 'P02', kind: 'ports', status: 'hold', publicationAllowed: false,
  }));
  const approvals = selectBatch(rows, 'CONTENT-003A',
    '70fc95266a4866bf9b9026e118e8040fb89dc4ef5f7518f68c4573396d0e86ed');
  const reviewed = new Map([
    [miami, {
      total: 10, official: ['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'V', 'J'],
      cards: ['D', 'A'].map(id => ({ id, kind: 'terminal', title: 'PortMiami Cruise Terminal ' + id })),
      source: { ...source, url: 'https://www.miamidade.gov/portmiami/directions-transportation.page' },
    }],
    [piraeus, {
      total: 3, official: ['A', 'B', 'C'],
      cards: ['A', 'B', 'C'].map(id => ({ id, kind: 'terminal', title: 'Piraeus Cruise Terminal ' + id })),
      source: { ...source, url: 'https://www.olp.gr/en/services-olp/cruise-terminal' },
    }],
  ]);
  const validate = (route, dom, evidence) => {
    const approval = approvals.find(a => a.row.route === route);
    sourcesFor([{ sources: ['authority'] }], {
      authority: { ...evidence, findings: 'Fixture', label: 'Authority' },
    }, approval.hosts);
    checkCoverage(dom, reviewed.get(route));
  };
  for (const [route, fixture] of reviewed) {
    const dom = page(terminalFact(fixture), fixture.cards, fixture.source.url);
    validate(route, dom, fixture.source);
    const wrongRoute = route === miami ? piraeus : miami;
    assert.throws(() => validate(wrongRoute, dom, fixture.source));
    assert.throws(() => validate(wrongRoute, dom, reviewed.get(wrongRoute).source), /coverage/);
    const alien = { ...fixture.source, url: 'https://www.miamidade.gov.example.org/terminals' };
    assert.throws(() => validate(route, page(terminalFact(fixture), fixture.cards, alien.url), alien));
  }
  const guide = localGuide(mapped('Terminal 10', 'ten') + mapped('Terminal 16', 'sixteen'));
  validate(local, guide, { ...source, url: 'https://www.portofgalveston.com/' });
  assert.throws(() => validate(local, guide, reviewed.get(miami).source));
});
