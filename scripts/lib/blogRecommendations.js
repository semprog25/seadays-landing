'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parse } = require('node-html-parser');
const { isNoindexHtml, isRedirectStubHtml } = require('./sitemapIndexability');

const BASELINE = 'data/blog-body-overrides/recommendations.json';
const MORE_CARD_VISIBILITY_RULE = '.more-to-read-grid > .more-card:nth-child(n + 7) { display: none; }';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LINK = /\bhref="\/blog\/([a-z0-9-]+)\/"/;
const SECTIONS = {
  cards: /(<section class="more-to-read"><h2>More to Read<\/h2><div class="more-to-read-grid"(?: data-shuffle-more)?>)(.*?)(<\/div><\/section>)/gs,
  inline: /(<p class="related-inline">Related: )(.*?)(<\/p>)/gs,
  topic: /(<section class="same-topic-section"[^>]*><h2[^>]*>More on this topic<\/h2><ul class="same-topic-list">)(.*?)(<\/ul><\/section>)/gs,
};
const ITEMS = {
  cards: /<a href="\/blog\/[^"/]+\/" class="more-card">.*?<\/a>/gs,
  inline: /<a href="\/blog\/[^"/]+\/"(?: class="contextual-link")?>[^<]*<\/a>/gs,
  topic: /<li><a href="\/blog\/[^"/]+\/" class="contextual-link">[^<]*<\/a><\/li>/gs,
};
const SEPARATOR = { cards: '', inline: ' · ', topic: '' };

function fail(message) {
  throw new Error('Reviewed blog recommendations: ' + message);
}

function escape(value) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function blocks(html, type) {
  return [...html.matchAll(SECTIONS[type])].map(([full, open, content, close]) => {
    const items = [...content.matchAll(ITEMS[type])].map(([item]) => item);
    if (!items.length || items.join(SEPARATOR[type]) !== content) fail('unexpected ' + type + ' markup');
    return { full, open, close, items, targets: items.map((item) => item.match(LINK)[1]) };
  });
}

function recommendationTargets(html) {
  return Object.keys(SECTIONS).map((type) => {
    const matches = blocks(html, type);
    if (matches.length > 1) fail('multiple ' + type + ' blocks');
    return matches[0]?.targets || [];
  });
}

function inlineWithReviewedBlock(body, inline) {
  if (blocks(body, 'inline').length) return body.replace(SECTIONS.inline, () => inline);
  if (!inline || !body) return body;
  let paragraphs = 0;
  const result = body.replace(/<\/p>\s*/gi, (match) => ++paragraphs === 2 ? match + inline : match);
  return paragraphs < 2 ? body + inline : result;
}

function approvedFields(slug, corrections, meta) {
  return {
    title: corrections.titleBySourceSlug[slug] || meta[slug]?.title || '',
    alt: corrections.recommendationAltBySlug?.[slug] || '',
  };
}

function approvalHash({ title }) {
  return createHash('sha256').update(title).digest('hex');
}

function isCanonicalArticle(slug, html) {
  return html.includes('<article') &&
    html.includes('<link rel="canonical" href="https://seadays.app/blog/' + slug + '/"') && !isNoindexHtml(html) && !isRedirectStubHtml(html);
}

function rewriteItem(item, type, from, to, { title, alt, image, excerpt }) {
  if (from !== to) item = item.replace(LINK, 'href="/blog/' + to + '/"');
  if (type !== 'cards') {
    if (type === 'inline' && from === to && !item.includes('class="contextual-link"')) return item;
    return title ? item.replace(/(>)[^<>]*(<\/a>)/, (_, a, b) => a + escape(title) + b) : item;
  }
  if (title) {
    const heading = /(<h3 class="more-card-title">).*?(<\/h3>)/s;
    if (!heading.test(item)) fail('missing card title for ' + to);
    item = item.replace(heading, (_, a, b) => a + escape(title) + b);
  }
  if ((alt || title) && /<img\b/.test(item)) {
    const attribute = /(<img\b[^>]*?\balt=")[^"]*"/;
    if (!attribute.test(item)) fail('missing card image alt for ' + to);
    item = item.replace(attribute, (_, start) => start + escape(alt || title) + '"');
  }
  if (image) item = item.replace(/(<img\b[^>]*?\bsrc=")[^"]*"/, (_, start) => start + escape(image) + '"');
  if (excerpt !== undefined) item = item.replace(/(<p class="more-card-excerpt">).*?(<\/p>)/s, (_, a, b) => a + escape(excerpt) + b);
  return item;
}

function loadBlogOverrideMeta(repoRoot) {
  const file = path.join(repoRoot, 'data', 'blog-body-overrides', 'meta.json');
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadBlogArticleCorrections(repoRoot) {
  const file = path.join(repoRoot, 'data', 'blog-article-corrections.json');
  if (!fs.existsSync(file)) return { slugRenames: {}, titleBySourceSlug: {}, recommendationAltBySlug: {}, retiredRecommendations: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      recommendationAltBySlug: parsed.recommendationAltBySlug || {},
      retiredRecommendations: parsed.retiredRecommendations || {},
      slugRenames: parsed.slugRenames && typeof parsed.slugRenames === 'object' ? parsed.slugRenames : {},
      titleBySourceSlug:
        parsed.titleBySourceSlug && typeof parsed.titleBySourceSlug === 'object' ? parsed.titleBySourceSlug : {},
    };
  } catch {
    return { slugRenames: {}, titleBySourceSlug: {}, recommendationAltBySlug: {}, retiredRecommendations: {} };
  }
}

function loadBlogCanonicalMap(repoRoot) {
  const mapPath = path.join(repoRoot, 'data', 'blog-canonical-clusters.json');
  if (!fs.existsSync(mapPath)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [from, to] of Object.entries(raw)) {
      const src = String(from || '').trim();
      const dest = String(to || '').trim();
      if (!src || !dest || src === dest) continue;
      out[src] = dest;
    }
    return out;
  } catch {
    return {};
  }
}

function loadReviewedRecommendations(
  repoRoot,
  canonicalRedirects = loadBlogCanonicalMap(repoRoot),
  corrections = loadBlogArticleCorrections(repoRoot),
  meta = loadBlogOverrideMeta(repoRoot)
) {
  const redirects = { ...corrections.slugRenames, ...canonicalRedirects };
  const snapshot = JSON.parse(fs.readFileSync(path.join(repoRoot, BASELINE), 'utf8'));
  const { slugs, articles, approvals, publication } = snapshot;
  if (snapshot.version !== 1 || !/^[0-9a-f]{40}$/.test(publication?.commit) ||
      !/^[0-9a-f]{40}$/.test(publication?.tree) || !Array.isArray(slugs) ||
      new Set(slugs).size !== slugs.length || !slugs.every((slug) => SLUG.test(slug)) ||
      !Array.isArray(articles) || articles.length !== slugs.length || !approvals) fail('invalid baseline');
  const retirements = corrections.retiredRecommendations || {};
  const published = new Map();

  function readPage(slug) {
    const file = path.join(repoRoot, 'blog', slug, 'index.html');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  }

  function readArticle(slug) {
    if (!SLUG.test(slug)) fail('invalid article identity ' + slug);
    if (!published.has(slug)) {
      const html = readPage(slug);
      if (!html) fail('missing published article ' + slug);
      if (!isCanonicalArticle(slug, html)) fail('unresolved or held published article ' + slug);
      published.set(slug, html);
    }
    return published.get(slug);
  }

  function destination(slug, visited = new Set()) {
    if (!SLUG.test(slug) || visited.has(slug)) fail('invalid canonical decision for ' + slug);
    const redirect = redirects[slug];
    if (Object.hasOwn(retirements, slug)) {
      if (redirect || typeof retirements[slug] !== 'string' || !retirements[slug].trim()) fail('conflicting or undocumented decision for ' + slug);
      return null;
    }
    if (redirect) return destination(redirect, new Set([...visited, slug]));
    readArticle(slug);
    return slug;
  }

  const reviewed = new Map();
  for (const [index, slug] of slugs.entries()) {
    // A retirement decision for inbound links need not retire the page itself.
    if ((redirects[slug] || Object.hasOwn(retirements, slug)) && !isCanonicalArticle(slug, readPage(slug))) {
      destination(slug);
      continue;
    }
    const original = readArticle(slug);
    let html = original;
    const sections = {};
    for (const [sectionIndex, type] of Object.keys(SECTIONS).entries()) {
      const encoded = articles[index]?.[sectionIndex];
      if (!Array.isArray(encoded) || !encoded.every((id) => Number.isInteger(id) && slugs[id])) {
        fail('invalid ' + type + ' baseline for ' + slug);
      }
      const baseline = encoded.map((id) => slugs[id]);
      const expected = baseline.map((target) => destination(target)).filter(Boolean);
      const current = blocks(html, type);
      if (current.length > 1) fail('multiple ' + type + ' blocks for ' + slug);
      const currentTargets = current[0]?.targets || [];
      const resolved = currentTargets.map((target) => destination(target)).filter(Boolean);
      if (resolved.length !== expected.length || resolved.some((target, i) => target !== expected[i])) {
        fail(slug + ' has unresolved ' + type + ' order; expected [' + expected.join(', ') + '], found [' + currentTargets.join(', ') + ']');
      }
      const block = current[0];
      if (!block) {
        sections[type] = '';
        continue;
      }
      const output = block.items.flatMap((item, i) => {
        const from = currentTargets[i];
        const to = destination(from);
        if (!to) return [];
        const fields = approvedFields(to, corrections, meta);
        if (from !== to) {
          const target = readArticle(to);
          const metadata = parse(target);
          const title = fields.title || metadata.querySelector('h1')?.text;
          if (!title) fail('missing approved replacement caption for ' + to);
          const excerpt = metadata.querySelector('meta[name=description]')?.getAttribute('content') || '';
          const image = metadata.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
          if (type === 'cards' && /<img\b/.test(item) && !image) fail('missing approved replacement image for ' + to);
          return [rewriteItem(item, type, from, to, { title, alt: fields.alt, excerpt, image })];
        }
        const title = approvals[to] !== approvalHash(fields) ? fields.title : '';
        return [title || fields.alt ? rewriteItem(item, type, from, to, { title, alt: fields.alt }) : item];
      });
      sections[type] = output.length ? block.open + output.join(SEPARATOR[type]) + block.close : '';
      html = html.replace(block.full, () => sections[type]);
    }
    reviewed.set(slug, { ...sections, original, html });
  }
  return reviewed;
}

function assertFinalBlogRecommendations(repoRoot) {
  for (const [slug, { cards, html, original }] of loadReviewedRecommendations(repoRoot)) {
    if (html !== original) fail(slug + ' has unapplied recommendation decisions');
    if (cards && (!original.includes(MORE_CARD_VISIBILITY_RULE) || original.includes('data-shuffle-more'))) {
      fail(slug + ' has invalid visible card order');
    }
  }
}

module.exports = {
  BASELINE, MORE_CARD_VISIBILITY_RULE, approvalHash, approvedFields, assertFinalBlogRecommendations,
  inlineWithReviewedBlock, isCanonicalArticle, loadBlogArticleCorrections, loadBlogCanonicalMap,
  loadBlogOverrideMeta, loadReviewedRecommendations, recommendationTargets,
};
