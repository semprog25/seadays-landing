#!/usr/bin/env node
'use strict';

/**
 * Apply data/blog-body-overrides/<slug>.html into existing blog/<slug>/index.html
 * without a full CMS regenerate.
 */

const fs = require('fs');
const path = require('path');
const { extractArticleBodyFromPage, refreshReviewedBlogLinkTitles, reviewedArticleBodyText } = require('./lib/blogProductionHygiene');
const { applyBlogStoreCtasToHtml } = require('./lib/blogStoreCta');

const ROOT = path.join(__dirname, '..');
const OVERRIDE_DIR = path.join(ROOT, 'data', 'blog-body-overrides');
const META_PATH = path.join(OVERRIDE_DIR, 'meta.json');
const canonicalRedirects = require('../data/blog-canonical-clusters.json');

function escapeAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function applyVisibleTitle(html, title, previousTitle) {
  const attr = escapeAttr(title);
  const text = escapeHtml(title);
  let next = html.replace(/<title>[^<]*<\/title>/, `<title>${text} | SeaDays</title>`);
  next = next.replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${attr}">`);
  next = next.replace(/<meta property="twitter:title" content="[^"]*">/, `<meta property="twitter:title" content="${attr}">`);
  next = next.replace(/<h1>[^<]*<\/h1>/, `<h1>${text}</h1>`);
  next = next.replace(
    /(<nav class="article-breadcrumbs"[\s\S]*?<span>)[^<]*(<\/span><\/nav>)/,
    `$1${text}$2`
  );
  if (previousTitle) {
    next = next.replace(`alt="${escapeAttr(previousTitle)}"`, () => `alt="${attr}"`);
  }
  return next;
}

function applyStructuredEditorialFields(html, meta, plain) {
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (tag, raw) => {
    const data = JSON.parse(raw);
    if (data['@type'] === 'Article') {
      if (meta.title) data.headline = meta.title;
      if (meta.description) data.description = meta.description;
      if (meta.dateModified) data.dateModified = meta.dateModified;
      data.articleBody = plain;
    } else if (data['@type'] === 'BreadcrumbList' && meta.title && data.itemListElement.length) {
      data.itemListElement.at(-1).name = meta.title;
    } else {
      return tag;
    }
    return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  });
}

function cardSnippet(description) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  if (text.length <= 180) return text;
  return `${text.slice(0, 177).trim()}...`;
}

function refreshCardsForSlug(html, slug, title, description, readMins) {
  const href = `/blog/${slug}/`;
  if (!html.includes(href)) return html;
  return html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, (anchor) => {
    const target = anchor.match(/^<a\b[^>]*\bhref="([^"]+)"/)?.[1];
    if (target !== href && target !== `https://seadays.app${href}`) return anchor;
    if (title && /class="article-nav-(?:prev|next)"/.test(anchor)) {
      return anchor.replace(/<span>[^<]*<\/span>(<\/a>)$/, (_, close) => `<span>${escapeHtml(title)}</span>${close}`);
    }
    const hasTitle = /class="(?:more-card|article-card|blog-card)-title"/.test(anchor);
    const hasExcerpt = /class="(?:more-card|article-card|blog-card)-excerpt"/.test(anchor);
    if (!hasTitle && !hasExcerpt) return anchor;
    let next = anchor;
    if (title && hasTitle) {
      next = next.replace(
        /(<h3 class="(?:more-card-title|article-card-title|blog-card-title)">)[\s\S]*?(<\/h3>)/,
        `$1${escapeHtml(title)}$2`
      );
      next = next.replace(/(<img\b[^>]*\balt=")[^"]*(")/, `$1${escapeAttr(title)}$2`);
    }
    if (description && hasExcerpt) {
      next = next.replace(
        /(<p class="(?:more-card-excerpt|article-card-excerpt|blog-card-excerpt)">)[\s\S]*?(<\/p>)/,
        `$1${escapeHtml(cardSnippet(description))}$2`
      );
    }
    if (readMins && anchor.includes('article-card-meta')) {
      next = next.replace(/<span>\d+ min read<\/span>/, `<span>${Number(readMins)} min read</span>`);
    }
    return next;
  });
}

/**
 * Replace the article-body element, including nested divs such as store CTAs.
 * @param {string} html
 * @param {string} body
 * @returns {string}
 */
function replaceArticleBody(html, body) {
  const open = '<div class="article-body">';
  const start = html.indexOf(open);
  if (start < 0) return '';
  let depth = 0;
  let i = start;
  while (i < html.length) {
    if (html.startsWith('<div', i)) {
      depth += 1;
      i += 4;
      continue;
    }
    if (html.startsWith('</div>', i)) {
      depth -= 1;
      i += 6;
      if (depth === 0) {
        return `${html.slice(0, start)}${open}${body}</div>${html.slice(i)}`;
      }
      continue;
    }
    i += 1;
  }
  return '';
}

function applyOverride(slug, meta) {
  const body = fs.readFileSync(path.join(OVERRIDE_DIR, `${slug}.html`), 'utf8').trim();
  const indexPath = path.join(ROOT, 'blog', slug, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing ${indexPath}`);
  }
  let html = fs.readFileSync(indexPath, 'utf8');
  const next = replaceArticleBody(html, body);
  if (!next) {
    throw new Error(`Could not find article-body block in ${slug}`);
  }
  html = next;
  const plain = reviewedArticleBodyText(body);
  const desc = meta && meta.description ? String(meta.description) : '';
  if (desc) {
    const attr = escapeAttr(desc);
    html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attr}">`);
    html = html.replace(
      /<meta property="og:description" content="[^"]*">/,
      `<meta property="og:description" content="${attr}">`
    );
    html = html.replace(
      /<meta property="twitter:description" content="[^"]*">/,
      `<meta property="twitter:description" content="${attr}">`
    );
  }
  if (meta && meta.readMins) {
    html = html.replace(/<span>\d+ min read<\/span>/, `<span>${Number(meta.readMins)} min read</span>`);
  }
  if (meta && meta.dateModified) {
    const iso = String(meta.dateModified);
    const date = new Date(`${iso}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
      throw new Error(`Invalid editorial date for ${slug}`);
    }
    const label = date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const updated = `<span>Updated ${label}</span>`;
    html = html.replace(/(<meta property="article:modified_time" content=")[^"]*"/, (_, prefix) => `${prefix}${iso}"`);
    const updatedTag = /<span>Updated [^<]*<\/span>/;
    html = updatedTag.test(html)
      ? html.replace(updatedTag, updated)
      : html.replace(/(<span>\d+ min read<\/span>)/, (_, readTime) => `${updated}\n            ${readTime}`);
  }
  if (meta && meta.title) {
    html = applyVisibleTitle(html, String(meta.title), meta.previousTitle);
  }
  html = applyStructuredEditorialFields(html, meta || {}, plain);
  html = applyBlogStoreCtasToHtml(html, slug);
  fs.writeFileSync(indexPath, html, 'utf8');
  return { slug, words: plain.split(/\s+/).filter(Boolean).length };
}

function main() {
  if (!fs.existsSync(OVERRIDE_DIR)) {
    console.log('No blog-body-overrides directory');
    return;
  }
  let metaAll = {};
  if (fs.existsSync(META_PATH)) {
    metaAll = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
  }
  const args = process.argv.slice(2);
  const cardsOnly = args.includes('--cards-only');
  const only = args.filter((arg) => arg !== '--cards-only');
  const files = fs.readdirSync(OVERRIDE_DIR).filter((f) => f.endsWith('.html'));
  if (!cardsOnly) {
    for (const file of files) {
      const slug = file.replace(/\.html$/, '');
      if (Object.hasOwn(canonicalRedirects, slug)) continue;
      if (only.length && !only.includes(slug)) continue;
      const result = applyOverride(slug, metaAll[slug] || {});
      console.log(`applied override ${result.slug} (${result.words} words)`);
    }
  }
  refreshRelatedCards(metaAll, only);
}

function refreshRelatedCards(metaAll, only) {
  const slugs = Object.keys(metaAll).filter((slug) => {
    if (Object.hasOwn(canonicalRedirects, slug)) return false;
    if (only.length && !only.includes(slug)) return false;
    const meta = metaAll[slug] || {};
    return meta.title || meta.description;
  });
  if (!slugs.length) return;
  const files = [];
  const blogDir = path.join(ROOT, 'blog');
  for (const ent of fs.readdirSync(blogDir, { withFileTypes: true })) {
    const file = ent.isDirectory()
      ? path.join(blogDir, ent.name, 'index.html')
      : (ent.name.endsWith('.html') ? path.join(blogDir, ent.name) : '');
    if (file && fs.existsSync(file)) files.push(file);
  }
  const home = path.join(ROOT, 'index.html');
  if (fs.existsSync(home)) files.push(home);
  let changed = 0;
  for (const file of files) {
    let html = fs.readFileSync(file, 'utf8');
    const before = html;
    for (const slug of slugs) {
      const meta = metaAll[slug];
      if (!meta.title && !meta.description) continue;
      // The blog index can carry reviewed card copy distinct from the article metadata.
      if (meta.indexCard && file === path.join(blogDir, 'index.html')) continue;
      html = refreshCardsForSlug(html, slug, meta.title || '', meta.description || '', meta.readMins);
      if (meta.previousTitle) {
        const originalBody = extractArticleBodyFromPage(html);
        const refreshed = refreshReviewedBlogLinkTitles(html, { [slug]: meta });
        if (originalBody && extractArticleBodyFromPage(refreshed)?.body !== originalBody.body) {
          html = refreshed.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (tag, raw) => {
            const data = JSON.parse(raw);
            if (data['@type'] !== 'Article' || typeof data.articleBody !== 'string' || !data.articleBody.includes(meta.previousTitle)) {
              return tag;
            }
            data.articleBody = data.articleBody.replaceAll(meta.previousTitle, meta.title);
            return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
          });
        } else {
          html = refreshed;
        }
      }
    }
    if (html !== before) {
      fs.writeFileSync(file, html);
      changed += 1;
    }
  }
  console.log(`refreshed related cards in ${changed} files`);
}

main();
