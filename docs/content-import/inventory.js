'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { allShips, allPorts } = require('../../scripts/lib/appCruiseDataset');
const { buildPortAliasRedirectMap } = require('../../scripts/lib/portBrowseAliases');
const { extractRobotsContent, extractCanonicalHref } = require('../../scripts/lib/publishedPortHtmlPreserve');
const { isNoindexHtml, isRedirectStubHtml } = require('../../scripts/lib/sitemapIndexability');

const root = path.resolve(__dirname, '../..');
const base = 'https://seadays.app';
const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const normal = name => name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = buildPortAliasRedirectMap();
const catalog = { ports: allPorts.filter(p => !Object.hasOwn(aliases, p.slug)), ships: allShips };
const exceptions = new Map([
  ['Houston, TX, USA', 'houston-tx-united-states'],
  ['Visakhapatnam (Vizag), India', 'visakhapatnam-india'],
  ['Port Blair (Sri Vijaya Puram), India', 'port-blair-india'],
  ['Anchorage, Alaska, USA', 'anchorage-ak-united-states'],
  ['Gythion (Gytheio), Greece', 'gythion-greece'],
  ['Sharjah, UAE', 'sharjah-united-arab-emirates'],
  ['Porto Cervo (Sardinia), Italy', 'porto-cervo-italy'],
  ['Celebrity Xpedition', 'celebrity-xpedition'],
  ['Carnival Adventure (formerly Pacific Adventure)', 'pacific-adventure'],
  ['Carnival Encounter (formerly Pacific Encounter)', 'pacific-encounter'],
]);
const lifecycle = new Set(['albatros', 'celestyal-olympia', 'celebrity-xpedition', 'norwegian-sky',
  'pacific-adventure', 'pacific-encounter', 'sirena', 'sea-cloud', 'seven-seas-navigator']);

function unique(map, key, value) {
  assert(!map.has(key), 'Duplicate mapping: ' + key);
  map.set(key, value);
}

function bind(kind, title, explicit) {
  const name = title.split(' — ')[0].trim();
  const alias = exceptions.get(name);
  const matches = catalog[kind].filter(item => explicit
    ? '/' + kind + '/' + item.slug + '/' === explicit
    : alias ? item.slug === alias : normal(item.name) === normal(name));
  assert.equal(matches.length, 1, 'Unknown or ambiguous route: ' + (explicit || title));
  const { slug, name: websiteName } = matches[0];
  return { route: '/' + kind + '/' + slug + '/', websiteName,
    mapping: explicit ? 'explicit' : alias ? 'exception' : 'unique-name',
    confidence: explicit ? 'high' : alias ? 'review' : 'candidate' };
}

// Operate on exact line slices. Keep batch notes and commands outside guide bodies.
function parseMaster(raw) {
  const lines = raw.match(/[^\n]*\n|[^\n]+$/g) || [];
  const text = lines.map(l => l.trimEnd());
  const span = (start, end) => ({ first: start + 1, last: end, sha256: sha(lines.slice(start, end).join('')) });
  const rows = new Map(), flagships = new Map(), ranks = new Map();
  let batch, inTable = false;
  for (const [i, line] of text.entries()) {
    const rank = /^(\d+)\. https:\/\/seadays\.app(\/ports\/[\w-]+\/) —/.exec(line);
    if (!batch && rank) unique(ranks, rank[2], Number(rank[1]));
    const header = /^# (PORTS|SHIPS) — (?:ships-)?batch-(\d\d)/.exec(line);
    if (header) batch = header[1][0] + header[2];
    if (line.startsWith('# PART D ')) batch = 'S00';
    if (line.startsWith('# PART E ')) batch = 'B';
    if (line.startsWith('## Complete 301 merge map')) inTable = true;
    if (!batch || inTable || !line.startsWith('## ') || ['## Report', '## Batch notes'].includes(line)) continue;
    let end = i + 1;
    while (end < lines.length && !/^#{1,2} /.test(text[end])) end++;
    const title = line.slice(3);
    const kind = { P: 'ports', S: 'ships', B: 'blog' }[batch[0]];
    const paths = text.slice(i, i + 2).join('\n').match(/\/(?:ports|ships|blog)\/[\w-]+\//g) || [];
    assert(new Set(paths).size <= 1, 'Ambiguous route at ' + (i + 1));
    const mapping = kind === 'blog' ? { route: paths[0], mapping: 'explicit', confidence: 'high' }
      : bind(kind, title, paths[0]);
    const issues = [];
    if (mapping.mapping !== 'explicit') issues.push('confirm identity');
    if (mapping.route === '/ports/venice-ravenna-trieste-italy/') issues.push('preserve split landing');
    if (kind === 'ships' && lifecycle.has(mapping.route.split('/')[2])) issues.push('operator and lifecycle decision');
    const notes = [];
    for (let k = i; k < end; k++) {
      const flags = (text[k].match(/\(verify\)/g) || []).length;
      const expanded = (text[k].match(/\(verify\b(?!\))/gi) || []).length;
      if (flags || expanded || /\b(verify|confirm|check|decision needed|retired|redirect|301|placeholder|do not publish)\b/i.test(text[k]))
        notes.push({ line: k + 1, flags, expanded });
    }
    const row = { ...mapping, kind, batch, title, source: span(i, end), notes, issues,
      action: kind === 'blog' ? 'flagship' : 'guide' };
    if (kind === 'ports') row.priority = ranks.get(mapping.route) || null;
    if (kind === 'blog') {
      assert(/^F\d\d — /.test(title) && paths[0], 'Missing flagship identity');
      unique(flagships, title.slice(0, 3), paths[0]);
      issues.push('author bio and actual update date required');
    }
    unique(rows, row.route, row);
  }
  const table = new Map();
  for (const [i, line] of text.entries()) {
    if (!line.startsWith('| /blog/')) continue;
    const [, route, directive, target] = line.split('|').map(s => s.trim());
    const ref = span(i, i + 1);
    unique(table, route, ref);
    if (directive === 'FLAGSHIP (canonical, rewritten)') {
      assert(rows.get(route)?.action === 'flagship' && target === '— (self)', 'Unmatched flagship ' + route);
      rows.get(route).mapSource = ref;
      continue;
    }
    const redirect = /^301 → (F\d\d)$/.exec(directive);
    assert(redirect || directive === 'Keep (author + de-template)', 'Unsupported directive ' + directive);
    if (!redirect) assert.equal(target, '— (self)');
    if (redirect) assert(flagships.get(redirect[1]) === target && route !== target, 'Invalid redirect target');
    unique(rows, route, { route, kind: 'blog', batch: 'map', source: ref, mapping: 'explicit', confidence: 'high',
      action: redirect ? 'proposed-301' : 'retain', target: redirect ? target : null, notes: [],
      issues: redirect ? ['intent, inbound links, HTTP support and owner approval required'] :
        ['review existing article, byline, sources, repeated CTA and links'] });
  }
  assert.equal(table.size, 112);
  assert.equal(flagships.size, 25);
  assert.equal(ranks.size, 100);
  assert.deepEqual([...ranks.values()], Array.from({ length: 100 }, (_, i) => i + 1));
  assert([...ranks.keys()].every(p => rows.has(p)));
  for (const [key, count] of Object.entries({ ports: 391, ships: 293, flagship: 25, retain: 15, 'proposed-301': 72 })) {
    assert.equal([...rows.values()].filter(r => r.kind === key || r.action === key).length, count, key);
  }
  assert.equal(rows.size, 796);
  // Hash all unassigned ranges too. Conditional keeps and redirect sources
  // have map entries only. Programme instructions must never become page text.
  const spans = [...rows.values()].flatMap(r => r.mapSource ? [r.source, r.mapSource] : [r.source])
    .sort((a, b) => a.first - b.first);
  const nonContent = [];
  let cursor = 0;
  for (const range of spans) {
    assert(range.first > cursor, 'Overlapping source lines');
    if (range.first > cursor + 1) nonContent.push(span(cursor, range.first - 1));
    cursor = range.last;
  }
  if (cursor < lines.length) nonContent.push(span(cursor, lines.length));
  return { lines, rows, nonContent };
}

function snapshot(route, sitemap) {
  assert(/^\/(ports|ships|blog)\/[a-z0-9-]+\/$/.test(route), 'Invalid route ' + route);
  const html = read(route.slice(1) + 'index.html');
  const canonical = extractCanonicalHref(html), robots = extractRobotsContent(html);
  assert.equal(canonical, base + route);
  assert(/^(noindex|index),\s*follow$/i.test(robots) && !isRedirectStubHtml(html), 'Invalid page ' + route);
  const inSitemap = sitemap.has(canonical);
  assert.equal(inSitemap, !isNoindexHtml(html), 'Sitemap mismatch ' + route);
  return { canonical, robots, inSitemap, sha256: sha(html) };
}

function inventory(raw, plan) {
  assert.equal(sha(raw), plan.masterSHA256, 'Unreviewed source revision');
  const { lines, rows, nonContent } = parseMaster(raw);
  assert.equal(git('rev-parse', plan.baseline + '^{commit}'), plan.baseline);
  const xml = read('sitemap.xml');
  assert.equal(sha(xml), plan.sitemapSHA256, 'Sitemap drift');
  const sitemap = new Set([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]));
  assert.equal(sitemap.size, 171);
  for (const column of ['productionDelta', 'openPRs', 'blockers']) {
    for (const route of Object.keys(plan[column])) assert(rows.has(route), 'Unknown exception ' + route);
  }
  for (const row of rows.values()) {
    if (row.title?.startsWith('F01 ')) assert(plan.blockers[row.route]?.length, 'Missing arithmetic hold');
    if (plan.blockers[row.route]) row.issues.push(...plan.blockers[row.route]);
    row.baseline = snapshot(row.route, sitemap);
    row.verification = { ports: 'berth, access, times, fares and return margins',
      ships: 'identity, specifications, venue access, fares and itineraries',
      blog: 'arithmetic, policies, author, dates and links' }[row.kind];
    if (plan.productionDelta[row.route]) row.issues.push('differs from deployed HTML');
    if (plan.openPRs[row.route]) row.issues.push('coordinate PR ' + plan.openPRs[row.route].join(', '));
    row.status = row.action === 'proposed-301' ? 'disabled' : 'hold';
    row.publicationAllowed = false;
  }
  const records = [...rows.values()];
  for (const [kind, expected] of Object.entries({ ports: 3, ships: 30, blog: 112 })) {
    assert.equal(records.filter(r => r.kind === kind && r.baseline.inSitemap).length, expected);
  }
  return { lines, manifest: { format: 1, baseline: plan.baseline, deployed: plan.deployed,
    masterSHA256: sha(raw), lines: lines.length, nonContent, sitemapSHA256: sha(xml), sitemapSize: sitemap.size, records } };
}

module.exports = { root, git, sha, read, bind, parseMaster, inventory, snapshot };
