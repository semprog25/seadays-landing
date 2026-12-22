'use strict';
// Hand-written guide. Refresh the slots and migrate the launch copy only upon verified service.
const fs = require('node:fs');
const path = require('node:path');
const { render, records } = require('./lib/shipLifecycle');
const slug = 'seven-seas-prestige';
const file = path.join(__dirname, '..', 'ships', slug, 'index.html');
// One-time editorial migration for PRT261228. Stop if the approved article changed.
function evergreen(html, record) {
  const first = record.history?.[0];
  if (first?.kind !== 'maiden' || first.plan.sailing !== 'PRT261228' || first.day !== '2026-12-28' ||
      first.day !== record.maiden_date) throw Error('Review Prestige launch copy before transition');
  const title = 'Seven Seas Prestige Ship Guide | SeaDays';
  const description = 'Compare Seven Seas Prestige suites, dining and sea-day options. Explore the ship’s history and Regent’s original maiden itinerary from Miami.';
  if (html.includes('<title>' + title + '</title>')) return html;
  function change(from, to, count = 1) {
    if (html.split(from).length !== count + 1) throw Error('Prestige copy needs review: ' + from.slice(0, 40));
    html = html.replaceAll(from, () => to);
  }
  change('Seven Seas Prestige Ship Guide &amp; Maiden Voyage | SeaDays', title, 3);
  change('Seven Seas Prestige Ship Guide & Maiden Voyage | SeaDays', title);
  change('Plan the 11-night Seven Seas Prestige maiden voyage from Miami on 28 December 2026. Compare suites, choose dining venues and check every port time.', description, 4);
  change('New Year’s Eve at sea, then three ports in three days. The 11-night maiden voyage leaves Miami on 28 December 2026. Here’s how to plan your time ashore and choose a suite for the four days at sea.', 'Every suite has a balcony. The harder choices are how much outdoor space you need, where to eat after a long excursion and what to save for a sea day.');
  change('>Maiden itinerary</a>', '>Maiden voyage</a>');
  change('Planning your port days', 'Planning Caribbean port days');
  change('Regent calls this sailing', 'Regent named the maiden sailing');
  change('The ship visits six ports between two passages through the Florida Straits. The busiest stretch starts in Guatemala on New Year’s Day.', 'The original plan listed six ports between two passages through the Florida Straits. It put Guatemala, Belize and Honduras on consecutive days.');
  change('Progreso offers the longest call at ten hours.', 'The original schedule allowed ten hours in Progreso.');
  change('the 4 pm departures make', 'a 4 pm departure makes');
  change('for this trip starts', 'starts');
  change('Price a Miami room for 27 December', 'Price a room for the night before embarkation');
  change('Two new tables to try', 'Two tables to try');
  change('For a leisurely meal, try for 30 December after Progreso or 3 January after Roatán. Both dates leave the following morning free.', 'For a leisurely meal, reserve an evening before a sea day.');
  change('the 7 am calls at Falmouth and George Town', 'early port calls');
  change('How to use the four sea days', 'How to use your sea days');
  for (const [from, to] of [['29 December', 'First morning'], ['31 December', 'Before a port day'], ['4 January', 'After several port days'], ['7 January', 'Last evening']]) {
    change('<strong>' + from + '.</strong>', '<strong>' + to + '.</strong>');
  }
  change('before going out for New Year’s Eve', 'before heading to dinner');
  change('after the scheduled 7 am arrival in Miami', 'after arrival');
  change('The christening is planned for February 2027 in Los Angeles, with Eva Longoria as godmother.', 'Regent’s delivery announcement named Eva Longoria as godmother.');
  change('Regent’s 12-voyage inaugural season starts in the Caribbean, then crosses the Atlantic to the Iberian Peninsula and the French coast. If a late dinner ashore matters more to you than a holiday at sea, compare the European overnight calls with this Miami loop, where every port visit ends by 6 pm.', 'Regent’s inaugural programme paired Caribbean voyages with a transatlantic crossing and calls on the Iberian Peninsula and the French coast. The original Miami itinerary had no overnight port stays.');
  const questions = [
    ['When did Seven Seas Prestige enter service?', 'The maiden voyage began on 28 December 2026. Regent scheduled Azure Elegance (PRT261228) as an 11-night round trip from Miami.'],
    ['What did Regent plan for New Year’s Eve?', 'The original schedule listed 31 December as a Caribbean sea day before a planned call in Santo Tomás de Castilla, Guatemala.'],
    ['Did the maiden itinerary include a Panama Canal transit?', 'No. Regent’s original itinerary listed six Caribbean and Gulf coast port calls without a canal transit.']
  ];
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">({"@context":"https:\/\/schema.org","@type":"FAQPage".*?})<\/script>/)[1]);
  if (schema.mainEntity.length !== 5) throw Error('Review Prestige FAQs');
  for (const [i, [q, a]] of questions.entries()) {
    const item = schema.mainEntity[i];
    change(item.name, q, 2);
    change(item.acceptedAnswer.text, a, 2);
  }
  return html;
}
function refresh(html, record = records[slug]) {
  const parts = render(slug, record);
  if (record.status === 'in_service') html = evergreen(html, record);
  if (!parts.body.includes('<table>')) throw Error('Review the maiden itinerary before retiring the preview');
  for (const [name, content] of Object.entries(parts)) {
    const start = '<!-- lifecycle:' + name + ' -->';
    const end = '<!-- /lifecycle:' + name + ' -->';
    if (html.split(start).length !== 2 || html.split(end).length !== 2 || html.indexOf(end) < html.indexOf(start)) {
      throw Error('Expected a single lifecycle slot for ' + name);
    }
    html = html.slice(0, html.indexOf(start) + start.length) + content + html.slice(html.indexOf(end));
  }
  return html;
}
if (require.main === module) {
  const before = fs.readFileSync(file, 'utf8');
  const after = refresh(before);
  if (process.argv.includes('--check')) require('node:assert/strict').equal(after, before);
  else if (before !== after) fs.writeFileSync(file, after);
}
module.exports = { refresh };
