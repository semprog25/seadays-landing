'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { execFileSync, spawnSync } = require('node:child_process');
const { buildArticleHtml, prepareBlogBodyForRender } = require('../../scripts/generateBlogs');
const {
  BASELINE, MORE_CARD_VISIBILITY_RULE, approvalHash, assertFinalBlogRecommendations,
  loadReviewedRecommendations, recommendationTargets,
} = require('../../scripts/lib/blogRecommendations');
const root = path.join(__dirname, '../..');
const validationEnv = { ...process.env, NODE_PATH: path.join(root, 'node_modules') };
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
  '.webp"><style>' + MORE_CARD_VISIBILITY_RULE + '</style></head><body><article><h1>Published ' + slug + '</h1><div class="article-body">' +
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


function installPublicationCliFixture(dir) {
  fs.cpSync(path.join(root, 'scripts'), path.join(dir, 'scripts'), { recursive: true });
  for (const file of [
    'data/audit-holdback.json',
    'data/cruise-decision-guides.json',
    'data/reviewed-port-reading.json',
  ]) {
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
}

test('the final publication CLI rejects later recommendation drift and outstanding approved decisions without rewriting files', (t) => {
  const { dir, file, resolve } = fixture(t);
  installPublicationCliFixture(dir);
  const original = fs.readFileSync(file('fixture'), 'utf8');
  assert.equal(resolve().get('fixture').html, original);
  assert.doesNotThrow(() => assertFinalBlogRecommendations(dir));

  function rejects(message) {
    const before = fs.readFileSync(file('fixture'), 'utf8');
    const result = spawnSync(process.execPath, ['scripts/assert-generated-publication.js'], {
      cwd: dir, env: validationEnv, encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.equal(fs.readFileSync(file('fixture'), 'utf8'), before);
  }

  fs.writeFileSync(file('fixture'), original.replace(cards(order[0]), cards(order[0].toReversed())));
  rejects(/fixture has unresolved cards order/);
  fs.writeFileSync(file('fixture'), original.replace('class="more-to-read-grid"', 'class="more-to-read-grid" data-shuffle-more'));
  rejects(/fixture has invalid visible card order/);
  fs.writeFileSync(file('fixture'), original.replace(MORE_CARD_VISIBILITY_RULE, ''));
  rejects(/fixture has invalid visible card order/);
  fs.writeFileSync(file('fixture'), original);

  const beta = fs.readFileSync(file('beta'), 'utf8');
  fs.writeFileSync(file('beta'), beta.replace('</head>', '<meta name="robots" content="noindex"></head>'));
  rejects(/held published article beta/);
  fs.writeFileSync(file('beta'), beta);

  const canonical = path.join(dir, 'data/blog-canonical-clusters.json');
  fs.writeFileSync(canonical, JSON.stringify({ beta: 'other' }));
  rejects(/fixture has unapplied recommendation decisions/);
  fs.writeFileSync(canonical, '{}');

  const corrections = path.join(dir, 'data/blog-article-corrections.json');
  for (const decision of [
    { slugRenames: { beta: 'other' } },
    { titleBySourceSlug: { alpha: 'Approved title' } },
    { recommendationAltBySlug: { beta: 'Approved alt' } },
  ]) {
    fs.writeFileSync(corrections, JSON.stringify(decision));
    rejects(/fixture has unapplied recommendation decisions/);
  }
  fs.writeFileSync(file('fixture'), original.replace(' alt="Published beta"', ''));
  rejects(/missing card image alt for beta/);
  fs.writeFileSync(file('fixture'), original);

  const applied = loadReviewedRecommendations(dir).get('fixture').html;
  fs.writeFileSync(file('fixture'), applied);
  assert.doesNotThrow(() => assertFinalBlogRecommendations(dir));
  assert.equal(fs.readFileSync(file('fixture'), 'utf8'), applied);
});

test('the actual safe-push rejects a clean rebase with an unapplied newer retirement', (t) => {
  const { dir, file } = fixture(t);
  const remote = path.join(dir, 'origin.git');
  const checkout = path.join(dir, 'editor');
  const runner = path.join(dir, 'runner');
  fs.mkdirSync(checkout);
  for (const directory of ['blog', 'data']) fs.renameSync(path.join(dir, directory), path.join(checkout, directory));
  installPublicationCliFixture(checkout);

  const git = (cwd, ...args) => execFileSync('git', [
    '-c', 'user.name=Publication fixture', '-c', 'user.email=publication@example.test', ...args,
  ], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(dir, 'init', '--bare', '--initial-branch=main', remote);
  git(checkout, 'init', '--initial-branch=main');
  git(checkout, 'add', '.');
  git(checkout, 'commit', '-m', 'Reviewed generation base');
  git(checkout, 'remote', 'add', 'origin', remote);
  git(checkout, 'push', 'origin', 'main');
  git(dir, 'clone', remote, runner);
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(runner, 'node_modules'), 'dir');
  const source = git(runner, 'rev-parse', 'HEAD');

  const relative = path.relative(dir, file('fixture'));
  const output = path.join(runner, relative);
  const original = fs.readFileSync(output, 'utf8');
  assert.equal(loadReviewedRecommendations(runner).get('fixture').html, original);
  fs.writeFileSync(output, original.replace('Bring your itinerary.', 'Bring your printed itinerary.'));
  assert.doesNotThrow(() => assertFinalBlogRecommendations(runner));

  fs.writeFileSync(path.join(checkout, 'data/blog-article-corrections.json'),
    JSON.stringify({ retiredRecommendations: { beta: 'Approved retirement, concurrent editorial decision fixture' } }));
  git(checkout, 'add', 'data/blog-article-corrections.json');
  git(checkout, 'commit', '-m', 'Approve retirement after generation starts');
  git(checkout, 'push', 'origin', 'main');
  const latest = git(checkout, 'rev-parse', 'HEAD');

  const result = spawnSync('bash', ['scripts/ci-safe-push-generated.sh'], {
    cwd: runner,
    env: { ...validationEnv, SOURCE_SHA: source, COMMIT_PATHS: 'blog', REMOTE_REF: 'origin/main', PUSH_REMOTE: 'origin', PUSH_BRANCH: 'main' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /main moved during generation/);
  assert.match(result.stderr, /fixture has unapplied recommendation decisions/);
  assert.equal(git(runner, 'rev-parse', 'HEAD^'), latest, 'rebase completed before validation');
  assert.equal(git(dir, '--git-dir=' + remote, 'rev-parse', 'main'), latest, 'stale output never reached main');
  assert.match(fs.readFileSync(output, 'utf8'), /Bring your printed itinerary/);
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
