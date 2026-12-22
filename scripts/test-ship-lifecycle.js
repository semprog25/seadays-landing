'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { records, render, directoryStates, confirmService } = require('./lib/shipLifecycle');
const slug = 'seven-seas-prestige';
const current = records[slug];
const pilot = current.status === 'in_service' ? {
  status: 'delivered', maiden_date: current.maiden_date, verified: current.history[0].plannedOn,
  preview: current.history[0].plan, events: current.events.filter(e => e[0] < current.maiden_date)
} : current;
const page = fs.readFileSync(require('node:path').join(__dirname, '../ships', slug, 'index.html'), 'utf8');
test('the protected guide matches the lifecycle record and has a single itinerary', () => {
  assert.equal(require('./render-ship-lifecycle').refresh(page), page);
  assert.equal(page.match(/<table>/g).length, 1);
  assert.equal(page.match(/scope="row"/g).length, 12);
  assert.equal(page.match(/<div class="seadays-contextual-cta/g)?.length || 0, current.status === 'in_service' ? 0 : 1);
  assert.doesNotMatch(page, /"aggregateRating"|"reviewRating"|Join this sailing/);
});
test('existing pages opt in and the catalogue flag is never a lifecycle', () => {
  assert.deepEqual(render('unlisted'), { head: '', pill: '', body: '' });
  assert.throws(() => render(slug, { ...pilot, status: 'active' }));
});
test('preview states use the right dates and linked events', () => {
  for (const [status, prefix] of Object.entries({ announced: 'Coming soon', under_construction: 'Coming soon', delivered: 'New ship', maiden_voyage: 'New ship', refit: 'Refit' })) {
    const { pill, body } = render(slug, { ...pilot, status, return_date: pilot.maiden_date });
    assert(pill.includes(prefix) && pill.includes('28 Dec 2026'));
    assert(body.includes('Planned itinerary') && body.includes('Checked 22 Dec 2026'));
    assert(body.includes('/download/') && pilot.events.every(e => body.includes(e[2])));
  }
  const { pill } = render(slug, { status: 'announced', verified: pilot.verified });
  assert(!pill.includes('sailing'));
});
test('in-service and retired guides keep history without a preview action', () => {
  for (const status of ['in_service', 'retired']) {
    const { pill, body } = render(slug, { ...pilot, status, preview: undefined });
    assert.equal(Boolean(pill), status === 'retired');
    assert(body.includes('ship-history'));
    assert.doesNotMatch(body, /<table|download|roll-call|data-ship-departure/);
  }
});
test('require both IDs and a verified sailing match for a roll call', () => {
  const match = { slug, sailing: pilot.preview.sailing, shipId: 's1', sailingId: 'v1', path: '/cruise-roll-calls/test/' };
  assert(render(slug, pilot, [match]).body.includes(match.path));
  for (const diff of [{ slug: 'other' }, { sailing: 'other' }, { sailingId: '' }, { shipId: '' }, { path: '//other.test/' }]) {
    assert(render(slug, pilot, [{ ...match, ...diff }]).body.includes('/download/'));
  }
});
test('reject unsourced or invalid events, accept real place names and normal language', () => {
  for (const event of [['2026-02-31', 'Launch', pilot.preview.source], ['2027-01-01', 'Future event', pilot.preview.source], ['2026-01-01', 'Launch', '']]) {
    assert.throws(() => render(slug, { ...pilot, events: [event] }));
  }
  const preview = { ...pilot.preview, changes: 'The date for Todos Santos remains undefined.' };
  assert(render(slug, { ...pilot, preview }).body.includes(preview.changes));
  for (const diff of [{ source: 'javascript:void(0)' }, { changes: '[VERIFY]' }, { departure: '2026-12-28T17:00' }]) {
    assert.throws(() => render(slug, { ...pilot, preview: { ...preview, ...diff } }));
  }
});
const event = { ship: slug, kind: 'maiden', day: pilot.maiden_date, confirmed: true, sailing: pilot.preview.sailing,
  report: 'https://www.rssc.com/fixture-only', checked: '2027-01-10' };
test('directory eligibility comes from the same ship states as the guides', () => {
  for (const status of ['announced', 'under_construction', 'delivered', 'maiden_voyage', 'refit', 'retired']) {
    const data = { ...pilot, status, return_date: pilot.maiden_date };
    const state = directoryStates({ [slug]: data })[slug];
    assert.equal(state.upcoming, !['refit', 'retired'].includes(status));
    assert(render(slug, data).pill.includes(state.label));
  }
  assert.throws(() => render(slug, { ...pilot, status: 'in_service' }));
});
test('calendar, original schedule, unrelated source and mismatched approval cannot confirm service', () => {
  for (const diff of [{ confirmed: false }, { checked: '2999-12-30' }, { checked: event.day }, { day: '2026-01-01' },
    { report: pilot.preview.source }, { report: 'https://unrelated.example/test' }, { kind: 'refit' }, { ship: 'other' }, { sailing: 'other' }]) {
    assert.throws(() => confirmService(slug, pilot, { ...event, ...diff }));
  }
});
test('simulated service archives the schedule with provenance and normalizes the one guide', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-12') });
  assert.throws(() => confirmService(slug, pilot, { ...event, report: pilot.preview.source + '#other' }));
  assert.throws(() => confirmService(slug, pilot, { ...event, report: 'https://unrelated.example/test' }));
  const next = confirmService(slug, pilot, event);
  assert(!directoryStates({ [slug]: next })[slug]);
  const { refresh } = require('./render-ship-lifecycle');
  const html = refresh(page, next);
  assert.equal(refresh(html, next), html);
  assert.match(html, /Original planned itinerary · 12 days/);
  assert.match(html, /<title>Seven Seas Prestige Ship Guide \| SeaDays<\/title>/);
  assert.match(html, /<h2 id="itinerary">Maiden voyage/);
  assert.doesNotMatch(html, /data-ship-departure|voyage-action|Itinerary as sailed|Plan the 11-night|Where will the ship|leaves Miami|class="ship-state"/);
  assert.equal(html.match(/<tbody>[\s\S]*?<\/tbody>/)[0], render(slug, pilot).body.match(/<tbody>[\s\S]*?<\/tbody>/)[0]);
  assert.throws(() => confirmService(slug, next, event));
  const evidence = { ...event, asSailed: { rows: pilot.preview.rows, sailing: event.sailing, source: 'https://www.rssc.com/fixture-route' } };
  assert.throws(() => confirmService(slug, pilot, { ...evidence, checked: '2027-01-05' }));
  assert.match(render(slug, confirmService(slug, pilot, evidence)).body, /Itinerary as sailed/);
  assert.throws(() => confirmService(slug, pilot, { ...evidence, asSailed: { ...evidence.asSailed, source: pilot.preview.source } }));
});
test('confirmed refit has a dated section and keeps earlier launch history', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-01-20') });
  const first = confirmService(slug, pilot, event);
  const refit = { ...first, status: 'refit', return_date: '2030-01-01', verified: '2029-12-10',
    preview: { ...pilot.preview, sailing: 'REFIT-TEST', departure: '2030-01-01T10:00:00Z' } };
  const back = confirmService(slug, refit, { ...event, kind: 'refit', day: refit.return_date, sailing: 'REFIT-TEST', checked: '2030-01-02' });
  const { body, pill } = render(slug, back);
  assert(!pill && body.includes('Maiden voyage') && body.includes('Refit 2030'));
  assert.equal((body.match(/id="itinerary"/g) || []).length, 1);
  assert.doesNotMatch(body, /voyage-clock|voyage-action/);
});
