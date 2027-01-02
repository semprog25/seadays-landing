#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { evaluatePublishGate } = require('./lib/publishGate');
const { assertHistoricalPolicyPublicationGate } = require('./lib/bulkPortPublication/historicalPolicyPublicationGate');
const { AUDIT_PORT_NOINDEX, AUDIT_SHIP_HIDE_OVERVIEW, isAuditNoindexPort } = require('./lib/auditHoldback');

const root = path.join(__dirname, '..');

function readPages(kind) {
  const dir = path.join(root, kind === 'ship' ? 'ships' : 'ports');
  const pages = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = path.join(dir, ent.name, 'index.html');
    if (!fs.existsSync(file)) continue;
    pages.push({ file, slug: ent.name, kind, html: fs.readFileSync(file, 'utf8') });
  }
  return pages;
}

function robots(html) {
  const m = String(html || '').slice(0, 4000).match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i);
  return m ? m[1].toLowerCase() : '';
}

function assertTerminalFixtures(pages) {
  const { execFileSync } = require('node:child_process');
  const { parse } = require('node-html-parser');
  // First rendered Phase 1 cards after the fixture was introduced. The
  // original test commit itself still had the older, card-less layout.
  const original = slug => execFileSync('git', [
    'show', '8c2616e7b6779eb92fd8ee685aa94d25d0be04ab:ports/' + slug + '/index.html',
  ], { cwd: root, encoding: 'utf8' });
  const historicalCard = (html, name) => {
    const cards = parse(html).querySelectorAll('details.pg-terminal-card')
      .filter(card => card.querySelector('summary')?.text.trim() === name);
    assert.strictEqual(cards.length, 1, name);
    return cards[0].text;
  };
  const oldBarcelona = original('barcelona-spain');
  assert.ok(historicalCard(oldBarcelona, 'World Trade Center (WTC) Cruise Pier').includes('0.4 km from city center'));
  assert.ok(oldBarcelona.includes('Terminal E'));
  assert.ok(!oldBarcelona.includes('4.5 km'));
  const oldCanaveral = original('port-canaveral-fl-united-states');
  assert.ok(historicalCard(oldCanaveral, 'Port Canaveral Cruise Terminal 1 Primary').includes('9050 Discovery Rd'));
  assert.ok(oldCanaveral.includes('Cruise Terminal 2'));
  assert.ok(!/e\.g\. Disney/i.test(oldCanaveral));

  // #294 retains four displayed terminals. Include the photo card (B)
  // and exclude the documents accordion, which also uses pg-terminal-card.
  const source = require('../data/public-port-terminals.json').byPortId.barcelona;
  assert.deepStrictEqual(source.map(t => [t.slug, t.terminal_status, t.distance_to_city_center_km]), [
    ['adossat-terminal-a', 'active', 2],
    ['adossat-terminal-b', 'active', 2],
    ['adossat-terminal-c', 'closed', 2.5],
    ['adossat-terminal-d', 'active', 2.5],
    ['world-trade-center-pier', 'transitioning', 0.4],
    ['adossat-terminal-e', 'active', 3],
  ]);
  const barcelona = pages.find(p => p.slug === 'barcelona-spain').html;
  const cards = parse(barcelona).querySelectorAll('.pg-terminal-card')
    .filter(card => card.querySelector('.pg-terminal-card-title'));
  const active = source.filter(t => t.terminal_status === 'active');
  assert.deepStrictEqual(cards.map(card => card.querySelector('.pg-terminal-card-title').text.trim()),
    active.map(t => t.name));
  assert.ok(barcelona.includes('<dt>Terminals</dt><dd>4 covered in this guide</dd>'));
  for (const [i, card] of cards.entries()) {
    assert.ok(card.text.includes('About ' + active[i].distance_to_city_center_km + ' km from the center.'), active[i].slug);
  }
  assert.ok(cards[2].text.includes('2.5 km from city center'));
  assert.ok(cards[3].text.includes('Terminal E') && cards[3].text.includes('3 km from city center'));
  assert.ok(!/0\.4 km from city center|4\.5 km/.test(barcelona));

  // The source-checked Canaveral edition spells out Road and assigns
  // Christopher Columbus Drive to CT2. Test addresses on their own cards.
  const canaveral = pages.find(p => p.slug === 'port-canaveral-fl-united-states').html;
  const current = parse(canaveral).querySelectorAll('details.pg-terminal-card');
  const address = n => current.filter(c => c.querySelector('summary')?.text.trim() === 'Port Canaveral Cruise Terminal ' + n)
    .map(c => c.querySelector('.pg-terminal-card-desc')?.text.trim());
  assert.deepStrictEqual(address(1), ['9050 Discovery Road, Cape Canaveral.']);
  assert.deepStrictEqual(address(2), ['180 Christopher Columbus Drive, Cape Canaveral. Confirm Terminal 2 on your boarding pass.']);
  assert.ok(!/e\.g\. Disney/i.test(canaveral));
}

function main() {
  assertHistoricalPolicyPublicationGate(root);

  const pages = [...readPages('port'), ...readPages('ship')];
  const results = evaluatePublishGate(pages);
  const bySlug = new Map(results.map((row) => [`${row.kind}:${row.slug}`, row]));
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));

  let indexedPorts = 0;
  let indexedShips = 0;
  let failing = 0;
  const indexedFailures = [];

  for (const page of pages) {
    const row = bySlug.get(`${page.kind}:${page.slug}`);
    const indexable = robots(page.html).startsWith('index');
    const url = `https://seadays.app/${page.kind === 'ship' ? 'ships' : 'ports'}/${page.slug}/`;
    if (row.issues.length) failing += 1;
    if (indexable) {
      if (page.kind === 'port') indexedPorts += 1;
      else indexedShips += 1;
      // Structural gate checks assume Phase 1 port markup. Pre-Phase-1 pages
      // stay indexed until that rewrite; audit-list pages are noindexed above.
      const phase1Port = page.kind === 'port' && /<details class="pg-terminal-card"/.test(page.html);
      if ((page.kind === 'ship' || phase1Port) && row.issues.length) {
        indexedFailures.push(`${page.slug}: ${row.issues.join(', ')}`);
      }
    } else if (locs.has(url)) {
      indexedFailures.push(`${url} is noindex but still in the sitemap`);
    }
  }

  assert.deepStrictEqual(indexedFailures.slice(0, 12), [], indexedFailures.slice(0, 8).join('\n'));

  const hamburg = pages.find((p) => p.slug === 'hamburg-germany');
  const hamburgGate = bySlug.get('port:hamburg-germany');
  assert.ok(hamburgGate && !hamburgGate.issues.length, `hamburg gate: ${hamburgGate?.issues.join(', ')}`);
  const wind = pages.find((p) => p.slug === 'wind-star');
  assert.ok(wind.html.includes('5,736'));
  assert.ok(wind.html.includes('134 m'));
  assert.ok(!wind.html.includes('36,000'));
  const gemini = pages.find((p) => p.slug === 'celebrity-xpedition');
  assert.ok(gemini.html.includes('National Geographic Gemini'));
  assert.ok(gemini.html.includes('Lindblad Expeditions'));
  assert.ok(!gemini.html.includes('32,000'));
  const marigot = pages.find((p) => p.slug === 'marigot-st-maarten');
  if (marigot.html.includes('Saint-Martin')) {
    assert.ok(!/St\. Maarten/.test(marigot.html));
  }
  const rostock = pages.find((p) => p.slug === 'rostock-germany');
  assert.ok(/noindex/i.test(rostock.html));
  if (/<details class="pg-terminal-card"/.test(rostock.html) || /http-equiv=["']refresh/i.test(rostock.html)) {
    assert.ok(/warnemunde-berlin-germany/.test(rostock.html));
  }
  assertTerminalFixtures(pages);
  const vigo = pages.find((p) => p.slug === 'vigo-spain');
  if (vigo.html.includes('<details class="pg-terminal-card"')) {
    assert.ok(!vigo.html.includes('Atlantic Vigo'));
    assert.ok(vigo.html.includes('Alberto Durán'));
  }
  const pride = pages.find((p) => p.slug === 'pride-of-america');
  assert.ok(!pride.html.includes('<h2>Overview</h2>'));
  assert.ok(!pride.html.includes('Genießen'));
  const charcot = pages.find((p) => p.slug === 'le-commandant-charcot');
  assert.ok(/noindex/i.test(charcot.html), 'charcot spec held back');
  assert.ok(!locs.has('https://seadays.app/ships/le-commandant-charcot/'));

  const acapulco = pages.find((p) => p.slug === 'acapulco-mexico');
  assert.ok(/noindex/i.test(acapulco.html), 'audit noindex/rewrite port held back');
  assert.ok(!locs.has('https://seadays.app/ports/acapulco-mexico/'));
  const alicante = pages.find((p) => p.slug === 'alicante-spain');
  const alicanteGate = bySlug.get('port:alicante-spain');
  assert.ok(alicanteGate && !alicanteGate.issues.length, `alicante gate: ${alicanteGate?.issues.join(', ')}`);
  assert.ok(!isAuditNoindexPort('alicante-spain'));
  if (/noindex/i.test(alicante.html)) {
    assert.ok(
      !locs.has('https://seadays.app/ports/alicante-spain/'),
      'noindex audit-keep port omitted from sitemap until publish-gate restore runs in CI'
    );
  } else {
    assert.ok(locs.has('https://seadays.app/ports/alicante-spain/'));
  }
  for (const slug of AUDIT_PORT_NOINDEX) {
    const page = pages.find((p) => p.kind === 'port' && p.slug === slug);
    assert.ok(page, `audit port missing: ${slug}`);
    assert.ok(/noindex/i.test(page.html), `${slug} audit noindex`);
    assert.ok(!locs.has(`https://seadays.app/ports/${slug}/`), `${slug} still in sitemap`);
  }
  const legend = pages.find((p) => p.slug === 'star-legend');
  assert.ok(legend.html.includes('<h2>Overview</h2>'));
  assert.ok(legend.html.includes('Windstar Cruises'));
  const spirit = pages.find((p) => p.slug === 'wind-spirit');
  assert.ok(spirit.html.includes('<h2>Overview</h2>'));
  assert.ok(spirit.html.includes('5,736'));
  for (const slug of AUDIT_SHIP_HIDE_OVERVIEW) {
    const page = pages.find((p) => p.kind === 'ship' && p.slug === slug);
    assert.ok(page, `audit ship missing: ${slug}`);
    assert.ok(!page.html.includes('<h2>Overview</h2>'), `${slug} overview still visible`);
  }

  const checklist = fs.readFileSync(path.join(root, 'data/content-quality-checklist.csv'), 'utf8');
  const checklistRows = checklist.trim().split(/\n/).length - 1;
  assert.strictEqual(checklistRows, 699, `checklist rows ${checklistRows}`);
  assert.ok(checklist.includes('https://seadays.app/ports/acapulco-mexico/'));
  assert.ok(checklist.includes('overview hidden'));
  assert.ok(checklist.includes('verified Windstar'));

  const phase1Pages = pages.some((p) => p.kind === 'port' && /<details class="pg-terminal-card"/.test(p.html));
  if (phase1Pages) {
    const heat = pages.filter((p) => p.kind === 'port' && /Hydrate and pace walking in heat/i.test(p.html));
    assert.strictEqual(heat.length, 0);
    const cvs = pages.filter((p) => /cvs Celebrity Edge/.test(p.html));
    assert.strictEqual(cvs.length, 0, 'cvs title still on a port or ship page');
  }

  // CI regeneration must re-apply the gate after the last HTML rewrite, or a
  // rebuild re-indexes pages that fail it (5e5e9881 re-indexed 122 ports).
  const runner = fs.readFileSync(path.join(root, 'scripts/ci-run-channel.sh'), 'utf8');
  const gateAt = runner.lastIndexOf('node scripts/apply-publish-gate.js');
  assert.ok(gateAt > 0, 'ci-run-channel.sh does not run apply-publish-gate.js');
  for (const step of ['node scripts/generateBlogs.js', 'node scripts/rewrite-download-ctas.js', 'node scripts/inject-analytics-head.js']) {
    assert.ok(runner.lastIndexOf(step) < gateAt, `apply-publish-gate.js must run after ${step}`);
  }

  console.log(
    `publish gate ok (indexed ports ${indexedPorts}, indexed ships ${indexedShips}, failing ${failing}, sitemap ${locs.size})`
  );
}

main();
