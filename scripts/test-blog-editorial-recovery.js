#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const { getArticleBodyHtml, resolveArticlePublicationDates, resolveBlogIndexCardFields } = require('./generateBlogs');
const { extractArticleBodyFromPage } = require('./lib/blogProductionHygiene');

const ROOT = path.join(__dirname, '..');
const BASE = '8845d682780a7478f8266153b01b6f3db1f6d849';
const SITE = 'https://seadays.app';
const REMOTE = 'can-you-work-remotely-from-a-cruise-ship-a-realistic-2026-guide';
const SUITES = 'inside-the-most-expensive-cruise-suites-in-the-world';
const SHIPS = 'top-10-cruise-ships-for-2026-features-reviews-and-experiences';
const COST = 'trip-cost-analytics-in-seadays-where-cruisers-actually-leak-300800-per-voyage';
const slugs = [REMOTE, SUITES, SHIPS, COST];
const slugLocation = (slug) => `blog/${slug}/index.html`;
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const baseline = (file) => execFileSync('git', ['show', `${BASE}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const schemas = (html) => Object.fromEntries([...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .map(([, json]) => JSON.parse(json)).map((data) => [data['@type'], data]));
const metaPath = 'data/blog-body-overrides/meta.json';
const meta = JSON.parse(read(metaPath));
const correctedPaths = new Set(Object.entries(meta)
  .filter(([, record]) => record.finalBody)
  .map(([slug]) => `/blog/${slug}/`));
const decode = (s) => s.replace(/&(amp|quot|lt|gt|#39);/g, (_, key) => ({
  amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'",
})[key]);

function hideReviewedLabels(html) {
  return html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, (anchor) => {
    const href = anchor.match(/\bhref="([^"]+)"/)?.[1];
    if (!correctedPaths.has(href)) return anchor;
    if (/class="article-nav-(?:prev|next)"/.test(anchor)) {
      return anchor.replace(/<span>[^<]*<\/span>(<\/a>)$/, '<span></span>$1');
    }
    if (!/class="(?:more-card|article-card)(?: [^"]*)?"/.test(anchor)) return anchor;
    return anchor
      .replace(/(<h3 class="(?:more-card-title|article-card-title)">)[\s\S]*?(<\/h3>)/, '$1$2')
      .replace(/(<p class="(?:more-card-excerpt|article-card-excerpt)">)[\s\S]*?(<\/p>)/, '$1$2')
      .replace(/(<img\b[^>]*\balt=")[^"]*"/, '$1"');
  });
}

function protectedArticleShell(html) {
  const { body } = extractArticleBodyFromPage(html);
  return hideReviewedLabels(html.replace(body, '')
    .replace(/<title>[^<]*<\/title>|<h1>[^<]*<\/h1>/g, '')
    .replace(/<meta (?:name|property)="(?:description|(?:og|twitter):(?:description|title)|article:modified_time)" content="[^"]*">/g, '')
    .replace(/(<nav class="article-breadcrumbs"[^>]*>[\s\S]*?<span>)[^<]*(<\/span><\/nav>)/, '$1$2')
    .replace(/<span>Updated [^<]*<\/span>\s*/g, '')
    .replace(/<span>\d+ min read<\/span>/g, '')
    .replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (tag, raw) => {
      const data = JSON.parse(raw);
      if (data['@type'] === 'Article') {
        for (const field of ['headline', 'description', 'dateModified', 'articleBody']) delete data[field];
      } else if (data['@type'] === 'BreadcrumbList') {
        delete data.itemListElement.at(-1).name;
      } else {
        return tag;
      }
      return JSON.stringify(data);
    }));
}

test('About copy is accurate and site shell, scripts and disclosures are byte-identical', () => {
  const about = read('about.html');
  assert.match(about, /independent project built by a solo developer in Hamburg/);
  assert.match(about, /operator pages and deck plans/);
  assert.doesNotMatch(about, /revolutionize|vibrant community|The Ultimate Cruise Planning Companion/);
  const scope = (s) => s
    .replace(/(<meta (?:name|property)="(?:description|og:description|twitter:description)" content=")[^"]*"/g, '$1"')
    .replace(/(<p class="subtitle">)[^<]*/, '$1')
    .replace(/(<div class="content">)[\s\S]*?(?=                <div class="section">\n                    <h2>Illustrations)/, '$1');
  assert.equal(scope(about), scope(baseline('about.html')));
});

for (const slug of slugs) {
  test(`${slug}: source, live artifact contract and CMS precedence`, async () => {
    const file = slugLocation(slug);
    const page = read(file);
    const before = baseline(file);
    const body = extractArticleBodyFromPage(page).body;
    const source = read(`data/blog-body-overrides/${slug}.html`).trim();
    assert.equal(body, source);
    assert.doesNotMatch(source, /<script\b/);
    const beforeBody = extractArticleBodyFromPage(before).body;
    for (const fragment of [/<aside\b[^>]*>[\s\S]*?<\/aside>/g, /<img\b[^>]*>/g]) {
      const fragments = (s) => (s.match(fragment) || []).map((tag) => tag.replace(/\balt="[^"]*"/g, ''));
      assert.deepEqual(fragments(body), fragments(beforeBody), 'ad, CTA and inline image assets stay fixed');
    }
    assert.equal(protectedArticleShell(page), protectedArticleShell(before));
    const data = schemas(page);
    const headline = decode(page.match(/<h1>([^<]+)<\/h1>/)[1]);
    assert.equal(data.Article.headline, headline);
    assert.equal(data.BreadcrumbList.itemListElement.at(-1).name, headline);
    assert.equal(data.Article.description, meta[slug].description);
    assert.equal(data.Article.dateModified, meta[slug].dateModified);
    assert.match(page, /<span>Updated Dec 9, 2026<\/span>/);
    assert.match(page, /article:modified_time" content="2026-12-09"/);
    const stale = { slug, title: 'CMS stale title', excerpt: 'CMS stale description',
      content: '<p>CMS stale travel claim</p>', updatedAt: '2026-12-08' };
    const generated = await getArticleBodyHtml(stale);
    assert.doesNotMatch(generated, /CMS stale travel claim/);
    const reviewedSourceLinks = [...source.matchAll(/<a href="https:\/\/[^"]+"/g)].map((match) => match[0]);
    assert.ok(reviewedSourceLinks.length);
    for (const link of reviewedSourceLinks) assert.ok(generated.includes(link), link);
    assert.equal(resolveArticlePublicationDates(stale, meta[slug]).modifiedIso, '2026-12-09');
    const card = resolveBlogIndexCardFields(stale, ROOT);
    assert.equal(card.cardExcerpt, meta[slug].description);
    if (meta[slug].title) assert.equal(card.cardTitle, headline);
    for (const [, href] of body.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      if (!href.startsWith('/')) continue;
      const { pathname } = new URL(decode(href), SITE);
      const target = pathname.endsWith('/') ? `${pathname.slice(1)}index.html` : pathname.slice(1);
      assert.ok(fs.existsSync(path.join(ROOT, target)), href);
    }
  });
}

test('unsupported claims are gone and the comparison names ten sourced ships', () => {
  const article = (slug) => extractArticleBodyFromPage(read(slugLocation(slug))).body;
  assert.doesNotMatch(article(REMOTE), /Composite, Realistic|Success probability|Pair with for/);
  assert.match(article(REMOTE), /carnival\.com\/internet-plans/);
  assert.match(article(REMOTE), /royalcaribbean\.com\/faq\/questions\/onboard-internet-wifi-device-policy/);
  assert.doesNotMatch(article(COST), /typical leak|real audit scenario|projected savings|\$\d|halve excursion costs/i);
  assert.match(article(COST), /royalcaribbean\.com\/int\/en\/faq\/questions\/what-is-the-onboard-account-statement/);
  const list = article(SHIPS).match(/<h3>Ten ships to compare<\/h3>[\s\S]*?<ul>([\s\S]*?)<\/ul>/)[1];
  const links = [...list.matchAll(/<li><a href="(https:\/\/[^"]+)">([^<]+)<\/a>/g)];
  assert.equal(links.length, 10);
  assert.equal(new Set(links.map((link) => link[1])).size, 10);
  assert.match(article(SUITES), /brochures\.rssc\.com\/view\/193896003/);
  assert.match(article(SUITES), /msccruises\.com\/int\/our-cruises\/ships\/msc-seashore/);
});

test('references outside the four articles change only reviewed card text; publication policy stays fixed', () => {
  const files = execFileSync('git', ['diff', '--name-only', BASE, '--', 'blog', 'index.html'], { cwd: ROOT, encoding: 'utf8' })
    .trim().split('\n').filter(Boolean);
  for (const file of files) {
    if (slugs.some((slug) => file === slugLocation(slug))) continue;
    assert.equal(hideReviewedLabels(read(file)), hideReviewedLabels(baseline(file)), file);
  }
  for (const file of ['sitemap.xml', 'robots.txt', 'ads.txt', 'data/audit-holdback.json', 'data/public-port-guides.json']) {
    assert.equal(read(file), baseline(file), file);
  }
  const old = JSON.parse(baseline(metaPath));
  const next = { ...meta };
  for (const slug of slugs) {
    delete old[slug];
    delete next[slug];
  }
  assert.deepEqual(next, old);
});
