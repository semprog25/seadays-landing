'use strict';

const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { isCanonicalArticle } = require('./blogRecommendations');

// These reviewed website editions are already published. No direct Portside
// summary owns them. Never use an arbitrary folder or an override as a fallback.
const websiteEditions = [
  'how-to-travel-with-kids-on-a-cruise-without-losing-your-mind',
  'the-future-of-cruising-ai-smart-ships-floating-cities',
  'what-happens-if-you-miss-your-cruise-ship',
];

function directoryArticles(articles, reviewed, sitemap) {
  const result = [...articles];
  const present = new Set(articles.map(a => a.slug));
  for (const slug of websiteEditions) {
    if (present.has(slug)) continue;
    const url = 'https://seadays.app/blog/' + slug + '/';
    const html = reviewed.get(slug)?.original;
    if (!html || !isCanonicalArticle(slug, html) || !sitemap.includes('<loc>' + url + '</loc>')) continue;
    const page = parse(html);
    const schema = page.querySelectorAll('script[type="application/ld+json"]')
      .map(tag => JSON.parse(tag.rawText)).find(item => item['@type'] === 'Article');
    if (schema?.mainEntityOfPage?.['@id'] !== url) throw new Error('Unverified article identity: ' + slug);
    result.push({
      slug,
      title: schema.headline,
      excerpt: schema.description,
      author: schema.author?.name,
      publishedAt: schema.datePublished,
      readTime: page.querySelector('.article-meta')?.text.match(/(\d+) min read/)?.[1],
      heroImageUrl: page.querySelector('.article-hero-image')?.getAttribute('src'),
    });
  }
  return result;
}

function assertDirectoryCoverage(html, sitemap) {
  const page = parse(html);
  const links = selector => page.querySelectorAll(selector).map(card => card.getAttribute('href'));
  const listed = [...sitemap.matchAll(/<loc>(https:\/\/seadays\.app\/blog\/[^/<]+\/)<\/loc>/g)].map(match => match[1]);
  assert.ok(listed.length, 'Empty blog sitemap');
  const grid = links('#blogGrid a.article-card');
  assert.equal(new Set(grid).size, grid.length, 'Duplicate blog directory card');
  assert.deepEqual(grid.sort(), listed.sort(), 'Blog directory and sitemap differ');
  for (const url of links('#featuredGrid a.article-card')) {
    assert.ok(grid.includes(url), 'Unlisted featured article: ' + url);
  }
}

module.exports = { directoryArticles, assertDirectoryCoverage };
