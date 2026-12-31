'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildArticleHtml, getArticleBodyHtml, patchArticleHtmlPublicationMetadata } = require('../../scripts/generateBlogs');
const { extractArticleBodyFromPage, patchContaminatedArticleBody, reviewedArticleBodyText } = require('../../scripts/lib/blogProductionHygiene');

const contaminated = 'window.dataLayer = window.dataLayer || []; window.__SEADAYS_GOOGLE_CMP_HEAD_BOOTSTRAP__ = true;';
const body = '<p>Fl&aring;m &amp; Civitavecchia — 🛳️. Use <em>local</em>’s advice and <a href="/ports/">check the port</a>.</p>' +
  '<script data-code="x > y">' + contaminated + '</script><style>.secret { color: red; }</style>' +
  '<p><span hidden>hidden text</span><span aria-hidden="true">icon label</span>Keep &#x20AC;10 &nbsp; and &lt;/script&gt; as text.</p>' +
  '<p class="related-inline">Related: a recommendation</p><aside class="get-seadays-cta">Open the app</aside>' +
  '<aside class="seadays-ad-slot"><ins class="adsbygoogle" data-ad-slot="4330928521"></ins></aside>' +
  '<figure><img src="/assets/example.webp"><figcaption>Photo credit</figcaption></figure>' +
  '<ul><li>Walk.</li><li>Take the train.</li></ul>';
const expected = 'Flåm & Civitavecchia — 🛳️. Use local’s advice and check the port. ' +
  'Keep €10 and </script> as text. Photo credit Walk. Take the train.';
const canonical = 'https://seadays.app/blog/fixture/';
const articleBlock = /(<script type="application\/ld\+json">)(\{\s*"@type":\s*"Article"[\s\S]*?\})(<\/script>)/;
const fixture = '<!doctype html><html><head><link rel="canonical" href="' + canonical + '">' +
  '<script type="application/ld+json">{ "name": "SeaDays", "@type": "Organization" }</script>' +
  '<script type="application/ld+json">{ "@type": "Article", "headline": "Approved title", "description": "Approved summary", ' +
  '"datePublished": "2026-03-01", "dateModified": "2026-03-05", "articleBody" : ' + JSON.stringify(contaminated) +
  ', "mainEntityOfPage": { "@type": "WebPage", "@id": "' + canonical + '" } }</script></head>' +
  '<body><main><article><h1>Title and byline</h1><div class="article-body">' + body +
  '</div><section class="more-to-read">More cards</section></article></main><footer>Footer</footer></body></html>';

const CELEBRITY_SOLSTICE_SITEMAP_URL = 'https://seadays.app/ships/celebrity-solstice/';

function assertProductionSitemapUrlCount(sitemap, expectedTotal = 216) {
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.equal(urls.length, expectedTotal);
  assert.equal(urls.filter((url) => url === 'https://seadays.app/ports/molde-norway/').length, 1);
  assert.equal(urls.filter((url) => url === 'https://seadays.app/ports/haugesund-norway/').length, 1);
  assert.equal(new Set(urls).size, expectedTotal);
  assert.equal(urls.filter((url) => url === CELEBRITY_SOLSTICE_SITEMAP_URL).length, 1);
  assert.equal(urls.filter((url) => url !== CELEBRITY_SOLSTICE_SITEMAP_URL).length, expectedTotal - 1);
}

function readArticle(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, raw]) => JSON.parse(raw))
    .find((value) => value['@type'] === 'Article');
}

test('structured prose excludes script, style, ads, consent and recommendation chrome', () => {
  assert.equal(reviewedArticleBodyText(body), expected);
  assert.equal(reviewedArticleBodyText(fixture), expected);
  assert.equal(reviewedArticleBodyText('<table><tr><th>Port</th><th>Time</th></tr><tr><td>Flåm</td><td>09:00</td></tr></table>'),
    'Port Time Flåm 09:00');
  const long = '<p>' + 'Sail! '.repeat(1200) + 'Final line Ω.</p>';
  assert.ok(reviewedArticleBodyText(long).endsWith('Final line Ω.'));
});

test('the repair changes only the confirmed Article field and is idempotent', () => {
  const cleaned = patchContaminatedArticleBody(fixture);
  const oldValue = JSON.stringify(contaminated);
  const newValue = JSON.stringify(expected).replace(/</g, '\\u003c');
  assert.match(cleaned, articleBlock);
  assert.equal(cleaned, fixture.replace(oldValue, () => newValue));
  assert.deepEqual(readArticle(cleaned), { ...readArticle(fixture), articleBody: expected });
  assert.equal(patchContaminatedArticleBody(cleaned), cleaned);
  assert.equal(patchContaminatedArticleBody(fixture.replace(oldValue, '"Reviewed text"')),
    fixture.replace(oldValue, '"Reviewed text"'));
});

test('the metadata fallback repairs the same defect and preserves article HTML on repeat', () => {
  const withLegacyByline = fixture.replace('Title and byline', 'Title <span class="author">Portside</span>');
  const patched = patchArticleHtmlPublicationMetadata(withLegacyByline);
  assert.equal(readArticle(patched).articleBody, expected);
  assert.equal(readArticle(patched).description, 'Approved summary');
  assert.equal(readArticle(patched).mainEntityOfPage['@id'], canonical);
  assert.ok(patched.endsWith(fixture.slice(fixture.indexOf('<div class="article-body">'))));
  assert.equal(patchArticleHtmlPublicationMetadata(patched), patched);
});

test('repair fails closed without an identifiable passenger article body', () => {
  assert.throws(() => patchContaminatedArticleBody(fixture.replace('class="article-body"', 'class="elsewhere"')),
    /article body/i);
});

test('normal article rendering produces safe structured prose on both consecutive runs', async () => {
  const article = {
    slug: 'fixture', title: 'Approved title', seoDescription: 'Approved summary',
    publishedAt: '2026-03-01', updatedAt: '2026-03-05',
  };
  const details = 'Plan more time ashore. '.repeat(120);
  const extendedBody = body + '<h2>Timing</h2><p>' + details + '</p><h2>Getting back</h2><p>Return early.</p>';
  const rendered = await buildArticleHtml(article, extendedBody, null, null, []);
  assert.equal(await buildArticleHtml(article, extendedBody, null, null, []), rendered);
  assert.ok(rendered.includes('<a href="/ports/">check the port</a>'));
  assert.ok(rendered.includes('<figcaption>Photo credit</figcaption>'));
  assert.equal((rendered.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  const structured = readArticle(rendered);
  assert.equal(structured.articleBody, `${expected} Timing ${details}Getting back Return early.`);
  assert.equal(structured.headline, 'Approved title');
  assert.equal(structured.description, 'Approved summary');
  assert.equal(structured.datePublished, '2026-03-01');
  assert.equal(structured.dateModified, '2026-03-05');
  assert.deepEqual(structured.mainEntityOfPage, { '@type': 'WebPage', '@id': canonical });
});

test('checked-in blog Article metadata contains no consent/bootstrap script text', () => {
  const repo = path.join(__dirname, '../..');
  const blog = path.join(repo, 'blog');
  for (const entry of fs.readdirSync(blog, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(blog, entry.name, 'index.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    assert.ok(patchContaminatedArticleBody(html) === html, entry.name);
  }
});

test('indexed itinerary guide keeps its URL, publication controls and worked comparison', async () => {
  const repo = path.join(__dirname, '../..');
  const slug = 'cruise-itinerary-planning-how-to-choose-the-perfect-route';
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', `${slug}.html`), 'utf8').trim();
  const meta = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', 'meta.json'), 'utf8'))[slug];
  const sitemap = fs.readFileSync(path.join(repo, 'sitemap.xml'), 'utf8');
  const canonicalUrl = `https://seadays.app/blog/${slug}/`;

  assert.match(page, new RegExp(`<link rel="canonical" href="${canonicalUrl}">`));
  assert.match(page, /<meta name="robots" content="index, follow">/);
  assert.match(page, /<span class="author">Published by SeaDays<\/span>/);
  assert.match(page, /<span>Apr 9, 2026<\/span>/);
  assert.match(page, /<span>Updated Dec 31, 2026<\/span>/);
  assert.match(page, /<span>6 min read<\/span>/);
  assert.equal(meta.reviewedReadTime, true);
  assert.equal(meta.readMins, 6);
  assert.equal(meta.dateModified, '2026-12-31');

  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  assert.equal((source.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.match(source, /Worked comparison: five port calls or three\?/);
  assert.match(source, /8 \+ 8 \+ 6 \+ 10 \+ 6 = <strong>38 hours<\/strong>/);
  assert.match(source, /10 \+ 10 \+ 10 = <strong>30 hours<\/strong>/);
  assert.match(source, /fictional seven-night routes/);
  assert.match(source, /aria-label="Worked cruise route comparison"/);
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/cruise-ship-port-arrival-time/);
  assert.match(source, /royalcaribbean\.com\/guest-terms\/cruise-ticket-contract-booking-terms-and-conditions\/master-royal-booking-conditions\//);

  assert.doesNotMatch(source, /Search results for|Sea day or last port/);
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/do-i-need-to-book-a-shore-excursion/);
  const days = [...source.matchAll(/<th scope="row">(\d)<\/th><td>(.*?)<\/td>/g)];
  assert.deepEqual(days.map((row) => Number(row[1])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(days.filter((row) => row[2] === 'Sea day').length, 3);
  const calls = [...source.matchAll(/Port [ABC] <br>(\d+):00–(\d+):00/g)];
  assert.deepEqual(calls.map((row) => Number(row[2]) - Number(row[1])), [10, 10, 10]);
  const start = 8 * 60 + 45 + 45;
  const leave = 17 * 60 + 30 - 45 - 15 - 45;
  const available = leave - start;
  assert.ok(source.includes(`Leave the museum by <strong>${Math.floor(leave / 60)}:${leave % 60}</strong>`));
  assert.ok(source.includes(`<strong>${Math.floor(available / 60)} hours ${available % 60} minutes</strong>`));
  assert.ok(source.includes(`runs ${5 * 60 + 30 - (available - 60)} minutes over`));

  const structured = readArticle(page);
  assert.equal(structured.mainEntityOfPage['@id'], canonicalUrl);
  assert.equal(structured.dateModified, '2026-12-31');
  assert.equal(structured.articleBody, reviewedArticleBodyText(source));
  assert.equal((page.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((page.match(/data-ad-slot="4330928521"/g) || []).length, 1);

  for (const [, href] of source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    if (!href.startsWith('/')) continue;
    const cleanHref = href.split(/[?#]/, 1)[0];
    const target = cleanHref.endsWith('/') ? `${cleanHref.slice(1)}index.html` : cleanHref.slice(1);
    assert.ok(fs.existsSync(path.join(repo, target)), href);
  }

  assertProductionSitemapUrlCount(sitemap);
  assert.match(sitemap, new RegExp(`<loc>${canonicalUrl}<\\/loc><lastmod>2026-12-31<\\/lastmod>`));

  const regenerated = await buildArticleHtml({
    slug,
    title: 'Cruise Itinerary Planning: How to Choose the Perfect Route',
    seoDescription: meta.description,
    publishedAt: '2026-04-09',
    updatedAt: '2026-08-18',
    readTime: 3,
  }, source, null, null, []);
  assert.match(regenerated, /<span>6 min read<\/span>/);
  assert.equal((regenerated.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.equal(readArticle(regenerated).articleBody, reviewedArticleBodyText(source));
});

test('the sample route links to three distinct worked days and their passenger sources', () => {
  const root = path.join(__dirname, '../..');
  const hub = 'cruise-itinerary-planning-how-to-choose-the-perfect-route';
  const read = slug => fs.readFileSync(path.join(root, 'data', 'blog-body-overrides', slug + '.html'), 'utf8');
  for (const [slug, source, example] of [
    ['alaska-cruise-planning-2026-inside-passage-routes-excursions-and-packing', 'www.nps.gov/glba/planyourvisit/cruise.htm', 'Glacier Bay'],
    ['norwegian-fjords-cruise-guide-best-season-key-ports-and-scenic-cruising', 'www.norwaysbest.com/en/flam/things-to-do/the-flam-railway-round-trip', 'Myrdal'],
    ['sea-day-activities-what-to-do-when-youre-not-in-port', 'www.royalcaribbean.com/booked/royal-app', 'weather'],
  ]) {
    const body = read(slug);
    assert.ok(read(hub).includes('href="/blog/' + slug + '/"'), slug);
    assert.ok(body.includes('href="/blog/' + hub + '/"'), slug);
    assert.ok(body.includes('href="https://' + source + '"'), source);
    const page = fs.readFileSync(path.join(root, 'blog', slug, 'index.html'), 'utf8');
    assert.ok(readArticle(page).articleBody.includes(example));
    assert.equal(readArticle(page).articleBody, reviewedArticleBodyText(body));
  }
});

test('indexed budget guide keeps its URL, author truth and corrected worked total', async () => {
  const repo = path.join(__dirname, '../..');
  const slug = 'cruise-budget-planner-the-categories-most-spreadsheets-forget';
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', `${slug}.html`), 'utf8').trim();
  const meta = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', 'meta.json'), 'utf8'))[slug];
  const sitemap = fs.readFileSync(path.join(repo, 'sitemap.xml'), 'utf8');
  const canonicalUrl = `https://seadays.app/blog/${slug}/`;

  assert.equal(meta.finalBody, true);
  assert.equal(meta.readMins, 7);
  assert.equal(meta.dateModified, '2026-12-23');
  assert.match(page, new RegExp(`<link rel="canonical" href="${canonicalUrl}">`));
  assert.match(page, /<meta name="robots" content="index, follow">/);
  assert.match(page, /<span class="author">Published by SeaDays<\/span>/);
  assert.doesNotMatch(page, /By Sharan Gangadharan|Reviewed by Sharan Gangadharan/);
  assert.match(page, /<span>May 17, 2026<\/span>/);
  assert.match(page, /<span>Updated Dec 23, 2026<\/span>/);
  assert.match(page, /<span>7 min read<\/span>/);

  assert.equal((source.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.match(source, /Worked example: a seven-night fly-cruise for two/);
  assert.match(source, /€799 × 2 adults<\/td><td>€1,598/);
  assert.match(source, /€15 × 2 adults × 7 nights<\/td><td>€210/);
  assert.match(source, /<th>€3,328<\/th>/);
  assert.match(source, /€1,598 \+ €560 \+ €140 \+ €90 \+ €210 \+ €260 \+ €240 \+ €110 \+ €0 \+ €120 = <strong>€3,328<\/strong>/);
  assert.match(source, /earlier private handover stated €3,048; that total was €280 too low/);
  assert.equal([1598, 560, 140, 90, 210, 260, 240, 110, 0, 120].reduce((sum, value) => sum + value, 0), 3328);
  assert.equal(3328 - 1598, 1730);
  assert.match(source, /aria-label="Worked seven-night cruise budget"/);
  assert.match(source, /carnival\.com\/about-carnival\/legal-notice/);
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/onboard-service-gratuity-expense/);
  assert.match(source, /ncl\.com\/faq\/what-is-ncl-onboard-service-charge/);
  assert.match(source, /finance\.ec\.europa\.eu\/document\/download\//);

  const structured = readArticle(page);
  assert.equal(structured.mainEntityOfPage['@id'], canonicalUrl);
  assert.equal(structured.datePublished, '2026-05-17');
  assert.equal(structured.dateModified, '2026-12-23');
  assert.equal(structured.author['@type'], 'Organization');
  assert.equal(structured.author.name, 'SeaDays');
  assert.equal(structured.articleBody, reviewedArticleBodyText(source));
  assert.equal((page.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((page.match(/data-ad-slot="4330928521"/g) || []).length, 1);

  for (const [, href] of source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    if (!href.startsWith('/')) continue;
    const cleanHref = href.split(/[?#]/, 1)[0];
    const target = cleanHref.endsWith('/') ? `${cleanHref.slice(1)}index.html` : cleanHref.slice(1);
    assert.ok(fs.existsSync(path.join(repo, target)), href);
  }

  assertProductionSitemapUrlCount(sitemap);
  assert.match(sitemap, new RegExp(`<loc>${canonicalUrl}<\\/loc><lastmod>2026-12-23<\\/lastmod>`));

  const regenerated = await buildArticleHtml({
    slug,
    title: 'Cruise Budget Planner: The Categories Most Spreadsheets Forget',
    seoDescription: 'Old description that the reviewed metadata must replace.',
    publishedAt: '2026-05-17',
    updatedAt: '2026-05-17',
    readTime: 3,
  }, source, null, null, []);
  assert.match(regenerated, /<span>7 min read<\/span>/);
  assert.match(regenerated, /<span class="author">Published by SeaDays<\/span>/);
  assert.equal((regenerated.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((regenerated.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.equal(readArticle(regenerated).articleBody, reviewedArticleBodyText(source));
  assert.equal(readArticle(regenerated).dateModified, '2026-12-23');
});

test('packing guide keeps its URL, author truth and reviewed assignment example', async () => {
  const repo = path.join(__dirname, '../..');
  const slug = 'cruise-packing-list-what-to-bring-and-what-to-leave-home';
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', `${slug}.html`), 'utf8').trim();
  const meta = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', 'meta.json'), 'utf8'))[slug];
  const sitemap = fs.readFileSync(path.join(repo, 'sitemap.xml'), 'utf8');
  const canonicalUrl = `https://seadays.app/blog/${slug}/`;

  assert.equal(meta.finalBody, true);
  assert.equal(meta.readMins, 7);
  assert.equal(meta.dateModified, '2026-12-23');
  assert.match(page, new RegExp(`<link rel="canonical" href="${canonicalUrl}">`));
  assert.match(page, /<meta name="robots" content="index, follow">/);
  assert.match(page, /<span class="author">Published by SeaDays<\/span>/);
  assert.doesNotMatch(page, /By Sharan Gangadharan|Reviewed by Sharan Gangadharan/);
  assert.match(page, /<span>Apr 1, 2026<\/span>/);
  assert.match(page, /<span>Updated Dec 23, 2026<\/span>/);
  assert.match(page, /<span>7 min read<\/span>/);

  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  assert.equal((source.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.match(source, /Worked example: two adults on a seven-night warm-weather cruise/);
  assert.match(source, /aria-label="Worked two-person cruise packing assignment"/);
  assert.match(source, /<table class="packing-assignment"/);
  assert.equal((source.match(/<th scope="col">/g) || []).length, 4);
  assert.equal((source.match(/<tr><td>/g) || []).length, 8);
  assert.equal(extractArticleBodyFromPage(page).body.trim(), source);
  assert.ok(source.includes('one in the day bag for Sunday and six in the case'));
  assert.ok(source.includes('If Alex carries their only sunscreen'));
  assert.ok(source.includes('The web list stays in that browser'));
  assert.ok(source.includes('On the last night, pack tomorrow’s bag first'));
  assert.ok(source.includes('lufthansa.com/gb/en/prepare-for-your-trip/baggage/electronic-devices-and-batteries'));
  assert.ok(source.includes('royalcaribbean.com/guides/safe-simple-disembarking-tips'));

  // Use 100 g units to check both individual limits without floating point rounding.
  const kg = units => (units / 10).toFixed(1);
  const alex = 238, sam = 206, limit = 230, bundle = 16, souvenir = 12;
  assert.ok(source.includes(`Alex’s case weighs ${kg(alex)} kg and Sam’s weighs ${kg(sam)} kg`));
  assert.ok(source.includes(`Together they weigh ${kg(alex + sam)} kg, but Alex’s case is ${kg(alex - limit)} kg over`));
  const balanced = alex - bundle;
  assert.equal(balanced, sam + bundle);
  assert.ok(source.includes(`${kg(alex)} − ${kg(bundle)} = <strong>${kg(balanced)} kg`));
  assert.ok(source.includes(`${kg(sam)} + ${kg(bundle)} = <strong>${kg(balanced)} kg`));
  const home = balanced + souvenir / 2;
  assert.ok(source.includes(`${kg(souvenir)} kg souvenir would bring Alex’s case to ${kg(balanced + souvenir)} kg`));
  assert.ok(source.includes(`moves another ${kg(souvenir / 2)} kg`));
  assert.ok(source.includes(`${kg(home)} kg each</strong> with the souvenir. That leaves only ${kg(limit - home)} kg per case`));
  assert.match(source, /<td>Passport or accepted ID, visas, boarding pass<\/td><td>Each traveller<\/td>/);
  assert.match(source, /<td>Line-permitted charging accessory and device cables<\/td><td>Sam<\/td>/);
  assert.match(source, /Royal Caribbean’s current prohibited-items policy bans extension cords, power strips and multi-plug outlets/);
  assert.match(source, /Carnival currently lists non-surge power strips, multi-outlet adapters and extension cords as generally permitted/);
  assert.match(source, /wwwnc\.cdc\.gov\/travel\/page\/travel-abroad-with-medicine/);
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/prohibited-items-onboard-policy/);
  assert.match(source, /carnival\.com\/help\?topicid=4009/);
  assert.match(source, /faa\.gov\/hazmat\/packsafe\/lithium-batteries/);

  const structured = readArticle(page);
  assert.equal(structured.mainEntityOfPage['@id'], canonicalUrl);
  assert.equal(structured.datePublished, '2026-04-01');
  assert.equal(structured.dateModified, '2026-12-23');
  assert.equal(structured.author['@type'], 'Organization');
  assert.equal(structured.author.name, 'SeaDays');
  assert.equal(structured.articleBody, reviewedArticleBodyText(source));
  assert.equal((page.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((page.match(/data-ad-slot="4330928521"/g) || []).length, 1);

  for (const [, href] of source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    if (!href.startsWith('/')) continue;
    const cleanHref = href.split(/[?#]/, 1)[0];
    const target = cleanHref.endsWith('/') ? `${cleanHref.slice(1)}index.html` : cleanHref.slice(1);
    assert.ok(fs.existsSync(path.join(repo, target)), href);
  }

  assertProductionSitemapUrlCount(sitemap);
  assert.match(sitemap, new RegExp(`<loc>${canonicalUrl}<\\/loc><lastmod>2026-12-23<\\/lastmod>`));

  const regenerated = await buildArticleHtml({
    slug,
    title: 'Cruise Packing List: What to Bring (And What to Leave Home)',
    seoDescription: 'Old description that the reviewed metadata must replace.',
    publishedAt: '2026-04-01',
    updatedAt: '2026-10-28',
    readTime: 3,
  }, source, null, null, []);
  assert.match(regenerated, /<span>7 min read<\/span>/);
  assert.match(regenerated, /<span class="author">Published by SeaDays<\/span>/);
  assert.equal((regenerated.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((regenerated.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.equal(readArticle(regenerated).articleBody, reviewedArticleBodyText(source));
  assert.equal(readArticle(regenerated).dateModified, '2026-12-23');
});

test('prepaid drink package guide keeps its URL, intent and worked cancellation comparison', async () => {
  const repo = path.join(__dirname, '../..');
  const slug = 'cruise-drink-calculator-when-the-beverage-package-actually-loses-money';
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', `${slug}.html`), 'utf8').trim();
  const meta = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', 'meta.json'), 'utf8'))[slug];
  const sitemap = fs.readFileSync(path.join(repo, 'sitemap.xml'), 'utf8');
  const canonicalUrl = `https://seadays.app/blog/${slug}/`;

  assert.equal(meta.title, 'Should You Cancel a Prepaid Cruise Drink Package?');
  assert.equal(meta.finalBody, true);
  assert.equal(meta.readMins, 7);
  assert.equal(meta.dateModified, '2026-12-23');
  assert.match(page, new RegExp(`<link rel="canonical" href="${canonicalUrl}">`));
  assert.match(page, /<meta name="robots" content="index, follow">/);
  assert.match(page, /<h1>Should You Cancel a Prepaid Cruise Drink Package\?<\/h1>/);
  assert.match(page, /<span class="author">Published by SeaDays<\/span>/);
  assert.doesNotMatch(page, /By Sharan Gangadharan|Reviewed by Sharan Gangadharan/);
  assert.match(page, /<span>May 17, 2026<\/span>/);
  assert.match(page, /<span>Updated Dec 23, 2026<\/span>/);
  assert.match(page, /<span>7 min read<\/span>/);

  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  assert.equal((source.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.match(source, /Worked example: two adults after the itinerary changes/);
  assert.match(source, /aria-label="Worked prepaid drink package cancellation comparison"/);
  assert.match(source, /€35 × 2 adults × 7 days = <strong>€490<\/strong>/);
  assert.match(source, /Expected pay-as-you-go total<\/th><td>€190<\/td><td>€92<\/td><th>€282<\/th>/);
  assert.match(source, /Pay as you go rises from €282 to €320/);
  assert.equal(35 * 2 * 7, 490);
  assert.equal(26 + 136 + 120, 282);
  assert.equal(490 - 282, 208);
  assert.equal(282 + 26 + 12, 320);
  assert.equal(490 - 320, 170);
  assert.equal(300 - 282, 18);
  assert.equal(300 - 320, -20);
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/beverage-package-cancellation-policy/);
  assert.match(source, /royalcaribbean\.com\/guest-terms\/global-purchase-terms-and-conditions\/en\//);
  assert.match(source, /carnival\.com\/drink-packages/);
  assert.match(source, /ncl\.com\/au\/en\/terms/);

  const structured = readArticle(page);
  assert.equal(structured.headline, 'Should You Cancel a Prepaid Cruise Drink Package?');
  assert.equal(structured.mainEntityOfPage['@id'], canonicalUrl);
  assert.equal(structured.datePublished, '2026-05-17');
  assert.equal(structured.dateModified, '2026-12-23');
  assert.equal(structured.author['@type'], 'Organization');
  assert.equal(structured.author.name, 'SeaDays');
  assert.equal(structured.articleBody, reviewedArticleBodyText(source));
  assert.equal((page.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((page.match(/data-ad-slot="4330928521"/g) || []).length, 1);

  for (const [, href] of source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    if (!href.startsWith('/')) continue;
    const cleanHref = href.split(/[?#]/, 1)[0];
    const target = cleanHref.endsWith('/') ? `${cleanHref.slice(1)}index.html` : cleanHref.slice(1);
    assert.ok(fs.existsSync(path.join(repo, target)), href);
  }

  assertProductionSitemapUrlCount(sitemap);
  assert.match(sitemap, new RegExp(`<loc>${canonicalUrl}<\\/loc><lastmod>2026-12-23<\\/lastmod>`));

  const regenerated = await buildArticleHtml({
    slug,
    title: 'Should You Cancel a Prepaid Cruise Drink Package?',
    seoDescription: 'Old description that the reviewed metadata must replace.',
    publishedAt: '2026-05-17',
    updatedAt: '2026-12-10',
    readTime: 3,
  }, source, null, null, []);
  assert.match(regenerated, /<span>7 min read<\/span>/);
  assert.match(regenerated, /<span class="author">Published by SeaDays<\/span>/);
  assert.equal((regenerated.match(/data-seadays-blog-cta=/g) || []).length, 2);
  assert.equal((regenerated.match(/data-ad-slot="4330928521"/g) || []).length, 1);
  assert.equal(readArticle(regenerated).articleBody, reviewedArticleBodyText(source));
  assert.equal(readArticle(regenerated).dateModified, '2026-12-23');
  // Recommendation cards can point to the same guides even when an inline link is lost.
  for (const html of [source, page, regenerated]) {
    const body = html.split('<section class="more-to-read">')[0].split('<div class="article-body">').at(-1);
    const photo = 'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/blog-images/materialized/blog_post_3cc11198-1307-4e65-a185-9340e2-';
    assert.deepEqual([...body.matchAll(/<figure><img src="([^"]+)"/g)].map((match) => match[1]), [
      photo + 'dd37808a0b070aa4.jpg',
      photo + '8f1c332497fb5e5e.jpg',
    ]);
    for (const href of [
      '/blog/the-real-cost-of-cruise-drink-packages-is-it-worth-it/',
      '/blog/the-seadays-drink-package-calculator-math-that-tells-you-when-to-skip-the-package-entirely/',
      'https://www.royalcaribbean.com/faq/questions/cruise-planner-cancel-order',
    ]) {
      assert.ok(body.includes(`<a href="${href}"`), href);
    }
  }
});

test('pre-cruise folio reconciles day four, preserves the byline and keeps card copy intact', async () => {
  const slug = 'pre-cruise-vs-onboard-spending-where-the-folio-actually-blows-up';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const meta = JSON.parse(read('data/blog-body-overrides/meta.json'))[slug];
  const page = read(`blog/${slug}/index.html`);
  const article = {
    slug, title: 'Pre-Cruise vs Onboard Spending: Where the Folio Actually Blows Up',
    author: 'sharanestone', publishedAt: '2026-09-11', updatedAt: '2026-10-21',
    content: '<p>Stale CMS body</p>', readTime: 3,
  };
  assert.equal(await getArticleBodyHtml(article), source);
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  const prepaid = 1240 + 80 + 140 + 60;
  const shore = 80 / 2 + 46 + 30;
  const daily = 2 * 18.50;
  const balance = daily * 3 + 66 + 84 - 50;
  const available = 2100 - 200 - prepaid - shore - balance - daily;
  const finalBill = balance + daily + available;
  assert.equal(available, 16);
  assert.ok(source.includes(`$${finalBill} − $${balance} − $${daily} = $${available} left.`));
  assert.ok(source.includes('$1,520 prepaid + $116 ashore + $264 onboard = $1,900'));
  assert.equal(prepaid + shore + finalBill, 1900);
  assert.equal(prepaid + shore + balance + daily + 32, 1916);
  assert.equal(prepaid + 4 * daily, 1668);
  assert.equal(finalBill - 4 * daily, 116);
  for (const html of [page, await buildArticleHtml(article, source, null, null, [])]) {
    const body = extractArticleBodyFromPage(html).body.trim();
    assert.equal(body, source);
    assert.equal((body.match(/<figure><img /g) || []).length, 10);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot="4330928521"/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    assert.ok(html.includes('<span class="author">By sharanestone</span>'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, article.author);
    assert.equal(schema.mainEntityOfPage['@id'], url);
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, meta.dateModified);
    assert.equal(schema.description, meta.description);
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
  for (const file of ['index.html', 'blog/index.html', 'blog/trip-cost-analytics-in-seadays-where-cruisers-actually-leak-300800-per-voyage/index.html']) {
    const card = [...read(file).matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/g)]
      .find(([tag, href]) => new URL(href, url).href === url && tag.includes('card-excerpt'));
    assert.ok(card?.[0].includes(`card-excerpt">${meta.description}</p>`), file);
  }
  assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc><lastmod>${meta.dateModified}</lastmod>`));
});

test('shore excursion guide compares admission-inclusive fares and keeps a usable backup train', async () => {
  const slug = 'how-to-save-money-on-shore-excursions-without-missing-out';
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const url = `https://seadays.app/blog/${slug}/`;
  const article = { slug, title: 'Stale CMS title', content: '<p>Stale copy</p>', publishedAt: '2026-05-10' };
  assert.equal(await getArticleBodyHtml(article), source);
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(|promise that the ship will not leave/i);
  const entry = 18;
  const minibus = 79 + entry;
  const van = guests => 420 / guests + entry;
  const totals = [...source.matchAll(/<td>€(\d+)<\/td><\/tr>/g)].map(m => Number(m[1]));
  assert.deepEqual(totals, [119, minibus, van(6), 24 + entry]);
  assert.ok(source.includes(`€420 ÷ 5 + €18 = €${van(5)} each`));
  assert.ok(source.includes(`saving is €${2 * (119 - minibus)} for two`));
  const clock = minutes => Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
  const target = 17 * 60 - 90;
  const train = 13 * 60 + 15;
  assert.ok(source.includes(`back on board by ${clock(target)}`));
  assert.ok(source.includes(`reach the station by ${clock(target - 25)}`));
  for (const departure of [train, train + 60]) {
    const arrival = departure + 45;
    assert.ok(arrival + 25 <= target);
    assert.ok(source.includes(`${clock(departure)} train arrives at ${clock(arrival)}, putting `));
    assert.ok(source.includes(`back aboard at ${clock(arrival + 25)}`));
  }
  assert.ok(source.includes(`exit alarm for ${clock(train - 15 - 10)}`));
  const generated = await buildArticleHtml(article, source, null, null, []);
  for (const html of [read(`blog/${slug}/index.html`), generated]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    assert.ok(html.includes('<span class="author">Published by SeaDays</span>'));
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot="4330928521"/g) || []).length, 1);
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
});

test('first cruise guide preserves the trip comparison, return alarm and existing publication settings', async () => {
  const slug = 'first-time-cruise-tips-what-to-know-before-you-go';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const article = { slug, title: 'Stale CMS title', content: '<p>Stale body</p>', publishedAt: '2026-04-16' };
  assert.equal(await getArticleBodyHtml(article), source);
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  const four = 2 * 479 + 210 + 132 + 40;
  const five = 2 * 589 + 56 + 20;
  const euro = n => '€' + n.toLocaleString('en-US');
  assert.ok(source.includes(`<td>${euro(four)}</td><td>${euro(five)}</td>`));
  // The shared mobile rule allows breaks anywhere. Keep prices whole while letting labels wrap.
  assert.match(source, /<table style="white-space:nowrap;[^"]*">/);
  assert.equal((source.match(/<th scope="row" style="white-space:normal;/g) || []).length, 5);
  assert.ok(source.includes('href="https://www.royalcaribbean.com/faq/questions/online-checkin-boarding-pass-completion"'));
  assert.ok(!source.includes('guides/embarkation-day-explained'));
  assert.ok(source.includes(`${euro(four + 4 * 40)} for four nights and ${euro(five + 5 * 40)} for five`));
  assert.ok(source.includes(`${euro(four - five - 40)} left of the saving`));
  const leave = 16 * 60 + 30 - 75 - 50 - 15;
  assert.ok(source.includes(`${Math.floor(leave / 60)}:${leave % 60} to leave the restaurant`));
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    const body = extractArticleBodyFromPage(html).body.trim();
    assert.equal(body, source);
    assert.equal((body.match(/<figure><img /g) || []).length, 5);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.doesNotMatch(html, /data-ad-slot=/);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    assert.ok(html.includes('<span class="author">Published by SeaDays</span>'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.mainEntityOfPage['@id'], url);
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
  assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc><lastmod>2026-12-23</lastmod>`));
});

test('90-day cruise calendar matches its sailing, transfer options and publication settings', async () => {
  const slug = 'cruise-planning-tips-a-90-day-timeline-that-reduces-embarkation-stress';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const meta = JSON.parse(read('data/blog-body-overrides/meta.json'))[slug];
  const article = { slug, title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-05-17' };
  assert.equal(await getArticleBodyHtml(article), source);
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|gtag\s*\(/i);
  const date = days => new Date(Date.UTC(2027, 5, 12 - days))
    .toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
  assert.ok(source.includes(`Saturday ${date(0)} 2027`));
  for (const days of [90, 60, 30, 7, 1]) {
    assert.ok(source.includes(`${date(days)} · ${days} day${days === 1 ? '' : 's'} left`));
  }
  assert.ok(source.includes(`<strong>${date(21)}</strong>`));
  assert.ok(source.includes(`book on ${date(14)} for that same ${date(0)} departure`));
  assert.ok(source.includes('$' + (2480 - 500).toLocaleString('en-US') + ' due'));
  assert.ok(source.includes('saves $' + (68 - 2 * 24)));
  const arrival = minutes => new Date(Date.UTC(2027, 5, 12, 11, minutes)).toISOString().slice(11, 16);
  for (const time of [arrival(30 + 35 + 15), arrival(30 + 35 + 15 + 60), arrival(25 + 35)]) {
    assert.ok(source.includes('at ' + time));
  }
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.description, meta.description);
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
  assert.ok(read('index.html').includes(`<p class="blog-card-excerpt">${meta.homepageExcerpt}</p>`));
  assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc><lastmod>2026-12-23`));
});

test('all-aboard examples agree with the planner and keep ship and shore clocks distinct', async () => {
  const slug = 'missed-the-ship-all-aboard-buffers-that-keep-first-timers-safe';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const article = { slug, title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-09-22' };
  const time = minutes => new Date(minutes * 60000).toISOString().slice(11, 16);
  const { blankPlan, calculatePlan } = require('../../port-day-planner/js/planner');
  const result = calculatePlan({ ...blankPlan(), arrival: '2027-01-02T09:00', allAboard: '2027-01-02T17:30',
    departure: '2027-01-02T18:00', outbound: '50', returnTravel: '90', buffer: '45', activities: [] });
  assert.equal(await getArticleBodyHtml(article), source);
  assert.ok(source.includes(`latest start of ${time(result.leave)}`));
  assert.ok(source.includes(`early, at <strong>${time(result.target)}</strong>`));
  const bus = 15 * 60 + 10;
  assert.ok(source.includes(`Alarm one goes off at ${time(bus - 15 - 10)}`));
  for (const ride of [bus, bus + 30, bus + 60]) {
    assert.ok(source.includes(`${time(ride)} bus.</strong> Reach the gate at ${time(ride + 45)} and get aboard at ${time(ride + 45 + 20)}`));
  }
  const lastCall = result.target - 20 - 50 - 10;
  assert.ok(source.includes(`${time(lastCall)} is the latest call`));
  assert.ok(source.includes(`alarm two for ${time(lastCall - 10)}`));
  assert.ok(source.includes(`aboard at <strong>${time(lastCall - 10 + 10 + 50 + 20)}`));
  assert.ok(source.includes(`that becomes ${time(lastCall - 10 + 25 + 50 + 20)}`));
  const queue = 15 * 60 + 10 - 40;
  const leave = queue - 10 - 25 - 15;
  assert.ok(source.includes(`${time(leave)} ship time`));
  assert.ok(source.includes(`${time(leave + 60)} local time`));
  assert.ok(source.includes(`${time(queue + 60)} local`));
  assert.ok(source.includes(`back at ${time(queue + 20 + 25 + 15 + 5)}`));
  assert.equal(leave - (12 * 60 + 50 + 35), 15);
  assert.ok(source.includes('only 15 minutes before they need to leave'));
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
  assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc><lastmod>2026-12-23`));
});

test('embarkation day compares terminal arrivals and checks the flight against check-in, not sailing', async () => {
  const slug = 'embarkation-day-timeline-what-actually-happens-from-terminal-to-cabin';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const article = { slug, title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-09-22' };
  const time = minutes => new Date(minutes * 60000).toISOString().slice(11, 16);
  const slot = 12 * 60, end = slot + 30, close = 14 * 60 + 30;
  const ride = 35 + 15;
  const shuttle = 11 * 60 + 30 + 15 + ride;
  const car = 11 * 60 + 10 + ride;
  const backup = 11 * 60 + 15 + 10 + ride;
  const airport = 13 * 60 + 15 + 35, kerb = airport + 45, door = kerb + 15;
  assert.equal(await getArticleBodyHtml(article), source);
  assert.match(source, /fictional example/);
  assert.ok(source.includes(`${time(slot)}–${time(end)} · Terminal arrival`));
  assert.ok(source.includes(`${time(close)} · Check-in closes`));
  assert.ok(source.includes(`<strong>${time(shuttle)}</strong>, five minutes outside`));
  assert.ok(source.includes(`gets them there ${shuttle - car} minutes sooner`));
  assert.ok(source.includes(`<strong>${time(car)}</strong>. A 20-minute traffic delay moves that to <strong>${time(car + 20)}</strong>`));
  assert.ok(source.includes(`at the entrance at ${time(backup)} in normal traffic`));
  assert.ok(source.includes(`at the door at ${time(backup + 15)}, with no margin`));
  assert.ok(source.includes(`outside the airport at <strong>${time(airport)}</strong>, at the cruise kerb at <strong>${time(kerb)}</strong> and at the entrance at <strong>${time(door)}</strong>`));
  assert.ok(source.includes(`${door - close} minutes past the check-in deadline`));
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP|soft corridor/i);
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
  assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc><lastmod>2026-12-23`));
});

test('roll call guide keeps the van split, ship deadline and privacy guidance in both outputs', async () => {
  const slug = 'how-cruise-roll-calls-help-you-meet-people-before-embarkation-day';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const article = { slug, title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-05-17' };
  assert.equal(await getArticleBodyHtml(article), source);
  const fare = 360, limit = 60;
  for (const riders of [8, 6, 5]) {
    assert.ok(source.includes(`€${fare} ÷ ${riders} = €${fare / riders} each`));
  }
  assert.ok(source.includes(`€${2 * fare / 5}, or €${2 * (fare / 5 - limit)} over budget`));
  const deadline = 16 * 60 + 30, walk = 20;
  const late = 16 * 60 + 15 + walk, early = 15 * 60 + walk;
  const time = minutes => new Date(minutes * 60000).toISOString().slice(11, 16);
  assert.ok(source.includes(`${time(deadline)} all aboard`));
  assert.ok(source.includes(`at ${time(late)}, five minutes late`));
  assert.ok(source.includes(`${deadline - early} minutes before ${time(deadline)}`));
  assert.match(source, /school logo/);
  assert.match(source, /passport, payment card or login code/);
  assert.doesNotMatch(source, /30 and 90 days|<script\b/i);
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
});

test('first posts keep eight standalone introductions, privacy edits and the original author', async () => {
  const slug = 'what-to-post-in-a-cruise-roll-call-first-besides-hi';
  const url = `https://seadays.app/blog/${slug}/`;
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read(`data/blog-body-overrides/${slug}.html`).trim();
  const article = { slug, author: 'sharanestone', title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-09-11' };
  assert.equal(await getArticleBodyHtml(article), source);
  const intros = [...source.matchAll(/<h3 class="roll-call-heading" id="([^"]+)">[^<]+<\/h3>\s*<p class="roll-call-message">([^<]+)<\/p>/g)];
  assert.equal(intros.length, 8);
  assert.equal(new Set(intros.map(m => m[2])).size, 8);
  assert.equal(new Set(intros.map(m => m[1])).size, 8);
  for (const [, id, message] of intros) {
    assert.ok(source.includes(`href="#${id}"`));
    assert.equal(message.split('?').length, 2);
    assert.doesNotMatch(message, /\[|\]|https?:|@|booking (?:number|reference)|cabin number/i);
  }
  assert.match(source, /Four of us are interested and two more/);
  assert.match(source, /Nothing is reserved/);
  assert.match(source, /verification code/);
  assert.ok(source.includes('/blog/how-cruise-roll-calls-help-you-meet-people-before-embarkation-day/'));
  assert.doesNotMatch(source, /<script\b|€360|Maya’s message/i);
  for (const html of [read(`blog/${slug}/index.html`), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, article.author);
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
});

test('solo cruise checkout totals, supplement threshold and trip budget survive regeneration', async () => {
  const slug = 'solo-cruising-in-2026-safety-cabins-dining-and-making-friends-at-sea';
  const url = 'https://seadays.app/blog/' + slug + '/';
  const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const source = read('data/blog-body-overrides/' + slug + '.html').trim();
  const article = { slug, title: 'Earlier copy', content: '<p>Earlier text</p>', publishedAt: '2026-04-01' };
  assert.equal(await getArticleBodyHtml(article), source);
  const euro = n => '€' + n.toLocaleString('en-US');
  const shared = 800, studio = 1080, balcony = 1430, fees = 120, cap = 1850;
  const extras = 110 + 120 + 105 + 90 + 45 + 30;
  const fares = [studio, shared * 1.5, balcony];
  const checkout = fares.map(f => f + fees);
  const totals = checkout.map(c => c + extras);
  const text = reviewedArticleBodyText(source);
  assert.deepEqual([...text.matchAll(/€[\d,]+ at checkout/g)].map(m => m[0]), checkout.map(c => euro(c) + ' at checkout'));
  assert.ok(text.includes(euro(cap) + ' trip budget'));
  for (const t of totals) {
    const result = t > cap ? euro(t - cap) + ' over budget' : 'leaving ' + euro(cap - t);
    assert.ok(text.includes(euro(t) + ', ' + (t > cap ? 'which is ' : '') + result));
  }
  assert.ok(text.includes(euro(shared * 2) + ' in total fare'));
  assert.ok(text.includes('you get ' + (studio - shared) * 100 / shared + '%'));
  const sale = shared * 1.25 + fees + extras;
  assert.ok(text.includes(euro(sale) + '. Now Lina can save ' + euro(totals[0] - sale)));
  assert.ok(text.includes(euro(totals[2] - 90 - 45 - cap) + ' short'));
  assert.equal((source.match(/<figure>/g) || []).length, 8);
  assert.ok(source.includes('href="/cruise-budget-planner/"'));
  for (const html of [read('blog/' + slug + '/index.html'), await buildArticleHtml(article, source, null, null, [])]) {
    assert.equal(extractArticleBodyFromPage(html).body.trim(), source);
    assert.equal((html.match(/data-seadays-blog-cta=/g) || []).length, 2);
    assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
    assert.ok(html.includes('<link rel="canonical" href="' + url + '">'));
    assert.ok(html.includes('<meta name="robots" content="index, follow">'));
    const schema = readArticle(html);
    assert.equal(schema.author.name, 'SeaDays');
    assert.equal(schema.author['@type'], 'Organization');
    assert.equal(schema.datePublished, article.publishedAt);
    assert.equal(schema.dateModified, '2026-12-23');
    assert.equal(schema.articleBody, reviewedArticleBodyText(source));
  }
});

test('sea-day guide keeps the worked count in visible copy and Article data after regeneration', async () => {
  const slug = 'what-is-a-sea-day-on-a-cruise';
  const repo = path.join(__dirname, '../..');
  const source = fs.readFileSync(path.join(repo, 'data/blog-body-overrides', slug + '.html'), 'utf8').trim();
  const meta = JSON.parse(fs.readFileSync(path.join(repo, 'data/blog-body-overrides/meta.json'), 'utf8'))[slug];
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const input = await getArticleBodyHtml({ slug, content: 'Old copy' });
  assert.equal(reviewedArticleBodyText(input), reviewedArticleBodyText(source));
  assert.doesNotMatch(page, /data-ad-slot=/);
  const regenerated = await buildArticleHtml({
    slug, title: 'What Is a Sea Day on a Cruise?', seoDescription: meta.description,
    publishedAt: '2026-03-14', updatedAt: '2026-03-14', readTime: 8,
  }, input, null, null, []);
  for (const html of [page, regenerated]) {
    const article = readArticle(html);
    assert.equal(article.mainEntityOfPage['@id'], 'https://seadays.app/blog/' + slug + '/');
    assert.equal(article.articleBody, reviewedArticleBodyText(source));
    assert.equal(article.datePublished, '2026-03-14');
    assert.equal(article.dateModified, meta.dateModified);
    assert.equal(article.description, meta.description);
    assert.doesNotMatch(html, /without invented cruise-line claims|easier to book at sea/);
    const body = extractArticleBodyFromPage(html).body;
    assert.match(body, /Days 6 and 7:<\/strong> Two consecutive days at sea/);
    assert.match(body, /three sea days and three port days/);
    assert.match(body, /royalcaribbean\.com\/gbr\/en\/itinerary\//);
    assert.doesNotMatch(body, /googletagmanager/);
    assert.equal(reviewedArticleBodyText(body), reviewedArticleBodyText(source));
  }
});

test('Cabin comparison keeps the chosen-room premium distinct from the balcony upgrade', async () => {
  const repo = path.join(__dirname, '../..');
  const slug = 'the-best-cruise-ship-cabins-and-which-ones-to-avoid';
  const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(repo, 'data', 'blog-body-overrides', slug + '.html'), 'utf8').trim();
  const meta = require('../../data/blog-body-overrides/meta.json')[slug];
  assert.equal(require('../../data/blog-article-corrections.json').titleBySourceSlug[slug], meta.title);
  assert.equal(extractArticleBodyFromPage(page).body.trim(), source);
  assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP/i);
  const quotes = [...source.matchAll(/<li><strong>€([\d,]+) for /g)].map(m => Number(m[1].replace(',', '')));
  assert.deepEqual(quotes, [1440, 1650, 1790]);
  const [window, guarantee, chosen] = quotes;
  assert.ok(source.includes('€' + (guarantee - window) + ' more'));
  assert.ok(source.includes('€' + ((chosen - guarantee) / 7 / 2) + ' per person per night'));
  assert.ok(source.includes('€' + (chosen - window) + ' more than the oceanview'));
  assert.ok(source.includes('€' + ((chosen - window) / 2) + ' per day of use'));
  assert.match(source, /royalcaribbean\.com\/faq\/questions\/what-is-a-guarantee-stateroom/);
  assert.match(source, /celebritycruises\.com\/blog\/what-deck-is-best-on-a-cruise-ship/);
  const article = { slug, title: 'CMS title', publishedAt: '2026-03-15', updatedAt: '2026-10-22' };
  const rendered = await buildArticleHtml(article, await getArticleBodyHtml(article), null, null, []);
  for (const html of [page, rendered]) {
    const data = readArticle(html);
    assert.equal(data.headline, meta.title);
    assert.equal(data.description, meta.description);
    assert.equal(data.datePublished, '2026-03-15');
    assert.equal(data.dateModified, '2026-12-31');
    assert.equal(data.articleBody, reviewedArticleBodyText(source));
    assert.ok(html.includes('<link rel="canonical" href="https://seadays.app/blog/' + slug + '/">'));
    assert.match(html, /<meta name="robots" content="index, follow">/);
    assert.equal((html.match(/data-seadays-blog-cta="intro"/g) || []).length, 1);
  }
});

test('Cabin guides link to distinct layout, availability and itinerary decisions', async () => {
  const repo = path.join(__dirname, '../..');
  const lead = fs.readFileSync(path.join(repo, 'data/blog-body-overrides/the-best-cruise-ship-cabins-and-which-ones-to-avoid.html'), 'utf8');
  const examples = [
    ['why-cruise-ship-cabins-sometimes-feel-small', '2026-04-08', [220 - 40, 210 - 25].map(n => n + ' square feet'), 'princess.com/html/global/book/ships/rp/submeta/BB/'],
    ['why-balcony-cabins-sell-out-first', '2026-05-10', ['€' + (160 + 125 - 240) + ' more expensive'], 'royalcaribbean.com/faq/questions/what-is-a-guarantee-stateroom'],
    ['cruise-cabin-choices-inside-oceanview-or-balconywhich-is-right-for-you', '2026-04-08', ['two likely sitting times', 'seven to the other'], 'princess.com/staterooms/balcony'],
  ];
  for (const [slug, publishedAt, checks, operator] of examples) {
    const source = fs.readFileSync(path.join(repo, 'data/blog-body-overrides', slug + '.html'), 'utf8').trim();
    const page = fs.readFileSync(path.join(repo, 'blog', slug, 'index.html'), 'utf8');
    const href = '/blog/' + slug + '/';
    assert.ok(lead.includes('href="' + href + '"'));
    assert.equal(extractArticleBodyFromPage(page).body.trim(), source);
    assert.doesNotMatch(source, /<script\b|googletagmanager|__SEADAYS_GOOGLE_CMP/i);
    assert.ok(source.includes(operator));
    for (const example of checks) assert.ok(source.includes(example), example);
    const meta = require('../../data/blog-body-overrides/meta.json')[slug];
    const input = { slug, publishedAt, title: readArticle(page).headline, readTime: 9 };
    const generated = await buildArticleHtml(input, await getArticleBodyHtml(input), null, null, []);
    for (const html of [page, generated]) {
      assert.ok(html.includes('<link rel="canonical" href="https://seadays.app' + href + '">'));
      assert.match(html, /<meta name="robots" content="index, follow">/);
      const data = readArticle(html);
      assert.equal(data.description, meta.description);
      assert.equal(data.datePublished, publishedAt);
      assert.equal(data.dateModified, '2026-12-31');
      assert.equal(data.articleBody, reviewedArticleBodyText(source));
      assert.equal((html.match(/data-seadays-blog-cta="intro"/g) || []).length, 1);
    }
  }
});
