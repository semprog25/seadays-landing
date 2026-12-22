'use strict';

// Catalogue "status" controls inclusion. Lifecycle records are website-only, keyed by route.
const records = require('./shipLifecycle.json');
const statuses = new Set(['announced', 'under_construction', 'delivered', 'maiden_voyage', 'in_service', 'refit', 'retired']);
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw Error('Invalid lifecycle date');
  }
  return fmt.format(new Date(value));
}
function text(value) {
  if (typeof value !== 'string' || !value.trim() || /\[(?:VERIFY|TODO)\b/i.test(value)) throw Error('Missing reviewed text');
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
function source(url, label) {
  if (new URL(url).protocol !== 'https:') throw Error('Missing HTTPS source');
  return '<a href="' + text(url) + '">' + text(label) + '</a>';
}
function action(slug, sailing, verifiedCalls) {
  // The caller must supply independently verified app records for both IDs.
  const call = verifiedCalls.find(c => c.slug === slug && c.sailing === sailing && c.shipId && c.sailingId &&
    /^\/cruise-roll-calls\/[a-z0-9-]+\/$/.test(c.path));
  return call ? '<a href="' + call.path + '">Join this sailing’s roll call</a>' :
    '<a href="/download/?utm_source=seadays_web&amp;utm_medium=ship_guide&amp;utm_campaign=ship_guide">Plan your cruise with SeaDays</a>';
}
function render(slug, record = records[slug], verifiedCalls = []) {
  if (!record) return { head: '', pill: '', body: '' };
  const { status, events = [], preview: p, verified } = record;
  if (!statuses.has(status)) throw Error('Unknown lifecycle status');
  date(verified);
  if (record.status_date) {
    date(record.status_date);
    if (record.status_date > verified) throw Error('Unconfirmed status date');
  }
  const refit = status === 'refit';
  const retired = status === 'retired';
  const preview = !retired && status !== 'in_service';
  const early = status === 'announced' || status === 'under_construction';
  const target = refit ? record.return_date : record.maiden_date;
  let label = '';
  if (retired) label = 'Retired' + (record.status_date ? ' · ' + record.status_date.slice(0, 4) : '');
  if (preview) {
    label = refit ? 'Refit' : early ? 'Coming soon' : 'New ship';
    if (target) label += ' · ' + (refit ? 'Returns ' : early ? (record.operatorDebut ? 'First sailing as ' + text(record.operatorDebut) + ' ' : 'First sailing ') : 'Maiden voyage ') + date(target);
  }
  const pill = label ? '<span class="ship-state">' + label + '</span>' : '';
  const milestones = events.map(([day, event, url], i) => {
    if (day > verified || (i && day < events[i - 1][0])) throw Error('Unverified or unordered milestone');
    return '<li><time datetime="' + text(day) + '">' + date(day) + '</time>' + source(url, event) + '</li>';
  });
  const timeline = milestones.length ? '<ol class="ship-history" aria-label="Ship history">' + milestones.join('') + '</ol>' : '';
  const head = '<link rel="stylesheet" href="/assets/css/ship-lifecycle.css">';
  if (!preview || !p) return { head, pill, body: timeline };
  if (!target || !p.sailing || !p.rows?.length) throw Error('Missing sailing details');
  if (p.departure && (!p.departure.startsWith(target + 'T') || !/(Z|[+-]\d\d:\d\d)$/.test(p.departure) ||
      !Number.isFinite(Date.parse(p.departure)))) throw Error('Expected local departure with UTC offset');
  const clock = p.departure ? '<span class="voyage-clock" data-ship-departure="' + text(p.departure) + '">Scheduled departure</span>' : '';
  const rows = p.rows.map(([port, hours, href], i) => {
    const day = new Date(Date.parse(target) + i * 86400000).toISOString().slice(0, 10);
    if (href && !/^\/ports\/[a-z0-9-]+\/$/.test(href)) throw Error('Invalid port link');
    const [city, ...country] = port.split(', ');
    const place = href ? '<a href="' + href + '">' + text(city) + '</a>' + (country.length ? ', ' + text(country.join(', ')) : '') : text(port);
    return '<tr' + (hours === 'At sea' ? ' class="sea"' : '') + '><th scope="row"><time datetime="' + day + '">' +
      date(day).slice(0, -5) + '</time></th><td>' + place + '</td><td>' + text(hours) + '</td></tr>';
  });
  const end = new Date(Date.parse(target) + (rows.length - 1) * 86400000).toISOString().slice(0, 10);
  const body = `<section class="voyage" aria-labelledby="itinerary">
        <div class="voyage-intro">
          <div>
            <p class="voyage-label">${refit ? 'Return to service' : 'Inaugural sailing'}</p>
            <h2 id="itinerary">${text(p.name)}</h2>
            <p>${text(p.route)}</p>
            ${clock}
            <p class="voyage-date">${source(p.source, 'Cruise line schedule')} · Checked ${date(verified)}</p>
          </div>
          <div>
            <p class="voyage-label">${refit ? 'What changed' : 'What’s new onboard'}</p>
            <p>${text(p.changes)} ${source(p.features, 'Ship details')}</p>
            <div class="seadays-contextual-cta voyage-action">${action(slug, p.sailing, verifiedCalls)}</div>
          </div>
        </div>
        <details>
          <summary>Planned itinerary · ${rows.length} days</summary>
          <table>
            <caption>${text(p.sailing)} · ${date(target)} to ${date(end)}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Port or passage</th><th scope="col">Schedule</th></tr></thead>
            <tbody>${rows.join('\n              ')}</tbody>
          </table>
          <p class="note">${text(p.note)}</p>
        </details>
      </section>`;
  return { head: head + '\n  <script defer src="/assets/js/ship-lifecycle.js"></script>', pill, body: body + '\n      ' + timeline };
}
module.exports = { records, render };
