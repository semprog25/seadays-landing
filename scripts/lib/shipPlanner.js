'use strict';

// Membership is explicit. Never infer a venue from another ship's name or class.
const byShip = new Map();
for (const { ships, tips } of require('./shipPassengerTips.json')) {
  if (tips.length !== 2 || tips.some(tip => !tip.heading || !tip.text || new URL(tip.source).protocol !== 'https:')) {
    throw new Error('Invalid passenger advice for ' + ships.join(', '));
  }
  for (const slug of ships) {
    if (byShip.has(slug)) throw new Error('Duplicate passenger advice for ' + slug);
    byShip.set(slug, tips);
  }
}

function buildShipPlanner(slug, name, hero, escape) {
  const tips = byShip.get(slug);
  if (!tips) return hero;
  const heading = slug === 'albatros' || slug === 'celestyal-olympia'
    ? 'Checking an older itinerary' : 'Tips for ' + name;
  const items = tips.map(({ heading, text }) =>
    '<li><strong>' + escape(heading) + '</strong>' + escape(text) + '</li>').join('\n          ');
  const links = [...new Set(tips.map(tip => tip.source))].map(url => {
    const label = tips.filter(tip => tip.source === url).map(tip => tip.heading).join(' & ');
    return '<a href="' + escape(url) + '">' + escape(label) + '</a>';
  });
  return `<section class="ship-planner" aria-labelledby="ship-tips">
        ${hero}
        <h2 id="ship-tips">${escape(heading)}</h2>
        <ul class="ship-advice">
          ${items}
        </ul>
        <p class="ship-references">From the cruise line · ${links.join(' · ')}</p>
      </section>`;
}

module.exports = { buildShipPlanner };
