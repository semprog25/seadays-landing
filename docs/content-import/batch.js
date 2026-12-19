'use strict';

const assert = require('node:assert/strict');

// Approval is tied to an immutable inventory. A plan cannot supply arbitrary routes,
// widen the range, change a hold, or nominate its own primary-source domains.
const scopes = new Map([['CONTENT-003A', {
  digest: '70fc95266a4866bf9b9026e118e8040fb89dc4ef5f7518f68c4573396d0e86ed',
  first: 1, last: 20, batch: 'P02',
  hosts: [
    'www.miamidade.gov',
    'www.portcanaveral.com www.kennedyspacecenter.com',
    'www.porteverglades.net',
    'www.portofgalveston.com',
    'www.portdebarcelona.cat sagradafamilia.org',
    'civitavecchia.portmobility.it',
    'www.olp.gr www.stasy.gr www.oasa.gr www.theacropolismuseum.gr',
    'seacitymuseum.co.uk www.southamptonvts.co.uk',
    'www.cruisegate-hamburg.de www.miniatur-wunderland.com www.elbphilharmonie.de',
    'www.visitcopenhagen.com',
    'www.nassaucruiseport.com www.atlantisbahamas.com',
    'www.puertamayaport.com cozumelparks.com',
    'www.scc.gr ktel-santorini.gr',
    'www.mykonos-seabus.gr www.delostours.gr',
    'www.portdubrovnik.hr www.libertasdubrovnik.hr',
    'pompeiisites.org',
    'www.marseille-tourisme.com mucem.org',
    'www.portsdebalears.com catedraldemallorca.org trendesoller.com',
    'lisboncruiseport.pt www.carris.pt',
    'galataport.com www.mfa.gov.tr www.millisaraylar.gov.tr',
  ],
  reuse: new Map([
    [1, 'fcde4452bb63ed9aa4eb81903d587363b2678d821036306dfa5a2fa701bd491a'],
    [2, 'bb5fb0592963f8b5cd80b598481463f679b54652ec99171630625d8b06eb9911'],
  ]),
}], ['CONTENT-003B', {
  digest: '70fc95266a4866bf9b9026e118e8040fb89dc4ef5f7518f68c4573396d0e86ed',
  first: 21, last: 40, policies: require('./routes-003b.json'),
}]]);

function ranked(records, first, last) {
  const rows = records.filter(r => r.kind === 'ports' && Number.isInteger(r.priority) &&
    r.priority >= first && r.priority <= last).sort((a, b) => a.priority - b.priority);
  assert.equal(rows.length, last - first + 1, 'Incomplete rank interval');
  assert.equal(new Set(rows.map(r => r.route)).size, rows.length, 'Duplicate route');
  rows.forEach((r, i) => assert.equal(r.priority, first + i, 'Rank gap or collision'));
  return rows;
}

function selectBatch(records, name, digest) {
  const scope = scopes.get(name);
  assert(scope && scope.digest === digest, 'Unapproved scope or inventory');
  return ranked(records, scope.first, scope.last).map(row => {
    const policy = scope.policies?.[row.route];
    if (scope.policies) assert(policy?.rank === row.priority, 'Wrong reviewed route');
    assert(row.batch === (policy?.batch || scope.batch) && row.publicationAllowed === false &&
      ['preview-only', 'hold'].includes(row.status), 'Unexpected batch or publication state');
    return { row, hosts: new Set(policy?.hosts || scope.hosts[row.priority - scope.first].split(' ')),
      digest: policy?.overlay, evidence: policy?.evidence,
      historicalPreview: policy?.historicalPreview, expected: scope.reuse?.get(row.priority) };
  });
}

// A source line can carry several literal and qualified checks at once.
// Require a disposition for each flagged line, including prose-only notes.
function checkFindings(row, findings, sources) {
  assert.deepEqual(findings.map(f => f.line), row.notes.map(n => n.line), 'Missing or reordered review');
  findings.forEach((finding, i) => {
    const { flags, expanded } = row.notes[i];
    assert.equal(finding.flags, flags);
    assert.equal(finding.expanded, expanded);
    assert(['supported', 'partial', 'withheld'].includes(finding.status) && finding.reason.trim(),
      'Incomplete finding');
    assert(Array.isArray(finding.evidence) && finding.evidence.every(id => sources.includes(id)));
    if (finding.status !== 'withheld') assert(finding.evidence.length, 'Finding needs evidence');
  });
}

// Preserve all original navigation and validate local targets against the checkout.
// Fragment checks for links on this page use the candidate DOM.
function checkLinks(dom, route, lookup) {
  const origin = 'https://seadays.app';
  const results = [];
  for (const a of dom.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    const url = new URL(href, origin + route);
    if (url.origin !== origin) continue;
    const target = url.pathname === route ? dom : lookup(url.pathname, Boolean(url.hash));
    assert(target, 'Missing local destination ' + href);
    if (url.hash) {
      const id = decodeURIComponent(url.hash.slice(1));
      assert(target.querySelectorAll('[id],a[name]').some(n =>
        n.getAttribute('id') === id || n.getAttribute('name') === id), 'Missing fragment ' + href);
    }
    results.push(href);
  }
  return results;
}

module.exports = { ranked, selectBatch, checkLinks, checkFindings };
