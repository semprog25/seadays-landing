'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { checkPractical, checkPrimaryBadges, checkGuide } = require('./practical');
const rules = require('./practical-rules.json');

const source = 'https://museum.example/visit';
const rule = { selector: 'li', subject: 'Museum', required: ['Quay 1', 'steep stairs'], sources: [source] };
const guide = (s, url = source) => parse('<ul>' + s + '</ul><aside data-research><a href="' +
  url + '">Visit</a></aside>');

test('preserve details and the exact source for the attraction that owns them', () => {
  const valid = '<li>Museum, Quay 1. Expect <em>steep</em> stairs.</li>';
  checkPractical(guide(valid), [rule]);
  for (const bad of [valid.replace('Quay 1', 'Quay 12'), valid + valid,
    '<li>Museum, Quay 1</li><li>Fort, steep stairs</li>',
    '<li>Museum, Quay 1<span hidden>steep stairs</span></li>',
    '<li hidden>Museum, Quay 1, steep stairs</li>',
    '<li>Museum, Quay 1<script>steep stairs</script></li>']) {
    assert.throws(() => checkPractical(guide(bad), [rule]), /Missing/);
  }
  assert.throws(() => checkPractical(guide(valid, source + '/other'), [rule]), /citation/);
});

test('each reviewed Amsterdam attraction requires its own access and location guidance', () => {
  const amsterdam = rules['/ports/amsterdam-netherlands/'];
  assert.equal(amsterdam.length, 5);
  for (const item of amsterdam) {
    const markup = '<section id="things-to-do"><li>' + item.subject + '. ' +
      item.required.join('. ') + '</li></section><aside data-research>' +
      item.sources.map(url => '<a href="' + url + '">Source</a>').join('') + '</aside>';
    checkPractical(parse(markup), [item]);
    for (const detail of item.required) {
      assert.throws(() => checkPractical(parse(markup.replace(detail, '')), [item]), /Missing/);
    }
  }
});

const card = (title, role = 'Primary') => parse('<section id="getting-there">' +
  '<details class="pg-terminal-card"><summary><span class="pg-terminal-card-title">' +
  title + '</span><span class="pg-pill">' + role + '</span></summary></details></section>');

test('a Primary label cannot follow a reclassified terminal even when the row position is unchanged', () => {
  const first = card('Cruise building');
  first.querySelector('details').setAttribute('data-terminal-id', 'a');
  const second = card('Cruise building');
  second.querySelector('details').setAttribute('data-terminal-id', 'b');
  assert.throws(() => checkPrimaryBadges(first, second), /Unsupported/);
  for (const [from, to] of [['Levante area', 'Terminal A'], ['Valenciaport', 'TRASMED Passenger Terminal']]) {
    checkPrimaryBadges(card(from), card(to, ''));
    checkPrimaryBadges(card(from), card(from));
    assert.throws(() => checkPrimaryBadges(card(from), card(to, '  PRIMARY ')), /Unsupported/);
    assert.throws(() => checkPrimaryBadges(card(to, ''), card(to)), /Unsupported/);
  }
});

test('the practical registry is route bound and fails closed on a missing section', () => {
  const empty = parse('<main></main>');
  for (const route of Object.keys(rules)) assert.throws(() => checkGuide(empty, empty, route), /Missing/);
  checkGuide(empty, empty, '/ports/other/');
});
