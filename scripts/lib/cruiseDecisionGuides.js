'use strict';

const plans = require('../../data/cruise-decision-guides.json');

function buildDecisionGuide(slug, escapeHtml) {
  if (!Object.hasOwn(plans, slug)) return '';
  const plan = plans[slug];
  const items = plan.steps.map(step => '<li>' + escapeHtml(step) + '</li>').join('');
  const links = plan.links.map(([label, url]) => {
    if (!/^(?:https:\/\/|\/(?!\/))/.test(url)) throw new Error('Invalid guide URL for ' + slug);
    return '<a href="' + escapeHtml(url) + '">' + escapeHtml(label) + '</a>';
  });
  return '<section class="pg-section seo-body" id="trip-decision"><h2>' + escapeHtml(plan.heading) +
    '</h2><ol>' + items + '</ol><p>' + escapeHtml(plan.example) + '</p><p>' +
    links.join(' · ') + '</p></section>';
}

function insertPortDecision(html, slug, escapeHtml) {
  if (slug === 'hamburg-germany' && !html.includes('id="hamburg-2027"')) {
    const weather = '<section class="pg-section" id="weather-best-time">';
    if (!html.includes(weather)) throw new Error('Missing Hamburg weather section');
    const outlook = [
      '<section class="pg-section" id="hamburg-2027">',
      '<h2>Hamburg in 2027: 362 cruise calls, shore power expected</h2>',
      '<p class="pg-prose">Hamburg is not a summer-only cruise port anymore. After forecasting a record of more than 1.5 million passengers for 2026, <a class="pg-editorial-link" href="https://cruisegate-hamburg.de/2026/12/10/hamburg-wachstum/">Cruise Gate Hamburg</a> expects 362 ocean cruise calls in 2027 — and around 42 percent of planned arrivals fall in winter and shoulder season. For passengers that means more choice of sailings from your doorstep, including maiden calls from Explora IV and Norwegian Jewel.</p>',
      '<p class="pg-prose">It also means cleaner air at the berth: from 2027, ships equipped for shore power are <a class="pg-editorial-link" href="https://www.hamburg-port-authority.de/de/aktuelles-presse/default-a271e1f0f7500a91651f12c1cc7eafc3-4">expected to plug in</a> at Hamburg’s terminals where possible instead of running engines in port. Hamburg planned shore power at all three cruise terminals for 2026, four years ahead of the EU requirement for covered ports in 2030.</p>',
      '<p class="pg-prose">Planning a Hamburg sailing? Check your terminal (HafenCity, Altona or Steinwerder) before you travel — with this many calls, the right terminal matters.</p>',
      '<p class="pg-prose"><a class="pg-editorial-link" href="/cruise-roll-calls/">Find your sailing’s roll call on SeaDays.</a></p>',
      '</section>',
    ].join('');
    html = html.replace(weather, outlook + '\n' + weather);
  }
  const block = buildDecisionGuide(slug, escapeHtml);
  if (!block) return html;
  const marker = '<section class="pg-section" id="quick-facts">';
  if (!html.includes(marker)) throw new Error('Missing quick-facts insertion point for ' + slug);
  return html.replace(marker, block + '\n' + marker);
}

module.exports = { buildDecisionGuide, insertPortDecision };
