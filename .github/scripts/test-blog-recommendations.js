'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildArticleHtml, prepareBlogBodyForRender } = require('../../scripts/generateBlogs');
const {
  BASELINE, approvalHash, loadReviewedRecommendations, recommendationTargets,
} = require('../../scripts/lib/blogRecommendations');
const root = path.join(__dirname, '../..');
const article = {
  slug: 'fixture', id: 'fixture', title: 'Cruise planning', tags: ['cruise'],
  publishedAt: '2026-03-01', updatedAt: '2026-03-05',
};
const prose = '<p>Plan before booking.</p><p>Read your cabin notes.</p><p>Bring your itinerary.</p>';
const candidates = ['alpha', 'beta', 'gamma', 'other'].map((slug) => ({
  id: slug, slug, title: 'Cruise ' + slug, excerpt: 'Cruise passenger advice', tags: ['cruise'],
}));
const link = (slug) => '<a href="/blog/' + slug + '/" class="contextual-link">Published ' + slug + '</a>';
const card = (slug) => '<a href="/blog/' + slug + '/" class="more-card">' +
  '<img src="/assets/' + slug + '.webp" alt="Published ' + slug + '">' +
  '<div class="more-card-body"><h3 class="more-card-title">Published ' + slug + '</h3>' +
  '<p class="more-card-excerpt">Reviewed summary.</p></div></a>';
const cards = (slugs) => '<section class="more-to-read"><h2>More to Read</h2><div class="more-to-read-grid">' +
  slugs.map(card).join('') + '</div></section>';
const topic = (slugs) => '<section class="same-topic-section"><h2>More on this topic</h2><ul class="same-topic-list">' +
  slugs.map((slug) => '<li>' + link(slug) + '</li>').join('') + '</ul></section>';
const inline = (slugs) => '<p class="related-inline">Related: ' + slugs.map(link).join(' · ') + '</p>';
const order = [['beta', 'alpha'], ['gamma', 'beta'], ['alpha', 'gamma']];
const published = (slug, inner = '') => '<html><head><link rel="canonical" href="https://seadays.app/blog/' + slug +
  '/"><meta name="description" content="Approved &amp; current"><meta property="og:image" content="/assets/' + slug +
  '.webp"></head><body><article><h1>Published ' + slug + '</h1><div class="article-body">' +
  prose + '</div>' + inner + '</article></body></html>';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-recommendations-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (slug) => path.join(dir, 'blog', slug, 'index.html');
  for (const slug of ['fixture', ...candidates.map((entry) => entry.slug)]) {
    fs.mkdirSync(path.dirname(file(slug)), { recursive: true });
    fs.writeFileSync(file(slug), published(slug, slug === 'fixture' ? cards(order[0]) + inline(order[1]) + topic(order[2]) : ''));
  }
  const slugs = ['fixture', 'alpha', 'beta', 'gamma'];
  fs.mkdirSync(path.dirname(path.join(dir, BASELINE)), { recursive: true });
  fs.writeFileSync(path.join(dir, BASELINE), JSON.stringify({
    version: 1, publication: { commit: 'a'.repeat(40), tree: 'b'.repeat(40) }, slugs,
    articles: [order.map((group) => group.map((slug) => slugs.indexOf(slug))), ...slugs.slice(1).map(() => [[], [], []])],
    approvals: { alpha: approvalHash({ title: 'Published alpha' }) },
  }));
  function resolve(redirects = {}, corrections = {}, metadata = {}) {
    return loadReviewedRecommendations(dir, redirects, { titleBySourceSlug: {}, ...corrections }, metadata);
  }
  return { dir, file, resolve };
}

test('published card, inline and same-topic order survives partial, reversed and ambiguous CMS rows', async (t) => {
  const { dir, resolve, file } = fixture(t);
  const approved = resolve().get('fixture');
  assert.equal(approved.html, fs.readFileSync(file('fixture'), 'utf8'));
  const all = [...candidates, { ...candidates[1], title: 'Unapproved duplicate' }];
  const variants = [all, all.toReversed(), [all[0]], []];
  const outputs = [];
  for (const variant of variants) {
    const body = prepareBlogBodyForRender(article, prose, variant, [], [], [], dir, approved);
    const html = await buildArticleHtml(article, body, null, null, variant, variant, { recommendations: approved });
    assert.deepEqual(recommendationTargets(html), order);
    assert.ok(html.includes('Published beta'));
    assert.ok(!html.includes('Unapproved duplicate'));
    assert.match(html, /"articleBody":"Plan before booking\. Read your cabin notes\. Bring your itinerary\."/);
    outputs.push(html);
  }
  assert.ok(outputs.every((html) => html === outputs[0]));
});

test('explicit retirement removes a slot and an authoritative canonical decision replaces in place on repeat', (t) => {
  const { file, resolve } = fixture(t);
  const decisions = { retiredRecommendations: { beta: 'Approved retirement, editorial decision fixture' } };
  const expected = [['alpha'], ['other'], ['alpha', 'other']];
  for (let i = 0; i < 2; i++) {
    const revised = resolve({ gamma: 'other' }, decisions).get('fixture');
    assert.deepEqual(recommendationTargets(revised.html), expected);
    assert.match(revised.html, />Published other<\/a>/);
    fs.writeFileSync(file('fixture'), revised.html);
    if (i) assert.equal(revised.original, revised.html);
  }
});

test('an explicit canonical replacement in a card takes image, title and excerpt from the published destination', (t) => {
  const { resolve } = fixture(t);
  const revised = resolve({ alpha: 'other' }).get('fixture');
  assert.deepEqual(recommendationTargets(revised.html), [['beta', 'other'], ['gamma', 'beta'], ['other', 'gamma']]);
  assert.match(revised.cards, /href="\/blog\/other\/"[^]*src="\/assets\/other.webp" alt="Published other"/);
  assert.match(revised.cards, /<h3 class="more-card-title">Published other<\/h3>/);
  assert.match(revised.cards, /<p class="more-card-excerpt">Approved &amp; current<\/p>/);
});

test('approved title and alt changes preserve targets and unrelated markup', (t) => {
  const { file, resolve } = fixture(t);
  const original = fs.readFileSync(file('fixture'), 'utf8');
  assert.equal(resolve({}, { titleBySourceSlug: { alpha: 'Published alpha' } }).get('fixture').html, original);
  const corrections = {
    titleBySourceSlug: { alpha: 'Approved & current' },
    recommendationAltBySlug: { alpha: 'Approved image description' },
  };
  const revised = resolve({}, corrections).get('fixture');
  assert.deepEqual(recommendationTargets(revised.html), order);
  assert.equal(revised.html, original
    .replace('alt="Published alpha"', 'alt="Approved image description"')
    .replace('>Published alpha</h3>', '>Approved &amp; current</h3>')
    .replace('>Published alpha</a>', '>Approved &amp; current</a>'));
  fs.writeFileSync(file('fixture'), revised.html);
  assert.equal(resolve({}, corrections).get('fixture').html, revised.html);
});

test('unresolved routes, holds, conflicts and changed published order fail closed', (t) => {
  const { file, resolve } = fixture(t);
  assert.throws(() => resolve({ beta: 'unpublished' }), /missing published article unpublished/);
  assert.throws(() => resolve({ beta: 'alpha', alpha: 'beta' }), /invalid canonical decision/);
  assert.throws(() => resolve({ beta: 'other' }, { retiredRecommendations: { beta: 'Conflicting fixture' } }), /conflicting/);
  const beta = fs.readFileSync(file('beta'), 'utf8');
  fs.writeFileSync(file('beta'), beta.replace('</head>', '<meta name="robots" content="noindex"></head>'));
  assert.throws(() => resolve(), /held published article beta/);
  fs.writeFileSync(file('beta'), beta);
  const html = fs.readFileSync(file('fixture'), 'utf8');
  fs.writeFileSync(file('fixture'), html.replace(cards(order[0]), cards(order[0].toReversed())));
  assert.throws(() => resolve(), /fixture has unresolved cards order/);
});

test('a legitimate new article can render recommendations under the normal generator', async () => {
  const source = { ...article, slug: 'new-cruise-article' };
  const fallback = [candidates[0], candidates[1]];
  const body = prepareBlogBodyForRender(source, prose, candidates, fallback, [], [], root);
  const html = await buildArticleHtml(source, body, null, null, fallback, fallback);
  assert.deepEqual(recommendationTargets(html), [['alpha', 'beta'], ['gamma', 'other'], ['alpha', 'beta']]);
  assert.match(html, /<link rel="canonical" href="https:\/\/seadays.app\/blog\/new-cruise-article\//);
  assert.ok(!html.includes('data-shuffle-more'));
});

test('the checked-in publication matches the reviewed ordered baseline and needs no recommendation rewrite', () => {
  const reviews = loadReviewedRecommendations(root, require('../../data/blog-canonical-clusters'),
    require('../../data/blog-article-corrections'), require('../../data/blog-body-overrides/meta'));
  const snapshot = require('../../data/blog-body-overrides/recommendations');
  for (const [slug, article] of reviews) {
    assert.equal(article.html, article.original, slug);
    assert.match(article.original, /\.more-to-read-grid > \.more-card:nth-child\(n \+ 7\)/, slug);
    assert.ok(!article.original.includes('data-shuffle-more'), slug);
  }
  assert.equal(reviews.size, snapshot.slugs.length);
});
