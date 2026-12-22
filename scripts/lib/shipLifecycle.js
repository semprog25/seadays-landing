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
function schedule(p, target) {
  const rows = p.rows.map(([port, hours, href], i) => {
    const day = new Date(Date.parse(target) + i * 86400000).toISOString().slice(0, 10);
    if (href && !/^\/ports\/[a-z0-9-]+\/$/.test(href)) throw Error('Invalid port link');
    const [city, ...country] = port.split(', ');
    const place = href ? '<a href="' + href + '">' + text(city) + '</a>' + (country.length ? ', ' + text(country.join(', ')) : '') : text(port);
    return '<tr' + (hours === 'At sea' ? ' class="sea"' : '') + '><th scope="row"><time datetime="' + day + '">' +
      date(day).slice(0, -5) + '</time></th><td>' + place + '</td><td>' + text(hours) + '</td></tr>';
  });
  const end = new Date(Date.parse(target) + (rows.length - 1) * 86400000).toISOString().slice(0, 10);
  return `<table>
            <caption>${text(p.sailing)} · ${date(target)} to ${date(end)}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Port or passage</th><th scope="col">Schedule</th></tr></thead>
            <tbody>${rows.join('\n              ')}</tbody>
          </table>`;
}
// A calendar date never promotes a ship. An editor must confirm the specific event
// from a separate report. The archived timetable remains a plan unless independently verified.
function checkHistory(item, verified, slug) {
  const { kind, day, checked, report, plan, plannedOn, asSailed } = item;
  if (item.confirmed !== true || item.sailing !== plan?.sailing) throw Error('Sailing confirmation missing');
  for (const d of [day, checked, plannedOn]) date(d);
  if (!['maiden', 'refit'].includes(kind) || item.ship !== slug || !plan?.sailing || !plan.rows?.length ||
      checked <= day || checked > verified || plannedOn > checked || checked > new Date().toISOString().slice(0, 10)) {
    throw Error('Unconfirmed service event');
  }
  const original = new URL(plan.source);
  function checkReport(link) {
    const url = new URL(link);
    const path = u => u.pathname.replace(/\/+$/, '');
    const host = u => u.hostname.replace(/^www\./, '');
    if (url.protocol !== 'https:' || url.username || url.password || !path(url) ||
        (host(url) === host(original) && path(url) === path(original)) ||
        (slug === 'seven-seas-prestige' && !['rssc.com', 'nclhltd.com'].includes(host(url)))) {
      throw Error('Independent operator report required');
    }
  }
  checkReport(report);
  if (asSailed) {
    const end = Date.parse(day) + (plan.rows.length - 1) * 86400000;
    if (asSailed.rows?.length !== plan.rows.length || asSailed.sailing !== plan.sailing || Date.parse(checked) <= end) {
      throw Error('Missing completed voyage evidence');
    }
    checkReport(asSailed.source);
  }
}
function confirmService(slug, record, evidence) {
  const refit = record.status === 'refit';
  const day = refit ? record.return_date : record.maiden_date;
  const kind = refit ? 'refit' : 'maiden';
  if (!['maiden_voyage', 'delivered', 'refit'].includes(record.status) ||
      evidence.ship !== slug || evidence.kind !== kind || evidence.day !== day ||
      evidence.sailing !== record.preview?.sailing || evidence.confirmed !== true) throw Error('Confirmation does not match preview');
  const { preview, ...rest } = record;
  const item = { ship: slug, kind, day, confirmed: true, sailing: evidence.sailing, checked: evidence.checked, report: evidence.report,
    plan: preview, plannedOn: record.verified, asSailed: evidence.asSailed };
  checkHistory(item, evidence.checked, slug);
  return { ...rest, status: 'in_service', status_date: day, verified: item.checked,
    events: [...(record.events || []), [day, refit ? 'Returned to service' : 'Maiden voyage', item.report]],
    history: [...(record.history || []), item] };
}
function directoryStates(data = records) {
  const states = {};
  for (const [slug, record] of Object.entries(data)) {
    if (!/^[a-z0-9-]+$/.test(slug)) throw Error('Invalid ship slug');
    const { pill } = render(slug, record);
    if (!pill) continue;
    const label = pill.match(/^<span class="ship-state">([^<]+)<\/span>$/)[1];
    states[slug] = { label: label.replace(/&amp;/g, '&'), upcoming: ['announced', 'under_construction', 'delivered', 'maiden_voyage'].includes(record.status) };
  }
  return states;
}
function archive(slug, record, active) {
  const history = record.history || [];
  const seen = new Set();
  return history.map((entry, i) => {
    checkHistory(entry, record.verified, slug);
    const { kind, day, report, checked, plan, asSailed } = entry;
    if (seen.has(plan.sailing) || (i && day <= history[i - 1].day) ||
        !record.events?.some(e => e[0] === day && e[2] === report)) throw Error('Invalid history sequence');
    seen.add(plan.sailing);
    const title = kind === 'refit' ? 'Refit ' + day.slice(0, 4) : 'Maiden voyage';
    const id = !active && i === 0 ? 'itinerary' : 'history-' + day;
    const route = asSailed || plan;
    return `<section class="voyage voyage-history" aria-labelledby="${id}">
        <h2 id="${id}">${title}</h2>
        <p><strong>${text(plan.name)}</strong> · ${date(day)}</p>
        <p class="voyage-date">${source(report, 'Operator confirmation')} · Checked ${date(checked)}</p>
        <details>
          <summary>${asSailed ? 'Itinerary as sailed' : 'Original planned itinerary'} · ${route.rows.length} days</summary>
          <p class="note">${source(route.source, asSailed ? 'Verified voyage record' : 'Original schedule')} · Checked ${date(asSailed ? checked : entry.plannedOn)}. ${asSailed ? '' : 'The published schedule does not confirm actual port calls or times.'}</p>
          ${schedule(route, day)}
        </details>
      </section>`;
  }).join('\n');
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
  if (status === 'in_service' && p) throw Error('Confirm the sailing before removing its preview');
  const history = archive(slug, record, preview);
  const permanent = [history, timeline].filter(Boolean).join('\n      ');
  const head = '<link rel="stylesheet" href="/assets/css/ship-lifecycle.css">';
  if (!preview || !p) return { head: history ? head + '\n  <script defer src="/assets/js/ship-lifecycle.js"></script>' : head, pill, body: permanent };
  if (!target || !p.sailing || !p.rows?.length) throw Error('Missing sailing details');
  if (p.departure && (!p.departure.startsWith(target + 'T') || !/(Z|[+-]\d\d:\d\d)$/.test(p.departure) ||
      !Number.isFinite(Date.parse(p.departure)))) throw Error('Expected local departure with UTC offset');
  const clock = p.departure ? '<span class="voyage-clock" data-ship-departure="' + text(p.departure) + '">Scheduled departure</span>' : '';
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
          <summary>Planned itinerary · ${p.rows.length} days</summary>
          ${schedule(p, target)}
          <p class="note">${text(p.note)}</p>
        </details>
      </section>`;
  return { head: head + '\n  <script defer src="/assets/js/ship-lifecycle.js"></script>', pill, body: body + '\n      ' + permanent };
}
module.exports = { records, render, confirmService, directoryStates };
