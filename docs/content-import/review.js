'use strict';

const { splitRoute } = require('./port-review');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { sha, read } = require('./inventory');
const { extractCanonicalHref } = require('../../scripts/lib/publishedPortHtmlPreserve');

const host = 'https://seadays.app';
const primaryHosts = new Set([
  'www.miamidade.gov', 'www.portcanaveral.com', 'www.kennedyspacecenter.com',
  'www.royalcaribbean.com', 'www.carnival.com', 'www.fincantieri.com', 'www.faa.gov', 'wwwnc.cdc.gov',
]);
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const schemaType = { ports: 'TouristDestination', ships: 'WebPage', blog: 'Article' };

function checkRepetition(paragraphs) {
  const seen = new Set();
  for (const paragraph of paragraphs) {
    const tokens = norm(paragraph).split(' ');
    for (let i = 0; i + 10 <= tokens.length; i++) {
      const phrase = tokens.slice(i, i + 10).join(' ');
      assert(!seen.has(phrase), 'Repeated editorial passage: ' + phrase);
      seen.add(phrase);
    }
  }
}

// A hold can preserve a catalogue value without allowing it into new prose.
function checkHolds(holds, paragraphs, original, candidate) {
  assert(Array.isArray(holds) && holds.length, 'Missing pilot holds');
  const prose = norm(paragraphs.join(' '));
  for (const hold of holds) {
    assert(hold.reason.trim() && Array.isArray(hold.exclude) && hold.exclude.length && hold.status === 'hold', 'Incomplete hold');
    for (const term of hold.exclude) {
      assert(norm(term) && !prose.includes(norm(term)), 'Held claim in editorial copy: ' + term);
    }
    if (hold.preserve) {
      const count = original.split(hold.preserve).length - 1;
      assert(count > 0 && candidate.split(hold.preserve).length - 1 === count, 'Protected fact changed');
    }
  }
}

function sourcesFor(comparison, evidence, hosts = primaryHosts) {
  assert(comparison.every(c => Array.isArray(c.sources) && c.sources.length), 'Unattributed section');
  const ids = [...new Set(comparison.flatMap(c => c.sources).filter(id => id !== 'baseline'))];
  assert(ids.length, 'No primary evidence');
  const records = ids.map(id => {
    const source = evidence[id];
    assert(source && source.findings.trim() && source.label.trim(), 'Missing evidence: ' + id);
    const url = new URL(source.url);
    assert(url.protocol === 'https:' && hosts.has(url.host) && !url.username && !url.password);
    assert(/^[a-f0-9]{64}$/.test(source.sha256) && /^\d{4}-\d\d-\d\d$/.test(source.checked));
    assert.equal(new Date(source.checked).toISOString().slice(0, 10), source.checked);
    return source;
  });
  assert.equal(new Set(records.map(s => s.url)).size, ids.length, 'Duplicate citation');
  return records.sort((a, b) => a.checked < b.checked ? -1 : a.checked > b.checked ? 1 : 0);
}

function researchPanel(records, note) {
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.checked)) groups.set(record.checked, []);
    groups.get(record.checked).push('<a style="color:inherit;text-decoration:underline" href="' +
      escape(record.url) + '" rel="noopener noreferrer">' + escape(record.label) + '</a>');
  }
  const lines = [...groups].map(([date, links]) => {
    const label = new Date(date).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
    return '<div>Sources checked <time datetime="' + date + '">' + label + '</time></div>' +
      '<div>' + links.join(' · ') + '</div>';
  });
  return '<aside data-research aria-label="Research sources" style="border-top:1px solid currentColor;' +
    'margin:1.5rem 0;padding-top:.8rem;font-size:.9rem;line-height:1.7;overflow-wrap:anywhere">' +
    lines.join('') + (note ? '<div>' + escape(note) + '</div>' : '') + '</aside>';
}

function readingTime(body) {
  const count = (body.match(/[\p{L}\p{N}]+(?:[’'.,–-][\p{L}\p{N}]+)*/gu) || []).length;
  return { words: count, wordsPerMinute: 200, minutes: Math.max(1, Math.ceil(count / 200)) };
}

function checkDescription(schema, description, body) {
  assert(description && schema.description === description && body.includes(description), 'Stale structured description');
}

function pendingLinks(dom, route, records) {
  const redirects = new Map(records.filter(r => r.action === 'proposed-301').map(r => [r.route, r.target]));
  const found = [];
  for (const a of dom.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    const url = new URL(href, host + route);
    if (url.origin !== host || !redirects.has(url.pathname)) continue;
    const visited = new Set();
    let target = url.pathname;
    while (redirects.has(target)) {
      assert(!visited.has(target), 'Redirect cycle');
      visited.add(target);
      target = redirects.get(target);
    }
    if (target === route) found.push({ href, label: a.text.trim().replace(/\s+/g, ' '),
      placement: a.closest('.article-body') ? 'body' : a.classList.contains('more-card') ? 'card' : 'related' });
  }
  return found;
}

// Keep live links unchanged. Reconcile each occurrence with a future editorial action.
function checkLinks(dom, row, records, rules) {
  const found = pendingLinks(dom, row.route, records);
  assert.equal(found.length, rules.length, 'Unaccounted redirect self-link');
  return found.map((link, i) => {
    const rule = rules[i];
    assert(rule.reason.trim(), 'Missing destination rationale');
    assert.deepEqual(link, rule.current, 'Link placement or label changed');
    const source = records.find(r => r.route === link.href);
    assert(source?.target === row.route && source.action === 'proposed-301');
    const html = read(source.route.slice(1) + 'index.html');
    assert.equal(sha(html), source.baseline.sha256);
    assert.equal(extractCanonicalHref(html), host + link.href);
    if (rule.future.startsWith('#')) {
      assert(/^#[a-z][a-z0-9-]+$/.test(rule.future));
      assert.equal(dom.querySelectorAll(rule.future).length, 1, 'Missing or ambiguous fragment');
    } else {
      const next = records.find(r => r.route === rule.future);
      assert(next && next.route !== row.route && next.action !== 'proposed-301' && next.baseline.inSitemap);
      const destination = read(next.route.slice(1) + 'index.html');
      assert.equal(sha(destination), next.baseline.sha256);
      assert.equal(extractCanonicalHref(destination), host + next.route);
    }
    return { ...rule, state: 'proposal only', sourceSHA256: source.baseline.sha256 };
  });
}

// Offsets refer to the unchanged baseline, so every edit uses the same inverse
// operation as the earlier replacement pilot.
function planReview(dom, original, edits, row, options, comparison, evidence, reading, hosts) {
  const records = sourcesFor(comparison, evidence, hosts);
  assert(typeof options.note === 'string' && Array.isArray(options.links));
  assert(row.kind === 'blog' || !Object.keys(options.anchors).length, 'Unsupported section anchors');
  const position = { ports: '.pg-app-cta', ships: '.seo-faq', blog: '.article-body' };
  const nodes = dom.querySelectorAll(row.route === splitRoute ? 'body > ul + p' : position[row.kind]);
  assert.equal(nodes.length, 1);
  const start = nodes[0].range[row.kind === 'ports' ? 0 : 1];
  edits.push({ start, end: start, value: researchPanel(records, options.note) });
  if (row.kind === 'blog') {
    for (const [heading, id] of Object.entries(options.anchors)) {
      assert(/^[a-z][a-z0-9-]+$/.test(id) && !dom.querySelector('#' + id));
      const matches = dom.querySelectorAll('.article-body h2').filter(n => n.text === heading);
      assert.equal(matches.length, 1, 'Missing section');
      const [from, to] = matches[0].range;
      const h2 = original.slice(from, to);
      assert(h2.startsWith('<h2>'));
      edits.push({ start: from, end: to, value: h2.replace('<h2>', '<h2 id="' + id + '" style="scroll-margin-top:7rem">') });
    }
    const meta = dom.querySelectorAll('.article-meta span').filter(n => /^\d+ min read$/.test(n.text));
    assert.equal(meta.length, 1);
    const [from, to] = meta[0].range;
    edits.push({ start: from, end: to, value: '<span>' + reading.minutes + ' min read</span>' });
  }
  return records;
}

function verifyReview({ row, original, html, comparison, options, records, citations, reading }) {
  const dom = parse(html);
  const paragraphs = comparison.flatMap(c => c.after);
  checkRepetition(paragraphs);
  checkHolds(options.holds, paragraphs, original, html);
  assert.equal(dom.querySelectorAll('[data-research]').length, 1);
  assert.deepEqual(dom.querySelectorAll('[data-research] time').map(t => t.getAttribute('datetime')),
    [...new Set(citations.map(s => s.checked))]);
  assert.deepEqual(dom.querySelectorAll('[data-research] a').map(a => a.getAttribute('href')), citations.map(s => s.url));
  const schemas = dom.querySelectorAll('script[type="application/ld+json"]').map(s => JSON.parse(s.innerHTML));
  const primary = schemas.filter(o => o['@type'] === schemaType[row.kind]);
  if (row.route === splitRoute) {
    assert.equal(schemas.length, 0);
  } else {
    assert.equal(primary.length, 1);
    checkDescription(primary[0], paragraphs[0], dom.querySelector('main').textContent.replace(/\s+/g, ' '));
  }
  if (reading) {
    assert.equal(dom.querySelectorAll('.article-meta span').filter(n => n.text === reading.minutes + ' min read').length, 1);
    assert.deepEqual(readingTime(primary[0].articleBody), reading);
    const prior = parse(original).querySelectorAll('script[type="application/ld+json"]').map(s => JSON.parse(s.innerHTML))
      .find(o => o['@type'] === 'Article');
    for (const key of ['author', 'datePublished', 'dateModified']) assert.deepEqual(primary[0][key], prior[key]);
  }
  return { citations: citations.map(s => s.url), holds: options.holds, note: options.note, reading,
    proposedSelfLinks: checkLinks(dom, row, records, options.links) };
}

module.exports = { schemaType, planReview, verifyReview, checkDescription, checkRepetition, checkHolds,
  pendingLinks, checkLinks, readingTime, sourcesFor };
