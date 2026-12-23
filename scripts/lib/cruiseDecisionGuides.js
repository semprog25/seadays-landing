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
  const block = buildDecisionGuide(slug, escapeHtml);
  if (!block) return html;
  const marker = '<section class="pg-section" id="quick-facts">';
  if (!html.includes(marker)) throw new Error('Missing quick-facts insertion point for ' + slug);
  return html.replace(marker, block + '\n' + marker);
}

module.exports = { buildDecisionGuide, insertPortDecision };
