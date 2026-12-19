'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { parse } = require('node-html-parser');
const { checkCoverage, terminalFact } = require('./coverage');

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
  checkCoverage(page(['Selected terminal guides', '2']));
  assert.throws(() => checkCoverage(page(['Selected terminal guides', '3'])), /Unverified/);
  assert.throws(() => checkCoverage(page(['Terminals', '2'])), /Unverified/);
  assert.throws(() => checkCoverage(page(['Terminals', '0'], [])), /Unverified/);
});
