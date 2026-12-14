'use strict';

const { parse } = require('node-html-parser');

/**
 * SD-25 / SD-26: strip leaked production copy and repair common markdown defects
 * before blog HTML is written or patched on disk.
 */

/** @type {RegExp[]} Visible-text patterns that must never ship (SD-25 done-when). */
const LEAKED_EDITORIAL_PATTERNS = [
  /\bBatch\s+\d+\b/i,
  /\bB\d{2}-\d+\b/i,
  /\bprimary keyword\b/i,
  /\bcore keyword\b/i,
  /\bfor the keyword\b/i,
  /\byour keyword is\b/i,
  /\bEarly clarity for the keyword\b/i,
  /\bIn the first hundred words,\s*the core keyword\b/i,
  /\bIf your primary keyword\b/i,
  /\bPair with Batch\b/i,
  /\bRead Batch\b/i,
  /\bPair this article with Batch\b/i,
  /\bread\s+Batch\s+\d+/i,
  /\bPair\s+with\s+Batch\b/i,
];

const LEAKED_EDITORIAL_TEST_RE = new RegExp(
  LEAKED_EDITORIAL_PATTERNS.map((r) => r.source).join('|'),
  'i'
);

/** SD-28 generated-template fingerprints (audit Oct 19). Detection only unless scrubbed below. */
const SD28_TEMPLATE_MARKERS = [
  /\bstarts with honest constraints\b/i,
  /\bFraming the Issue:/i,
  /\btreat it as a bundle of decisions\b/i,
  /\bpassengers notice first\b/i,
];

const SD28_TEMPLATE_TEST_RE = new RegExp(
  SD28_TEMPLATE_MARKERS.map((r) => r.source).join('|'),
  'i'
);

/**
 * Indexable posts with known SD-28 template quality debt (audit Oct 19).
 * CI allows SD28_TEMPLATE markers only on these slugs until each is rewritten from sources
 * or owner-approved noindex/merge — then remove the slug from this set.
 */
const SD28_KNOWN_HOLDBACK_SLUGS = new Set([
]);

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+(?=[A-Z"“‘(])/g)
    .map((s) => s.trim())
    .filter(Boolean);
}

function sentenceHasLeak(sentence) {
  return LEAKED_EDITORIAL_PATTERNS.some((re) => re.test(sentence));
}

/**
 * Drop sentences that contain internal SEO / batch instructions.
 * @param {string} input
 * @returns {string}
 */
function stripLeakedProductionNotes(input) {
  const text = String(input || '');
  if (!LEAKED_EDITORIAL_TEST_RE.test(text)) return text;
  const parts = splitSentences(text);
  if (parts.length <= 1) {
    if (sentenceHasLeak(text)) return '';
    return text;
  }
  const kept = parts.filter((p) => !sentenceHasLeak(p));
  return kept.join(' ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * @param {string} input
 * @returns {string}
 */
function applyTypoFixes(input) {
  return String(input || '')
    .replace(/\bCrusies\b/g, 'Cruises')
    .replace(/\bcvs Celebrity\b/g, 'Norwegian Prima vs Celebrity')
    .replace(/\bcvs celebrity\b/gi, 'Norwegian Prima vs Celebrity');
}

/**
 * Markdown links and orphan ** in plain text (before or after HTML).
 * @param {string} input
 * @returns {string}
 */
function repairResidualMarkdown(input) {
  let s = String(input || '');
  s = s.replace(/\[([^\]]+)\]\((\/[^)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '<a href="$2">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*\*/g, '');
  s = s.replace(
    /\bhttps:\/\/seadays\.app\/(blog|ports)\/\b/g,
    (m, section) => `the SeaDays ${section} section`
  );
  return s;
}

/**
 * @param {string} text
 * @returns {string}
 */
function scrubInlineProductionClauses(text) {
  return String(text || '')
    .replace(/\s*[—–-]\s*read\s+Batch\s+\d+[^.!?]*/gi, '')
    .replace(/\s*Pair\s+with\s+Batch\s+\d+[^.!?]*/gi, '')
    .replace(/\s*Read\s+Batch\s+\d+[^.!?]*/gi, '')
    .replace(/\s*Pair\s+this\s+article\s+with\s+Batch\s+\d+[^.!?]*/gi, '');
}

/** Remove batch cross-ref clauses when "read" / "Batch" / digits are split by inline tags. */
function scrubBatchClausesInHtml(inner) {
  let s = String(inner || '');
  s = s.replace(
    /\s*[—–-]\s*read(?:<[^>]+>|\s)*Batch(?:<[^>]+>|\s)*\d+[^<.]*/gi,
    ''
  );
  s = s.replace(/\s*Pair(?:<[^>]+>|\s)*with(?:<[^>]+>|\s)*Batch(?:<[^>]+>|\s)*\d+[^<.]*/gi, '');
  s = s.replace(/\s*Read(?:<[^>]+>|\s)*Batch(?:<[^>]+>|\s)*\d+[^<.]*/gi, '');
  return s;
}

/**
 * Remove objectively broken SD-28 template debris (not substantive rewrites).
 * @param {string} input
 * @returns {string}
 */
function scrubSd28TemplateDebris(input) {
  let out = String(input || '');
  out = out.replace(/\bFraming the Issue:\s*/gi, '');
  out = out.replace(
    /[,;]?\s*which\s+(?:(?:<a\b[^>]*>[\s\S]*?<\/a>)|[^.<])+?\s+passengers notice first\.?/gi,
    '.'
  );
  out = out.replace(/\s+\./g, '.');
  if (/\bstarts with honest constraints\b/i.test(out)) {
    const parts = splitSentences(out);
    if (parts.length <= 1) return '';
    out = parts.filter((p) => !/\bstarts with honest constraints\b/i.test(p)).join(' ');
  }
  return out.replace(/\s{2,}/g, ' ');
}

/**
 * Visible title for ship/port related-reading cards (slug + approved corrections unchanged).
 * @param {{ slug?: string, title?: string }} article
 * @param {Record<string, string>} [titleBySourceSlug]
 * @param {Record<string, {title?: string}>} [reviewedMetaBySlug]
 * @returns {string}
 */
function resolveRelatedReadingCardTitle(article, titleBySourceSlug, reviewedMetaBySlug) {
  const slug = String(article?.slug || '').trim();
  const map = titleBySourceSlug && typeof titleBySourceSlug === 'object' ? titleBySourceSlug : {};
  if (slug && map[slug]) return String(map[slug]).trim();
  const reviewedTitle = reviewedMetaBySlug?.[slug]?.title?.trim();
  if (reviewedTitle) return reviewedTitle;
  const raw = String(article?.title || '').trim();
  const hygiened = applyTypoFixes(raw).trim();
  return hygiened || 'SeaDays guide';
}

/** Refresh links whose text is a recorded previous title of their exact destination. */
function refreshReviewedBlogLinkTitles(html, metaBySlug) {
  const escapeLabel = (label) => label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return html.replace(/(<a\b[^>]*?\shref="(?:https:\/\/seadays\.app)?\/blog\/([a-z0-9-]+)\/"[^>]*>)([^<]*)(<\/a>)/gi,
    (match, open, slug, label, close) => {
      const { previousTitle, title } = metaBySlug[slug] || {};
      if (!previousTitle || !title || label.trim() !== escapeLabel(previousTitle)) return match;
      return `${open}${label.replace(escapeLabel(previousTitle), () => escapeLabel(title))}${close}`;
    });
}

function applyBlogProductionHygieneToText(text) {
  let out = scrubInlineProductionClauses(text);
  out = stripLeakedProductionNotes(out);
  out = scrubSd28TemplateDebris(out);
  out = applyTypoFixes(out);
  out = repairResidualMarkdown(out);
  return out;
}

/**
 * Hygiene on article body HTML: text nodes only; preserves tags.
 * @param {string} html
 * @returns {string}
 */
const PROSE_INLINE_TAG_RE = /<(p|li|td|th|blockquote)\b([^>]*)>([\s\S]*?)<\/\1>/gi;

const ARTICLE_BODY_OPEN = '<div class="article-body">';

/**
 * Extract inner HTML of the page-level article body (handles nested divs and intro CTAs).
 * @param {string} pageHtml
 * @returns {{ body: string, innerStart: number, innerEnd: number } | null}
 */
function extractArticleBodyFromPage(pageHtml) {
  const html = String(pageHtml || '');
  const openIndex = html.indexOf(ARTICLE_BODY_OPEN);
  if (openIndex === -1) return null;
  const innerStart = openIndex + ARTICLE_BODY_OPEN.length;
  let depth = 1;
  let i = innerStart;
  while (i < html.length && depth > 0) {
    const nextOpen = html.indexOf('<div', i);
    const nextClose = html.indexOf('</div>', i);
    if (nextClose === -1) return null;
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + 4;
      continue;
    }
    depth -= 1;
    if (depth === 0) {
      return { body: html.slice(innerStart, nextClose), innerStart, innerEnd: nextClose };
    }
    i = nextClose + 6;
  }
  return null;
}

/**
 * @param {string} pageHtml
 * @param {string} newBodyInner
 * @returns {string}
 */
function replaceArticleBodyInPage(pageHtml, newBodyInner) {
  const slot = extractArticleBodyFromPage(pageHtml);
  if (!slot) return pageHtml;
  return `${pageHtml.slice(0, slot.innerStart)}${newBodyInner}${pageHtml.slice(slot.innerEnd)}`;
}

/**
 * SD-07: inline bold density in article prose (not headings).
 * @param {string} html Article body fragment (inside .article-body)
 * @returns {{ words: number, strong: number, per100: number }}
 */
function measureInlineBoldDensity(html) {
  const text = String(html || '');
  const words = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const strong = (text.match(/<strong\b/gi) || []).length;
  const per100 = words ? (strong / words) * 100 : 0;
  return { words, strong, per100 };
}

function unwrapSingleWordStrongTags(html) {
  return String(html || '').replace(/<strong\b[^>]*>([^<]*)<\/strong>/gi, (match, inner) => {
    const trimmed = inner.trim();
    if (!trimmed || /\s/.test(trimmed)) return match;
    return trimmed;
  });
}

function unwrapAllStrongTags(html) {
  return String(html || '').replace(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi, '$1');
}

function mapProseBlocks(html, mapInner) {
  return String(html || '').replace(PROSE_INLINE_TAG_RE, (full, tag, attrs, inner) => {
    const next = mapInner(inner);
    if (next === inner) return full;
    return `<${tag}${attrs}>${next}</${tag}>`;
  });
}

/**
 * Remove word-by-word and keyword-stuffed bold while keeping sparse legitimate emphasis.
 * @param {string} html Article body fragment
 * @returns {string}
 */
function reduceExcessiveInlineBold(html) {
  if (measureInlineBoldDensity(html).per100 <= 3) return String(html || '');
  let out = mapProseBlocks(html, unwrapSingleWordStrongTags);
  if (measureInlineBoldDensity(out).per100 <= 3) return out;
  return mapProseBlocks(out, unwrapAllStrongTags);
}

function applyBlogProductionHygieneToHtml(html) {
  let out = String(html || '');
  out = out.replace(/<(p|li|h[2-4])\b([^>]*)>([\s\S]*?)<\/\1>/gi, (full, tag, attrs, inner) => {
    const plainInner = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (plainInner && /\bstarts with honest constraints\b/i.test(plainInner)) {
      return '';
    }
    const hasInlineTags = /<[a-z][^>]*>/i.test(inner);
    if (!hasInlineTags) {
      const next = applyBlogProductionHygieneToText(inner);
      if (next !== inner.trim()) {
        if (!next) return '';
        return `<${tag}${attrs}>${next}</${tag}>`;
      }
      return full;
    }
    let next = scrubBatchClausesInHtml(inner);
    next = next.replace(
      /[,;]?\s*which\s+(?:(?:<a\b[^>]*>[\s\S]*?<\/a>)|[^.<])+?\s+passengers notice first\.?/gi,
      '.'
    );
    if (/\[[^\]]+\]\([^)]+\)/.test(next)) next = repairResidualMarkdown(next);
    next = next.replace(/\bCrusies\b/g, 'Cruises');
    if (next !== inner) return `<${tag}${attrs}>${next}</${tag}>`;
    return full;
  });
  out = out.replace(/>([^<]+)</g, (match, text) => {
    const next = applyBlogProductionHygieneToText(text);
    if (next === text) return match;
    return `>${next}<`;
  });
  out = out.replace(/([a-z0-9])(<a\s)/gi, '$1 $2');
  return reduceExcessiveInlineBold(out);
}

/**
 * @param {string} html Full blog article page
 * @returns {string}
 */
function patchArticleHeroImageCss(html) {
  return String(html || '').replace(
    /\.article-hero-image\s*\{[^}]*\}/,
    '.article-hero-image { width: 100%; max-height: min(56vw, 400px); height: auto; aspect-ratio: 3 / 2; object-fit: cover; object-position: center; border-radius: 12px; margin-bottom: 16px; background: rgba(255, 255, 255, 0.05); }'
  );
}

const ARTICLE_TEXT_CHROME = [
  'head', 'script', 'style', 'noscript', 'template', '[hidden]', '[aria-hidden="true"]',
  '.article-breadcrumbs', '.article-nav', '.more-to-read', '.same-topic-section', '.related-inline',
  '.explore-seadays', '.app-download-cta', '.get-seadays-cta', '.seadays-ad-slot', '.adsbygoogle',
].join(', ');
const CONSENT_SCRIPT_TEXT = /\b(?:window\.dataLayer\s*=|window\.__SEADAYS_(?:GOOGLE_CMP|CMP)_|gtag\('consent',\s*'default')/;

function passengerArticleText(root) {
  root.querySelectorAll(ARTICLE_TEXT_CHROME).forEach((element) => element.remove());
  // The parser separates data cells in structuredText but joins adjacent header cells.
  root.querySelectorAll('th').forEach((cell) => cell.insertAdjacentHTML('afterend', ' '));
  return root.structuredText.replace(/\s+/gu, ' ').trim();
}

function reviewedArticleBodyText(html) {
  const root = parse(String(html || ''));
  return passengerArticleText(root.querySelector('article > .article-body') || root);
}

// Preserve every byte outside the contaminated JSON string when patching published HTML.
function patchContaminatedArticleBody(html) {
  return html.replace(
    /(<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>)([\s\S]*?)(<\/script\s*>)/gi,
    (block, open, raw, close) => {
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return block;
      }
      if (data?.['@type'] !== 'Article' || typeof data.articleBody !== 'string' ||
          !CONSENT_SCRIPT_TEXT.test(data.articleBody)) return block;

      const bodies = parse(html).querySelectorAll('article > .article-body');
      const text = bodies.length === 1 ? passengerArticleText(bodies[0]) : '';
      if (!text || CONSENT_SCRIPT_TEXT.test(text)) {
        throw new Error('Cannot recover clean passenger article body from published HTML');
      }

      const values = [...raw.matchAll(/"articleBody"\s*:\s*("(?:\\.|[^"\\])*")/g)];
      if (values.length !== 1 || JSON.parse(values[0][1]) !== data.articleBody) {
        throw new Error('Cannot locate a unique JSON-LD article body field');
      }
      const [match, value] = values[0];
      const start = values[0].index + match.length - value.length;
      const encoded = JSON.stringify(text).replace(/</g, '\\u003c');
      return open + raw.slice(0, start) + encoded + raw.slice(start + value.length) + close;
    }
  );
}

module.exports = {
  reviewedArticleBodyText,
  patchContaminatedArticleBody,
  LEAKED_EDITORIAL_PATTERNS,
  LEAKED_EDITORIAL_TEST_RE,
  SD28_TEMPLATE_MARKERS,
  SD28_TEMPLATE_TEST_RE,
  SD28_KNOWN_HOLDBACK_SLUGS,
  stripLeakedProductionNotes,
  scrubSd28TemplateDebris,
  scrubInlineProductionClauses,
  applyTypoFixes,
  resolveRelatedReadingCardTitle,
  refreshReviewedBlogLinkTitles,
  repairResidualMarkdown,
  applyBlogProductionHygieneToText,
  applyBlogProductionHygieneToHtml,
  patchArticleHeroImageCss,
  extractArticleBodyFromPage,
  replaceArticleBodyInPage,
  measureInlineBoldDensity,
  unwrapSingleWordStrongTags,
  unwrapAllStrongTags,
  reduceExcessiveInlineBold,
};
