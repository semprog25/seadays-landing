'use strict';

const assert = require('node:assert/strict');

const visibleText = el => {
  if (el.nodeType === 3) return el.text;
  if (el.nodeType !== 1) return '';
  if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName) || el.hasAttribute('hidden') ||
      el.getAttribute('aria-hidden') === 'true') return '';
  return el.childNodes.map(visibleText).join('');
};
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

// A reviewed fact belongs to one visible block and its own attraction. A
// matching word in a heading, recommendation, another museum or JSON-LD
// must not satisfy the check. Source and copy changes require joint review.
function checkPractical(dom, rules) {
  const links = new Set(dom.querySelectorAll('[data-research] a').map(a => a.getAttribute('href')));
  for (const { selector, subject, required, sources } of rules) {
    assert(normalize(subject) && required.length && sources.length, 'Incomplete practical rule');
    const matches = dom.querySelectorAll(selector).filter(el =>
      !el.closest('[hidden],[aria-hidden="true"]') && normalize(visibleText(el)).includes(normalize(subject)));
    assert.equal(matches.length, 1, 'Missing or ambiguous guidance for ' + subject);
    const block = normalize(visibleText(matches[0]));
    for (const phrase of required) {
      const term = normalize(phrase);
      // Avoid matching a truncated address or a shorter number in a longer one.
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      assert(term && new RegExp('(^|[^\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'u').test(block),
        'Missing practical detail for ' + subject + ' — ' + phrase);
    }
    for (const url of sources) {
      assert(new URL(url).protocol === 'https:' && links.has(url), 'Missing reviewed citation for ' + subject);
    }
  }
}

function checkPrimaryBadges(original, candidate) {
  const selector = '#getting-there .pg-terminal-card';
  const titles = new Map();
  for (const [dom, baseline] of [[original, true], [candidate, false]]) {
    for (const card of dom.querySelectorAll(selector)) {
      const badges = card.querySelectorAll('.pg-pill,summary span').filter(el =>
        normalize(el.text) === 'primary');
      if (!badges.length) continue;
      const headings = card.querySelectorAll('.pg-terminal-card-title');
      assert.equal(headings.length, 1, 'Ambiguous Primary terminal');
      const title = normalize(headings[0].text);
      assert(title && badges.length === 1, 'Invalid Primary terminal badge');
      const id = normalize(card.getAttribute('data-terminal-id') || card.getAttribute('data-terminal-slug') || '');
      if (baseline) {
        assert(!titles.has(title), 'Ambiguous Primary terminal');
        titles.set(title, id);
      } else {
        const previous = titles.get(title);
        assert(titles.delete(title) && (!previous || previous === id),
          'Unsupported Primary badge on new or reclassified terminal');
      }
    }
  }
}

function checkGuide(original, candidate, route) {
  const policies = require('./practical-rules.json');
  checkPrimaryBadges(original, candidate);
  if (Object.hasOwn(policies, route)) checkPractical(candidate, policies[route]);
}

module.exports = { checkGuide, checkPractical, checkPrimaryBadges };
