'use strict';

const assert = require('node:assert/strict');

const text = el => el.text.trim().replace(/\s+/g, ' ');

// Input comes from a reviewed catalogue overlay, never from a count of cards.
// A port authority may report a total without naming every building. In that
// case a mixed directory can describe its coverage but cannot claim completeness.
function terminalFact(inventory) {
  const { total, cards, official, source } = inventory;
  assert(Number.isSafeInteger(total) && total > 0, 'Invalid official total');
  const url = new URL(source.url);
  assert(url.protocol === 'https:' && !url.username && !url.password &&
    /^[a-f0-9]{64}$/.test(source.sha256) && /^\d{4}-\d\d-\d\d$/.test(source.checked) &&
    new Date(source.checked).toISOString().slice(0, 10) === source.checked, 'Invalid terminal evidence');
  assert(cards.length && new Set(cards.map(c => c.title)).size === cards.length, 'Duplicate or empty cards');
  const ids = new Set();
  for (const card of cards) {
    assert(['terminal', 'pier'].includes(card.kind) && card.title.trim() && card.id.trim());
    const key = card.kind + ':' + card.id;
    assert(!ids.has(key), 'Repeated terminal or pier');
    ids.add(key);
  }
  const terminals = cards.filter(c => c.kind === 'terminal');
  assert(terminals.length <= total, 'More terminal cards than buildings');
  if (official) {
    assert(official.length === total && new Set(official).size === total &&
      official.every(id => typeof id === 'string' && id.trim() === id && id), 'Incomplete official inventory');
    assert(terminals.every(c => official.includes(c.id)), 'Unlisted terminal');
  }
  if (cards.length !== terminals.length) {
    return ['Cruise terminals', total + ' buildings · ' + cards.length + ' selected terminal and pier guides'];
  }
  assert(official, 'A terminal directory needs verified identities');
  if (cards.length < total) return ['Cruise terminals', total + ' listed · ' + cards.length + ' covered here'];
  return ['Cruise terminals', total + ' listed · all covered here'];
}

function checkCoverage(dom, inventory) {
  const facts = dom.querySelectorAll('#quick-facts dt').filter(dt => /terminal/i.test(text(dt)));
  const cards = dom.querySelectorAll('#getting-there .pg-terminal-card');
  if (!inventory && !facts.length && !cards.length) return;
  assert.equal(facts.length, 1, 'Expected one terminal coverage label');
  const values = facts[0].parentNode.querySelectorAll('dd');
  assert.equal(values.length, 1, 'Expected one coverage value');
  const actual = [text(facts[0]), text(values[0])];
  if (!inventory) {
    assert(cards.length, 'Unverified terminal total');
    assert.deepEqual(actual, ['Selected terminal guides', String(cards.length)], 'Unverified terminal total');
    return;
  }
  assert.deepEqual(actual, terminalFact(inventory), 'Misleading terminal count or coverage');
  assert.deepEqual(cards.map(c => {
    const titles = c.querySelectorAll('.pg-terminal-card-title');
    assert.equal(titles.length, 1, 'Missing or ambiguous terminal title');
    return text(titles[0]);
  }), inventory.cards.map(c => c.title), 'Card inventory drift');
  assert(dom.querySelectorAll('[data-research] a').some(a => a.getAttribute('href') === inventory.source.url),
    'Missing official terminal citation');
}

module.exports = { checkCoverage, terminalFact };
