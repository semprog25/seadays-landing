'use strict';

const assert = require('node:assert/strict');
const { terminalFact } = require('./coverage');
const { sha } = require('./inventory');

const splitRoute = '/ports/venice-ravenna-trieste-italy/';

function splitBody(dom) {
  const links = dom.querySelectorAll('body > ul > li > a').map(a => a.getAttribute('href'));
  assert.deepEqual(links, ['/ports/ravenna-italy/', '/ports/trieste-italy/']);
  const paragraphs = dom.querySelectorAll('body > p');
  assert.equal(paragraphs.length, 2);
  assert(!dom.querySelector('main,script[type="application/ld+json"]'));
  return { lead: [paragraphs[0]] };
}

// Reviewed values live only in the private bundle. Even an approved domain
// cannot supply a different inventory, evidence revision or route binding.
function approvedOverlay(policy, route, overlay, evidence) {
  assert(overlay?.route === route && sha(JSON.stringify(overlay)) === policy.digest,
    'Unreviewed port overlay');
  const source = evidence[overlay.citation];
  assert(source && policy.hosts.has(new URL(source.url).host), 'Wrong port authority');
  const { url, sha256, checked } = source;
  assert.deepEqual({ url, sha256, checked }, overlay.source);
  if (overlay.official) {
    const inventory = { ...overlay.official, source: overlay.source, cards: overlay.cards };
    terminalFact(inventory);
    return inventory;
  }
}

// All offsets refer to the unchanged page, alongside the editorial edits.
// Only these text slots and local identities are eligible for private overrides.
function applyOverlay(dom, overlay, inventory, edits, change) {
  const facts = dom.querySelectorAll('#quick-facts dt');
  function fact(label) {
    const matches = facts.filter(dt => dt.text.trim() === label);
    assert.equal(matches.length, 1);
    const values = matches[0].parentNode.querySelectorAll('dd');
    assert.equal(values.length, 1);
    return [matches[0], values[0]];
  }
  change(fact('Getting to the city')[1], overlay.access);
  const cards = dom.querySelectorAll('#getting-there .pg-terminal-card');
  assert.equal(cards.length, overlay.cards.length);
  if (!cards.length) return;
  const coverage = inventory ? terminalFact(inventory) : ['Selected terminal guides', String(cards.length)];
  fact('Terminals').forEach((el, i) => change(el, coverage[i]));
  cards.forEach((card, i) => {
    const { id, title, metadata } = overlay.cards[i];
    assert(/^[a-z0-9-]+$/.test(id) && card.rawTagName === 'details' && !card.hasAttribute('data-terminal-id'));
    const start = card.range[0] + '<details'.length;
    edits.push({ start, end: start, value: ' data-terminal-id="' + id + '"' });
    change(card.querySelector('.pg-terminal-card-title'), title);
    const fields = card.querySelectorAll('.pg-meta');
    assert.equal(fields.length, metadata.length);
    fields.forEach((node, j) => change(node, metadata[j]));
  });
}

module.exports = { splitRoute, splitBody, approvedOverlay, applyOverlay };
