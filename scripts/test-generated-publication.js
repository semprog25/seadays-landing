'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const {
  getArticleBodyHtml, prepareBlogBodyForRender, buildArticleHtml, buildIndexArticleCardHtml,
  buildHomePageBlogCards, buildSitemapXml, httpsGet, httpsPostJson,
} = require('./generateBlogs');
const { buildCountryImagesManifest } = require('./lib/portsDirectoryIndex');
const { pickBlogArticlesForEntity, buildPortRelatedReadingHtml } = require('./lib/seoShipPortPages');
const { loadArticleStubsFromDisk } = require('./lib/portsDirectoryFeaturedGuides');
const {
  assertReviewedArticle, assertReviewedBody, assertIndexCard, assertReading, assertCountryImages,
  assertDirectoryTiles, assertDisclosure, assertSitemapTransition,
} = require('./assert-generated-publication');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const review = require('../data/blog-body-overrides/meta.json');
const recommendations = require('../data/reviewed-port-reading.json');
const countries = require('../data/ports-directory-country-images.json').countries;

test('stale CMS bodies and card text yield the final editorial source on each render', async () => {
  for (const [slug, record] of Object.entries(review).filter(([, entry]) => entry.finalBody)) {
    const source = read('data/blog-body-overrides/' + slug + '.html');
    const url = 'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/blog-images/test.jpg';
    const article = { id: slug, slug, title: 'CMS title', excerpt: 'CMS teaser', content: '<p>CMS copy</p>', thumbnailUrl: url };
    const render = async () => {
      const body = prepareBlogBodyForRender(article, await getArticleBodyHtml(article), [article], [], [], [], root);
      return buildArticleHtml(article, body, null, null, []);
    };
    const page = await render();
    assertReviewedArticle(page, source, slug, record);
    assert.throws(() => assertReviewedArticle(page.replace('"articleBody":"', '"articleBody":"CMS '), source, slug, record), /Structured article body/);
    assert.equal(await render(), page);
    assert.ok(page.includes(record.readMins + ' min read'));
    const card = buildIndexArticleCardHtml(article, { url, source: 'thumbnail', type: 'supabase' }, false, root);
    assertIndexCard(card, slug, record);
    assert.throws(() => assertIndexCard(card.replace('article-card-title', 'missing-title'), slug, record));
  }
});

test('article navigation and recommendation labels honor reviewed metadata before the CMS title', async () => {
  const slug = 'the-seadays-drink-package-calculator-math-that-tells-you-when-to-skip-the-package-entirely';
  const thumbnailUrl = 'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/blog-images/test.jpg';
  const article = { id: 'existing-story', slug: 'existing-story', title: 'Cruise planning', thumbnailUrl };
  const related = { slug, title: 'Stale CMS reference title', thumbnailUrl, excerpt: 'A practical guide to cruise budgets.' };
  const page = await buildArticleHtml(article, '<p>Reviewed body.</p>', related, null, [related]);
  const { title } = review[slug];
  assert.ok(page.includes('<span>' + title + '</span>'));
  assert.ok(page.includes('class="more-card-title">' + title + '</h3>'));
  assert.ok(page.includes('alt="' + title + '"'));
  assert.doesNotMatch(page, /Stale CMS reference title/);
});

test('generated shell whitespace is immaterial and source edits must agree with the rendered body', () => {
  const page = body => '<main>\n   <div class="article-body">' + body + '</div>\n</main>';
  const updated = '<p>Gratuities</p>';
  assertReviewedBody(page('\n' + updated), updated, 'spending');
  assert.throws(() => assertReviewedBody(page('<p><a>Gratuities</a></p>'), updated, 'spending'));
});

test('both port writers select and render the signed-off recommendations from canonical articles', () => {
  const articles = loadArticleStubsFromDisk(root, { canonicalOnly: true });
  for (const [slug, expected] of Object.entries(recommendations)) {
    const rendered = buildPortRelatedReadingHtml(pickBlogArticlesForEntity(articles, { slug }, 3));
    const section = read('ports/' + slug + '/index.html').match(/<section[^>]*id="more-reading"[\s\S]*?<\/section>/)[0];
    assert.equal(rendered, section, slug);
    assertReading(rendered, expected, slug);
    assert.throws(() => assertReading(rendered.replace('/blog/' + expected[0], '/blog/other'), expected, slug));
  }
});

test('country overrides take precedence over catalogue order and preserve required credit', () => {
  const firstPort = { slug: 'alicante-spain', country: 'Spain', directoryImageUrl: '/assets/img/ports-directory/ports/alicante-spain/reviewed-destination.webp' };
  const manifest = buildCountryImagesManifest([firstPort], root).manifest;
  const page = () => '<script type="application/json" id="portsDirectoryCountryImages">' + JSON.stringify(manifest) + '</script>';
  assertCountryImages(page(), countries);
  assert.equal(manifest.spain.sourcePortSlug, 'barcelona-spain');
  manifest.spain.url = firstPort.directoryImageUrl;
  assert.throws(() => assertCountryImages(page(), countries), /Country image: spain/);
  const [key, record] = Object.entries(countries).find(([, source]) => source.attributionRequired);
  delete manifest[key].photographer;
  assert.throws(() => assertCountryImages(page(), { [key]: record }), /photographer/);
});

test('a different destination image on an approved tile fails the push guard', () => {
  const src = require('../data/ports-directory-image-review-state.json').humanApproved['curacao-willemstad-curacao'].url;
  const card = '<a data-item="curacao-willemstad-curacao"><img src="' + src + '"></a>';
  assertDirectoryTiles(card);
  assert.throws(() => assertDirectoryTiles(card.replace(src, countries.spain.url)), /Directory tile photo/);
});

test('disclosures and eligible sitemap URLs stay protected, including against a partial feed', () => {
  assertDisclosure('<main>Privacy</main>', 'privacy.html');
  assert.throws(() => assertDisclosure('<script src="/assets/js/seadays-google-cmp.js"></script>', 'cookies.html'));
  const old = '<url><loc>https://seadays.app/blog/approved/</loc></url>';
  assert.throws(() => assertSitemapTransition(old, '', () => true), /Eligible URL removed/);
  assertSitemapTransition(old, '', () => false);
  assertSitemapTransition(old, old + '<url><loc>https://seadays.app/blog/new/</loc></url>', () => true);
});

test('generated robots changes cannot silently retire an allowlisted guide', () => {
  const catalogue = { ports: ['port-a'], ships: ['ship-b'] };
  const entry = path => '<url><loc>https://seadays.app/' + path + '/</loc></url>';
  const port = entry('ports/port-a');
  const ship = entry('ships/ship-b');
  const other = entry('ships/port-a');
  const removedByGenerator = () => false;
  const before = port + ship + other;
  for (const retained of [port, ship]) {
    // Replacing a guide with a new URL keeps the count but changes membership.
    assert.throws(() => assertSitemapTransition(before, retained + other + entry('blog/new'),
      removedByGenerator, catalogue), /Allowlisted catalogue URL removed/);
  }
  assertSitemapTransition(before, port + ship, removedByGenerator, catalogue);
  assertSitemapTransition(before, before + entry('blog/new'), () => true, catalogue);
  assert.throws(() => assertSitemapTransition(before, port + ship, () => true, catalogue),
    /Eligible URL removed/);
});

test('reviewed title replaces stale contextual labels for the exact canonical destination', () => {
  const slug = 'cruise-hacks-nobody-talks-about-that-save-you-hundreds';
  const record = review[slug];
  const href = `/blog/${slug}/`;
  const fixture = [
    `<a href="${href}" class="contextual-link">${record.previousTitle}</a>`,
    `<a href="${href}">Compare expenses</a>`,
    `<a href="/blog/other/">${record.previousTitle}</a>`,
  ].join(' ');
  const article = { id: 'existing-story', slug: 'existing-story', title: 'Cruise planning' };
  const rendered = prepareBlogBodyForRender(article, fixture, [article], [], [], [], root);
  assert.equal(rendered, fixture.replace(record.previousTitle, record.title));
});

test('scoped port changes preserve publication controls and render the authoritative arrival and entry guidance', () => {
  const guides = require('../data/public-port-guides.json').byAppPortId;
  const sitemap = read('sitemap.xml');
  const page = (slug) => {
    const html = read(`ports/${slug}/index.html`);
    assert.match(html, /<meta name="robots" content="noindex,\s*follow">/);
    assert.ok(html.includes(`<link rel="canonical" href="https://seadays.app/ports/${slug}/">`));
    assert.ok(!sitemap.includes(`/ports/${slug}/`));
    return html;
  };
  const section = (html, id) => html.match(new RegExp(`<section[^>]*id="${id}"[^>]*>[\\s\\S]*?</section>`))?.[0] || '';
  const tokyo = page('tokyo-yokohama-japan');
  const facts = section(tokyo, 'quick-facts');
  assert.ok(facts.includes(guides.yokohama.gettingThere.quickFactSummary));
  assert.doesNotMatch(facts, /Tokyo International Cruise…/);
  assert.equal(guides.yokohama.researchImport.owner_indexing_authorized, false);
  const [edinburghId, edinburghSlug, edinburghRepeat] = [
    'edinburgh',
    'edinburgh-south-queensferry-united-kingdom',
    'For Edinburgh,',
  ];
  const edinburghEntry = section(page(edinburghSlug), 'entry-requirements');
  const { entrySourceUrl, entrySourceLabel } = guides[edinburghId].politics;
  assert.ok(edinburghEntry.includes(`<a href="${entrySourceUrl}">${entrySourceLabel}</a>`));
  assert.ok(!edinburghEntry.includes(edinburghRepeat));

  const kielHtml = read('ports/kiel-germany/index.html');
  assert.match(kielHtml, /<meta name="robots" content="index, follow">/);
  assert.ok(sitemap.includes('/ports/kiel-germany/'));
  const kielEntry = section(kielHtml, 'entry-requirements');
  assert.ok(!kielEntry.includes('For Kiel,'));
  const kielGetting = section(kielHtml, 'getting-there');
  for (const field of ['terminalSource', 'transportSource']) {
    const { label, url } = guides.kiel.gettingThere[field];
    assert.ok(kielGetting.includes(`<a href="${url}">${label}</a>`));
  }
});


test('PR199 and PR204 sitemap regeneration preserves released dates and ordering on a fresh checkout', () => {
  const published = read('sitemap.xml');
  const slugs = [...published.matchAll(/<loc>https:\/\/seadays\.app\/blog\/([^/]+)\//g)].map(match => match[1]);
  const sourceOrder = slugs.reverse().map(slug => ({ slug }));
  const fromDisk = buildSitemapXml(root);
  assert.equal(fromDisk.count, [...published.matchAll(/<loc>/g)].length);
  assert.equal(fromDisk.xml, published);
  assert.equal(buildSitemapXml(root, { articles: sourceOrder }).xml, published);
});

test('sitemap generation adds eligible articles, updates real source dates and still drops a publication hold', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-sitemap-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const write = (file, contents) => {
    const target = path.join(tmp, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
    fs.utimesSync(target, new Date('2026-12-13T00:00:00Z'), new Date('2026-12-13T00:00:00Z'));
  };
  const old = 'https://seadays.app/blog/old/';
  const held = 'https://seadays.app/blog/held/';
  const home = 'https://seadays.app/';
  const fresh = 'https://seadays.app/blog/new/';
  const entry = (loc, date) => `  <url><loc>${loc}</loc><lastmod>${date}</lastmod></url>\n`;
  write('sitemap.xml', '<urlset>\n' + entry(old, '2026-12-09') + entry(held, '2026-12-09') + entry(home, '2026-12-09') + '</urlset>');
  write('index.html', '<head></head>');
  write('blog/old/index.html', '<head></head>');
  write('blog/new/index.html', '<head></head>');
  write('blog/held/index.html', '<head><meta name="robots" content="noindex"></head>');
  write('about.html', '<head></head>');
  const articles = [
    { slug: 'new', publishedAt: '2026-12-12' },
    { slug: 'held', updatedAt: '2026-12-12' },
    { slug: 'old', updatedAt: '2026-12-11' },
  ];
  const { xml, count, dropped } = buildSitemapXml(tmp, { articles });
  assert.equal(count, 4);
  assert.deepEqual(dropped.filter(item => item.reason === 'noindex'), [{ loc: held, reason: 'noindex' }]);
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>(?:<lastmod>(.*?)<\/lastmod>)?/g)].map(([, loc, date]) => [loc, date]), [
    [old, '2026-12-11'], [home, '2026-12-09'], ['https://seadays.app/about.html', undefined], [fresh, '2026-12-12'],
  ]);
  write('sitemap.xml', xml);
  assert.equal(buildSitemapXml(tmp, { articles }).xml, xml);
});

test('the PR204 homepage excerpt keeps reviewed punctuation and ordinary cards still render CMS excerpts', async () => {
  const slug = 'cruise-drink-calculator-when-the-beverage-package-actually-loses-money';
  const thumbnailUrl = 'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/blog-images/test.jpg';
  const article = { slug, thumbnailUrl, title: review[slug].title, excerpt: review[slug].description };
  const rendered = await buildHomePageBlogCards([article, { ...article, slug: 'new-story', excerpt: 'A new CMS excerpt' }], root);
  assert.ok(read('index.html').includes('class="blog-card-excerpt">' + review[slug].description + '</p>'));
  assert.ok(rendered.includes('class="blog-card-excerpt">' + review[slug].description + '</p>'));
  assert.match(rendered, /class="blog-card-excerpt">A new CMS excerpt\.\.\.<\/p>/);
});

test('CMS JSON keeps Flåm and Ålesund across response chunk boundaries', async t => {
  const fixture = { excerpt: 'Ports like Bergen, Flåm, Geiranger, Ålesund, Stavanger, and Olden offer alternatives.' };
  const bytes = Buffer.from(JSON.stringify(fixture));
  const split = bytes.indexOf(Buffer.from('å')) + 1;
  const chunks = [bytes.subarray(0, split), bytes.subarray(split)];
  assert.match(chunks.join(''), /Fl��m/);
  const request = (_url, _options, callback) => {
    const req = new EventEmitter();
    req.setTimeout = req.write = req.end = () => {};
    queueMicrotask(() => {
      const response = new PassThrough();
      response.statusCode = 200;
      callback(response);
      response.write(chunks[0]);
      response.end(chunks[1]);
    });
    return req;
  };
  t.mock.method(https, 'get', request);
  t.mock.method(https, 'request', (options, callback) => request('', options, callback));
  assert.deepEqual(await httpsGet('https://example.test/'), fixture);
  assert.deepEqual(await httpsPostJson('https://example.test/', {}), fixture);
});

test('the standalone Prestige guide survives catalogue discovery, app overlap and cleanup', t => {
  const { directoryShips, generatedShips, buildShipsIndexHtml, removeOrphanShipPortDirectories } = require('./generateBlogs');
  const { allShips } = require('./lib/appCruiseDataset');
  const slug = 'seven-seas-prestige';
  const file = 'ships/' + slug + '/index.html';
  const { buildSeoShipRecords } = require('./lib/seoShipPortPages');
  const app = buildSeoShipRecords(allShips.filter(s => !s.status || s.status === 'active'));
  const generated = generatedShips([...app, { slug }]);
  assert.deepEqual(generated, app.filter(s => s.slug !== slug));
  assert.equal(buildSitemapXml(root, { seoShips: generated }).xml, read('sitemap.xml'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prestige-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const target = path.join(tmp, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  assert.equal(directoryShips([], tmp).length, 0);
  fs.writeFileSync(target, read(file));
  fs.mkdirSync(path.join(tmp, 'ships', 'unused-test-ship'));
  removeOrphanShipPortDirectories(tmp, generated, []);
  assert.equal(fs.readFileSync(target, 'utf8'), read(file));
  assert.ok(!fs.existsSync(path.join(tmp, 'ships', 'unused-test-ship')));
  const ships = directoryShips([...generated, { slug }], tmp);
  assert.equal(ships.length, generated.length + 1);
  const html = buildShipsIndexHtml({ ships, articles: [], featuredGuideCardsHtml: '' });
  for (const index of [html, read('ships/index.html')]) {
    const cards = JSON.parse(index.match(/id="shipsDirectoryCatalog">(.+?)<\/script>/)[1]);
    const matches = cards.filter(c => c.slug === slug);
    assert.equal(matches.length, 1);
    const card = matches[0];
    assert.equal(card.line, 'Regent Seven Seas Cruises');
    assert.equal(card.imgUrl, '/assets/img/ships-directory/ships/seven-seas-prestige/rssc-water-1-800.webp');
    assert.ok(read(file).includes(card.imgUrl + ' 800w'));
    assert.ok(fs.existsSync(path.join(root, card.imgUrl)));
    assert.equal(card.renderingCredit, 'Artist’s rendering ©RSSC');
    assert.ok(card.imgAlt.includes('Seven Seas Prestige') && read(file).includes(card.imgAlt));
    assert.ok(!card.photoCredit);
    // Ships index: catalogue/noscript link + New & upcoming spotlight card
    assert.equal(index.split('href="/ships/' + slug + '/"').length, 3);
  }
  fs.writeFileSync(target, '<meta name="robots" content="noindex, follow">');
  assert.equal(directoryShips([{ slug }], tmp).length, 0);
  assert.ok(!buildSitemapXml(tmp, { seoShips: generated }).xml.includes('/ships/' + slug + '/'));
});

const { fetchWebsiteArticles, isWebsiteArticle } = require('./lib/websiteArticles');
const { assertDirectoryCoverage, directoryArticles } = require('./lib/blogDirectory');

test('website pagination counts IDs across page boundaries and follows the actual batch size', async () => {
  const rows = Array.from({ length: 119 }, (_, id) => ({
    id: 'post-' + id, slug: 'post-' + (id % 115), isDraft: false, showOnWebsite: true,
  }));
  const requests = [];
  const fetched = await fetchWebsiteArticles(async query => {
    requests.push(query);
    const start = Number(new URLSearchParams(query).get('offset'));
    const articles = rows.slice(start, start + 100);
    return { success: true, total: rows.length, articles, hasMore: start + articles.length < rows.length };
  });
  assert.deepEqual(requests, ['?limit=100&offset=0&forWebsite=1', '?limit=100&offset=100&forWebsite=1']);
  assert.deepEqual(fetched, rows);
});

test('missing visibility, hidden rows, draft rows and inconsistent pages cannot publish a partial feed', async () => {
  const article = { id: 'published', isDraft: false, showOnWebsite: true };
  const page = { success: true, total: 1, hasMore: false, articles: [article] };
  for (const change of [{ isDraft: true }, { showOnWebsite: false }, { isDraft: undefined }, { showOnWebsite: undefined }]) {
    const row = { ...article, ...change };
    assert.equal(isWebsiteArticle(row), false);
    await assert.rejects(fetchWebsiteArticles(async () => ({ ...page, articles: [row] })), /Non-public/);
  }
  for (const change of [{ success: false }, { total: 2 }, { hasMore: true }, { articles: null }]) {
    await assert.rejects(fetchWebsiteArticles(async () => ({ ...page, ...change })), /Portside/);
  }
  const first = { ...page, total: 2, hasMore: true };
  for (const next of [page, { ...first, articles: [] }, { ...first, hasMore: false }]) {
    await assert.rejects(fetchWebsiteArticles(async query => query.includes('offset=0') ? first : next), /Portside/);
  }
});

test('only reviewed, listed, self-canonical website editions supplement public feed cards', () => {
  const slug = 'the-future-of-cruising-ai-smart-ships-floating-cities';
  const original = read('blog/' + slug + '/index.html');
  const xml = read('sitemap.xml');
  const reviewed = new Map([[slug, { original }], ['unreviewed', { original }]]);
  const [article] = directoryArticles([], reviewed, xml);
  assert.equal(article.slug, slug);
  assert.deepEqual(directoryArticles([article], reviewed, xml), [article]);
  assert.deepEqual(directoryArticles([], reviewed, ''), []);
  assert.deepEqual(directoryArticles([], new Map(), xml), []);
  for (const tag of ['<meta name="robots" content="noindex">', '<meta http-equiv="refresh" content="0">']) {
    assert.deepEqual(directoryArticles([], new Map([[slug, { original: tag + original }]]), xml), []);
  }
});

test('the searchable grid covers the sitemap once per article, independently of featured cards', () => {
  const html = read('blog/index.html');
  const xml = read('sitemap.xml');
  assertDirectoryCoverage(html, xml);
  const missing = html.replace(/(id="blogGrid">\s*<a )href=/, '$1data-old=');
  assert.notEqual(missing, html);
  assert.throws(() => assertDirectoryCoverage(missing, xml), /directory and sitemap/);
});

test('the solo guide retains both store links with the raster badges accepted by the image validator', () => {
  const slug = 'solo-cruising-in-2026-safety-cabins-dining-and-making-friends-at-sea';
  for (const [file, count] of [['data/blog-body-overrides/' + slug + '.html', 1], ['blog/' + slug + '/index.html', 2]]) {
    const html = read(file);
    for (const badge of ['app-store', 'google-play']) {
      const url = '/assets/img/badges/' + badge + '.png';
      assert.ok(fs.existsSync(path.join(root, url)));
      assert.equal(html.split('src="' + url + '"').length - 1, count);
    }
    assert.doesNotMatch(html, /<img[^>]+src="[^"]+\.svg"/i);
  }
});
