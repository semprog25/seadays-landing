'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildArticleHtml, patchArticleHtmlPublicationMetadata } = require('../../scripts/generateBlogs');
const { patchContaminatedArticleBody, reviewedArticleBodyText } = require('../../scripts/lib/blogProductionHygiene');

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

test('guide finder points to published examples with matching article and card metadata', () => {
  const repo = path.join(__dirname, '../..');
  const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
  const index = read('blog/index.html');
  const sitemap = read('sitemap.xml');
  const meta = JSON.parse(read('data/blog-body-overrides/meta.json'));
  const finder = index.split('id="blogSeoDetails">')[1].split('</details>')[0];
  const guides = Object.entries(meta).filter(([, row]) => row.reviewedReadTime);
  assert.ok(guides.length > 0);
  for (const [slug, row] of guides) {
    const route = '/blog/' + slug + '/';
    assert.ok(finder.includes('href="' + route + '"'), slug);
    const html = read('blog/' + slug + '/index.html');
    const source = read('data/blog-body-overrides/' + slug + '.html');
    const article = readArticle(html);
    assert.equal(article.dateModified, row.dateModified, slug);
    assert.ok(sitemap.includes(route + '</loc><lastmod>' + row.dateModified + '</lastmod>'), slug);
    const minutes = '<span>' + row.readMins + ' min read</span>';
    assert.ok(html.includes(minutes), slug);
    for (const card of index.split('href="https://seadays.app' + route + '" class="article-card">').slice(1)) {
      assert.ok(card.split('</a>')[0].includes(minutes), slug);
    }
    const headings = [...source.matchAll(/<h2>([^<]+)<[/]h2>/g)];
    assert.ok(headings.length >= 2, slug);
    const last = headings.at(-1);
    assert.ok(html.split('class="article-body">')[1].includes(last[0]), slug);
    assert.ok(article.articleBody.includes(last[1]), slug);
  }
});
