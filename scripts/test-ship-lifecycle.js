'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { records, render } = require('./lib/shipLifecycle');
const slug = 'seven-seas-prestige';
const pilot = records[slug];
const page = fs.readFileSync(require('node:path').join(__dirname, '../ships', slug, 'index.html'), 'utf8');
test('the protected guide matches the lifecycle record and has a single itinerary', () => {
  assert.equal(require('./render-ship-lifecycle').refresh(page), page);
  assert.equal(page.match(/<table>/g).length, 1);
  assert.equal(page.match(/scope="row"/g).length, 12);
  assert.equal(page.match(/<div class="seadays-contextual-cta/g).length, 1);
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
    const { pill, body } = render(slug, { ...pilot, status });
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
