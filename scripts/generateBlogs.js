#!/usr/bin/env node
/**
 * Static Blog Generator for SeaDays
 *
 * Fetches published articles from Supabase, generates static HTML files for SEO,
 * and updates sitemap.xml. Run before deploy to GitHub Pages.
 *
 * - Replaces base64 images with Supabase Storage URLs (requires SUPABASE_SERVICE_ROLE_KEY)
 * - Adds JSON-LD Article structured data
 * - Ensures SEO meta tags, canonical, robots, loading="lazy" on images
 *
 * Usage: node scripts/generateBlogs.js
 *        node scripts/generateBlogs.js --blogs-only
 *        node scripts/generateBlogs.js --ports-only
 *        node scripts/generateBlogs.js --ships-only
 *        node scripts/generateBlogs.js --catalogue-only
 *        node scripts/generateBlogs.js --sitemap-only   (rebuild sitemap from disk; no Supabase write)
 *        node scripts/generateBlogs.js --full --allow-orphan-cleanup
 * Default (no flags) regenerates blogs + ships + ports but does NOT delete catalogue folders.
 * Requires: SUPABASE_ANON_KEY (fetch), SUPABASE_SERVICE_ROLE_KEY (upload base64 images)
 */
'use strict';

const path = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', 'Seadays-main', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local'), override: true });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env.local'), override: true });
require('dotenv').config({ path: path.join(__dirname, '..', '..', 'Seadays-main', '.env.local'), override: true });
if (!process.env.SUPABASE_ANON_KEY && process.env.VITE_SUPABASE_ANON_KEY) {
  process.env.SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
}
if (!process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  console.warn(
    '[generateBlogs] SUPABASE_ANON_KEY not set; using SUPABASE_SERVICE_ROLE_KEY for Edge fetches. ' +
      'Prefer adding SUPABASE_ANON_KEY (matches CI / minimal scope).'
  );
}
const {
  injectKeywordLinksIntoBodyHtml,
  buildPortLinksFromSeoPorts,
  buildShipLinksFromSeoShips,
} = require('./lib/seoKeywordLinks');
const { getAnalyticsHeadHtml, injectAnalyticsHead } = require('./lib/analyticsSnippet');
const {
  buildArticleAuthorJsonLd,
  articleAuthorDisplayName,
  articleAuthorBylineLabel,
  fixArticleJsonLdObject,
  getPublisherJsonLd,
  PUBLISHER_NAME,
} = require('./lib/publicationSchema');
const { getFaviconHeadHtml } = require('./lib/faviconHead');
const { insertArticleMidAdSlot, getAdSlotCss } = require('./lib/adsenseArticleSlot');
const { applyBlogStoreCtasToHtml, getBlogStoreCtaCss } = require('./lib/blogStoreCta');
const { getAdsTxtFileContents, isAdSenseConfigured } = require('./lib/adsenseConfig');
const { downloadPagePath } = require('./lib/storeLinks');
const {
  getSiteHeaderHtml,
  getSiteFooterHtml,
  getSiteShellCssLinkHtml,
} = require('./lib/siteShell');
const { EDITORIAL_LINK_CSS } = require('./lib/editorialLinkCss');
const { applyEditorialCopyToHtml, sanitizeArticleCopy } = require('./lib/editorialCopy');
const {
  applyBlogProductionHygieneToHtml,
  resolveRelatedReadingCardTitle,
  refreshReviewedBlogLinkTitles,
  reviewedArticleBodyText,
  extractArticleBodyFromPage,
  patchContaminatedArticleBody,
} = require('./lib/blogProductionHygiene');
const {
  MORE_CARD_VISIBILITY_RULE,
  inlineWithReviewedBlock,
  loadBlogArticleCorrections,
  loadBlogCanonicalMap,
  loadBlogOverrideMeta,
  loadReviewedRecommendations,
} = require('./lib/blogRecommendations');
const {
  buildSeoShipRecords,
  buildSeoPortRecords,
  buildShipDetailHtml,
  buildPortDetailHtml,
  pickRelatedShips,
  pickRelatedPorts,
  pickPortsForShipPage,
  pickShipsForPortPage,
  pickBlogArticlesForEntity,
  applyPortGeoFromApiRows,
  pickArticleImage,
  extractArticleCardImageFromHtml,
} = require('./lib/seoShipPortPages');
const { allShips: APP_ALL_SHIPS, allPorts: APP_ALL_PORTS } = require('./lib/appCruiseDataset');
const { fetchWebsiteArticles, isWebsiteArticle } = require('./lib/websiteArticles');
const { directoryArticles, assertDirectoryCoverage } = require('./lib/blogDirectory');
const { filterSitemapXml, isSitemapEligible } = require('./lib/sitemapIndexability');

// These hand-written guides belong to the website. Never feed them into app-derived
// detail generation, recommendation ranking or the orphan deletion list.
const prestige = Object.freeze({
  slug: 'seven-seas-prestige', name: 'Seven Seas Prestige', cruise_line: 'Regent Seven Seas Cruises',
  directoryImageUrl: '/assets/img/ships-directory/ships/seven-seas-prestige/rssc-water-1-800.webp',
  renderingAlt: 'Artist’s rendering of Seven Seas Prestige underway, seen from the starboard bow',
  renderingCredit: 'Artist’s rendering ©RSSC',
});

const historicPhoto = '/assets/img/ships-directory/ships/margaritaville-at-sea-beachcomber/costa-fortuna-2023-960.jpg';
const beachcomber = Object.freeze({
  slug: 'margaritaville-at-sea-beachcomber', name: 'Beachcomber', cruise_line: 'Margaritaville at Sea',
  directoryImageUrl: historicPhoto,
  verifiedHeroGuide: {
    approvedShipPhotoPath: historicPhoto,
    alt: 'Beachcomber before refit, sailing as Costa Fortuna, moored in Funchal in May 2023',
    directoryCredit: 'Simo Räsänen · CC BY-SA 4.0 · Costa Fortuna, 2023 (before refit)',
  },
});
const triestePhoto = '/assets/img/ports-directory/ports/trieste-italy/reviewed-destination.webp';
const aura = Object.freeze({
  slug: 'norwegian-aura', name: 'Norwegian Aura', cruise_line: 'Norwegian Cruise Line',
  directoryImageUrl: triestePhoto,
  verifiedHeroGuide: {
    approvedShipPhotoPath: triestePhoto,
    alt: 'Piazza Unità d’Italia in Trieste, the departure city for Norwegian Aura’s first cruise',
    directoryCredit: 'Joergsam · CC BY-SA 4.0 · Trieste, departure city',
  },
});
const southamptonPhoto = '/assets/img/ports-directory/ports/southampton-united-kingdom/destination-exterior-batch01r2-unsplash-da2971caee3b.webp';
const festivale = Object.freeze({
  slug: 'carnival-festivale', name: 'Carnival Festivale', cruise_line: 'Carnival Cruise Line',
  directoryImageUrl: southamptonPhoto,
  verifiedHeroGuide: {
    approvedShipPhotoPath: southamptonPhoto,
    alt: 'Marina and waterfront apartments in Southampton, departure city for Carnival Festivale',
    directoryCredit: 'Colin Osborne · Unsplash · Southampton, departure city',
  },
});
const websiteGuides = [prestige, beachcomber, aura, festivale];

function generatedShips(ships) {
  return ships.filter(ship => !websiteGuides.some(guide => guide.slug === ship.slug));
}

function directoryShips(ships, repoRoot) {
  const available = websiteGuides.filter(guide =>
    isSitemapEligible(repoRoot, BASE_URL + '/ships/' + guide.slug + '/'));
  return [...generatedShips(ships), ...available];
}
const { FALLBACK_SHIP_GRID, FALLBACK_PORT_GRID } = require('./lib/seoShipPortFallbacks');
const { buildPortsIndexHtml: buildPortsIndexHtmlCore } = require('./lib/portsDirectoryIndex');
const { writePortsDirectoryIndexFromCatalogue } = require('./lib/preparePortsDirectoryIndexWrite');
const { PORTS_DIRECTORY_PAGE_SHELL_STYLES } = require('./lib/portsDirectoryPageShellStyles');
const { buildDirectoryRuntimeImageGuardScript } = require('./lib/directoryRuntimeImageGuard');
const buildShipsDirectoryClientScriptSource = require('./lib/shipsDirectoryClient');
const { enrichSeoShipsForDirectoryIndex } = require('./lib/portsDirectoryImageResolve');
const { applyHasBookableExperiencesToSeoPorts } = require('./lib/portsDirectoryBookable');
const reviewedPortReading = require('../data/reviewed-port-reading.json');
const { resolvePortsDirectoryFeaturedGuideCardsHtml, loadArticleStubsFromDisk: loadDirectoryArticleStubs } = require('./lib/portsDirectoryFeaturedGuides');
const {
  getAliasRedirectTarget,
  collectPassengerEditorialLandingSlugs,
  getPreservedPortDirectorySlugs,
  isPortSeoRedirectSlug,
  writePortSeoRedirectPages,
} = require('./lib/portSeoRedirects');
const {
  loadLandingCruiseContentOverrides,
  applyShipContentOverride,
  applyPortContentOverride,
} = require('./lib/landingCruiseContentOverrides');
const {
  getAppRepoRoot,
  buildPortSlugToReviewKeyMap,
} = require('./lib/reviewAggregateMerge');
const guestReviews = require('./lib/guestReviewsSection');
const {
  loadPublicPortGuidesFile,
  buildSlugToAppPortIdMap,
  extractAllPublicPortGuides,
  writePublicPortGuidesFile,
  sanitizeBootstrapPublicPortGuidesExtract,
} = require('./lib/publicPortGuideAdapter');
const {
  loadKnownAffiliatePortIds,
  resolvePortAffiliateCta,
  getViatorConfigFromEnv,
} = require('./lib/viatorAffiliate');
const {
  parseGenerateMode,
  validateTargetedOnlyMode,
  assertOnlySlugsResolvable,
  isTargetedCatalogueMode,
  shouldWriteShipDetail,
  shouldWritePortDetail,
  assertTargetedPortAffiliateWritable,
} = require('./lib/generateMode');
const { findManifestEntry, loadApprovedRestoreManifest, restoreEntryLastmod } = require('./lib/publishGateIndexRestoreManifest');
const https = require('https');
const fs = require('fs');
const crypto = require('crypto');

function loadPublicPortTerminals(repoRoot) {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, 'data', 'public-port-terminals.json'), 'utf8'));
  } catch {
    return { byPortId: {}, meta: { count: 0 } };
  }
}

function ensurePublicPortGuides(repoRoot, appRoot) {
  let payload = loadPublicPortGuidesFile(repoRoot);
  if (payload?.byAppPortId && Object.keys(payload.byAppPortId).length) return payload;
  console.log('[generateBlogs] public-port-guides.json missing/empty — extracting from app…');
  payload = sanitizeBootstrapPublicPortGuidesExtract(extractAllPublicPortGuides(appRoot));
  writePublicPortGuidesFile(repoRoot, payload);
  return payload;
}

/**
 * Remove ships/<slug> and ports/<slug> directories not present in the current build.
 * Destructive: live folders disappear if they are missing from APP_ALL_PORTS/SHIPS
 * (this previously deleted ports/koper-croatia/). Only call when the caller passed
 * --allow-orphan-cleanup on an explicit full/catalogue rebuild.
 * Preserves standalone port redirect folders (e.g. koper-croatia → koper-slovenia).
 */
function removeOrphanShipPortDirectories(repoRoot, seoShips, seoPorts) {
  const shipSlugs = new Set(seoShips.map((s) => String(s.slug || '').trim()).filter(Boolean));
  for (const guide of websiteGuides) shipSlugs.add(guide.slug);
  const portSlugs = new Set(seoPorts.map((p) => String(p.slug || '').trim()).filter(Boolean));
  const preservedPorts = getPreservedPortDirectorySlugs();
  for (const slug of preservedPorts) portSlugs.add(slug);
  for (const kind of ['ships', 'ports']) {
    const base = path.join(repoRoot, kind);
    if (!fs.existsSync(base)) continue;
    const allowed = kind === 'ships' ? shipSlugs : portSlugs;
    let removed = 0;
    for (const name of fs.readdirSync(base)) {
      const full = path.join(base, name);
      let isDir = false;
      try {
        isDir = fs.statSync(full).isDirectory();
      } catch (e) {
        continue;
      }
      if (!isDir) continue;
      if (!allowed.has(name)) {
        fs.rmSync(full, { recursive: true, force: true });
        removed++;
        console.log(`[generateBlogs] removed orphan ${kind}/${name}/`);
      }
    }
    if (removed) console.log(`[generateBlogs] cleanup ${kind}: removed ${removed} orphan folders`);
  }
}

const SUPABASE_URL = 'https://soqkgrfzluewpuiguypm.supabase.co';
const STORAGE_PUBLIC_URL = 'https://auth.seadays.app/storage/v1/object/public';
const BLOG_IMAGES_BUCKET = 'SeadaysPublic';
const BLOG_IMAGES_PREFIX = 'blog-images';
const EDGE_BASE = SUPABASE_URL + '/functions/v1/make-server-51d3ca8d';
const BASE_URL = 'https://seadays.app';

/** SEO feature landing pages (repoRoot/{slug}/index.html) */
const FEATURE_LANDING_SLUGS = [
  'cruise-roll-calls',
  'cruise-planner',
  'cruise-budget-planner',
  'cruise-drink-calculator',
  'cruise-community',
];

function featureLandingUrls() {
  return FEATURE_LANDING_SLUGS.map((slug) => ({
    loc: `${BASE_URL}/${slug}/`,
    changefreq: 'monthly',
    priority: '0.88',
  }));
}

/** Canonical blog article URL — always trailing slash */
function blogCanonicalUrl(slug) {
  return `${BASE_URL}/blog/${slug}/`;
}

/** Root-relative article path for internal links */
function blogRelPath(slug) {
  return `/blog/${slug}/`;
}
const DEFAULT_FAVICON = 'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/seadaysfav.png';
/**
 * Ultimate fallback shown when every image resolution strategy fails.
 * Must be a guaranteed-valid auth.seadays.app/storage URL so it passes
 * validateImageUrl() itself and never causes an infinite onerror loop.
 */
const FALLBACK_IMAGE_URL = DEFAULT_FAVICON;
/**
 * Fallback image pool — picks by article position so cards with no thumbnail
 * don't all show the same icon. Add more Supabase storage URLs here when
 * additional placeholder images are uploaded.
 */
const FALLBACK_IMAGES = [
  'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/Websitehomebucket/Cruise%20planner.jpg',
  'https://auth.seadays.app/storage/v1/object/public/SeadaysPublic/Websitehomebucket/Discover%20Ships%20%20Ports.jpg',
  DEFAULT_FAVICON,
];
function getFallbackImage(indexKey) {
  const n = Math.abs(parseInt(String(indexKey).replace(/\D+/g, '') || '0', 10));
  return FALLBACK_IMAGES[n % FALLBACK_IMAGES.length];
}

const SITE_OG_IMAGE = 'https://seadays.app/og-image.png';

function buildSiteOgImageMetaTags(imageUrl) {
  const url = String(imageUrl || SITE_OG_IMAGE).trim() || SITE_OG_IMAGE;
  const isSiteOg = /\/og-image\.png(?:$|\?)/i.test(url);
  const sizeTags = isSiteOg
    ? `
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="SeaDays — plan your cruise in one app">`
    : '';
  return `  <meta property="og:image" content="${url}">${sizeTags}
  <meta name="twitter:image" content="${url}">`;
}

/**
 * Replace every signed storage URL in HTML (img src, OG/Twitter, JSON-LD)
 * with a stable public fallback. Generators must never emit expiring tokens.
 */
function replaceSignedStorageImgSrcInHtml(html) {
  let i = 0;
  return String(html || '').replace(
    /https:\/\/[^\s"'<>\\]+\/storage\/v1\/object\/sign\/[^\s"'<>\\]+/gi,
    () => getFallbackImage(i++)
  );
}

/** True for Supabase Storage signed URLs (JWT query). */
function isSignedStorageUrl(url) {
  return typeof url === 'string' && /\/storage\/v1\/object\/sign\//i.test(url);
}

/**
 * Rewrite /object/sign/bucket/path?token=… → /object/public/bucket/path (auth host).
 * Only useful when the bucket/object is actually public; otherwise callers must fall back.
 */
function signedStorageUrlToPublicCandidate(url) {
  if (!isSignedStorageUrl(url)) return '';
  try {
    const u = new URL(url.trim());
    const m = u.pathname.match(/\/storage\/v1\/object\/sign\/(.+)$/i);
    if (!m) return '';
    const objectPath = decodeURIComponent(m[1]);
    return `${STORAGE_PUBLIC_URL}/${objectPath}`;
  } catch {
    return '';
  }
}

async function headOk(url) {
  if (!url) return false;
  return await new Promise((resolve) => {
    try {
      const req = https.request(url, { method: 'HEAD', timeout: 5000 }, (res) => {
        resolve(res.statusCode === 200);
        res.resume();
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    } catch {
      resolve(false);
    }
  });
}

/**
 * Download a still-valid signed URL at build time and re-upload into the public
 * SeadaysPublic/blog-images bucket so static pages never depend on expiring tokens.
 * Requires SUPABASE_SERVICE_ROLE_KEY (CI). Never embeds the service key in HTML.
 */
async function materializeSignedImageToPublic(signedUrl, articleId) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || !isSignedStorageUrl(signedUrl)) return null;
  const cacheKey = String(signedUrl).split('?')[0];
  if (base64UrlCache.has(`sign:${cacheKey}`)) return base64UrlCache.get(`sign:${cacheKey}`);
  try {
    const buf = await new Promise((resolve, reject) => {
      https
        .get(signedUrl, (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`signed fetch ${res.statusCode}`));
            return;
          }
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve(Buffer.concat(chunks)));
        })
        .on('error', reject);
    });
    if (!buf || !buf.length) return null;
    const hash = crypto.createHash('md5').update(buf).digest('hex').slice(0, 16);
    const extGuess = (String(signedUrl).split('?')[0].match(/\.(jpe?g|png|webp|gif)$/i) || [])[1] || 'jpg';
    const ext = extGuess.toLowerCase() === 'jpeg' ? 'jpg' : extGuess.toLowerCase();
    const contentType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
    const safeArticle = String(articleId || 'article')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40) || 'article';
    const storagePath = `${BLOG_IMAGES_PREFIX}/materialized/${safeArticle}-${hash}.${ext}`;
    const publicUrl = `${STORAGE_PUBLIC_URL}/${BLOG_IMAGES_BUCKET}/${storagePath}`;
    if (await headOk(publicUrl)) {
      base64UrlCache.set(`sign:${cacheKey}`, publicUrl);
      return publicUrl;
    }
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, serviceKey);
    const { error } = await supabase.storage.from(BLOG_IMAGES_BUCKET).upload(storagePath, buf, {
      contentType,
      upsert: true,
    });
    if (error) {
      console.warn(`  [img-sign] materialize upload failed: ${error.message || error}`);
      return null;
    }
    console.log(`  [img-sign] materialized signed → public ${storagePath}`);
    base64UrlCache.set(`sign:${cacheKey}`, publicUrl);
    return publicUrl;
  } catch (e) {
    console.warn(`  [img-sign] materialize failed: ${e && e.message ? e.message : e}`);
    return null;
  }
}

const LOGO_URL = 'https://seadays.app/logo.png';
/** CDN origin used by the edge function in API responses; may have routing issues on static pages. */
const CDN_SITE_ORIGIN = 'https://cdn.seadays.app';
/** Supabase bucket for portside images served outside the SeadaysPublic/portside/ path. */
const PORTSIDE_IMAGES_BUCKET = 'make-51d3ca8d-portside-images';

// ---------------------------------------------------------------------------
// Base64 image upload (optional; requires SUPABASE_SERVICE_ROLE_KEY)
// Deduplicates by hash, skips re-upload if already in cache, production-safe fallback
// ---------------------------------------------------------------------------

const base64UrlCache = new Map();
const imageStats = { uploaded: 0, removed: 0 };
/** Counts per quality tier accumulated across all pickCardImage calls. */
const imageQualityStats = { supabase: 0, external: 0, fallback: 0 };
const SIZE_WARN_KB = 500;
const MIME_TO_EXT = { jpeg: 'jpg', jpg: 'jpg', png: 'png', gif: 'gif', webp: 'webp', 'svg+xml': 'svg', svg: 'svg' };

function getMimeAndExt(dataUrl) {
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;
  const mime = (match[1] || '').toLowerCase();
  const ext = MIME_TO_EXT[mime] || (mime === 'jpeg' ? 'jpg' : mime || 'png');
  return { mime, ext, base64: match[2] };
}

async function uploadBase64ToStorage(dataUrl, articleId, index) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) return null;
  const parsed = getMimeAndExt(dataUrl);
  if (!parsed) return null;
  const { mime, ext, base64 } = parsed;
  const hash = crypto.createHash('md5').update(base64).digest('hex').slice(0, 16);
  const cacheKey = hash;
  if (base64UrlCache.has(cacheKey)) return base64UrlCache.get(cacheKey);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  const storagePath = `${BLOG_IMAGES_PREFIX}/${articleId}/${hash}.${ext}`;
  const publicUrl = `${STORAGE_PUBLIC_URL}/${BLOG_IMAGES_BUCKET}/${storagePath}`;
  try {
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, serviceKey);
    try {
      const { data: list } = await supabase.storage.from(BLOG_IMAGES_BUCKET).list(`${BLOG_IMAGES_PREFIX}/${articleId}`);
      if (list?.some((f) => f.name === `${hash}.${ext}`)) {
        base64UrlCache.set(cacheKey, publicUrl);
        return publicUrl;
      }
    } catch {
      /* folder may not exist, proceed to upload */
    }
    const buffer = Buffer.from(base64, 'base64');
    const contentType = mime === 'svg+xml' || mime === 'svg' ? 'image/svg+xml' : `image/${mime}`;
    const { error } = await supabase.storage.from(BLOG_IMAGES_BUCKET).upload(storagePath, buffer, {
      contentType,
      upsert: true,
    });
    if (error) return null;
    base64UrlCache.set(cacheKey, publicUrl);
    return publicUrl;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Image validation and resolution pipeline
// ---------------------------------------------------------------------------

/**
 * Ensure storage object path includes the public bucket when the CDN/API
 * omits it (common bug: cdn.seadays.app/portside/... → wrong bucket "portside").
 */
function ensureSeadaysPublicBucketInObjectPath(objectPathNoQuery) {
  let p = objectPathNoQuery.replace(/^\/+/, '');
  if (!p) return p;
  if (p.startsWith(`${BLOG_IMAGES_BUCKET}/`)) return p;
  if (p.startsWith('portside/') || p.startsWith(`${BLOG_IMAGES_PREFIX}/`)) {
    return `${BLOG_IMAGES_BUCKET}/${p}`;
  }
  return p;
}

/**
 * Convert cdn.seadays.app URLs to direct Supabase Storage URLs.
 * The CDN has routing issues in static GitHub Pages context.
 *
 * The edge function usually emits:
 *   cdn.seadays.app/SeadaysPublic/portside/...
 * but some responses omit the bucket segment:
 *   cdn.seadays.app/portside/...
 * which would wrongly map to .../public/portside/... (invalid bucket "portside").
 */
/**
 * Normalize image URLs from CMS/edge (protocol-relative, bare host, http) before CDN→storage rewrite.
 */
function normalizeUrlForCdnRewrite(url) {
  if (!url || typeof url !== 'string') return url;
  let t = url.trim();
  if (t.startsWith('//')) return `https:${t}`;
  if (t.startsWith('http://')) return `https://${t.slice(7)}`;
  if (/^cdn\.seadays\.app\//i.test(t)) return `https://${t}`;
  return t;
}

function cdnToDirectStorageUrl(url) {
  const normalized = normalizeUrlForCdnRewrite(url);
  const u = typeof normalized === 'string' ? normalized : url;
  if (!u || !u.startsWith(`${CDN_SITE_ORIGIN}/`)) return u;
  const rest = u.slice(`${CDN_SITE_ORIGIN}/`.length);
  const qIdx = rest.indexOf('?');
  const pathPart = (qIdx === -1 ? rest : rest.slice(0, qIdx)).replace(/^\/+/, '');
  const query = qIdx === -1 ? '' : rest.slice(qIdx);
  if (!pathPart) return url;
  const fixed = ensureSeadaysPublicBucketInObjectPath(pathPart);
  return `${STORAGE_PUBLIC_URL}/${fixed}${query}`;
}

/**
 * Fix direct auth.seadays.app public URLs that are missing the SeadaysPublic bucket segment.
 */
function normalizeAuthStoragePublicUrl(url) {
  if (!url || typeof url !== 'string') return url;
  const prefix = `${STORAGE_PUBLIC_URL}/`;
  if (!url.startsWith(prefix)) return url;
  const qIdx = url.indexOf('?', prefix.length);
  const pathPart = (qIdx === -1 ? url.slice(prefix.length) : url.slice(prefix.length, qIdx));
  const query = qIdx === -1 ? '' : url.slice(qIdx);
  const fixed = ensureSeadaysPublicBucketInObjectPath(pathPart);
  if (fixed === pathPart) return url;
  return `${prefix}${fixed}${query}`;
}

/** Returns true for gradient-SVG data URLs emitted by the edge function as a "no image" placeholder. */
function isGradientSvgDataUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const t = url.trim();
  return t.startsWith('data:image/svg');
}

/**
 * Resolve a raw image URL: upload base64 to storage, convert CDN to direct, or return as-is.
 * Never returns a base64 data URL. Returns null when base64 upload fails.
 *
 * Signed CMS URLs (make-*-note-images) are NEVER written to HTML:
 *   1. Public rewrite only if that public object actually HEADs 200
 *   2. Materialize to SeadaysPublic when SUPABASE_SERVICE_ROLE_KEY is available
 *   3. Otherwise return null so callers use a stable public fallback
 *
 * opts.stablePublicOnly is retained for callers; signed URLs are rejected in every path.
 */
async function resolveImageUrl(url, articleId, index = 0, opts = {}) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('data:image')) {
    const httpsUrl = normalizeUrlForCdnRewrite(trimmed);
    const normalized = normalizeAuthStoragePublicUrl(cdnToDirectStorageUrl(httpsUrl));
    if (!normalized) return null;
    if (isSignedStorageUrl(normalized) || isSignedStorageUrl(httpsUrl)) {
      const signedSrc = isSignedStorageUrl(httpsUrl) ? httpsUrl : normalized;
      const publicCandidate =
        signedStorageUrlToPublicCandidate(normalized) || signedStorageUrlToPublicCandidate(httpsUrl);
      // Only use public rewrite when the object is actually public (private buckets return 400).
      if (publicCandidate && (await headOk(publicCandidate))) return publicCandidate;
      if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
        const materialized = await materializeSignedImageToPublic(signedSrc, articleId);
        if (materialized) return materialized;
      }
      console.warn(
        `  [img-sign] rejecting signed URL for "${String(articleId || '').slice(0, 40)}" — using caller fallback`
      );
      return null;
    }
    return normalized;
  }
  const uploaded = await uploadBase64ToStorage(trimmed, articleId, index);
  if (uploaded) imageStats.uploaded++;
  else imageStats.removed++;
  return uploaded || null;
}

/**
 * Classify a URL into one of three quality tiers used for priority sorting.
 *
 *   'supabase'  — auth.seadays.app/storage (preferred: same origin, CDN-edge cached)
 *   'external'  — any other valid https:// raster image (allowed, lower priority)
 *   null        — rejected: CDN proxy, SVG, http, data:, or non-string
 *
 * The CDN proxy (cdn.seadays.app) is always rejected because it has routing
 * issues when served from GitHub Pages static context.
 */
function classifyImageUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  if (trimmed.includes('cdn.seadays.app')) return null;
  const lower = trimmed.toLowerCase().split('?')[0];
  if (lower.endsWith('.svg') || lower.includes('svg+xml')) return null;
  // Signed / private storage URLs expire and must never be classified as usable output.
  if (isSignedStorageUrl(trimmed) || /\/storage\/v1\/object\/sign\//i.test(trimmed)) return null;
  if (trimmed.includes('auth.seadays.app/storage')) return 'supabase';
  if (trimmed.includes('.supabase.co/storage/v1/object/public/')) return 'supabase';
  return 'external';
}

/**
 * Validate a URL for use as a card image.
 * Returns the URL string when valid (both supabase and external accepted), null otherwise.
 * Used as the final gate before writing any src attribute.
 */
function validateImageUrl(url) {
  return classifyImageUrl(url) !== null ? url.trim() : null;
}

/** Returns true for SVG URLs — used to skip them during content scanning. */
function isSvgUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase().split('?')[0];
  return lower.endsWith('.svg') || lower.includes('svg+xml');
}

/**
 * Scan article content for the first raster image URL.
 * Resolution order: processed bodyHtml → structuredContent → raw content.
 * processedBodyHtml is preferred because base64 images have already been
 * uploaded to Supabase Storage and replaced with real https:// URLs.
 */
function extractFirstRasterImageFromContent(article) {
  const rasterPattern = /src="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp|gif)(?:[^"]*)?)"/i;
  if (article._processedBodyHtml) {
    const m = article._processedBodyHtml.match(rasterPattern);
    if (m) return m[1];
  }
  if (article.structuredContent) {
    try {
      const parsed = typeof article.structuredContent === 'string'
        ? JSON.parse(article.structuredContent)
        : article.structuredContent;
      if (parsed?.sections) {
        for (const section of parsed.sections) {
          for (const block of (section.blocks || [])) {
            if (block.type === 'image' && block.images?.length) {
              for (const img of block.images) {
                if (img?.url && !isSvgUrl(img.url) && !img.url.startsWith('data:')) {
                  return img.url;
                }
              }
            }
          }
        }
      }
    } catch { /* ignore JSON parse errors */ }
  }
  const html = article.content || '';
  if (!html) return null;
  const m = html.match(rasterPattern);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// External image reachability (build-time light validation)
// ---------------------------------------------------------------------------

/** Cache of already-checked external URLs to avoid duplicate HEAD requests. */
const externalCheckCache = new Map();
/** Number of external HEAD checks performed this run. */
let externalChecksCount = 0;
/** Maximum external images to HEAD-check per build (keeps CI fast). */
const MAX_EXTERNAL_CHECKS = 10;

/**
 * Lightweight HEAD check for external images.
 * Returns true when reachable (HTTP 200) or when the check budget is exhausted
 * (assume ok to avoid stalling the build). Returns false on non-200/error.
 * Cached so the same URL is never checked twice.
 */
async function checkExternalUrl(url) {
  if (externalCheckCache.has(url)) return externalCheckCache.get(url);
  if (externalChecksCount >= MAX_EXTERNAL_CHECKS) return true;
  externalChecksCount++;
  const ok = await new Promise((resolve) => {
    try {
      const req = https.request(url, { method: 'HEAD', timeout: 5000 }, (res) => {
        resolve(res.statusCode === 200);
        res.resume();
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.end();
    } catch { resolve(false); }
  });
  externalCheckCache.set(url, ok);
  if (!ok) console.warn(`  [external-check] Non-200 for ${url.slice(0, 100)} — will use fallback`);
  return ok;
}

// Keep a previously reviewed edition bound to its public image. Never put
// publication decisions on untrusted properties of a CMS article object.
const reviewedCovers = new WeakMap();

function reviewedPresentation(article, review, meta) {
  if (!review || !isWebsiteArticle(article)) return null;
  const { parse } = require('node-html-parser');
  const page = parse(review.html);
  const schema = page.querySelectorAll('script[type="application/ld+json"]')
    .map(tag => JSON.parse(tag.rawText)).find(entry => entry['@type'] === 'Article');
  const { publishedIso, modifiedIso } = resolveArticlePublicationDates(article, meta);
  if (!schema || schema.mainEntityOfPage?.['@id'] !== blogCanonicalUrl(article.slug) ||
      schema.datePublished !== publishedIso || schema.dateModified !== (modifiedIso || publishedIso)) return null;
  const hero = page.querySelector('.article-hero-image');
  const url = validateImageUrl(hero?.getAttribute('src'));
  const source = hero?.getAttribute('data-img-source');
  if (url && url === schema.image?.[0] && ['thumbnail', 'hero', 'body'].includes(source)) {
    reviewedCovers.set(article, { url, source, type: classifyImageUrl(url) });
  }
  const time = page.querySelector('.article-meta')?.text.match(/(\d+) min read/);
  if (time && !meta?.reviewedReadTime && !meta?.finalBody) article.readTime = Number(time[1]);
  return schema;
}

// Compare complete editions after rendering. Keep approved photography and
// inline recommendations if a signed image expires or related links move.
// Any new edition, prose, ordinary link or metadata change still renders.
function preserveReviewedLayout(previous, review, generated) {
  if (!previous) return generated;
  const { parse } = require('node-html-parser');
  const current = parse(generated).querySelectorAll('script[type="application/ld+json"]')
    .map(tag => JSON.parse(tag.rawText)).find(entry => entry['@type'] === 'Article');
  // Keyword casing varies between the public summary and the detail
  // endpoint. A different keyword or any other metadata change must render.
  const comparable = ({ articleBody, keywords, ...data }) => ({
    ...data, keywords: typeof keywords === 'string' ? keywords.toLowerCase() : keywords,
  });
  if (!current || !require('node:util').isDeepStrictEqual(comparable(previous), comparable(current))) {
    return generated;
  }
  // Existing store badge artwork must use the raster assets required by
  // post-build validation. Never rewrite a photograph or any other SVG.
  const { APP_STORE_BADGE_SRC, PLAY_BADGE_SRC } = require('./lib/blogStoreCta');
  const approved = review.html
    .replaceAll('src="/assets/img/badges/app-store.svg"', 'src="' + APP_STORE_BADGE_SRC + '"')
    .replaceAll('src="/assets/img/badges/google-play.svg"', 'src="' + PLAY_BADGE_SRC + '"');
  const copy = html => {
    // The global postprocessor also removes this legacy duplicate head
    // snippet. Normalize for comparison only, never write it to the body.
    const { stripAnalyticsFromHtml } = require('./lib/analyticsSnippet');
    const body = parse(stripAnalyticsFromHtml(extractArticleBodyFromPage(html).body));
    for (const item of body.querySelectorAll('figure,.related-inline,.seadays-ad-slot,.get-seadays-cta')) item.remove();
    for (const link of body.querySelectorAll('a.port-guide-link,a.ship-guide-link,a.contextual-link[href="/ports/"],a.contextual-link[href="/ships/"]')) {
      link.replaceWith(link.innerHTML);
    }
    return body.toString().replace(/>\s+</g, '><').trim();
  };
  if (copy(approved) !== copy(generated)) return generated;

  // Keep the reviewed edition and ensure its structured text reflects
  // the visible body, including previously materialized image captions.
  const text = reviewedArticleBodyText(extractArticleBodyFromPage(approved).body);
  if (previous.articleBody === text) return approved;
  return approved.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (tag, raw) => {
    const record = JSON.parse(raw);
    if (record['@type'] !== 'Article') return tag;
    record.articleBody = text;
    return '<script type="application/ld+json">' + JSON.stringify(record).replace(/</g, '\\u003c') + '</script>';
  });
}

/**
 * Unified card image picker with tiered priority.
 *
 * Candidates are collected first, then sorted by quality tier so a Supabase
 * storage URL is always preferred over an external URL at the same source level.
 *
 * Priority order:
 *   1. thumbnailUrl  (supabase tier)
 *   2. heroImageUrl  (supabase tier)
 *   3. thumbnailUrl  (external tier) — HEAD-checked; downgraded to fallback if non-200
 *   4. heroImageUrl  (external tier) — same check
 *   5. First raster from processed body HTML (either tier, same check for external)
 *   6. getFallbackImage(index) — varies by article position, never null
 *
 * Returns { url: string, source: string, type: 'supabase'|'external'|'fallback' }
 */
async function pickCardImage(article, index, opts = {}) {
  const reviewed = reviewedCovers.get(article);
  if (reviewed && (!opts.stablePublicOnly || reviewed.type === 'supabase')) return reviewed;
  const id = article.id || 'unknown';
  const resolveOpts = opts && opts.stablePublicOnly ? { stablePublicOnly: true } : {};

  // Collect all resolved candidates tagged with their source and quality tier
  const pool = [];
  for (const { raw, source } of [
    { raw: (article.thumbnailUrl || '').trim(), source: 'thumbnail' },
    { raw: (article.heroImageUrl  || '').trim(), source: 'hero'      },
  ]) {
    if (!raw) continue;
    // Gradient SVG placeholders from the edge function are not real cover images — skip immediately
    // rather than uploading them to storage only to have classifyImageUrl reject the .svg URL.
    if (isGradientSvgDataUrl(raw)) {
      console.log(`  [img-skip] gradient SVG placeholder ignored for "${(article.title || article.id || '').slice(0,40)}" source=${source}`);
      continue;
    }
    const resolved = await resolveImageUrl(raw, id, `${index}-${source}`, resolveOpts);
    const type = classifyImageUrl(resolved);
    if (!type) continue;
    if (isSignedStorageUrl(resolved)) continue;
    if (type === 'external') {
      // Validate external images at build time (first MAX_EXTERNAL_CHECKS only)
      const ok = await checkExternalUrl(resolved.trim());
      if (!ok) continue; // skip broken external, try next candidate
    }
    pool.push({ url: resolved.trim(), source, type });
  }

  // Body extraction as lower-priority fallback
  const bodyRaw = extractFirstRasterImageFromContent(article);
  if (bodyRaw) {
    const resolved = await resolveImageUrl(bodyRaw, id, `${index}-body`, resolveOpts);
    const type = classifyImageUrl(resolved);
    if (type && !isSignedStorageUrl(resolved)) {
      const ok = type === 'external' ? await checkExternalUrl(resolved.trim()) : true;
      if (ok) pool.push({ url: resolved.trim(), source: 'body', type });
    }
  }

  if (pool.length > 0) {
    // Prefer supabase over external; within each tier preserve insertion order
    const best = pool.find(p => p.type === 'supabase') || pool[0];
    return best;
  }

  // Nothing valid — use index-varied fallback to avoid visual repetition
  return { url: getFallbackImage(index), source: 'fallback', type: 'fallback' };
}

/**
 * Log per-article image resolution with quality tier, and accumulate
 * counts in imageQualityStats for the end-of-run summary.
 */
function logImageResolution(article, source, type, finalUrl) {
  const title  = (article.title || article.id || '?').slice(0, 50);
  const result = finalUrl ? finalUrl.split('/').pop().slice(0, 50) : 'NONE';
  console.log(`  [img] "${title}" → source=${source} type=${type} file=${result}`);
  if (source === 'fallback') {
    const thumb = (article.thumbnailUrl || '—').slice(0, 80);
    const hero  = (article.heroImageUrl  || '—').slice(0, 80);
    console.warn(`  [img-warn] No real image found for "${title}". thumb=${thumb} hero=${hero}`);
  }
  // Accumulate quality stats (only count once per article, not per more-card repeat)
  if (type === 'supabase')  imageQualityStats.supabase++;
  else if (type === 'external') imageQualityStats.external++;
  else                          imageQualityStats.fallback++;
}

function escapeHtml(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Same inline rules as paragraph bodies: escape first, then ** __ * */
function inlineMarkdownToHtml(s) {
  if (s == null || s === '') return '';
  let t = String(s);
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    return `<a href="${escapeHtml(String(url).trim())}">${escapeHtml(label)}</a>`;
  });
  const chunks = t.split(/(<a href="[^"]*">[^<]*<\/a>)/g);
  t = chunks
    .map((chunk) => (chunk.startsWith('<a href="') ? chunk : escapeHtml(chunk)))
    .join('');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/__([^_]+)__/g, '<u>$1</u>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/\*\*/g, '');
  return t;
}

/**
 * Final pass: rewrite cdn.seadays.app in <img src> to direct Supabase storage URLs.
 * Catches tags missed by replaceBase64ImagesInHtml (odd attribute spacing, protocol-relative src, etc.).
 */
function rewriteCdnImgSrcAttributes(html) {
  if (!html || typeof html !== 'string' || !html.includes('cdn.seadays.app')) return html;
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    if (!tag.includes('cdn.seadays.app')) return tag;
    return tag.replace(
      /\bsrc\s*=\s*(["'])((?:https?:)?\/\/cdn\.seadays\.app\/[^"']+)\1/gi,
      (_m, q, rawUrl) => {
        const direct = normalizeAuthStoragePublicUrl(cdnToDirectStorageUrl(normalizeUrlForCdnRewrite(rawUrl)));
        return `src=${q}${escapeHtml(direct)}${q}`;
      }
    );
  });
}

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sitemapUrlLine(loc, changefreq, priority, lastmod) {
  let line = '  <url><loc>' + escapeXml(loc) + '</loc>';
  if (lastmod) line += '<lastmod>' + escapeXml(lastmod) + '</lastmod>';
  line += '<changefreq>' + changefreq + '</changefreq><priority>' + priority + '</priority></url>\n';
  return line;
}

/**
 * Slugs under repoRoot/{segment}/ that have index.html (directory guides only).
 * When skipNoindex is true, omits pages with robots noindex (e.g. alias redirects).
 */
function listDirectoryIndexSlugs(repoRoot, segment, { skipNoindex = false } = {}) {
  const base = path.join(repoRoot, segment);
  if (!fs.existsSync(base)) return [];
  const slugs = [];
  for (const name of fs.readdirSync(base)) {
    const full = path.join(base, name);
    let isDir = false;
    try {
      isDir = fs.statSync(full).isDirectory();
    } catch (e) {
      continue;
    }
    if (!isDir) continue;
    const indexPath = path.join(full, 'index.html');
    if (!fs.existsSync(indexPath)) continue;
    if (skipNoindex) {
      try {
        const html = fs.readFileSync(indexPath, 'utf8');
        if (/name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)) continue;
        if (/content=["'][^"']*noindex[^"']*["'][^>]*name=["']robots["']/i.test(html)) continue;
      } catch (e) {
        continue;
      }
    }
    slugs.push(name);
  }
  return slugs.sort();
}

function resolveBlogPublishSlug(sourceSlug, corrections) {
  const s = String(sourceSlug || '').trim();
  return corrections.slugRenames[s] || s;
}

function isBlogCanonicalRedirectSlug(slug, repoRoot) {
  const s = String(slug || '');
  if (!s) return false;
  if (/-1$/.test(s)) {
    const primary = s.replace(/-1$/, '');
    if (primary && fs.existsSync(path.join(repoRoot, 'blog', primary, 'index.html'))) return true;
  }
  const map = loadBlogCanonicalMap(repoRoot);
  return Boolean(map[s]);
}

function listPublishedBlogSlugsForSitemap(repoRoot) {
  return listDirectoryIndexSlugs(repoRoot, 'blog', { skipNoindex: true }).filter(
    (slug) => !isBlogCanonicalRedirectSlug(slug, repoRoot)
  );
}

function buildBlogDuplicateRedirectHtml(primarySlug, label) {
  const target = `/blog/${encodeURI(primarySlug)}/`;
  const canonical = `${BASE_URL}/blog/${encodeURI(primarySlug)}/`;
  const linkLabel = label || primarySlug;
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<meta name="robots" content="noindex, follow">' +
    '<link rel="canonical" href="' +
    escapeHtml(canonical) +
    '">' +
    '<meta http-equiv="refresh" content="0;url=' +
    escapeHtml(target) +
    '">' +
    '<title>Redirecting…</title></head><body>' +
    '<script>window.location.replace("' +
    target.replace(/"/g, '\\"') +
    '");</script>' +
    '<p>This duplicate URL now points to <a href="' +
    escapeHtml(target) +
    '">' +
    escapeHtml(linkLabel) +
    '</a>.</p></body></html>\n'
  );
}

// Compare the finished redirect, including the shared head, before replacing
// an existing stub. Ignore only empty lines between tags, never the directive,
// destination, script contents or canonical URL.
function writeBlogRedirect(file, stub) {
  if (fs.existsSync(file)) {
    const normalize = value => value.replace(/>\n+(?=<meta )/g, '>\n');
    const finished = injectAnalyticsHead(stub, path.relative(path.join(__dirname, '..'), file));
    if (normalize(fs.readFileSync(file, 'utf8')) === normalize(finished)) return;
  }
  fs.writeFileSync(file, stub, 'utf8');
}

/**
 * Duplicate `*-1` blog folders are crawlable leftovers from slug collisions.
 * Replace with a noindex redirect to the primary slug (do not delete).
 */
function noindexDuplicateBlogFolders(repoRoot) {
  const blogBase = path.join(repoRoot, 'blog');
  if (!fs.existsSync(blogBase)) return 0;
  let changed = 0;
  const writeStub = (name, primary) => {
    const dupIndex = path.join(blogBase, name, 'index.html');
    const primaryIndex = path.join(blogBase, primary, 'index.html');
    if (!fs.existsSync(primaryIndex)) return false;
    const stub = buildBlogDuplicateRedirectHtml(primary, primary.replace(/-/g, ' '));
    fs.mkdirSync(path.join(blogBase, name), { recursive: true });
    writeBlogRedirect(dupIndex, stub);
    writeBlogRedirect(path.join(blogBase, name + '.html'), stub);
    return true;
  };
  for (const name of fs.readdirSync(blogBase)) {
    if (!/-1$/.test(name)) continue;
    const primary = name.replace(/-1$/, '');
    if (writeStub(name, primary)) changed += 1;
  }
  for (const [name, primary] of Object.entries(loadBlogCanonicalMap(repoRoot))) {
    if (writeStub(name, primary)) changed += 1;
  }
  return changed;
}

function sitemapEntries(xml) {
  return [...xml.matchAll(/^[ \t]*<url><loc>([^<]+)<\/loc>([\s\S]*?)<\/url>\r?\n?/gm)].map(
    ([block, loc, fields]) => ({ loc, block, lastmod: fields.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] })
  );
}

function buildSitemapXml(repoRoot, { articles = [], seoShips = [], seoPorts = [] } = {}) {
  const sitemapPath = path.join(repoRoot, 'sitemap.xml');
  const previous = fs.existsSync(sitemapPath) ? sitemapEntries(fs.readFileSync(sitemapPath, 'utf8')) : [];
  const previousOrder = new Map(previous.map(({ loc }, index) => [loc, index]));
  // Checkout and regeneration mtimes are build times. Keep published dates for
  // routes without an explicit editorial, CMS or catalogue date.
  const existingDate = new Map(previous.map(({ loc, lastmod }) => [loc, lastmod]));
  const previousLastmod = loc => existingDate.get(escapeXml(loc));
  const staticUrls = [
    { loc: BASE_URL + '/', changefreq: 'weekly', priority: '1.0' },
    ...featureLandingUrls(),
    {
      loc: BASE_URL + '/blog/',
      changefreq: 'daily',
      priority: '0.9',
    },
    {
      loc: BASE_URL + '/ships/',
      changefreq: 'weekly',
      priority: '0.85',
    },
    {
      loc: BASE_URL + '/ports/',
      changefreq: 'weekly',
      priority: '0.85',
    },
    {
      loc: BASE_URL + '/co2/',
      changefreq: 'weekly',
      priority: '0.8',
    },
    ...publicStaticSitemapUrls(repoRoot),
  ];
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  let sitemap = header;
  const seenUrls = new Set();
  for (const u of staticUrls) {
    if (!u.loc || seenUrls.has(u.loc)) continue;
    seenUrls.add(u.loc);
    sitemap += sitemapUrlLine(u.loc, u.changefreq, u.priority, previousLastmod(u.loc));
  }
  for (const a of articles) {
    if (!a || !a.slug) continue;
    if (isBlogCanonicalRedirectSlug(a.slug, repoRoot)) continue;
    const url = blogCanonicalUrl(a.slug);
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    sitemap += sitemapUrlLine(url, 'monthly', '0.7', articleSitemapLastmod(a, repoRoot));
  }
  for (const slug of listPublishedBlogSlugsForSitemap(repoRoot)) {
    const url = blogCanonicalUrl(slug);
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    sitemap += sitemapUrlLine(url, 'monthly', '0.7', diskArticleSitemapLastmod(repoRoot, slug));
  }
  const restoreManifest = loadApprovedRestoreManifest(repoRoot);
  const shipList = Array.isArray(seoShips) && seoShips.length
    ? directoryShips(seoShips, repoRoot).map((s) => s.slug).filter(Boolean)
    : listDirectoryIndexSlugs(repoRoot, 'ships', { skipNoindex: true });
  for (const slug of shipList) {
    const url = `${BASE_URL}/ships/${slug}/`;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    const lastmod = restoreEntryLastmod(findManifestEntry(restoreManifest, 'ship', slug));
    sitemap += sitemapUrlLine(url, 'monthly', '0.65', lastmod || previousLastmod(url));
  }
  const portList = Array.isArray(seoPorts) && seoPorts.length
    ? seoPorts.map((p) => p.slug).filter((slug) => slug && !isPortSeoRedirectSlug(slug))
    : listDirectoryIndexSlugs(repoRoot, 'ports', { skipNoindex: true });
  for (const slug of portList) {
    const url = `${BASE_URL}/ports/${slug}/`;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    const lastmod = restoreEntryLastmod(findManifestEntry(restoreManifest, 'port', slug));
    sitemap += sitemapUrlLine(url, 'monthly', '0.65', lastmod || previousLastmod(url));
  }
  sitemap += '</urlset>';
  // Follow each page's own robots meta: noindex pages, redirect stubs and missing
  // Follow each page's own robots meta: noindex pages, redirect stubs and missing
  // files never go into the sitemap, whatever list the URLs came from.
  const { xml: filtered, dropped } = filterSitemapXml(repoRoot, sitemap);
  if (dropped.length) {
    const byReason = {};
    for (const d of dropped) byReason[d.reason] = (byReason[d.reason] || 0) + 1;
    console.log(
      `[sitemap] left out ${dropped.length} non-indexable URL(s): ` +
        Object.entries(byReason).map(([k, v]) => `${k}=${v}`).join(', ')
    );
  }
  // Keep the relative order of published URLs and append newly eligible URLs.
  const order = ({ loc }) => previousOrder.get(loc) ?? previous.length;
  const entries = sitemapEntries(filtered).sort((a, b) => order(a) - order(b));
  return { xml: header + entries.map(({ block }) => block).join('') + '</urlset>', count: entries.length, dropped };
}

function writeSitemapSnapshotFromDisk(repoRoot) {
  const { xml, count } = buildSitemapXml(repoRoot);
  fs.writeFileSync(path.join(repoRoot, 'sitemap.xml'), xml, 'utf8');
  console.log('[sitemap-only] Wrote sitemap.xml with', count, 'URLs');
}

function buildRedirectPage(slug) {
  const target = '/blog/' + encodeURI(slug) + '/';
  const canonical = blogCanonicalUrl(slug);
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="robots" content="noindex,follow">' +
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">' +
    '<meta http-equiv="refresh" content="0;url=' + escapeHtml(target) + '">' +
    '<title>Redirect</title></head><body>' +
    '<script>window.location.replace("' + target.replace(/"/g, '\\"') + '");</script>' +
    '<p>Redirecting to <a href="' + escapeHtml(target) + '">article</a>...</p></body></html>'
  );
}

/**
 * Generate URL-safe slug from title.
 * "10 Cruise Packing Mistakes" -> "10-cruise-packing-mistakes"
 */
function slugify(title) {
  if (!title || typeof title !== 'string') return 'article';
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'article';
}

/**
 * Format paragraph content (markdown-style) to HTML. Node-compatible.
 */
function formatContentToHtml(content) {
  if (!content || !content.trim()) return '';
  const lines = content.split('\n');
  const processed = [];
  let inList = false;
  let textBlock = [];

  const flushText = () => {
    if (textBlock.length === 0) return;
    const text = textBlock.join(' ').trim();
    if (text) {
      let formatted = text
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_]+)__/g, '<u>$1</u>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
      processed.push('<p>' + formatted + '</p>');
    }
    textBlock = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const isListItem = trimmed.startsWith('- ');

    if (isListItem) {
      flushText();
      if (!inList) processed.push('<ul>');
      inList = true;
      const itemContent = trimmed.slice(2)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_]+)__/g, '<u>$1</u>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
      processed.push('<li>' + itemContent + '</li>');
    } else {
      if (inList) {
        processed.push('</ul>');
        inList = false;
      }
      if (trimmed) textBlock.push(trimmed);
      else flushText();
    }
  }
  flushText();
  if (inList) processed.push('</ul>');
  return processed.join('');
}

/**
 * Convert structuredContent (contentVersion 2) to HTML.
 * Replaces base64 image URLs with Supabase Storage URLs when possible.
 */
async function structuredContentToHtml(article) {
  const raw = article.structuredContent;
  if (!raw) return null;

  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (parsed?.version !== 2 || !Array.isArray(parsed.sections)) return null;

  const articleId = article.id || 'unknown';
  const parts = [];
  let imgIndex = 0;
  for (const section of parsed.sections) {
    const heading = (section.heading || '').trim();
    const level = section.headingLevel === 'h3' ? 'h3' : 'h2';
    if (heading) parts.push(`<${level}>${inlineMarkdownToHtml(heading)}</${level}>`);

    const blocks = section.blocks || [];
    for (const block of blocks) {
      if (block.type === 'paragraph' && block.content) {
        parts.push(formatContentToHtml(block.content));
      } else if (block.type === 'heading' && block.content) {
        parts.push('<h2>' + inlineMarkdownToHtml(block.content) + '</h2>');
      } else if (block.type === 'image' && block.images?.length) {
        for (const img of block.images) {
          if (img?.url) {
            const src = await resolveImageUrl(img.url, articleId, imgIndex++);
            if (!src || isSvgUrl(src)) continue;
            const alt = escapeHtml(img.alt || img.caption || section.heading || 'Article image');
            const cap = img.caption ? `<figcaption>${escapeHtml(img.caption)}</figcaption>` : '';
            parts.push(`<figure><img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" decoding="async" style="max-width:100%;height:auto;border-radius:12px;">${cap}</figure>`);
          }
        }
      } else if (block.type === 'table' && block.headers?.length) {
        const headers = block.headers.map(h => '<th>' + escapeHtml(h) + '</th>').join('');
        const rows = (block.rows || []).map(row =>
          '<tr>' + row.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>'
        ).join('');
        parts.push('<table><thead><tr>' + headers + '</tr></thead><tbody>' + rows + '</tbody></table>');
      } else if (block.type === 'checklist' && block.items?.length) {
        const items = block.items.filter(Boolean).map(i => '<li>' + escapeHtml(i) + '</li>').join('');
        parts.push('<ul class="checklist">' + items + '</ul>');
      } else if (block.type === 'tip' && block.text) {
        parts.push('<aside class="tip"><p>' + escapeHtml(block.text) + '</p></aside>');
      } else if ((block.type === 'callout' || block.type === 'info') && block.text) {
        parts.push('<aside class="callout"><p>' + escapeHtml(block.text) + '</p></aside>');
      }
    }
  }
  return parts.length ? parts.join('') : null;
}

/**
 * Replace base64 img src in HTML with uploaded URLs. Removes images that fail to upload.
 * Ensures loading="lazy" on all img tags.
 */
async function replaceBase64ImagesInHtml(html, articleId) {
  const regex = /<img([^>]*)\ssrc\s*=\s*["']([^"']+)["']([^>]*)>/gi;
  let match;
  const replacements = [];
  while ((match = regex.exec(html)) !== null) {
    const [full, before, rawSrc, after] = match;
    const resolved = await resolveImageUrl(rawSrc, articleId, replacements.length);
    const hasLazy = /loading\s*=\s*["']lazy["']/i.test(before + after);
    const hasDecoding = /decoding\s*=\s*["']async["']/i.test(before + after);
    const lazyAttr = hasLazy ? '' : ' loading="lazy"';
    const decodingAttr = hasDecoding ? '' : ' decoding="async"';
    if (resolved && !isSvgUrl(resolved)) {
      replacements.push({ full, replacement: `<img${before} src="${escapeHtml(resolved)}"${lazyAttr}${decodingAttr}${after}>` });
    } else {
      replacements.push({ full, replacement: '' });
    }
  }
  let result = html;
  for (const { full, replacement } of replacements) {
    result = result.replace(full, replacement);
  }
  result = result.replace(/<img(?![^>]*\bloading\s*=)([^>]*)>/gi, '<img$1 loading="lazy">');
  result = result.replace(/<img(?![^>]*\bdecoding\s*=)([^>]*)>/gi, '<img$1 decoding="async">');
  result = stripBase64FromHtml(result);
  return rewriteCdnImgSrcAttributes(result);
}

function stripBase64FromHtml(html) {
  return html.replace(/<img([^>]*)\ssrc=["']data:image\/[^"']+["']([^>]*)>/gi, '');
}

/**
 * Get article body HTML from content or structuredContent.
 * Replaces base64 images with storage URLs.
 * Local editorial overrides in data/blog-body-overrides/<slug>.html win.
 */
async function getArticleBodyHtml(article) {
  const overrideSlug = String(article && article.slug ? article.slug : '').replace(/[^a-z0-9-]/gi, '');
  if (overrideSlug) {
    const overridePath = path.join(__dirname, '..', 'data', 'blog-body-overrides', `${overrideSlug}.html`);
    if (loadBlogOverrideMeta(path.join(__dirname, '..'))[overrideSlug]?.finalBody) {
      return fs.readFileSync(overridePath, 'utf8').trim();
    }
    if (fs.existsSync(overridePath)) {
      return applyBlogProductionHygieneToHtml(
        applyEditorialCopyToHtml(fs.readFileSync(overridePath, 'utf8').trim())
      );
    }
  }
  let html = await structuredContentToHtml(article);
  if (html) {
    html = await replaceBase64ImagesInHtml(html, article.id || 'unknown');
    return applyBlogProductionHygieneToHtml(applyEditorialCopyToHtml(html));
  }

  const content = article.content;
  if (content && typeof content === 'string' && content.trim()) {
    if (content.trim().startsWith('<')) {
      return applyBlogProductionHygieneToHtml(
        applyEditorialCopyToHtml(await replaceBase64ImagesInHtml(content, article.id || 'unknown'))
      );
    }
    return applyBlogProductionHygieneToHtml(
      applyEditorialCopyToHtml(rewriteCdnImgSrcAttributes(formatContentToHtml(content)))
    );
  }
  return '<p>No content available.</p>';
}

function formatDate(ts) {
  if (ts == null) return '';
  if (typeof ts === 'string') {
    const s = ts.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const iso = s.length === 10 ? `${s}T00:00:00.000Z` : s;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
      }
    }
  }
  let ms = typeof ts === 'number' ? ts : (typeof ts === 'string' ? parseInt(ts, 10) : Date.parse(ts));
  if (isNaN(ms) || !Number.isFinite(ms)) return '';
  if (ms < 10000000000) ms *= 1000;
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatIsoDate(ts) {
  if (ts == null || ts === '') return '';
  if (ts instanceof Date) {
    if (isNaN(ts.getTime())) return '';
    return ts.toISOString().split('T')[0];
  }
  if (typeof ts === 'string') {
    const s = ts.trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const iso = s.length === 10 ? `${s}T00:00:00.000Z` : s;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    }
    if (/^\d+(\.\d+)?$/.test(s)) {
      ts = Number(s);
    } else {
      const parsed = Date.parse(s);
      if (isNaN(parsed)) return '';
      return new Date(parsed).toISOString().split('T')[0];
    }
  }
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '';
  let ms = ts;
  if (ms < 10000000000) ms *= 1000;
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

/** Editorial meta.json dateModified wins when valid; otherwise CMS/article timestamps. */
function resolveArticleModifiedIso(article, overrideMeta) {
  const editorialRaw = overrideMeta && overrideMeta.dateModified;
  if (editorialRaw != null && editorialRaw !== '') {
    const editorial = formatIsoDate(editorialRaw);
    if (editorial) return editorial;
  }
  return formatIsoDate(article && (article.updatedAt || article.publishedAt || article.timestamp));
}

function resolveArticlePublicationDates(article, overrideMeta) {
  const publishedIso = formatIsoDate(article.publishedAt || article.timestamp || article.createdAt);
  const modifiedIso = resolveArticleModifiedIso(article, overrideMeta);
  return { publishedIso, modifiedIso };
}

function extractArticleLastmodFromHtml(html) {
  if (!html) return '';
  const blocks = String(html).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi) || [];
  for (const block of blocks) {
    const raw = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    try {
      const data = JSON.parse(raw);
      if (!data || Array.isArray(data)) continue;
      const lastmod = formatIsoDate(data.dateModified || data.datePublished || '');
      if (lastmod) return lastmod;
    } catch {
      // ignore invalid JSON-LD blocks
    }
  }
  return '';
}

function diskArticleSitemapLastmod(repoRoot, slug) {
  const p = path.join(repoRoot, 'blog', slug, 'index.html');
  if (!fs.existsSync(p)) return '';
  try {
    return extractArticleLastmodFromHtml(fs.readFileSync(p, 'utf8'));
  } catch {
    return '';
  }
}

function patchArticleHtmlPublicationMetadata(html) {
  if (!html || typeof html !== 'string') return html;
  const canonicalMatch = html.match(/<link rel="canonical" href="([^"]+)"/i);
  const canonicalUrl = canonicalMatch ? canonicalMatch[1] : '';

  let next = patchContaminatedArticleBody(html).replace(
    /<span class="author">(?:By |Published by )?(?:Seadays|SeaDays|Anonymous|SeaStories|Portside|Admin|Editor|Staff)<\/span>/gi,
    `<span class="author">Published by ${PUBLISHER_NAME}</span>`
  );
  next = next.replace(
    /<span class="author">(?!By |Published by )([a-z][a-z0-9._-]*)<\/span>/gi,
    '<span class="author">By $1</span>'
  );

  const blockRe = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi;
  const replacements = [];
  let articleJson = null;
  let match;
  while ((match = blockRe.exec(next)) !== null) {
    const raw = match[1];
    let replacement = match[0];
    try {
      const data = JSON.parse(raw);
      if (data['@type'] === 'Article') {
        if (!articleJson) {
          articleJson = fixArticleJsonLdObject(data, canonicalUrl || data.mainEntityOfPage || '');
          replacement = `<script type="application/ld+json">${JSON.stringify(articleJson).replace(/</g, '\\u003c')}</script>`;
        } else {
          replacement = '';
        }
      }
    } catch {
      // keep invalid blocks unchanged
    }
    replacements.push({ start: match.index, end: match.index + match[0].length, replacement });
  }

  if (replacements.length) {
    let patched = '';
    let cursor = 0;
    for (const part of replacements) {
      patched += next.slice(cursor, part.start) + part.replacement;
      cursor = part.end;
    }
    patched += next.slice(cursor);
    next = patched;
  }

  return next;
}

function rewritePublicationMetadataOnDisk(repoRoot) {
  let changed = 0;
  for (const slug of listPublishedBlogSlugsForSitemap(repoRoot)) {
    const p = path.join(repoRoot, 'blog', slug, 'index.html');
    if (!fs.existsSync(p)) continue;
    let html;
    try {
      html = fs.readFileSync(p, 'utf8');
    } catch {
      continue;
    }
    const next = patchArticleHtmlPublicationMetadata(html);
    if (next !== html) {
      fs.writeFileSync(p, next, 'utf8');
      changed += 1;
    }
  }

  const blogIndexPath = path.join(repoRoot, 'blog', 'index.html');
  if (fs.existsSync(blogIndexPath)) {
    let indexHtml = fs.readFileSync(blogIndexPath, 'utf8');
    const indexNext = indexHtml
      .replace(
        /<span class="author">(?:By |Published by )?(?:Seadays|SeaDays|Anonymous|SeaStories|Portside)<\/span>/gi,
        `<span class="author">Published by ${PUBLISHER_NAME}</span>`
      )
      .replace(
        /"name":"SeaDays Blog","description":"([^"]+)","url":"https:\/\/seadays\.app\/blog\/","isPartOf":\{"@id":"https:\/\/seadays\.app\/#website"\}/,
        '"name":"SeaDays Blog","description":"$1","url":"https://seadays.app/blog/","publisher":{"@id":"https://seadays.app/#organization"},"isPartOf":{"@id":"https://seadays.app/#website"}'
      );
    if (indexNext !== indexHtml) {
      fs.writeFileSync(blogIndexPath, indexNext, 'utf8');
      changed += 1;
    }
  }

  console.log(`[generateBlogs] patched publication metadata on ${changed} on-disk blog files`);
}

function loadArticleStubsFromDisk(repoRoot) {
  const out = [];
  for (const slug of listPublishedBlogSlugsForSitemap(repoRoot)) {
    const p = path.join(repoRoot, 'blog', slug, 'index.html');
    if (!fs.existsSync(p)) continue;
    let html;
    try {
      html = fs.readFileSync(p, 'utf8');
    } catch {
      continue;
    }
    const titleRaw = (html.match(/<h1>([^<]+)<\/h1>/i) || [])[1] || slug;
    const desc = (html.match(/<meta name="description" content="([^"]*)"/i) || [])[1] || '';
    const img = extractArticleCardImageFromHtml(html);
    const lastmod = extractArticleLastmodFromHtml(html);
    out.push({
      slug,
      title: titleRaw.replace(/&amp;/g, '&').replace(/&quot;/g, '"'),
      excerpt: desc,
      seoDescription: desc,
      updatedAt: lastmod,
      publishedAt: lastmod,
      thumbnailUrl: img || '',
      heroImageUrl: img || '',
      author: 'SeaDays',
    });
  }
  return out;
}

function articleSitemapLastmod(article, repoRoot) {
  const slug = article && article.slug ? String(article.slug) : '';
  const overrideMeta = slug ? loadBlogOverrideMeta(repoRoot)[slug] || {} : {};
  const fromSource = resolveArticleModifiedIso(article, overrideMeta);
  if (fromSource) return fromSource;
  if (!article || !article.slug) return '';
  return diskArticleSitemapLastmod(repoRoot, article.slug);
}

const PUBLIC_STATIC_SITEMAP_PAGES = [
  { loc: '/about.html', file: 'about.html' },
  { loc: '/faq.html', file: 'faq.html' },
  { loc: '/help.html', file: 'help.html' },
  { loc: '/contact.html', file: 'contact.html' },
  { loc: '/privacy.html', file: 'privacy.html' },
  { loc: '/terms.html', file: 'terms.html' },
  { loc: '/cookies.html', file: 'cookies.html' },
  { loc: '/gdpr.html', file: 'gdpr.html' },
  { loc: '/impressum.html', file: 'impressum.html' },
  { loc: '/security.html', file: 'security.html' },
  { loc: '/delete-account.html', file: 'delete-account.html' },
  { loc: '/manage-app-data.html', file: 'manage-app-data.html' },
  { loc: '/meet-saili/', file: 'meet-saili/index.html' },
  { loc: '/download/', file: 'download/index.html' },
  { loc: '/checklist/', file: 'checklist/index.html' },
  { loc: '/checklist/port/', file: 'checklist/port/index.html' },
];

function publicStaticSitemapUrls(repoRoot) {
  const out = [];
  for (const page of PUBLIC_STATIC_SITEMAP_PAGES) {
    const filePath = path.join(repoRoot, page.file);
    if (!fs.existsSync(filePath)) continue;
    const html = fs.readFileSync(filePath, 'utf8');
    if (/name=["']robots["'][^>]*noindex|content=["'][^"']*noindex[^"']*["'][^>]*name=["']robots["']/i.test(html)) {
      continue;
    }
    out.push({
      loc: BASE_URL + page.loc,
      changefreq: 'monthly',
      priority: '0.55',
    });
  }
  return out;
}

function stripHtmlToPlainText(html, maxLen = 5000) {
  if (!html || typeof html !== 'string') return '';
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > maxLen ? text.slice(0, maxLen) + '...' : text;
}

function extractKeywords(article) {
  const words = new Set();
  const add = (s) => (String(s || '').toLowerCase().match(/\b[a-z0-9]{2,}\b/g) || []).forEach((w) => words.add(w));
  add(article.title);
  add(article.excerpt);
  (article.tags || []).forEach((t) => add(typeof t === 'string' ? t : t?.name));
  (article.keywords || []).forEach(add);
  return words;
}

function compareBlogRecency(a, b) {
  const ta = a.publishedAt || a.timestamp || a.updatedAt || 0;
  const tb = b.publishedAt || b.timestamp || b.updatedAt || 0;
  const ma = typeof ta === 'number' ? ta : (ta < 10000000000 ? ta * 1000 : Date.parse(ta) || 0);
  const mb = typeof tb === 'number' ? tb : (tb < 10000000000 ? tb * 1000 : Date.parse(tb) || 0);
  return mb - ma;
}

function findRelatedArticles(article, allArticles, excludeIds, maxCount = 4) {
  const aWords = extractKeywords(article);
  const scored = allArticles
    .filter((a) => a.id !== article.id && !excludeIds.has(a.id))
    .map((a) => {
      const bWords = extractKeywords(a);
      let score = 0;
      aWords.forEach((w) => { if (bWords.has(w)) score++; });
      return { article: a, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCount)
    .map((x) => x.article);
  return scored;
}

function findSameTagArticles(article, allArticles, maxCount = 5) {
  const tags = (article.tags || [])
    .map((t) => (typeof t === 'string' ? t.toLowerCase() : String(t?.name || '').toLowerCase()))
    .filter(Boolean);
  if (!tags.length) return [];
  return allArticles
    .filter((a) => {
      if (a.id === article.id) return false;
      const atags = (a.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : String(t?.name || '').toLowerCase()));
      return atags.some((t) => tags.includes(t));
    })
    .slice(0, maxCount);
}

function buildAppDownloadCtaSection() {
  return (
    '<section class="app-download-cta" aria-label="SeaDays">' +
    '<p class="app-download-cta-note">Finished the guide? SeaDays can hold the itinerary, spending notes, and roll call for this sailing. ' +
    '<a href="/download/?utm_source=seadays_web&amp;utm_medium=blog&amp;utm_campaign=blog">Open the app</a> when you are ready — the article stands on its own.</p>' +
    '</section>'
  );
}

function buildExploreSeaDaysSection() {
  return (
    buildAppDownloadCtaSection() +
    '<section class="explore-seadays" aria-labelledby="explore-seadays-h">' +
    '<h2 id="explore-seadays-h">Explore more on SeaDays</h2>' +
    '<ul class="explore-seadays-list">' +
    '<li><a href="/cruise-roll-calls/" class="explore-seadays-link">Cruise roll call app</a></li>' +
    '<li><a href="/cruise-planner/" class="explore-seadays-link">Cruise planner app</a></li>' +
    '<li><a href="/cruise-budget-planner/" class="explore-seadays-link">Cruise budget planner</a></li>' +
    '<li><a href="/cruise-drink-calculator/" class="explore-seadays-link">Drink package calculator</a></li>' +
    '<li><a href="/cruise-community/" class="explore-seadays-link">Cruise community</a></li>' +
    '<li><a href="/blog/" class="explore-seadays-link">SeaDays blog — cruise tips &amp; guides</a></li>' +
    '<li><a href="/ships/" class="explore-seadays-link">Cruise ships — browse lines &amp; classes</a></li>' +
    '<li><a href="/ports/" class="explore-seadays-link">Ports &amp; destinations — plan your itinerary</a></li>' +
    '</ul></section>'
  );
}

function buildSameTopicSection(article, sameTagArticles) {
  if (!sameTagArticles.length) return '';
  const items = sameTagArticles
    .map(
      (a) =>
        `<li><a href="${blogRelPath(a.slug)}" class="contextual-link">${escapeHtml(a.title || 'Article')}</a></li>`
    )
    .join('');
  return (
    '<section class="same-topic-section" aria-labelledby="same-topic-h">' +
    '<h2 id="same-topic-h">More on this topic</h2>' +
    '<ul class="same-topic-list">' +
    items +
    '</ul></section>'
  );
}

function selectMoreToReadArticles(article, articles, maxCount = 12) {
  const skip = loadBlogCanonicalMap(path.join(__dirname, '..'));
  const exclude = new Set([article.id]);
  const usable = (a) => a && a.slug && !/-1$/.test(a.slug) && !skip[a.slug];
  const scored = findRelatedArticles(article, articles.filter(usable), exclude, Math.max(8, maxCount));
  scored.forEach((a) => exclude.add(a.id));
  const merged = [...scored];
  for (const a of articles) {
    if (merged.length >= maxCount) break;
    if (exclude.has(a.id)) continue;
    if (!usable(a)) continue;
    merged.push(a);
    exclude.add(a.id);
  }
  return merged.slice(0, maxCount);
}

function injectContextualLinks(bodyHtml, relatedArticles, maxLinks = 4) {
  if (!relatedArticles.length || !bodyHtml) return bodyHtml;
  if (/class="related-inline"/.test(bodyHtml)) return bodyHtml;
  const links = relatedArticles.slice(0, maxLinks).map(
    (a) => `<a href="${blogRelPath(a.slug)}" class="contextual-link">${escapeHtml(a.title || 'Read more')}</a>`
  );
  const linkBlock = `<p class="related-inline">Related: ${links.join(' · ')}</p>`;
  const re = /(<\/p>\s*)/gi;
  let count = 0;
  const newBody = bodyHtml.replace(re, (match) => {
    count++;
    return count === 2 ? match + linkBlock : match;
  });
  return newBody !== bodyHtml ? newBody : bodyHtml + linkBlock;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

function httpsGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      res.setEncoding('utf8');
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error('Invalid JSON response'));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

function httpsPostJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...headers,
      },
    };
    const req = https.request(opts, (res) => {
      res.setEncoding('utf8');
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch {
          reject(new Error('Invalid JSON response'));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => { req.destroy(); reject(new Error('Timeout')); });
    req.write(payload);
    req.end();
  });
}

/** Edge function accepts up to 50 ids per POST (see make-server-51d3ca8d portside-articles/thumbnails). */
const PORTSIDE_THUMBNAIL_POST_BATCH = 50;

/**
 * After GET forWebsite summaries, fill missing thumbnail/hero from POST /portside-articles/thumbnails
 * (same resolution path as the app). Non-fatal on failure.
 */
async function mergePortsideThumbnailsIntoArticles(articles) {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key || !articles.length) return articles;
  const hasRealImage = (url) => {
    const s = String(url || '').trim();
    return s.length > 0 && !isGradientSvgDataUrl(s);
  };
  const idsNeeding = articles
    .filter((a) => a && a.id && !hasRealImage(a.thumbnailUrl) && !hasRealImage(a.heroImageUrl))
    .map((a) => a.id);
  if (idsNeeding.length === 0) return articles;

  const byId = new Map(articles.map((a) => [a.id, a]));
  const thumbUrl = EDGE_BASE + '/portside-articles/thumbnails';
  for (let i = 0; i < idsNeeding.length; i += PORTSIDE_THUMBNAIL_POST_BATCH) {
    const batch = idsNeeding.slice(i, i + PORTSIDE_THUMBNAIL_POST_BATCH);
    try {
      const data = await httpsPostJson(thumbUrl, { ids: batch }, {
        Authorization: 'Bearer ' + key,
        apikey: key,
      });
      const thumbs = Array.isArray(data?.thumbnails) ? data.thumbnails : [];
      for (const row of thumbs) {
        if (!row || !row.id) continue;
        const art = byId.get(row.id);
        if (!art) continue;
        const thumb = typeof row.thumbnailUrl === 'string' && row.thumbnailUrl.trim() ? row.thumbnailUrl.trim() : '';
        const hero = typeof row.heroImageUrl === 'string' && row.heroImageUrl.trim() ? row.heroImageUrl.trim() : '';
        if (thumb) art.thumbnailUrl = thumb;
        if (hero) art.heroImageUrl = hero;
      }
    } catch (err) {
      console.warn('[generateBlogs] thumbnails POST batch failed:', err?.message || err);
    }
  }
  return articles;
}

async function fetchArticles() {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) {
    console.warn('SUPABASE_ANON_KEY not set. Cannot fetch articles.');
    return { articles: [] };
  }
  const articles = await fetchWebsiteArticles(query => httpsGet(EDGE_BASE + '/portside-articles' + query, {
    Authorization: 'Bearer ' + key,
    apikey: key,
  }));
  return { articles };
}

/** Curated featured slugs from edge KV (public GET). Non-fatal on failure. */
async function fetchBlogFeaturedSlugs() {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) return [];
  const url = EDGE_BASE + '/landing-cms/blog-featured';
  try {
    const data = await httpsGet(url, {
      Authorization: 'Bearer ' + key,
      apikey: key,
    });
    const slugs = Array.isArray(data?.slugs) ? data.slugs : [];
    return slugs.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 3);
  } catch (e) {
    console.warn('[generateBlogs] fetchBlogFeaturedSlugs:', e?.message || e);
    return [];
  }
}

/**
 * Up to three articles for the Featured row: requested slugs in order, then
 * backfill from newest-first `articles` for missing or invalid slugs.
 */
function resolveFeaturedArticles(articles, requestedSlugs) {
  if (!articles.length) return [];
  const bySlug = new Map(articles.map((a) => [String(a.slug || '').trim(), a]));
  const used = new Set();
  const out = [];
  for (const raw of requestedSlugs) {
    const s = String(raw || '').trim();
    if (!s) continue;
    const a = bySlug.get(s);
    if (a && !used.has(a.id)) {
      out.push(a);
      used.add(a.id);
    }
    if (out.length >= 3) return out;
  }
  for (const a of articles) {
    if (used.has(a.id)) continue;
    out.push(a);
    used.add(a.id);
    if (out.length >= 3) break;
  }
  return out;
}

async function fetchFullArticle(summary) {
  const key = process.env.SUPABASE_ANON_KEY;
  const url = EDGE_BASE + '/portside-articles/' + encodeURIComponent(summary.id);
  const data = await httpsGet(url, { Authorization: 'Bearer ' + key, apikey: key });
  const full = data?.article;
  if (!data?.success || !isWebsiteArticle(full) || full.id !== summary.id || full.slug !== summary.slug) {
    throw new Error('Article identity or website visibility changed during generation');
  }
  return full;
}

// Preserve the existing optional port coordinates lookup separately from reviews.
async function fetchPortGeoRows() {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) return [];
  try {
    const response = await httpsGet(EDGE_BASE + '/reviews/ports', { Authorization: 'Bearer ' + key, apikey: key });
    return Array.isArray(response.ports) ? response.ports : [];
  } catch (e) {
    console.warn('[generateBlogs] port coordinates API:', e?.message || e);
    return [];
  }
}

function buildDirectoryHeaderNav() {
  return getSiteHeaderHtml({ page: 'default' });
}

function buildDirectoryRatingVisualHtml(displayStr, numeric) {
  const stars = guestReviews.buildStarGlyphsFromRating(numeric);
  return (
    `<span class="rating-visual" role="img" aria-label="Average rating ${escapeHtml(displayStr)} out of 5 stars">` +
    `<span class="rating-stars" aria-hidden="true">${stars}</span>` +
    `<span class="rating-num">${escapeHtml(displayStr)} / 5</span>` +
    `</span>`
  );
}

function buildShipDirectoryRatingHtml(ship) {
  const aggregate = guestReviews.validateGuestReviewAggregate(guestReviews.getPublicGuestReviewAggregate(ship));
  if (!aggregate) return '';
  return buildDirectoryRatingVisualHtml(aggregate.rating.toFixed(1), aggregate.rating);
}

function buildShipsIndexHtml({ ships, articles, featuredGuideCardsHtml }) {
  const canonical = `${BASE_URL}/ships/`;
  const title = 'Cruise Ships Directory | SeaDays';
  const desc =
    'Browse major cruise ships and lines featured in SeaDays. Compare classes, plan sailings, and jump into the mobile app for live ship data, reviews, and itineraries.';

  const safeShips = Array.isArray(ships) ? ships : [];
  const safeArticles = Array.isArray(articles) ? articles : [];

  const normalizeKey = (value) => String(value || '').trim();

  const lineGroups = new Map();
  for (const ship of safeShips) {
    const line = normalizeKey(ship.cruise_line);
    if (!line) continue;
    if (!lineGroups.has(line)) lineGroups.set(line, []);
    lineGroups.get(line).push(ship);
  }

  const linePills = [...lineGroups.entries()]
    .map(([line, list]) => ({ line, count: list.length }))
    .sort((a, b) => a.line.localeCompare(b.line));

  const totalShips = safeShips.length;
  const popularLines = linePills
    .slice()
    .sort((a, b) => b.count - a.count || a.line.localeCompare(b.line))
    .slice(0, 10)
    .map((x) => x.line);

  const lineSelectOptions = linePills
    .map(
      (x) =>
        `<option value="${escapeHtml(x.line)}">${escapeHtml(x.line)} (${x.count})</option>`
    )
    .join('');

  const popularLineButtons = popularLines
    .map(
      (line) =>
        `<button type="button" class="pill pill--line" data-line="${escapeHtml(line)}" aria-pressed="false">${escapeHtml(line)}</button>`
    )
    .join('');

  const shipsCatalog = safeShips
    .slice()
    .sort((a, b) => {
      const la = normalizeKey(a.cruise_line).toLowerCase();
      const lb = normalizeKey(b.cruise_line).toLowerCase();
      if (la !== lb) return la.localeCompare(lb);
      return String(a.name || '').localeCompare(String(b.name || ''));
    })
    .map((ship) => {
      const line = normalizeKey(ship.cruise_line);
      const imgUrl = String(ship.directoryImageUrl || '').trim();
      const hasPhoto = imgUrl && !imgUrl.includes('seadaysfav.png');
      const ownerReviewed = ship.verifiedHeroGuide?.approvedShipPhotoPath === imgUrl;
      return {
        slug: ship.slug,
        name: ship.name || ship.slug,
        line,
        imgUrl: hasPhoto ? imgUrl : '',
        ...(ship.renderingCredit && hasPhoto ? {
          imgAlt: ship.renderingAlt,
          renderingCredit: ship.renderingCredit,
        } : {}),
        ...(ownerReviewed ? {
          imgAlt: ship.verifiedHeroGuide.alt,
          photoCredit: ship.verifiedHeroGuide.directoryCredit || ship.verifiedHeroGuide.author,
        } : {}),
        ratingHtml: buildShipDirectoryRatingHtml(ship),
      };
    });
  const shipsCatalogJson = JSON.stringify(shipsCatalog).replace(/</g, '\\u003c');
  const shipsNoScriptCrawlHtml = shipsCatalog
    .map(
      (ship) =>
        `<li><a href="/ships/${escapeHtml(ship.slug)}/">${escapeHtml(ship.name)}</a> ` +
        `<span class="directory-crawl-meta">${escapeHtml(ship.line)}</span></li>`
    )
    .join('\n');

  const safeFeaturedGuideCardsHtml = typeof featuredGuideCardsHtml === 'string' ? featuredGuideCardsHtml : '';

  const upcomingShipSpotlightHtml = (() => {
    const spotlightSlugs = ['seven-seas-prestige', 'margaritaville-at-sea-beachcomber'];
    const spotlightCopy = {
      'seven-seas-prestige': {
        title: 'Seven Seas Prestige',
        excerpt: 'Maiden voyage from Miami · 28 Dec 2026',
      },
      'margaritaville-at-sea-beachcomber': {
        title: 'Margaritaville at Sea Beachcomber',
        excerpt: 'Inaugural sailing from Miami · 9 Jan 2027',
      },
    };
    const cards = [];
    for (const slug of spotlightSlugs) {
      const ship = shipsCatalog.find((s) => s.slug === slug);
      if (!ship) continue;
      const img = ship.imgUrl || `${BASE_URL}/og-image.png`;
      const alt = ship.imgAlt || ship.name || slug;
      const copy = spotlightCopy[slug];
      cards.push(
        `<a class="article-card" href="/ships/${escapeHtml(slug)}/">` +
          `<img class="article-card-image" src="${escapeHtml(img)}" alt="${escapeHtml(alt)}" width="640" height="360" loading="lazy" decoding="async">` +
          `<div class="article-card-body">` +
          `<h3 class="article-card-title">${escapeHtml(copy.title)}</h3>` +
          `<p class="article-card-excerpt">${escapeHtml(copy.excerpt)}</p>` +
          `<p class="article-card-meta"><span>Ship guide</span></p>` +
          `</div></a>`
      );
    }
    if (!cards.length) return '';
    return (
      `<section class="featured-row" aria-label="New and upcoming ships">` +
      `<h2>New &amp; upcoming ships</h2>` +
      `<div class="featured-grid">${cards.join('')}</div></section>`
    );
  })();

  const downloadHref = downloadPagePath({
    source: 'seadays_web',
    medium: 'ship_guide',
    campaign: 'ship_guide',
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
${getAnalyticsHeadHtml()}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="index, follow">
  <meta name="description" content="${escapeHtml(desc)}">
  <title>${escapeHtml(title)}</title>
  <link rel="canonical" href="${canonical}">
${getFaviconHeadHtml()}
  <meta property="og:type" content="website">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(desc)}">
${buildSiteOgImageMetaTags(SITE_OG_IMAGE)}
  <meta property="twitter:card" content="summary_large_image">
  <meta property="twitter:url" content="${canonical}">
  <meta property="twitter:title" content="${escapeHtml(title)}">
  <meta property="twitter:description" content="${escapeHtml(desc)}">
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Cruise ships',
    description: desc,
    url: canonical,
    isPartOf: { '@type': 'WebSite', name: 'SeaDays', url: BASE_URL + '/' },
  })}</script>
  <style>${INDEX_STYLES}
.seo-prose { max-width: 900px; margin: 0 auto; padding: 0 20px 40px; color: rgba(255,255,255,0.82); font-size: 17px; line-height: 1.75; }
.seo-prose h2 { font-size: 26px; margin: 32px 0 16px; font-weight: 800; color: #fff; }
.seo-prose p { margin-bottom: 18px; }
.seo-prose a { color: var(--neon-red); text-decoration: none; font-weight: 600; }
.seo-prose a:hover { text-decoration: underline; }
.directory-hero { max-width: 720px; margin: 0 auto; padding: 24px 20px 0; text-align: center; }
.directory-hero--compact { padding-bottom: 0; }
.directory-hero h1 { font-size: clamp(1.85rem, 4.5vw, 2.65rem); font-weight: 900; letter-spacing: -0.04em; line-height: 1.06; margin-bottom: 14px; }
.directory-hero p { font-size: 16px; color: rgba(255,255,255,0.58); line-height: 1.55; margin: 0 auto 18px; max-width: 34em; }
.directory-section--search { margin-top: 0; padding: 8px 20px 12px; }
.directory-search-wrap--primary { max-width: 620px; margin: 0 auto; }
.directory-search--primary { width: 100%; padding: 17px 20px 17px 44px; font-size: 17px; border-radius: 16px; border: 1px solid rgba(255,0,51,0.42); background: rgba(8,8,10,0.92); color: #fff; font-weight: 600; box-shadow: 0 0 0 1px rgba(255,0,51,0.18), 0 12px 40px rgba(0,0,0,0.38); background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' fill='none' stroke='%23FF0033' stroke-width='2' viewBox='0 0 24 24'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M20 20l-3.5-3.5'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: 14px 50%; }
.directory-search--primary:focus { outline: none; border-color: rgba(255,0,51,0.82); box-shadow: 0 0 0 2px rgba(255,0,51,0.35), 0 12px 40px rgba(0,0,0,0.45); }
.directory-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; max-width: 1200px; margin-left: auto; margin-right: auto; padding: 0 20px; }
.directory-section-head h2 { font-size: 18px; font-weight: 900; letter-spacing: -0.2px; margin: 0; }
.directory-section-note { font-size: 13px; color: rgba(255,255,255,0.55); }
.directory-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 12px 18px; border-radius: 999px; font-weight: 700; text-decoration: none; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.05); color: #fff; }
.directory-btn:hover { border-color: var(--neon-red); box-shadow: 0 10px 32px rgba(255, 0, 51, 0.18); transform: translateY(-1px); }
.directory-btn-primary { background: rgba(255,0,51,0.18); border-color: rgba(255,0,51,0.4); }
.directory-controls { max-width: 1200px; margin: 0 auto; padding: 8px 20px 12px; }
.ships-filter-stack { display: flex; flex-direction: column; gap: 12px; }
.ships-filter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.ships-filter-row--meta { justify-content: space-between; gap: 12px; }
.directory-card-body .ship-state { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 12px; line-height: 1.4; font-weight: 700; background: rgba(255,73,109,.13); color: #ff9aaf; }
@media (max-width: 480px) { .ships-filter-row > .pill { font-size: 13px; padding: 11px 10px; } }
.ships-popular-lines-wrap { position: relative; flex: 1 1 auto; min-width: 0; max-width: 100%; }
.ships-popular-lines-wrap::after { content: \"\"; position: absolute; top: 0; right: 0; bottom: 0; width: 32px; pointer-events: none; background: linear-gradient(to left, rgba(10,10,10,0.92) 0%, rgba(10,10,10,0.45) 45%, transparent 100%); }
.ships-popular-lines { display: flex; flex: 1 1 auto; gap: 8px; overflow-x: auto; padding-bottom: 2px; padding-right: 6px; -webkit-overflow-scrolling: touch; scrollbar-width: none; -ms-overflow-style: none; }
.ships-popular-lines::-webkit-scrollbar { display: none; width: 0; height: 0; }
.pill-row { display: flex; flex-wrap: wrap; gap: 10px; }
.pill { appearance: none; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.9); padding: 10px 14px; border-radius: 999px; font-weight: 700; font-size: 14px; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
.pill--reset { border-color: rgba(6,182,212,0.45); background: rgba(6,182,212,0.1); }
.pill--reset[aria-pressed=\"true\"] { border-color: rgba(6,182,212,0.85); background: rgba(6,182,212,0.2); }
.pill:hover { border-color: rgba(255,0,51,0.55); }
.pill[aria-pressed=\"true\"] { border-color: rgba(255,0,51,0.85); background: rgba(255,0,51,0.16); }
.directory-select { min-height: 44px; padding: 10px 14px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.14); background: rgba(8,8,10,0.92); color: #fff; font-weight: 700; font-size: 14px; max-width: 100%; flex: 1 1 220px; }
.directory-select:focus { outline: none; border-color: rgba(255,0,51,0.65); box-shadow: 0 0 0 2px rgba(255,0,51,0.25); }
.ships-results-meta { font-size: 14px; color: rgba(255,255,255,0.62); margin: 0; flex: 1 1 200px; }
.ships-results-meta strong { color: #fff; font-weight: 800; }
.seo-directory-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 18px; padding: 0 20px 28px; max-width: 1200px; margin: 0 auto; }
.seo-grid-card { display: flex; flex-direction: column; gap: 0; padding: 0; border-radius: 18px; border: 1px solid rgba(255,255,255,0.09); background: rgba(16,16,18,0.88); text-decoration: none; color: #fff; transition: border-color 0.2s, transform 0.2s, box-shadow 0.2s; overflow: hidden; box-shadow: 0 6px 28px rgba(0,0,0,0.28); }
.seo-grid-card:hover { border-color: rgba(255,0,51,0.65); transform: translateY(-3px); box-shadow: 0 14px 40px rgba(0,0,0,0.38), 0 0 0 1px rgba(255,0,51,0.12); }
.seo-grid-card-title { font-weight: 700; font-size: 16px; }
.seo-grid-card-hint { font-size: 12px; color: rgba(255,255,255,0.45); }
.seo-grid-card-meta { font-size: 13px; color: rgba(255,255,255,0.55); }
.seo-grid-card-bottom { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: auto; padding-top: 6px; flex-wrap: wrap; }
.rating-pill { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.9); }
.rating-pill-muted { color: rgba(255,255,255,0.6); font-weight: 700; }
.rating-visual { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 6px 10px; border-radius: 12px; font-size: 12px; font-weight: 800; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.95); min-width: 0; }
.rating-stars { letter-spacing: 2px; color: #fbbf24; font-size: 15px; line-height: 1; }
.rating-num { font-size: 11px; font-weight: 700; color: rgba(255,255,255,0.75); }
.directory-load-more-wrap { max-width: 1200px; margin: 0 auto 28px; padding: 0 20px; text-align: center; }
.directory-load-more { min-width: 220px; cursor: pointer; font: inherit; }
.directory-empty { max-width: 1200px; margin: 0 auto 16px; padding: 16px 18px; color: rgba(255,255,255,0.62); font-size: 15px; border-radius: 14px; border: 1px dashed rgba(255,255,255,0.14); text-align: center; background: rgba(255,255,255,0.02); }
.directory-crawl-fallback { max-width: 1200px; margin: 0 auto 24px; padding: 16px 20px; border: 1px solid rgba(255,255,255,0.1); border-radius: 14px; background: rgba(255,255,255,0.03); }
.directory-crawl-fallback h2 { font-size: 16px; font-weight: 800; margin-bottom: 12px; color: #fff; }
.directory-crawl-list { list-style: none; padding: 0; margin: 0; columns: 2; column-gap: 24px; }
.directory-crawl-list li { margin-bottom: 8px; break-inside: avoid; }
.directory-crawl-list a { color: var(--neon-red); font-weight: 700; text-decoration: none; }
.directory-crawl-list a:hover { text-decoration: underline; }
.directory-crawl-meta { color: rgba(255,255,255,0.55); font-size: 12px; }
@media (max-width: 600px) { .directory-crawl-list { columns: 1; } }
.directory-card--with-photo { display: flex; flex-direction: column; }
.directory-card-image {
  display: block; flex: none; width: calc(100% - 16px); margin: 8px 8px 0;
  height: auto; aspect-ratio: 3 / 2; object-fit: contain; background: #101012;
}
.directory-card-image--rendering { aspect-ratio: 4 / 3; }
#directoryGrid .has-ship-profile img.directory-card-image {
  object-fit: contain !important;
  object-position: center top;
  border-radius: 18px 18px 0 0;
}
#directoryGrid:not(.show-context-photos) .has-ship-profile :is(img.directory-card-image, .directory-photo-credit),
#directoryGrid.show-context-photos .ship-profile, .ship-media-toggle[hidden] { display: none; }
.ship-profile { display: block; position: relative; flex: none; overflow: hidden; border-radius: 18px 18px 0 0; container-type: inline-size; }
.ship-profile svg { display: block; width: 100%; aspect-ratio: 3 / 2; }
.ship-profile .profile-key, .ship-profile .profile-length {
  position: absolute; color: white; font-weight: 700; line-height: 1.2;
}
.profile-key { top: 6%; left: 5%; background: #092541cf; font-size: clamp(10px, 4.2cqw, 12px); padding: 3px 8px; border-radius: 9px; }
.profile-length { top: 86.15%; left: 50%; transform: translate(-50%,-50%); white-space: nowrap; font-size: max(10px, 5.2cqw); }
.ship-media-toggle { min-height: 44px; }
#directoryGrid .directory-card-body .ship-state { border-radius: 10px; margin-top: 4px; padding: 5px 8px; }
#directoryGrid .ship-date { white-space: nowrap; }
#directoryGrid .directory-card-body:has(.ship-state) .seo-grid-card-hint { color: #b7b7bf; }
@media (min-width: 721px) and (max-width: 879px) { #directoryGrid.four-new-ships { --catalog-columns: 2; } }
@media (min-width: 880px) and (max-width: 1000px) { #directoryGrid.four-new-ships { --catalog-columns: 4; } }
#directoryGrid .directory-card-body:has(.ship-state) .directory-photo-credit { font-size: 12px; line-height: 1.45; }
@media (prefers-color-scheme: light) {
  #directoryGrid .directory-card-body .ship-state { color: #962044; background: #ffe6eb; }
}
.directory-card-body { padding: 15px 16px 16px; display: flex; flex-direction: column; gap: 6px; flex: 1; overflow-wrap: anywhere; }
img.directory-card-image.img-loading { transform: none; filter: none; }
img.img-loading { filter: blur(8px); transform: scale(1.03); }
.featured-guides { max-width: 1200px; margin: 0 auto 20px; padding: 0 20px; }
.featured-guides h2 { font-size: 18px; font-weight: 900; letter-spacing: -0.2px; margin: 8px 0 12px; }
.featured-guides-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.guide-card { display: block; border-radius: 18px; overflow: hidden; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); text-decoration: none; color: #fff; transition: border-color 0.2s, transform 0.2s; }
.guide-card:hover { border-color: var(--neon-red); transform: translateY(-2px); }
.guide-card-image { width: 100%; height: 150px; min-height: 150px; object-fit: cover; object-position: center; background: linear-gradient(135deg, rgba(6,182,212,0.18), rgba(255,255,255,0.06)); display: block; }
.guide-card-body { padding: 12px 14px 14px; }
.guide-card-title { font-size: 14px; font-weight: 800; line-height: 1.25; letter-spacing: -0.2px; margin: 0; }
.guide-card-meta { margin-top: 8px; font-size: 12px; color: rgba(255,255,255,0.55); }
.app-cta { max-width: 1200px; margin: 0 auto 26px; padding: 0 20px; }
.app-cta-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 18px; border-radius: 18px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,0,51,0.06); }
.app-cta strong { display: block; font-size: 15px; }
.app-cta span { display: block; font-size: 13px; color: rgba(255,255,255,0.68); margin-top: 2px; }
.app-cta a { flex: 0 0 auto; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }
body.ships-directory-v2 .directory-scroll-target { scroll-margin-top: calc(var(--site-header-height, 72px) + 16px); }
@media (max-width: 900px) {
  .directory-hero { padding-top: 20px; }
  .featured-guides-grid { grid-template-columns: 1fr; }
  .app-cta-inner { flex-direction: column; align-items: flex-start; }
}
</style>
  ${getSiteShellCssLinkHtml()}
</head>
<body class="ships-directory-v2">
  <div class="starfield" id="starfield"></div>
  <div class="grid-overlay"></div>
  <div class="content-layer">
    ${buildDirectoryHeaderNav('ships')}
    <section class="directory-hero directory-hero--compact" aria-labelledby="ships-title">
      <div class="directory-hero-copy">
        <h1 id="ships-title">Cruise ships</h1>
        <p>Search by ship or cruise line, then open a guide for verified catalog facts. Guest reviews live in the SeaDays app when travelers have submitted them.</p>
      </div>
    </section>
    <section class="directory-section directory-section--search" aria-label="Search ships">
      <div class="directory-search-wrap directory-search-wrap--primary">
        <label class="sr-only" for="shipSearch">Search ships by name or cruise line</label>
        <input id="shipSearch" class="directory-search directory-search--primary" type="search" placeholder="Search ships or cruise lines" autocomplete="off">
      </div>
    </section>
    <section class="directory-section directory-scroll-target" aria-label="Browse by cruise line">
      <div class="directory-section-head">
        <h2>Cruise lines</h2>
        <span class="directory-section-note">${totalShips} ships · filter or search</span>
      </div>
    </section>
    <section class="directory-controls ships-line-filter directory-scroll-target" aria-label="Filters">
      <div class="ships-filter-stack">
        <div class="ships-filter-row">
          <button type="button" class="pill pill--reset" id="shipsReset" aria-pressed="true">All ships</button>
          <button type="button" class="pill" id="shipsNew" aria-pressed="false">New &amp; coming soon</button>
          <div class="ships-popular-lines-wrap">
          <div class="ships-popular-lines" id="popularLinePills" role="group" aria-label="Popular cruise lines">
            ${popularLineButtons}
          </div>
          </div>
        </div>
        <div class="ships-filter-row ships-filter-row--meta">
          <label class="sr-only" for="filterLine">Cruise line</label>
          <select id="filterLine" class="directory-select">
            <option value="__all__">All cruise lines (${totalShips})</option>
            ${lineSelectOptions}
          </select>
          <p class="ships-results-meta" id="shipsResultsMeta" aria-live="polite"></p>
        </div>
      </div>
    </section>
    ${upcomingShipSpotlightHtml}
    <script type="application/json" id="shipsDirectoryCatalog">${shipsCatalogJson}</script>
    <div class="seo-directory-grid directory-scroll-target" id="directoryGrid" aria-live="polite"></div>
    <div class="directory-load-more-wrap" id="shipsLoadMoreWrap" hidden>
      <button type="button" id="shipsLoadMore" class="directory-btn directory-btn-primary directory-load-more">Load more ships</button>
    </div>
    <p class="directory-empty" id="shipsDirectoryEmpty" hidden>No ships match your search or filters.</p>
    <noscript><section class="directory-crawl-fallback" aria-label="All ship guides"><h2>All ship guides</h2><ul class="directory-crawl-list">${shipsNoScriptCrawlHtml}</ul></section></noscript>
    <section class="app-cta" aria-label="App call to action">
      <div class="app-cta-inner">
        <div>
          <strong>Want the full reviews?</strong>
          <span>Download SeaDays to read and leave reviews for ships and ports.</span>
        </div>
        <a class="directory-btn directory-btn-primary" href="${escapeHtml(downloadHref)}">Get the app</a>
      </div>
    </section>
    <section class="featured-guides" aria-label="Popular cruise guides">
      <h2>Popular comparisons &amp; guides</h2>
      <div class="featured-guides-grid">${safeFeaturedGuideCardsHtml || `<a class="guide-card" href="/blog/"><div class="guide-card-body"><p class="guide-card-title">SeaDays cruise blog</p><p class="guide-card-meta">Browse comparisons, tips, and planning guides</p></div></a>`}</div>
    </section>
    <article class="seo-prose">
      <h2>Why a ships hub matters for cruise planning</h2>
      <p>Choosing a cruise is rarely only about price. The ship shapes daily life at sea: dining venues, cabin categories, entertainment, kids clubs, and how crowded common spaces feel. SeaDays brings structured ship and line information together so you can compare options without losing the story of what makes each vessel different.</p>
      <p>Whether you are evaluating <a href="/blog/">Royal Caribbean versus MSC</a> for a family sailing, or researching <a href="/ports/">Mediterranean embarkation ports</a> before you lock flights, starting from the ship helps you align nights at sea with the regions you want to explore.</p>
      <h2>How to use this directory</h2>
      <p>Each card links to a static ship guide you can bookmark or share. For deck plans, live ship data, and community reviews, open the SeaDays app—download from the homepage and sign in to sync your preferences across devices.</p>
      <p>For itinerary inspiration, pair this list with our <a href="/blog/">cruise blog</a> and the <a href="/ports/">ports directory</a> to sketch sea days, port days, and pre- or post-cruise stays.</p>
    </article>
    ${getSiteFooterHtml()}
  </div>
  <script>(function(){var sf=document.getElementById('starfield');if(sf){for(var i=0;i<40;i++){var s=document.createElement('div');s.className='star';s.style.left=Math.random()*100+'%';s.style.top=Math.random()*100+'%';s.style.animationDelay=Math.random()*3+'s';sf.appendChild(s);}}})();</script>
  <script>${buildShipsDirectoryClientScriptSource()}</script>
  ${RUNTIME_GUARD_SCRIPT}
</body>
</html>`;
}

function buildPortsIndexHtml({ ports, articles, featuredGuideCardsHtml }) {
  return buildPortsIndexHtmlCore({
    ports,
    featuredGuideCardsHtml,
    indexStyles: INDEX_STYLES,
    analyticsHeadHtml: getAnalyticsHeadHtml(),
    runtimeGuardScript: RUNTIME_GUARD_SCRIPT,
    baseUrl: BASE_URL,
    defaultFavicon: DEFAULT_FAVICON,
  });
}

// ---------------------------------------------------------------------------
// Templates (inline to avoid extra files; matches blog-article.html design)
// ---------------------------------------------------------------------------

const ARTICLE_STYLES = `
* { margin: 0; padding: 0; box-sizing: border-box; }
:root { --dark-bg: #0a0a0a; --neon-red: #FF0033; }
html { scroll-behavior: smooth; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: var(--dark-bg); color: white; line-height: 1.6; overflow-x: hidden; }
.starfield { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 0; background: linear-gradient(180deg, #0a0a0a 0%, #1a1a1a 100%); overflow: hidden; }
.star { position: absolute; width: 2px; height: 2px; background: rgba(255,255,255,0.5); border-radius: 50%; animation: twinkle 3s infinite ease-in-out; }
@keyframes twinkle { 0%, 100% { opacity: 0.2; } 50% { opacity: 1; } }
.grid-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 1; background-image: linear-gradient(rgba(255, 0, 51, 0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 0, 51, 0.02) 1px, transparent 1px); background-size: 100px 100px; opacity: 0.4; pointer-events: none; }
.content-layer { position: relative; z-index: 10; }
.header { position: sticky; top: 0; padding: 20px 40px; display: flex; justify-content: flex-end; align-items: center; z-index: 100; background: rgba(10, 10, 10, 0.9); border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
.header-nav { display: flex; gap: 30px; align-items: center; }
.header-nav a { color: rgba(255, 255, 255, 0.7); text-decoration: none; font-weight: 500; font-size: 15px; }
.header-nav a:hover { color: white; }
.container { max-width: 800px; margin: 0 auto; padding: 0 20px; }
.article-hero { padding: 4px 0 8px; }
.article-breadcrumbs { font-size: 13px; color: rgba(255,255,255,0.55); margin: 0 0 12px; }
.article-breadcrumbs a { color: rgba(255,255,255,0.7); text-decoration: none; }
.article-breadcrumbs a:hover { color: #fff; text-decoration: underline; }
.article-hero h1 { font-size: clamp(28px, 4vw, 36px); font-weight: 900; margin-bottom: 10px; letter-spacing: -0.5px; line-height: 1.2; }
.article-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; font-size: 14px; color: rgba(255, 255, 255, 0.72); margin-bottom: 14px; }
.article-meta .author { color: rgba(255, 255, 255, 0.92); font-weight: 600; }
.article-hero-image { width: 100%; max-height: min(56vw, 400px); height: auto; aspect-ratio: 3 / 2; object-fit: cover; object-position: center; border-radius: 12px; margin-bottom: 16px; background: rgba(255, 255, 255, 0.05); }
.article-body { font-size: 18px; line-height: 1.75; color: rgba(255, 255, 255, 0.9); padding-bottom: 48px; }
.article-body h2 { font-size: 28px; margin: 40px 0 16px; font-weight: 700; }
.article-body h3 { font-size: 22px; margin: 32px 0 12px; font-weight: 600; }
.article-body p { margin-bottom: 20px; }
.article-body ul, .article-body ol { margin: 16px 0 20px 24px; }
.article-body li { margin-bottom: 8px; }
.article-body img { max-width: 100%; height: auto; border-radius: 12px; margin: 20px 0; }
.article-body figure { margin: 20px 0; }
.article-body figure img { margin: 0; }
.article-body table { width: 100%; border-collapse: collapse; margin: 20px 0; }
.article-body th, .article-body td { padding: 12px; text-align: left; border: 1px solid rgba(255,255,255,0.2); }
.article-body aside { margin: 24px 0; padding: 16px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1); }
.article-body .related-inline { font-size: 0.95em; color: rgba(255,255,255,0.7); margin: 24px 0; }
.article-body .contextual-link { color: var(--seadays-editorial-link, #79D8FF); font-weight: 650; text-decoration: underline; text-decoration-color: rgba(121,216,255,0.45); text-underline-offset: 3px; }
.article-body .contextual-link:hover { color: var(--seadays-editorial-link-hover, #a8e8ff); text-decoration-color: rgba(168,232,255,0.75); }
${getAdSlotCss()}
.app-download-cta { margin: 8px 0 4px; padding: 0; border: 0; border-radius: 0; background: transparent; }
.app-download-cta-note { margin: 0; font-size: 15px; line-height: 1.6; color: rgba(255,255,255,0.62); font-weight: 400; }
.app-download-cta-note a { color: rgba(255,255,255,0.88); font-weight: 600; text-decoration: underline; text-underline-offset: 2px; }
.explore-seadays { margin: 40px 0; padding: 28px 24px; border-radius: 16px; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 0, 51, 0.06); }
.explore-seadays h2 { font-size: 22px; margin-bottom: 16px; font-weight: 800; }
.explore-seadays-list { list-style: none; margin: 0; padding: 0; }
.explore-seadays-list li { margin: 12px 0; }
.explore-seadays-link { color: var(--neon-red); text-decoration: none; font-weight: 600; font-size: 16px; }
.explore-seadays-link:hover { text-decoration: underline; }
.same-topic-section { margin: 36px 0; padding: 24px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.same-topic-section h2 { font-size: 20px; margin-bottom: 12px; font-weight: 700; }
.same-topic-list { margin: 0; padding-left: 20px; color: rgba(255, 255, 255, 0.85); }
.same-topic-list li { margin: 8px 0; }
.article-nav { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding: 32px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); border-bottom: 1px solid rgba(255, 255, 255, 0.08); margin-bottom: 48px; }
.article-nav a { display: inline-flex; align-items: center; gap: 8px; color: var(--neon-red); text-decoration: none; font-weight: 600; font-size: 15px; max-width: 45%; }
.article-nav a:hover { text-decoration: underline; }
.article-nav a.article-nav-next { margin-left: auto; text-align: right; flex-direction: row-reverse; }
.article-nav a.article-nav-prev { margin-right: auto; }
.article-nav-label { font-size: 12px; color: rgba(255, 255, 255, 0.5); font-weight: 500; display: block; margin-bottom: 4px; }
.more-to-read { padding: 48px 0 80px; }
.more-to-read h2 { font-size: 28px; font-weight: 800; margin-bottom: 24px; text-align: center; }
.more-to-read-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; }
${MORE_CARD_VISIBILITY_RULE}
.more-card { background: rgba(255, 255, 255, 0.03); border: 2px solid rgba(255, 255, 255, 0.05); border-radius: 20px; overflow: hidden; transition: all 0.3s ease; text-decoration: none; color: inherit; display: block; }
.more-card:hover { border-color: var(--neon-red); transform: translateY(-4px); box-shadow: 0 8px 32px rgba(255, 0, 51, 0.15); }
.more-card-image { width: 100%; height: 160px; object-fit: cover; object-position: top center; background: rgba(255, 255, 255, 0.05); }
.more-card-body { padding: 20px; }
.more-card-title { font-size: 17px; font-weight: 700; margin-bottom: 8px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.more-card-excerpt { font-size: 13px; color: rgba(255, 255, 255, 0.6); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.back-to-blog { display: inline-flex; align-items: center; gap: 8px; color: rgba(255, 255, 255, 0.7); text-decoration: none; font-size: 15px; margin-bottom: 24px; }
.back-to-blog:hover { color: white; }
footer { padding: 60px 0 30px; border-top: 1px solid rgba(255, 255, 255, 0.05); text-align: center; background: #050505; }
/* Footer column layout is owned by /assets/css/site-shell.css — do not reintroduce auto-fit here. */
.footer-bottom { padding-top: 30px; border-top: 1px solid rgba(255, 255, 255, 0.05); color: rgba(255, 255, 255, 0.3); font-size: 14px; }
@media (max-width: 768px) { .article-hero h1 { font-size: 28px; } }
img { transition: filter 0.35s ease, transform 0.35s ease; }
img.img-loading { filter: blur(8px); transform: scale(1.03); }
${getBlogStoreCtaCss()}
`;

const INDEX_STYLES = `
* { margin: 0; padding: 0; box-sizing: border-box; }
:root { --dark-bg: #0a0a0a; --neon-red: #FF0033; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: var(--dark-bg); color: white; line-height: 1.6; overflow-x: hidden; }
.starfield { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 0; background: linear-gradient(180deg, #0a0a0a 0%, #1a1a1a 100%); overflow: hidden; }
.star { position: absolute; width: 2px; height: 2px; background: rgba(255,255,255,0.5); border-radius: 50%; animation: twinkle 3s infinite ease-in-out; }
@keyframes twinkle { 0%, 100% { opacity: 0.2; } 50% { opacity: 1; } }
.grid-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 1; background-image: linear-gradient(rgba(255, 0, 51, 0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 0, 51, 0.02) 1px, transparent 1px); background-size: 100px 100px; opacity: 0.4; pointer-events: none; }
.content-layer { position: relative; z-index: 10; }
.header { position: absolute; top: 0; left: 0; right: 0; padding: 20px 40px; display: flex; justify-content: flex-end; align-items: center; z-index: 100; }
.header-nav { display: flex; gap: 30px; align-items: center; }
.header-nav a { color: rgba(255, 255, 255, 0.7); text-decoration: none; font-weight: 500; font-size: 15px; }
.header-nav a:hover { color: white; }
.container { max-width: 1200px; margin: 0 auto; padding: 0 20px; }
.blog-hero { padding: 140px 20px 80px; text-align: center; }
.blog-hero h1 { font-size: 56px; font-weight: 900; margin-bottom: 16px; letter-spacing: -1px; }
.blog-hero p { font-size: 20px; color: rgba(255, 255, 255, 0.6); }
.blog-hero .hero-actions { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; margin-top: 18px; }
.hero-btn { display: inline-flex; align-items: center; justify-content: center; padding: 12px 18px; border-radius: 999px; font-weight: 800; text-decoration: none; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.05); color: #fff; }
.hero-btn:hover { border-color: var(--neon-red); box-shadow: 0 10px 32px rgba(255, 0, 51, 0.18); transform: translateY(-1px); }
.hero-btn-primary { background: rgba(255,0,51,0.18); border-color: rgba(255,0,51,0.4); }
.blog-toolbar { max-width: 1200px; margin: 0 auto 22px; padding: 0 20px; }
.blog-toolbar-inner { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 14px; border-radius: 18px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.04); backdrop-filter: blur(10px); }
.blog-search { display: flex; flex-direction: column; gap: 8px; align-items: center; width: 100%; }
.blog-search-row { display: flex; align-items: stretch; gap: 10px; max-width: 520px; width: 100%; margin: 0 auto; }
.blog-search input.blog-search-neon { flex: 1; min-width: 0; width: auto; padding: 10px 12px; border-radius: 14px; font-size: 15px; border: 1px solid rgba(255,0,51,0.45); background: rgba(0,0,0,0.25); color: rgba(255,255,255,0.92); font-weight: 700; outline: none; box-shadow: 0 0 0 1px rgba(255,0,51,0.25), 0 0 18px rgba(255,0,51,0.35); animation: blogSearchNeonPulse 2.8s ease-in-out infinite; }
.blog-search-submit { flex-shrink: 0; width: 48px; min-height: 44px; padding: 0; border-radius: 14px; border: 1px solid rgba(255,0,51,0.55); background: rgba(255,0,51,0.18); color: #fff; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: background 0.2s ease, box-shadow 0.2s ease; }
.blog-search-submit:hover { background: rgba(255,0,51,0.28); box-shadow: 0 0 16px rgba(255,0,51,0.35); }
.blog-search-submit:focus-visible { outline: 2px solid var(--neon-red); outline-offset: 2px; }
@keyframes blogSearchNeonPulse { 0%, 100% { box-shadow: 0 0 0 1px rgba(255,0,51,0.35), 0 0 14px rgba(255,0,51,0.25); border-color: rgba(255,0,51,0.5); } 50% { box-shadow: 0 0 0 2px rgba(255,0,51,0.55), 0 0 26px rgba(255,0,51,0.45); border-color: rgba(255,0,51,0.78); } }
@media (prefers-reduced-motion: reduce) {
  .blog-search input.blog-search-neon { animation: none; box-shadow: 0 0 0 1px rgba(255,0,51,0.4), 0 0 12px rgba(255,0,51,0.28); }
}
.blog-search input.blog-search-neon::placeholder { color: rgba(255,255,255,0.45); font-weight: 600; }
.blog-search .search-hint { font-size: 12px; color: rgba(255,255,255,0.55); text-align: center; width: 100%; }
.blog-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: center; width: 100%; }
.topic-pill { appearance: none; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.9); padding: 10px 12px; border-radius: 999px; font-weight: 800; font-size: 13px; cursor: pointer; }
.topic-pill:hover { border-color: rgba(255,0,51,0.55); }
.topic-pill[aria-pressed="true"] { border-color: rgba(255,0,51,0.85); background: rgba(255,0,51,0.16); }
.featured-row { max-width: 1200px; margin: 0 auto 40px; padding: 0 20px; text-align: center; }
.featured-row h2 { font-size: 20px; font-weight: 900; letter-spacing: -0.3px; margin: 12px 0 14px; text-align: center; }
.featured-row .featured-grid:empty { display: none; min-height: 0; }
.featured-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.featured-grid .article-card { border-radius: 20px; }
.featured-grid .article-card-image { height: 180px; }
.featured-grid .article-card-title { font-size: 18px; }
.featured-grid .article-card-excerpt { -webkit-line-clamp: 2; }
.seo-details { max-width: 1200px; margin: 0 auto 24px; padding: 0 20px; text-align: center; box-sizing: border-box; }
.seo-details details { border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; background: rgba(255,255,255,0.04); overflow: hidden; text-align: left; }
.seo-details summary { cursor: pointer; padding: 14px 16px 10px; list-style: none; text-align: center; }
.seo-details summary::-webkit-details-marker { display:none; }
.seo-details-summary-inner { display: flex; flex-direction: column; align-items: stretch; gap: 6px; width: 100%; margin: 0; max-width: none; text-align: center; }
.seo-details-summary-heading { font-weight: 900; font-size: clamp(1.15rem, 3.2vw, 1.65rem); line-height: 1.18; color: #fff; margin: 0; letter-spacing: -0.02em; }
.seo-details-summary-tagline { color: rgba(255,255,255,0.82); font-weight: 700; font-size: clamp(0.88rem, 1.75vw, 1.02rem); line-height: 1.3; margin: 0; }
.seo-details-summary-lede { color: rgba(255,255,255,0.72); font-size: clamp(0.8rem, 1.35vw, 0.92rem); line-height: 1.45; margin: 0 auto; max-width: 52em; text-align: center; }
.seo-details-expand-wrap { display: flex; flex-direction: column; align-items: center; gap: 4px; margin-top: 2px; padding: 10px 8px 6px; border-top: 1px solid rgba(255,255,255,0.1); width: 100%; box-sizing: border-box; }
.seo-details details[open] .seo-details-expand-wrap { display: none; }
.seo-details-round-btn { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,0,51,0.45); background: rgba(255,0,51,0.12); color: rgba(255,255,255,0.95); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease; box-shadow: 0 0 12px rgba(255,0,51,0.18); }
.seo-details-round-btn:hover { background: rgba(255,0,51,0.22); box-shadow: 0 0 18px rgba(255,0,51,0.32); }
.seo-details-round-btn:focus-visible { outline: 2px solid var(--neon-red); outline-offset: 3px; }
.seo-details-round-btn .seo-chevron { transition: transform 0.25s ease; width: 18px; height: 18px; }
.seo-details-expand-hint { font-size: 11px; color: rgba(255,255,255,0.45); font-weight: 600; letter-spacing: 0.02em; }
.seo-details .seo-details-body { padding: 0 18px 18px; color: rgba(255,255,255,0.78); font-size: 15px; line-height: 1.65; max-width: 52em; margin: 0 auto; }
.seo-details .seo-details-body h3 { font-size: 17px; font-weight: 900; margin: 16px 0 8px; color: #fff; }
.seo-details .seo-details-body p { margin-bottom: 12px; }
.seo-details .seo-details-body a { color: var(--seadays-editorial-link, #79D8FF); font-weight: 650; text-decoration: underline; text-decoration-color: rgba(121,216,255,0.45); text-underline-offset: 3px; }
.seo-details .seo-details-body a:hover { color: var(--seadays-editorial-link-hover, #a8e8ff); }
.blog-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 30px; padding: 0 20px 120px; }
.article-card { background: rgba(255, 255, 255, 0.03); border: 2px solid rgba(255, 255, 255, 0.05); border-radius: 24px; overflow: hidden; transition: all 0.3s ease; text-decoration: none; color: #fff; display: block; }
.article-card:hover { border-color: var(--neon-red); transform: translateY(-5px); box-shadow: 0 10px 40px rgba(255, 0, 51, 0.2); }
.article-card-image { width: 100%; height: 230px; object-fit: cover; object-position: top center; background: rgba(255, 255, 255, 0.05); }
.article-card-body { padding: 24px; }
.article-card-title { font-size: 20px; font-weight: 700; margin-bottom: 12px; line-height: 1.3; color: #fff; }
.article-card-excerpt { font-size: 14px; color: rgba(255, 255, 255, 0.6); margin-bottom: 16px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.article-card-meta { display: flex; align-items: center; gap: 12px; font-size: 13px; color: rgba(255, 255, 255, 0.5); }
.footer { padding: 60px 0 30px; border-top: 1px solid rgba(255, 255, 255, 0.05); text-align: center; background: #050505; }
/* Footer column layout is owned by /assets/css/site-shell.css — do not reintroduce auto-fit here. */
.footer-bottom { padding-top: 30px; border-top: 1px solid rgba(255, 255, 255, 0.05); color: rgba(255, 255, 255, 0.3); font-size: 14px; }
@media (max-width: 768px) { .blog-hero h1 { font-size: 32px; } .blog-grid { grid-template-columns: 1fr; } }
img { transition: filter 0.35s ease, transform 0.35s ease; }
img.img-loading { filter: blur(8px); transform: scale(1.03); }
@media (max-width: 900px) {
  .blog-filters { justify-content: center; }
  .featured-grid { grid-template-columns: 1fr; }
}
${EDITORIAL_LINK_CSS}
`;

// ---------------------------------------------------------------------------
// Centralised <img> tag builder
// ---------------------------------------------------------------------------

/**
 * Build a fully-featured <img> tag for any card or hero image.
 *
 * Attributes emitted on every tag:
 *   data-img-source  — resolution source:  thumbnail | hero | body | fallback
 *   data-img-type    — quality tier:        supabase  | external | fallback
 *   img-loading      — CSS class removed by onload (blur-fade reveal)
 *   onerror          — auto-recovers to FALLBACK_IMAGE_URL
 *   loading          — eager for above-the-fold, lazy otherwise
 *
 * @param {string|null}  url        - Validated image URL (from pickCardImage)
 * @param {string}       source     - 'thumbnail'|'hero'|'body'|'fallback'
 * @param {string}       type       - 'supabase'|'external'|'fallback'
 * @param {string}       alt        - Alt text
 * @param {string}       className  - CSS class(es) for sizing/styling
 * @param {object}       opts
 * @param {boolean}      opts.eager  - True for above-the-fold cards (loading="eager")
 * @param {number}       opts.width  - Intrinsic width hint (prevents layout shift / CLS)
 * @param {number}       opts.height - Intrinsic height hint (prevents layout shift / CLS)
 * @returns {string} HTML img tag, or empty string when url is falsy
 */
function buildImgTag(url, source, type, alt, className, { eager = false, width = 400, height = 250 } = {}) {
  if (!url) return '';
  return (
    `<img` +
    ` src="${escapeHtml(url)}"` +
    ` alt="${escapeHtml(alt)}"` +
    ` width="${width}"` +
    ` height="${height}"` +
    ` class="${className} img-loading"` +
    ` data-img-source="${source}"` +
    ` data-img-type="${type}"` +
    ` loading="${eager ? 'eager' : 'lazy'}"` +
    ` decoding="async"` +
    ` onerror="this.onerror=null;this.src='${FALLBACK_IMAGE_URL}'"` +
    ` onload="this.classList.remove('img-loading')"` +
    `>`
  );
}

/**
 * Inline runtime validation guard script.
 * After DOMContentLoaded, scans every img[data-img-source] and redirects
 * any CDN, SVG, or non-storage src to FALLBACK_IMAGE_URL before the browser
 * even attempts to load the image. Last line of defence against bad data.
 */
const RUNTIME_GUARD_SCRIPT = `<script>
(function(){
  var FB='${FALLBACK_IMAGE_URL}';
  // Blocks CDN proxy, SVGs, and expiring signed storage URLs.
  function safeImage(src){
    var s=String(src||'').trim();
    if(!s)return FB;
    if(s.startsWith('/assets/')&&!s.includes('..'))return s;
    if(!s.startsWith('https://'))return FB;
    if(src.includes('cdn.seadays.app'))return FB;
    if(src.indexOf('/storage/v1/object/sign/')!==-1)return FB;
    if(src.split('?')[0].toLowerCase().endsWith('.svg'))return FB;
    return src;
  }
  function applyGuard(){
    document.querySelectorAll('img[data-img-source]').forEach(function(el){
      var orig=el.getAttribute('src')||'';
      var safe=safeImage(orig);
      if(safe!==orig){el.dataset.originalSrc=orig;el.src=safe;}
    });
  }
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',applyGuard);}
  else{applyGuard();}
})();
</script>`;

function prepareBlogBodyForRender(article, bodyHtml, articles, more, seoPorts, seoShips, repoRoot, recommendations) {
  const review = loadBlogOverrideMeta(repoRoot);
  if (review[article.slug]?.finalBody) {
    return recommendations ? inlineWithReviewedBlock(bodyHtml, recommendations.inline) : bodyHtml;
  }
  const excludeIds = new Set([article.id, ...more.map((a) => a.id)]);
  bodyHtml = injectKeywordLinksIntoBodyHtml(bodyHtml, {
    maxShipLinks: 2,
    maxPortLinks: 2,
    maxSpecificPortLinks: 3,
    maxSpecificShipLinks: 3,
    portLinks: buildPortLinksFromSeoPorts(seoPorts),
    shipLinks: buildShipLinksFromSeoShips(seoShips),
  });
  if (!recommendations) {
    const relatedForInjection = findRelatedArticles(article, articles, excludeIds, 4);
    bodyHtml = injectContextualLinks(bodyHtml, relatedForInjection, 4);
  }
  bodyHtml = rewriteCdnImgSrcAttributes(bodyHtml);
  const cleaned = applyBlogProductionHygieneToHtml(refreshReviewedBlogLinkTitles(bodyHtml, review));
  return recommendations ? inlineWithReviewedBlock(cleaned, recommendations.inline) : cleaned;
}

async function buildArticleHtml(
  article,
  bodyHtml,
  prevArticle,
  nextArticle,
  moreArticles,
  sameTagArticles = [],
  { publishSlug = '', sourceSlug = '', titleOverride = '', recommendations } = {}
) {
  const slugForUrls = publishSlug || article.slug;
  const repoRoot = path.join(__dirname, '..');
  const titleBySourceSlug = loadBlogArticleCorrections(repoRoot).titleBySourceSlug;
  const reviewedMetaBySlug = loadBlogOverrideMeta(repoRoot);
  const overrideMeta = reviewedMetaBySlug[article.slug] || {};
  const rawTitle = titleOverride || overrideMeta.title || article.seoTitle || article.title || 'Article';
  const title = escapeHtml(rawTitle);
  const rawDescription = (
    overrideMeta.description ||
    article.seoDescription ||
    article.excerpt ||
    article.metaDescription ||
    ''
  ).trim() || stripHtmlToPlainText(article.content || bodyHtml, 160);
  const description = escapeHtml(rawDescription);
  const { url: pickedHeroUrl, source: heroSource, type: heroType } = await pickCardImage(article, 'article-hero');
  logImageResolution(article, heroSource, heroType, pickedHeroUrl);
  // og:image: prefer Supabase storage URL for og:image; external is also accepted
  const ogImage = validateImageUrl(pickedHeroUrl) || DEFAULT_FAVICON;
  const heroImg = pickedHeroUrl || null;
  const canonicalUrl = blogCanonicalUrl(slugForUrls);

  let navHtml = '';
  if (prevArticle) {
    const prevLabel = resolveRelatedReadingCardTitle(prevArticle, titleBySourceSlug, reviewedMetaBySlug) || 'Previous';
    navHtml += `<a href="${blogRelPath(prevArticle.slug)}" class="article-nav-prev"><span class="article-nav-label">Previous</span><span>${escapeHtml(prevLabel)}</span></a>`;
  }
  if (nextArticle) {
    const nextLabel = resolveRelatedReadingCardTitle(nextArticle, titleBySourceSlug, reviewedMetaBySlug) || 'Next';
    navHtml += `<a href="${blogRelPath(nextArticle.slug)}" class="article-nav-next"><span class="article-nav-label">Next</span><span>${escapeHtml(nextLabel)}</span></a>`;
  }

  let moreHtml = recommendations?.cards || '';
  if (!recommendations && moreArticles.length > 0) {
    const moreCards = [];
    for (let i = 0; i < moreArticles.length; i++) {
      const a = moreArticles[i];
      const { url: moreImgUrl, source: moreSource, type: moreType } = await pickCardImage(a, 'more-' + i);
      const relatedMeta = loadBlogOverrideMeta(repoRoot)[a.slug] || {};
      const relatedTitle =
        resolveRelatedReadingCardTitle(a, titleBySourceSlug, reviewedMetaBySlug) ||
        relatedMeta.title ||
        a.title ||
        'Untitled';
      const imgTag = buildImgTag(moreImgUrl, moreSource, moreType, relatedTitle, 'more-card-image', { width: 400, height: 160 });
      const relatedExcerpt = relatedMeta.description || a.excerpt || (a.content ? String(a.content).replace(/<[^>]+>/g, '').slice(0, 180) : '') || '';
      moreCards.push(`<a href="${blogRelPath(a.slug)}" class="more-card">${imgTag}<div class="more-card-body"><h3 class="more-card-title">${escapeHtml(relatedTitle)}</h3><p class="more-card-excerpt">${escapeHtml(relatedExcerpt)}</p></div></a>`);
    }
    moreHtml = '<section class="more-to-read"><h2>More to Read</h2><div class="more-to-read-grid">' + moreCards.join('') + '</div></section>';
  }

  const navSection = navHtml ? `<nav class="article-nav" aria-label="Article navigation">${navHtml}</nav>` : '';
  const sameTopicHtml = recommendations?.topic ?? buildSameTopicSection(article, sameTagArticles);
  const exploreHtml = buildExploreSeaDaysSection();
  const bodyWithAdSlot = overrideMeta.finalBody ? bodyHtml : insertArticleMidAdSlot(bodyHtml);

  const { publishedIso, modifiedIso } = resolveArticlePublicationDates(article, overrideMeta);
  const authorJsonLd = buildArticleAuthorJsonLd(article);
  const authorByline = articleAuthorBylineLabel(article);
  const readTime = ((overrideMeta.finalBody || overrideMeta.reviewedReadTime) && overrideMeta.readMins) || article.readTime;
  const articleBodyText = reviewedArticleBodyText(bodyHtml);
  const keywords = Array.isArray(article.tags) && article.tags.length
    ? article.tags.map((t) => (typeof t === 'string' ? t : t?.name)).filter(Boolean)
    : (article.keywords && Array.isArray(article.keywords) ? article.keywords : []);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: rawTitle,
    description: rawDescription || articleBodyText.slice(0, 160) || undefined,
    image: [ogImage],
    author: authorJsonLd,
    publisher: getPublisherJsonLd(),
    datePublished: publishedIso || undefined,
    dateModified: modifiedIso || publishedIso || undefined,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    ...(articleBodyText ? { articleBody: articleBodyText } : {}),
    ...(keywords.length ? { keywords: keywords.slice(0, 10).join(', ') } : {}),
  };
  Object.keys(jsonLd).forEach((k) => { if (jsonLd[k] === undefined || jsonLd[k] === null) delete jsonLd[k]; });
  const jsonLdStr = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: BASE_URL + '/blog/' },
      { '@type': 'ListItem', position: 3, name: rawTitle, item: canonicalUrl },
    ],
  };
  const breadcrumbLdStr = JSON.stringify(breadcrumbLd);

  const pageHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
${getAnalyticsHeadHtml()}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="index, follow">
  <meta name="description" content="${description}">
  <title>${title} | SeaDays</title>
  <link rel="canonical" href="${canonicalUrl}">
${getFaviconHeadHtml()}
  <meta property="og:type" content="article">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${ogImage}">
  ${publishedIso ? `<meta property="article:published_time" content="${publishedIso}">` : ''}
  ${modifiedIso ? `<meta property="article:modified_time" content="${modifiedIso}">` : ''}
  <meta property="article:author" content="${escapeHtml(articleAuthorDisplayName(article))}">
  <meta property="twitter:card" content="summary_large_image">
  <meta property="twitter:url" content="${canonicalUrl}">
  <meta property="twitter:title" content="${title}">
  <meta property="twitter:description" content="${description}">
  <meta property="twitter:image" content="${ogImage}">
  <script type="application/ld+json">${jsonLdStr}</script>
  <script type="application/ld+json">${breadcrumbLdStr}</script>
  ${getSiteShellCssLinkHtml()}
  <style>${ARTICLE_STYLES}</style>
</head>
<body>
  <div class="starfield" id="starfield"></div>
  <div class="grid-overlay"></div>
  <div class="content-layer">
    ${getSiteHeaderHtml({ page: 'default' })}
    <main class="container">
      <article>
        <a href="/blog/" class="back-to-blog">← Back to Blog</a>
        <nav class="article-breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/blog/">Blog</a> / <span>${title}</span></nav>
        <div class="article-hero">
          <h1>${title}</h1>
          <div class="article-meta">
            <span class="author">${escapeHtml(authorByline)}</span>
            <span>${formatDate(article.publishedAt || article.timestamp || article.updatedAt)}</span>
            ${modifiedIso && modifiedIso !== publishedIso ? `<span>Updated ${formatDate(modifiedIso)}</span>` : ''}
            ${readTime ? `<span>${escapeHtml(String(readTime))} min read</span>` : ''}
          </div>
          ${buildImgTag(heroImg, heroSource, heroType, rawTitle, 'article-hero-image', { eager: true, width: 800, height: 400 })}
        </div>
        <div class="article-body">${bodyWithAdSlot}</div>
        ${sameTopicHtml}
        ${exploreHtml}
        ${navSection}
        ${moreHtml}
      </article>
    </main>
    ${getSiteFooterHtml()}
  </div>
  <script>
    (function(){var sf=document.getElementById('starfield');if(sf){for(var i=0;i<40;i++){var s=document.createElement('div');s.className='star';s.style.left=Math.random()*100+'%';s.style.top=Math.random()*100+'%';s.style.animationDelay=Math.random()*3+'s';sf.appendChild(s);}}})();
  </script>
  ${RUNTIME_GUARD_SCRIPT}
</body>
</html>`;
  return applyBlogStoreCtasToHtml(pageHtml, article.slug);
}

const HOME_BLOG_CARD_COUNT = 8;
const HOME_BLOG_PREFERRED_SLUGS = [
  'pre-cruise-vs-onboard-spending-where-the-folio-actually-blows-up',
  'what-to-post-in-a-cruise-roll-call-first-besides-hi',
  'cruise-packing-list-what-to-assign-before-anyone-buys-a-second-power-strip',
  'cruise-drink-calculator-when-the-beverage-package-actually-loses-money',
  'first-time-cruise-mistakes-that-cost-money-and-how-to-avoid-them',
  'cruise-planning-tips-a-90-day-timeline-that-reduces-embarkation-stress',
  'caribbean-vs-mediterranean-cruise-which-should-you-choose-for-your-first-trip',
  'luxury-vs-budget-cruises-is-the-price-difference-worth-it-in-2026',
];

function selectHomepageBlogArticles(articles) {
  const list = Array.isArray(articles) ? articles : [];
  const bySlug = new Map();
  for (const article of list) {
    if (!article || !article.slug || /-1$/.test(article.slug)) continue;
    if (!bySlug.has(article.slug)) bySlug.set(article.slug, article);
  }
  const picked = [];
  const used = new Set();
  for (const slug of HOME_BLOG_PREFERRED_SLUGS) {
    const article = bySlug.get(slug);
    if (!article) continue;
    picked.push(article);
    used.add(article.slug);
    if (picked.length >= HOME_BLOG_CARD_COUNT) return picked;
  }
  for (const article of list) {
    if (!article || !article.slug || used.has(article.slug) || /-1$/.test(article.slug)) continue;
    picked.push(article);
    used.add(article.slug);
    if (picked.length >= HOME_BLOG_CARD_COUNT) break;
  }
  return picked;
}

async function buildHomePageBlogCards(articles, repoRoot) {
  if (articles.length === 0) return '<div id="blogGrid" class="blog-section-grid" style="display:none;"></div>\n                <div id="blogEmpty" class="blog-empty" style="display:block;">No posts yet. Check back soon for stories and tips.</div>';
  const reviewedMeta = loadBlogOverrideMeta(repoRoot);
  const cards = [];
  for (let i = 0; i < articles.length; i++) {
    const a = articles[i];
    const { url: imgUrl, source, type } = await pickCardImage(a, 'home-' + i);
    logImageResolution(a, source, type, imgUrl);
    const sourceExcerpt = a.excerpt || (a.content ? String(a.content).replace(/<[^>]+>/g, '').slice(0, 140) : '');
    const excerpt = reviewedMeta[a.slug]?.homepageExcerpt || (sourceExcerpt ? sourceExcerpt + '...' : '');
    // First 2 home-page cards are above the fold → eager-load for perceived performance
    const imgTag = buildImgTag(imgUrl, source, type, a.title || 'Article', 'blog-card-image', { eager: i < 2, width: 400, height: 230 });
    cards.push(`<a href="${BASE_URL}/blog/${a.slug}/" class="blog-card">
                    ${imgTag}
                    <div class="blog-card-body">
                        <h3 class="blog-card-title">${escapeHtml(a.title || 'Untitled')}</h3>
                        <p class="blog-card-excerpt">${escapeHtml(excerpt)}</p>
                    </div>
                </a>`);
  }
  return (
    '<div id="blogGrid" class="blog-section-grid">' +
    cards.join('\n                ') +
    '</div>\n                <div id="blogEmpty" class="blog-empty" style="display:none;">No posts yet. Check back soon for stories and tips.</div>'
  );
}

function resolveBlogIndexCardFields(article, repoRoot) {
  const root = repoRoot || path.join(__dirname, '..');
  const slug = article && article.slug ? String(article.slug) : '';
  const corrections = loadBlogArticleCorrections(root);
  const overrideMeta = (slug && loadBlogOverrideMeta(root)[slug]) || {};
  const cardTitle =
    (slug && corrections.titleBySourceSlug[slug]) ||
    overrideMeta.title ||
    article.title ||
    'Untitled';
  const cardExcerpt =
    (
      overrideMeta.description ||
      article.excerpt ||
      ''
    ).trim() ||
    (article.content ? String(article.content).replace(/<[^>]+>/g, '').slice(0, 150) : '') ||
    '';
  return { cardTitle: String(cardTitle), cardExcerpt: String(cardExcerpt) };
}

function buildIndexArticleCardHtml(a, imageBundle, eager, repoRoot = path.join(__dirname, '..')) {
  const { url: imgUrl, source, type } = imageBundle;
  const fields = resolveBlogIndexCardFields(a, repoRoot);
  const reviewed = loadBlogOverrideMeta(repoRoot)[a.slug]?.indexCard;
  const cardTitle = reviewed?.title || fields.cardTitle;
  const cardExcerpt = reviewed?.excerpt || fields.cardExcerpt;
  const imgTag = buildImgTag(imgUrl, source, type, cardTitle || 'Article', 'article-card-image', { eager, width: 400, height: 230 });
  return `<a href="${BASE_URL}/blog/${a.slug}/" class="article-card">
      ${imgTag}
      <div class="article-card-body">
        <h3 class="article-card-title">${escapeHtml(cardTitle || 'Untitled')}</h3>
        <p class="article-card-excerpt">${escapeHtml(cardExcerpt)}</p>
        <div class="article-card-meta">
          <span class="author">${escapeHtml(articleAuthorBylineLabel(a))}</span>
          <span>${formatDate(a.publishedAt || a.timestamp || a.updatedAt)}</span>
          ${a.readTime ? '<span>' + escapeHtml(String(a.readTime)) + ' min read</span>' : ''}
        </div>
      </div>
    </a>`;
}

// A single photo can serve as both hero and thumbnail. Retain the source
// label only for a byte-identical link and image tag apart from that label.
function keepDirectoryImageSources(previous, generated) {
  const image = /<a href="[^"]+" class="article-card">\s*<img [^>]+>/g;
  const key = tag => tag.replace(/data-img-source="(?:thumbnail|hero)"/, 'data-img-source="cover"');
  const prior = new Map((previous.match(image) || []).map(tag => [key(tag), tag]));
  const updated = generated.replace(image, tag => prior.get(key(tag)) || tag);
  return previous.endsWith('\n') && !updated.endsWith('\n') ? updated + '\n' : updated;
}

async function buildIndexHtml(articles, featuredSlugList = []) {
  // Phase 1: resolve images for ALL cards before touching the HTML template.
  // This lets us (a) compute <link rel="preload"> URLs for above-the-fold cards,
  // and (b) avoid calling pickCardImage a second time when building card HTML.
  const imageResults = [];
  for (let i = 0; i < articles.length; i++) {
    const result = await pickCardImage(articles[i], 'index-' + i);
    logImageResolution(articles[i], result.source, result.type, result.url);
    imageResults.push(result);
  }

  const requestedSlugs = Array.isArray(featuredSlugList) ? featuredSlugList : [];
  const featuredArticles = resolveFeaturedArticles(articles, requestedSlugs);

  const preloadUrls = [];
  const seenPreload = new Set();
  for (const fa of featuredArticles) {
    const idx = articles.indexOf(fa);
    const u = idx >= 0 && imageResults[idx]?.url;
    if (u && !seenPreload.has(u)) {
      seenPreload.add(u);
      preloadUrls.push(u);
    }
    if (preloadUrls.length >= 3) break;
  }
  for (let i = 0; i < imageResults.length && preloadUrls.length < 3; i++) {
    const u = imageResults[i]?.url;
    if (u && !seenPreload.has(u)) {
      seenPreload.add(u);
      preloadUrls.push(u);
    }
  }
  const preloadLinks = preloadUrls
    .map((u) => `  <link rel="preload" as="image" href="${escapeHtml(u)}">`)
    .join('\n');

  const repoRoot = path.join(__dirname, '..');

  const featuredCardsHtml = featuredArticles
    .map((fa) => {
      const idx = articles.indexOf(fa);
      const bundle = idx >= 0 ? imageResults[idx] : imageResults[0];
      return buildIndexArticleCardHtml(fa, bundle, true, repoRoot);
    })
    .join('\n');

  const cards = [];
  for (let i = 0; i < articles.length; i++) {
    cards.push(buildIndexArticleCardHtml(articles[i], imageResults[i], i < 3, repoRoot));
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
${getAnalyticsHeadHtml()}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="index, follow">
  <meta name="description" content="Independent cruise tips, first-time advice, ship and port guides, cabin and drink-package help. Free SeaDays articles to plan before you book.">
  <title>SeaDays Blog | Cruise Tips, Guides &amp; Stories</title>
  <link rel="canonical" href="${BASE_URL}/blog/">
${getFaviconHeadHtml()}
${preloadLinks}
  <meta property="og:type" content="website">
  <meta property="og:url" content="${BASE_URL}/blog/">
  <meta property="og:title" content="SeaDays Blog | Cruise Tips, Guides &amp; Stories">
  <meta property="og:description" content="Cruise tips, ship and port guides, packing and sea-day ideas from SeaDays. Plan smarter before you book.">
${buildSiteOgImageMetaTags(SITE_OG_IMAGE)}
  <meta property="twitter:card" content="summary_large_image">
  <meta property="twitter:url" content="${BASE_URL}/blog/">
  <meta property="twitter:title" content="SeaDays Blog | Cruise Tips, Guides &amp; Stories">
  <meta property="twitter:description" content="Cruise tips, ship and port guides, packing and sea-day ideas from SeaDays. Plan smarter before you book.">
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'SeaDays Blog',
        description: 'Cruise tips, ship and port guides, and planning advice from SeaDays.',
        url: BASE_URL + '/blog/',
        publisher: { '@id': BASE_URL + '/#organization' },
        isPartOf: { '@id': BASE_URL + '/#website' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL + '/' },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: BASE_URL + '/blog/' },
        ],
      },
    ],
  })}</script>
  ${getSiteShellCssLinkHtml()}
  <style>${INDEX_STYLES}</style>
</head>
<body>
  <div class="starfield" id="starfield"></div>
  <div class="grid-overlay"></div>
  <div class="content-layer">
    ${getSiteHeaderHtml({ page: 'default' })}
    <section class="blog-hero">
      <div class="container">
        <h1>SeaDays cruise blog</h1>
        <p>Cruise tips, ship and port guides published by SeaDays to help you plan before you book.</p>
        <div class="hero-actions">
          <a class="hero-btn hero-btn-primary" href="/#download">Download SeaDays</a>
          <a class="hero-btn" href="/ships/">Explore ships</a>
          <a class="hero-btn" href="/ports/">Explore ports</a>
        </div>
      </div>
    </section>
    <section class="featured-row" aria-label="Featured posts">
      <h2>Featured</h2>
      <div class="featured-grid" id="featuredGrid">${featuredCardsHtml}</div>
    </section>
    <section class="blog-toolbar" aria-label="Search and filters">
      <div class="blog-toolbar-inner">
        <div class="blog-search">
          <div class="blog-search-row">
            <input id="blogSearch" class="blog-search-neon" type="search" placeholder="Search cruise tips, ports, ships, packing…" aria-label="Search blog posts" autocomplete="off">
            <button type="button" class="blog-search-submit" id="blogSearchBtn" aria-label="Search" title="Search">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.3-4.3"/></svg>
            </button>
          </div>
          <div class="search-hint" id="resultsHint" aria-live="polite"></div>
        </div>
        <div class="blog-filters" id="topicFilters" aria-label="Topic filters">
          <button type="button" class="topic-pill" data-topic="__all__" aria-pressed="true">All</button>
          <button type="button" class="topic-pill" data-topic="firstTimers" aria-pressed="false">First-timers</button>
          <button type="button" class="topic-pill" data-topic="budget" aria-pressed="false">Budget</button>
          <button type="button" class="topic-pill" data-topic="luxury" aria-pressed="false">Luxury</button>
          <button type="button" class="topic-pill" data-topic="packing" aria-pressed="false">Packing</button>
          <button type="button" class="topic-pill" data-topic="cabins" aria-pressed="false">Cabins</button>
          <button type="button" class="topic-pill" data-topic="ports" aria-pressed="false">Ports</button>
          <button type="button" class="topic-pill" data-topic="seaDays" aria-pressed="false">Sea days</button>
          <button type="button" class="topic-pill" data-topic="wifi" aria-pressed="false">Internet</button>
          <button type="button" class="topic-pill" data-topic="families" aria-pressed="false">Families</button>
          <button type="button" class="topic-pill" data-topic="drinkPackages" aria-pressed="false">Drink packages</button>
        </div>
      </div>
    </section>
    <section class="seo-details" id="why-seadays-cruise-blog" aria-labelledby="seo-blog-heading">
      <details id="blogSeoDetails">
        <summary>
          <div class="seo-details-summary-inner">
            <h2 class="seo-details-summary-heading" id="seo-blog-heading">Why the SeaDays cruise blog is different</h2>
            <p class="seo-details-summary-tagline">Independent cruise tips, ship guides, and port planning—written for real itineraries, not brochures.</p>
            <p class="seo-details-summary-lede">Looking for trustworthy <strong>cruise tips</strong>, <strong>first-time cruise</strong> help, <strong>Mediterranean cruise</strong> and <strong>Caribbean cruise</strong> ideas, or honest answers on <strong>cruise cabins</strong>, <strong>drink packages</strong>, and <strong>sea days</strong>? This hub connects planning advice with our <a href="/ships/">cruise ships directory</a> and <a href="/ports/">cruise ports</a> guides so you can compare lines, shore time, and onboard rhythm before you book.</p>
            <div class="seo-details-expand-wrap">
              <button type="button" class="seo-details-round-btn" id="blogSeoExpandBtn" aria-expanded="false" aria-controls="blogSeoDetails">
                <svg class="seo-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
              </button>
              <span class="seo-details-expand-hint">Tap to read more</span>
            </div>
          </div>
        </summary>
        <div class="seo-details-body">
          <h3>Plan smarter cruises with expert guides</h3>
          <p>This blog is written for people who want more than a brochure: honest trade-offs between cabin types, realistic sea-day routines, drink-package math, embarkation-day pacing, and what actually happens if you miss the ship in port. Every article is designed to be useful before you book, while you pack, and on the morning of sailing when small decisions compound.</p>
          <p>We connect ideas across topics. When you read about <a href="/ships/">cruise ships and major lines</a>, you can cross-check itineraries against our <a href="/ports/">ports and destinations hub</a> to see whether your sailing favors short port calls, overnight stays, or scenic sea days. That pairing—ship plus geography—is how experienced cruisers avoid feeling rushed on land or bored at sea.</p>
          <h3>Topics we cover (and how to use the filters)</h3>
          <p>Use the topic pills above the article grid to narrow <strong>first-time cruise</strong> basics, <strong>budget cruise</strong> trade-offs, <strong>luxury cruise</strong> value questions, <strong>cruise packing</strong> lists, <strong>balcony vs inside cabins</strong>, <strong>shore excursions</strong> and port days, <strong>Wi‑Fi and remote work at sea</strong>, <strong>family cruises</strong>, and <strong>beverage package</strong> math. Posts mix short explainers with deeper guides so you can skim for decisions or read end-to-end.</p>
          <h3>SeaDays tools behind the articles</h3>
          <p>SeaDays is a cruise companion app with live-friendly features for tracking trips, exploring ships, and browsing ports. The blog highlights concepts you will also find inside the product, but nothing here sits behind a paywall: the goal is search-quality guidance that stands alone in your browser.</p>
          <p>If you are new to cruising, start with first-timer explainers and packing lists below. If you are comparing lines for a family, filter by cabins, dining, and kid-friendly tips—then validate against your target region on the <a href="/ports/">ports</a> page. Cruisers comparing <strong>European cruises</strong>, <strong>Alaska cruises</strong>, or <strong>river vs ocean</strong> routes can use the same hub to stress-test marketing claims against itinerary shape and time ashore.</p>
        </div>
      </details>
    </section>
    <div class="container">
      <div class="blog-grid" id="blogGrid">${cards.join('\n')}</div>
    </div>
    ${getSiteFooterHtml()}
  </div>
  <script>
    (function(){var sf=document.getElementById('starfield');if(sf){for(var i=0;i<40;i++){var s=document.createElement('div');s.className='star';s.style.left=Math.random()*100+'%';s.style.top=Math.random()*100+'%';s.style.animationDelay=Math.random()*3+'s';sf.appendChild(s);}}})();
  </script>
  <script>
  (function(){
    var grid = document.getElementById('blogGrid')
    var search = document.getElementById('blogSearch')
    var searchBtn = document.getElementById('blogSearchBtn')
    var hint = document.getElementById('resultsHint')
    var filters = document.getElementById('topicFilters')
    if(!grid || !search || !filters) return

    var cards = Array.prototype.slice.call(grid.querySelectorAll('.article-card'))

    var seoD = document.getElementById('blogSeoDetails')
    var seoB = document.getElementById('blogSeoExpandBtn')
    if(seoD && seoB){
      function syncSeoBtn(){
        var open = seoD.open
        seoB.setAttribute('aria-expanded', open ? 'true' : 'false')
        seoB.setAttribute('aria-label', open ? 'Section expanded' : 'Read more about this blog')
      }
      seoB.addEventListener('click', function(e){
        e.preventDefault()
        e.stopPropagation()
        seoD.open = true
        syncSeoBtn()
        try { seoD.querySelector('.seo-details-body') && seoD.querySelector('.seo-details-body').scrollIntoView({ behavior: 'smooth', block: 'nearest' }) } catch(x) {}
      })
      seoD.addEventListener('toggle', syncSeoBtn)
      syncSeoBtn()
    }

    var activeTopic = '__all__'
    var topicRules = {
      __all__: [],
      firstTimers: ['first time', 'beginner', 'new cruise', 'first-timer'],
      budget: ['budget', 'cheap', 'save', 'money', 'worth it'],
      luxury: ['luxury', 'suite', '$', 'premium'],
      packing: ['pack', 'packing', 'luggage', 'checklist'],
      cabins: ['cabin', 'stateroom', 'balcony', 'inside', 'suite'],
      ports: ['port', 'shore', 'excursion', 'destination', 'embarkation'],
      seaDays: ['sea day', 'at sea'],
      wifi: ['wifi', 'internet', 'remote work', 'work remotely'],
      families: ['family', 'kids', 'teen', 'infant', 'multi-generational'],
      drinkPackages: ['drink package', 'beverage', 'cocktail', 'alcohol']
    }

    function setPressed(active){
      Array.prototype.slice.call(filters.querySelectorAll('button.topic-pill')).forEach(function(b){
        b.setAttribute('aria-pressed', String(b.getAttribute('data-topic') === active))
      })
    }

    function cardText(card){
      var t = ''
      var title = card.querySelector('.article-card-title')
      var ex = card.querySelector('.article-card-excerpt')
      if(title && title.textContent) t += title.textContent + ' '
      if(ex && ex.textContent) t += ex.textContent
      return t.toLowerCase()
    }

    function matchesTopic(text, topic){
      var rules = topicRules[topic] || []
      if(topic === '__all__' || rules.length === 0) return true
      return rules.some(function(k){ return text.includes(k) })
    }

    function apply(){
      var q = (search.value || '').trim().toLowerCase()
      var visible = 0
      cards.forEach(function(card){
        var text = cardText(card)
        var ok = true
        if(q) ok = ok && text.includes(q)
        ok = ok && matchesTopic(text, activeTopic)
        card.style.display = ok ? '' : 'none'
        if(ok) visible++
      })
      if(hint) hint.textContent = visible ? (visible + ' posts') : 'No matches'
    }

    filters.addEventListener('click', function(e){
      var btn = e.target && e.target.closest && e.target.closest('button[data-topic]')
      if(!btn) return
      activeTopic = btn.getAttribute('data-topic') || '__all__'
      setPressed(activeTopic)
      apply()
    })
    search.addEventListener('input', apply)
    search.addEventListener('keydown', function(e){ if(e.key==='Enter'){ e.preventDefault(); apply() } })
    if(searchBtn) searchBtn.addEventListener('click', apply)
    apply()
  })();
  </script>
  ${RUNTIME_GUARD_SCRIPT}
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Post-build validation
// ---------------------------------------------------------------------------

/**
 * Single HTTP request, returns status code or 0 on error/timeout.
 * Used by httpCheck; not called directly.
 */
function httpRequest(url, method, { useRange = false } = {}) {
  return new Promise((resolve) => {
    try {
      const lib = require('https');
      const headers = {
        'User-Agent': 'SeadaysBlogValidator/1.0 (+https://seadays.app)',
        Accept: 'image/*,*/*;q=0.8',
      };
      if (method === 'GET' && useRange) headers.Range = 'bytes=0-0';
      const req = lib.request(url, { method, timeout: 12000, headers }, (res) => {
        resolve(res.statusCode || 0);
        res.resume();
      });
      req.on('error', () => resolve(0));
      req.on('timeout', () => { req.destroy(); resolve(0); });
      req.end();
    } catch {
      resolve(0);
    }
  });
}

function isHttpOkStatus(status) {
  return status === 200 || status === 206 || status === 304;
}

/**
 * Check URL reachability with HEAD→GET fallback (plain GET, no Range — some
 * gateways return 400 for ranged requests on public storage).
 */
async function httpCheck(url, maxRetries = 2) {
  let lastStatus = await httpRequest(url, 'HEAD');
  if (isHttpOkStatus(lastStatus)) return 200;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastStatus = await httpRequest(url, 'GET', { useRange: false });
    if (isHttpOkStatus(lastStatus)) return 200;
    if (attempt < maxRetries) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  return lastStatus;
}

/**
 * Post-build validation: scans every generated HTML file.
 *
 * Hard violations (FAIL build):
 *   - CDN proxy URL (cdn.seadays.app) in any img src
 *   - SVG used as a card image src
 *   - Nested <a> tags (invalid HTML)
 *   - Supabase storage image URL that returns non-200 on GET (after HEAD may fail
 *     with 400/405 on custom domains — httpCheck falls back to ranged GET)
 *
 * Warnings only (NEVER fail build):
 *   - External image usage (data-img-type="external") — allowed, just noted
 *   - Fallback image usage (data-img-type="fallback") — article had no real image
 *   - Cards with no thumbnail (article has truly no image at all)
 */
async function runPostBuildValidation(blogDir, repoRoot, articles, seoShips = [], seoPorts = []) {
  console.log('\n[validate] Running post-build validation...');

  const violations = [];
  const warnings   = [];

  const filesToScan = [
    path.join(blogDir, 'index.html'),
    path.join(repoRoot, 'index.html'),
    path.join(repoRoot, 'ships', 'index.html'),
    path.join(repoRoot, 'ports', 'index.html'),
  ];
  for (const a of articles) {
    filesToScan.push(path.join(blogDir, a.slug, 'index.html'));
  }
  if (seoShips.length) {
    filesToScan.push(path.join(repoRoot, 'ships', seoShips[0].slug, 'index.html'));
  }
  if (seoPorts.length) {
    filesToScan.push(path.join(repoRoot, 'ports', seoPorts[0].slug, 'index.html'));
  }

  const allStorageUrls = new Set();
  let totalCards    = 0;
  let cardsWithImg  = 0;
  let externalCount = 0;
  let fallbackCount = 0;

  for (const filePath of filesToScan) {
    if (!fs.existsSync(filePath)) continue;
    const html    = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(repoRoot, filePath);

    // VIOLATION: CDN proxy URLs in <img src>
    for (const m of html.matchAll(/<img\b[^>]*src="([^"]*cdn\.seadays\.app[^"]*)"[^>]*>/gi)) {
      violations.push(`CDN in img [${relPath}]: ${m[1].slice(0, 100)}`);
    }

    // VIOLATION: SVG in <img src>
    for (const m of html.matchAll(/<img\b[^>]*src="([^"]*\.svg[^"]*)"[^>]*>/gi)) {
      violations.push(`SVG in img [${relPath}]: ${m[1].slice(0, 100)}`);
    }

    // VIOLATION: nested <a> tags
    if (/<a\b[^>]*>(?:[^<]|<(?!\/a\b))*<a\b/i.test(html)) {
      violations.push(`Nested <a> tags detected [${relPath}]`);
    }

    // Collect Supabase storage URLs for HTTP reachability check
    for (const m of html.matchAll(/<img\b[^>]*src="(https:\/\/auth\.seadays\.app\/storage\/[^"]+)"[^>]*>/gi)) {
      allStorageUrls.add(m[1]);
    }

    // WARNING: external images (allowed but logged)
    const extImgs = [...html.matchAll(/<img\b[^>]*data-img-type="external"[^>]*>/gi)];
    if (extImgs.length) externalCount += extImgs.length;

    // WARNING: fallback images (article had no real thumbnail)
    const fbImgs = [...html.matchAll(/<img\b[^>]*data-img-type="fallback"[^>]*>/gi)];
    if (fbImgs.length) fallbackCount += fbImgs.length;

    // INFO: card coverage stats on blog/index.html
    if (relPath.replace(/\\/g, '/').endsWith('blog/index.html')) {
      totalCards   = (html.match(/class="article-card"/g) || []).length;
      cardsWithImg = (html.match(/class="article-card-image\b/g) || []).length;
      if (cardsWithImg < totalCards) {
        warnings.push(`${totalCards - cardsWithImg}/${totalCards} cards missing thumbnails [${relPath}]`);
      }
    }
  }

  // HTTP 200 reachability for Supabase storage URLs (with retry + GET fallback)
  const uniqueStorageUrls = [...allStorageUrls];
  console.log(`[validate] HTTP-checking ${uniqueStorageUrls.length} Supabase storage URLs (with retry)...`);
  let httpOk = 0;
  for (const url of uniqueStorageUrls) {
    const checkUrl = normalizeAuthStoragePublicUrl(url);
    if (checkUrl !== url) {
      warnings.push(
        `Repaired missing bucket in img src for HTTP check (re-run generator to fix HTML): ${url.slice(0, 120)}…`
      );
    }
    const status = await httpCheck(checkUrl);
    if (status === 200) {
      httpOk++;
    } else {
      violations.push(`HTTP ${status} after retries [${checkUrl.slice(0, 220)}]`);
    }
  }

  // Emit non-fatal warnings
  if (externalCount)  console.warn(`  [warn] ${externalCount} external image(s) used — allowed, prefer Supabase storage`);
  if (fallbackCount)  console.warn(`  [warn] ${fallbackCount} fallback image(s) used — articles have no thumbnail in DB`);
  for (const w of warnings) console.warn(`  [warn] ${w}`);

  if (violations.length > 0) {
    console.error('\n[validate] ✗ BUILD VIOLATIONS:');
    for (const v of violations) console.error(`  ✗ ${v}`);
    throw new Error(
      `Post-build validation failed with ${violations.length} violation(s). See above.`
    );
  }

  console.log(
    `[validate] ✓ Passed. Cards: ${cardsWithImg}/${totalCards} with images. ` +
    `Storage URLs: ${httpOk}/${uniqueStorageUrls.length} OK. ` +
    `External: ${externalCount}. Fallback: ${fallbackCount}.`
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const repoRoot = path.join(__dirname, '..');
  const mode = parseGenerateMode(process.argv);
  validateTargetedOnlyMode(mode);
  const targetedOnly = isTargetedCatalogueMode(mode);
  const { shouldPreserveGlobalSiteArtifacts } = require('./lib/portsRegenScope');
  const preserveGlobalSite = shouldPreserveGlobalSiteArtifacts(mode, { targetedOnly });
  if (preserveGlobalSite) {
    console.log('[generateBlogs] banner-only ports scope: preserving blog/, ads.txt, sitemap.xml');
  }
  console.log(`[generateBlogs] generation mode: ${mode.label}${targetedOnly ? ` (targeted: ${mode.onlySlugs.join(', ')})` : ''}`);
  if (mode.sitemapOnly) {
    writeSitemapSnapshotFromDisk(repoRoot);
    console.log('Done.');
    return;
  }

  if (!process.env.SUPABASE_ANON_KEY) {
    console.warn('[generateBlogs] SUPABASE_ANON_KEY not set. Skipping blog fetch; ships/ports SEO will be generated from the local dataset only.');
  }

  const blogDir = path.join(repoRoot, 'blog');

  imageStats.uploaded = 0;
  imageStats.removed = 0;
  imageQualityStats.supabase = 0;
  imageQualityStats.external = 0;
  imageQualityStats.fallback = 0;
  externalChecksCount = 0;
  externalCheckCache.clear();
  base64UrlCache.clear();
  let data = { articles: [] };
  let featuredSlugs = [];
  if (mode.blogs) {
    console.log('Fetching articles from Supabase...');
    [data, featuredSlugs] = await Promise.all([
      fetchArticles(),
      fetchBlogFeaturedSlugs(),
    ]);
  } else {
    console.log('[generateBlogs] skipping CMS article fetch');
  }
  const canonicalRedirects = loadBlogCanonicalMap(repoRoot);
  const overrideMetaBySlug = loadBlogOverrideMeta(repoRoot);
  const blogCorrections = loadBlogArticleCorrections(repoRoot);
  const reviewedRecommendations = mode.blogs
    ? loadReviewedRecommendations(repoRoot, canonicalRedirects, blogCorrections, overrideMetaBySlug)
    : new Map();
  const renderedBlogSlugs = new Set();
  const rawArticles = data.articles;
  const existingBlogSlugs = listPublishedBlogSlugsForSitemap(repoRoot);
  const skipBlogRewrite = !mode.blogs || (rawArticles.length === 0 && existingBlogSlugs.length > 0);
  if (rawArticles.length === 0 && !skipBlogRewrite) {
    console.log('No published articles found. Creating empty blog structure.');
  }
  if (mode.blogs && skipBlogRewrite && rawArticles.length === 0 && existingBlogSlugs.length > 0) {
    console.warn(
      `[generateBlogs] CMS returned 0 articles but ${existingBlogSlugs.length} posts exist on disk; preserving blog HTML.`
    );
  }

  // The feed is newest first. Keep one owner per route, never invent a
  // duplicate -1 page or include a retired redirect in navigation.
  const seenSlugs = new Set();
  const articles = [];
  for (const a of rawArticles) {
    const slug = a.slug;
    if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new Error('Missing or invalid website article slug');
    }
    if (seenSlugs.has(slug) || isBlogCanonicalRedirectSlug(slug, repoRoot)) continue;
    seenSlugs.add(slug);
    const meta = overrideMetaBySlug[slug];
    articles.push({
      ...a,
      slug,
      ...(meta?.reviewedReadTime && meta.readMins && { readTime: meta.readMins }),
      ...(meta?.finalBody && {
        title: meta.title || a.title,
        excerpt: meta.description || a.excerpt,
        readTime: meta.readMins || a.readTime,
      }),
    });
  }
  articles.sort(compareBlogRecency);
  if (skipBlogRewrite && articles.length === 0) {
    const stubs = loadArticleStubsFromDisk(repoRoot);
    articles.push(...stubs);
    console.log(`[generateBlogs] loaded ${stubs.length} on-disk article stubs for related cards and sitemap lastmod`);
  }

  console.log('Merging thumbnail payloads for articles missing hero/thumbnail...');
  if (mode.blogs && articles.length) {
    await mergePortsideThumbnailsIntoArticles(articles);
  }

  const portGeoRows = mode.ports ? await fetchPortGeoRows() : [];
  const appRoot = getAppRepoRoot();
  const portSlugToReviewKey = buildPortSlugToReviewKeyMap(
    appRoot,
    Array.isArray(APP_ALL_PORTS) && APP_ALL_PORTS.length ? APP_ALL_PORTS : FALLBACK_PORT_GRID,
  );

  const cruiseContentOverrides = loadLandingCruiseContentOverrides();
  const overrideShipCount = Object.keys(cruiseContentOverrides.ships || {}).length;
  const overridePortCount = Object.keys(cruiseContentOverrides.ports || {}).length;
  if (overrideShipCount || overridePortCount) {
    console.log(
      `[generateBlogs] landing cruise content overrides: ${overrideShipCount} ships, ${overridePortCount} ports`
    );
  }

  const fullShipRawList = (Array.isArray(APP_ALL_SHIPS) && APP_ALL_SHIPS.length ? APP_ALL_SHIPS : FALLBACK_SHIP_GRID).map((s) => {
    const slug = String(s.slug || '').trim() || slugify(s.name || 'ship');
    const base = {
      id: slug,
      slug,
      name: s.name || slug,
      cruise_line: s.cruiseLine || 'Major cruise line',
      lineId: s.lineId || '',
      description: s.description || '',
      highlights: [],
      shipClass: s.shipClass || '',
      capacity: s.capacity,
      capacityMax: s.capacityMax,
      capacityBasis: s.capacityBasis,
      crew: s.crew,
      yearBuilt: s.yearBuilt,
      tonnage: s.tonnage,
      length: s.length,
      beam: s.beam,
      status: s.status || 'active',
      appId: s.appId || '',
    };
    return applyShipContentOverride(base, cruiseContentOverrides.ships[slug]);
  }).filter((s) => !s.status || s.status === 'active');

  const fullPortRawList = (Array.isArray(APP_ALL_PORTS) && APP_ALL_PORTS.length ? APP_ALL_PORTS : FALLBACK_PORT_GRID).map((p) => {
    const slug = String(p.slug || '').trim() || slugify(p.name || 'port');
    const country = p.country || '';
    const label = String(p.name || '').trim();
    const portName = country && label.toLowerCase().endsWith(`, ${String(country).toLowerCase()}`)
      ? label.slice(0, -2 - String(country).length).trim()
      : label || slug;
    const base = {
      id: slug,
      slug,
      portName,
      country,
      region: p.region || '',
      description: '',
      highlights: [],
    };
    return applyPortContentOverride(base, cruiseContentOverrides.ports[slug]);
  });

  const seoShips = generatedShips(buildSeoShipRecords(fullShipRawList));
  const seoPorts = buildSeoPortRecords(fullPortRawList);
  applyPortGeoFromApiRows(seoPorts, portGeoRows, portSlugToReviewKey);

  const shipSlugSet = new Set(seoShips.map((s) => String(s.slug || '').trim()).filter(Boolean));
  const portSlugSet = new Set(seoPorts.map((p) => String(p.slug || '').trim()).filter(Boolean));
  assertOnlySlugsResolvable(mode, shipSlugSet, portSlugSet);

  const publicGuides = (mode.ships || mode.ports)
    ? ensurePublicPortGuides(repoRoot, appRoot)
    : (loadPublicPortGuidesFile(repoRoot) || { byAppPortId: {} });
  const slugToAppPortId = buildSlugToAppPortIdMap(
    seoPorts,
    portSlugToReviewKey,
    publicGuides.byAppPortId || {}
  );
  const stage68SlugMapPath = process.env.STAGE68_PUBLICATION_SLUG_MAP;
  if (stage68SlugMapPath && fs.existsSync(stage68SlugMapPath)) {
  Object.assign(slugToAppPortId, JSON.parse(fs.readFileSync(stage68SlugMapPath, 'utf8')));
  }
  const passengerEditorialLandingSlugs = collectPassengerEditorialLandingSlugs(publicGuides);
  const terminalsPayload = loadPublicPortTerminals(repoRoot);
  const knownAffiliatePortIds = (mode.ships || mode.ports) ? loadKnownAffiliatePortIds(appRoot) : new Set();
  const viatorConfig = mode.ports ? getViatorConfigFromEnv() : { configured: false };
  if (mode.ports && !viatorConfig.configured) {
    console.warn(
      '[generateBlogs] VIATOR_AFFILIATE_PID/MCID not set — Bookable Experiences CTA will deep-link to app download until configured.'
    );
  }
  if (mode.ships || mode.ports) {
    console.log(
      `[generateBlogs] public port guides: ${Object.keys(publicGuides.byAppPortId || {}).length}; terminals ports: ${Object.keys(terminalsPayload.byPortId || {}).length}`
    );
  }

  const spOpts = {
    baseUrl: BASE_URL,
    defaultImage: DEFAULT_FAVICON,
    indexStyles: INDEX_STYLES,
    runtimeGuardScript: RUNTIME_GUARD_SCRIPT,
    appRoot,
    slugToAppPortId,
    knownAffiliatePortIds,
  };

  fs.mkdirSync(blogDir, { recursive: true });
  fs.mkdirSync(path.join(repoRoot, 'ships'), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, 'ports'), { recursive: true });

  /** Ensure ship/port related cards keep real thumbs (CMS fields or prior blog HTML). */
  function withRelatedCardImages(blogArticles) {
    return (Array.isArray(blogArticles) ? blogArticles : []).map((a) => {
      if (!a || !a.slug) return a;
      if (pickArticleImage(a)) return a;
      const blogPath = path.join(repoRoot, 'blog', a.slug, 'index.html');
      if (!fs.existsSync(blogPath)) return a;
      const fromHtml = extractArticleCardImageFromHtml(fs.readFileSync(blogPath, 'utf8'));
      if (!fromHtml) return a;
      return {
        ...a,
        thumbnailUrl: a.thumbnailUrl || fromHtml,
        heroImageUrl: a.heroImageUrl || fromHtml,
        ogImage: a.ogImage || fromHtml,
      };
    });
  }

  if (mode.ships) {
  enrichSeoShipsForDirectoryIndex(seoShips, { repoRoot });
  let shipsWritten = 0;
  for (const ship of seoShips) {
    if (!shouldWriteShipDetail(mode, ship.slug)) continue;
    const dir = path.join(repoRoot, 'ships', ship.slug);
    fs.mkdirSync(dir, { recursive: true });
    const relShips = pickRelatedShips(seoShips, ship, 5);
    const destPorts = pickPortsForShipPage(seoPorts, ship, 5);
    const tokens = [
      ship.name,
      ship.slug,
      ship.cruise_line,
      ship.shipClass,
      'cruise ship',
      ...ship.name.split(/\s+/).filter((w) => w.length > 3),
    ];
    const blogs = withRelatedCardImages(pickBlogArticlesForEntity(articles, tokens, 6));
    fs.writeFileSync(path.join(dir, 'index.html'), buildShipDetailHtml(ship, relShips, destPorts, blogs, spOpts), 'utf8');
    shipsWritten += 1;
  }
  if (targetedOnly) {
    console.log(`[generateBlogs] targeted ship detail pages written: ${shipsWritten}`);
  }
  }
  const unpublishedPortSlugs = new Set();
  const skipPortDetailWrites = process.env.SEADAYS_PORTS_INDEX_ONLY === '1';
  if (skipPortDetailWrites && mode.ports) {
    console.log('[generateBlogs] SEADAYS_PORTS_INDEX_ONLY=1 — skipping port detail HTML writes');
  }
  if (mode.ports && !skipPortDetailWrites) {
  const reviewedArticles = loadDirectoryArticleStubs(repoRoot, { canonicalOnly: true });
  const portArticles = articles.filter(article => !isBlogCanonicalRedirectSlug(article.slug, repoRoot));
  let portsWritten = 0;
  for (const port of seoPorts) {
    if (!shouldWritePortDetail(mode, port.slug)) continue;
    if (unpublishedPortSlugs.has(port.slug)) {
      const orphan = path.join(repoRoot, 'ports', port.slug);
      if (fs.existsSync(orphan)) fs.rmSync(orphan, { recursive: true, force: true });
      continue;
    }
    // Browse-hidden aliases: publish as noindex redirects (written after orphan cleanup).
    const standaloneAliasSlugs = new Set(
      String(process.env.STAGE68_PUBLICATION_STANDALONE_ALIAS_SLUGS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    if (
      getAliasRedirectTarget(port.slug) &&
      !standaloneAliasSlugs.has(port.slug) &&
      !passengerEditorialLandingSlugs.has(port.slug)
    ) {
      continue;
    }
    const dir = path.join(repoRoot, 'ports', port.slug);
    fs.mkdirSync(dir, { recursive: true });
    const relPorts = pickRelatedPorts(seoPorts, port, 5);
    const destShips = pickShipsForPortPage(seoShips, port, 4);
    const pool = Object.hasOwn(reviewedPortReading, port.slug) ? reviewedArticles : portArticles;
    const blogs = withRelatedCardImages(pickBlogArticlesForEntity(pool, port, 3));
    const appPortId = slugToAppPortId[port.slug] || '';
    const portGuide = (appPortId && publicGuides.byAppPortId[appPortId]) || null;
    const portTerminals = (appPortId && terminalsPayload.byPortId[appPortId]) || [];
    const affiliate = resolvePortAffiliateCta(
      { ...port, appPortId },
      {
        appRoot,
        slugToAppPortId,
        knownPortIds: knownAffiliatePortIds,
        destinationLabel: port.name,
        config: viatorConfig,
      }
    );
    if (portGuide && Array.isArray(portGuide.climate?.bestMonths) && portGuide.climate.bestMonths.length) {
      port.popularMonths = portGuide.climate.bestMonths;
    }
    if (portGuide?.portInfo?.description && !port.description) {
      port.description = portGuide.portInfo.description;
    }
    port.hasBookableExperiences = Boolean(affiliate.show);
    assertTargetedPortAffiliateWritable(mode, affiliate, port.slug);
    const outPath = path.join(dir, 'index.html');
    let portHtml = buildPortDetailHtml(port, relPorts, destShips, blogs, {
      ...spOpts,
      portGuide,
      portTerminals,
      affiliate,
    });
    if (fs.existsSync(outPath)) {
      const { mergePublishedPortHtmlPreservation } = require('./lib/publishedPortHtmlPreserve');
      const { isBannerOnlyPortsRegenScope } = require('./lib/portsRegenScope');
      // FAQ clip-keep is CI banner-only catalogue regen only — not `--only=` FAQ/content refreshes.
      const bannerOnlyFaqPreserve = isBannerOnlyPortsRegenScope();
      portHtml = mergePublishedPortHtmlPreservation(portHtml, fs.readFileSync(outPath, 'utf8'), {
        affiliate,
        portGuide,
        bannerOnlyFaqPreserve,
        refreshRelatedReading: !bannerOnlyFaqPreserve,
        keepCatalogueTeasers: !targetedOnly && !mode.blogs && !mode.ships,
      });
    }
    fs.writeFileSync(outPath, portHtml, 'utf8');
    portsWritten += 1;
  }
  if (targetedOnly) {
    console.log(`[generateBlogs] targeted port detail pages written: ${portsWritten}`);
  }
  }

  if (mode.allowOrphanCleanup) {
    console.log('[generateBlogs] running destructive orphan catalogue cleanup (--allow-orphan-cleanup)');
    removeOrphanShipPortDirectories(repoRoot, seoShips, seoPorts);
  } else {
    console.log('[generateBlogs] skipping orphan catalogue cleanup');
  }
  if (mode.ports && !targetedOnly) {
    const portRedirects = writePortSeoRedirectPages(repoRoot, seoPorts, {
      passengerEditorialLandingSlugs,
    });
    console.log(
      `[generateBlogs] port SEO redirects: standalone=${portRedirects.standaloneCount} aliases=${portRedirects.aliasCount}`
    );
  }

  async function buildFeaturedGuideCardsHtml(featuredArticles, keyPrefix) {
    const safe = Array.isArray(featuredArticles) ? featuredArticles : [];
    const out = [];
    for (let i = 0; i < safe.length; i++) {
      const a = safe[i];
      if (!a || !a.slug) continue;
      // Featured index cards must use stable public images (never expiring signed URLs).
      const { url: imgUrl, source, type } = await pickCardImage(a, `${keyPrefix}-${i}`, {
        stablePublicOnly: true,
      });
      logImageResolution(a, source, type, imgUrl);
      const imgTag = buildImgTag(imgUrl, source, type, a.title || 'SeaDays guide', 'guide-card-image', { width: 420, height: 240 });
      out.push(
        `<a class="guide-card" href="${blogRelPath(escapeHtml(a.slug))}">` +
          `${imgTag}` +
          `<div class="guide-card-body">` +
            `<p class="guide-card-title">${escapeHtml(a.title || 'SeaDays guide')}</p>` +
            `<p class="guide-card-meta">Read in the SeaDays blog</p>` +
          `</div>` +
        `</a>`
      );
    }
    return out.join('\n');
  }

  function pickShipGuideArticles() {
    const lineGroups = new Map();
    for (const ship of seoShips) {
      const line = String(ship.cruise_line || '').trim();
      if (!line) continue;
      if (!lineGroups.has(line)) lineGroups.set(line, []);
      lineGroups.get(line).push(ship);
    }
    const linePills = [...lineGroups.entries()]
      .map(([line, list]) => ({ line, count: list.length }))
      .sort((a, b) => b.count - a.count || a.line.localeCompare(b.line));
    const topLineTokens = linePills.slice(0, 6).map((x) => x.line);
    return pickBlogArticlesForEntity(articles, ['cruise ships', 'cruise lines', ...topLineTokens], 6).slice(0, 6);
  }

  function pickPortGuideArticles() {
    const regionGroups = new Map();
    for (const port of seoPorts) {
      const region = String(port.region || '').trim() || 'Other';
      if (!regionGroups.has(region)) regionGroups.set(region, []);
      regionGroups.get(region).push(port);
    }
    const regionPills = [...regionGroups.entries()]
      .map(([region, list]) => ({ region, count: list.length }))
      .sort((a, b) => (b.count - a.count) || a.region.localeCompare(b.region));
    const topRegionTokens = regionPills.slice(0, 8).map((x) => x.region);
    return pickBlogArticlesForEntity(articles, ['cruise ports', 'shore days', ...topRegionTokens], 6).slice(0, 6);
  }

  if (mode.ships && !targetedOnly) {
    enrichSeoShipsForDirectoryIndex(seoShips, { repoRoot });
    const shipGuideCardsHtml = await buildFeaturedGuideCardsHtml(pickShipGuideArticles(), 'ship-guide');
    fs.writeFileSync(
      path.join(repoRoot, 'ships', 'index.html'),
      replaceSignedStorageImgSrcInHtml(
        buildShipsIndexHtml({ ships: directoryShips(seoShips, repoRoot), articles, featuredGuideCardsHtml: shipGuideCardsHtml })
      ),
      'utf8'
    );
  }
  if (mode.ports && !targetedOnly) {
    applyHasBookableExperiencesToSeoPorts(seoPorts, {
      appRoot,
      slugToAppPortId,
      knownAffiliatePortIds,
      viatorConfig,
    });
    const portGuideCardsHtml = resolvePortsDirectoryFeaturedGuideCardsHtml({
      repoRoot,
      seoPorts,
    });
    writePortsDirectoryIndexFromCatalogue({
      repoRoot,
      seoPorts,
      slugToAppPortId,
      publicGuidesByAppPortId: publicGuides.byAppPortId || {},
      featuredGuideCardsHtml: portGuideCardsHtml,
      indexStyles: PORTS_DIRECTORY_PAGE_SHELL_STYLES,
      analyticsHeadHtml: getAnalyticsHeadHtml(),
      runtimeGuardScript: buildDirectoryRuntimeImageGuardScript(),
      baseUrl: BASE_URL,
      defaultFavicon: DEFAULT_FAVICON,
      transformHtml: replaceSignedStorageImgSrcInHtml,
    });
  }
  if (mode.ships || mode.ports) {
    const shipCount = targetedOnly
      ? mode.onlySlugs.filter((s) => shipSlugSet.has(s)).length
      : mode.ships
        ? seoShips.length
        : 0;
    const portCount = targetedOnly
      ? mode.onlySlugs.filter((s) => portSlugSet.has(s)).length
      : mode.ports
        ? seoPorts.length
        : 0;
    console.log(
      `  wrote ${shipCount} ship + ${portCount} port detail pages${targetedOnly ? ' (targeted --only=)' : ' + indexes'}`
    );
  }

  if (!skipBlogRewrite) {
  for (const article of articles) sanitizeArticleCopy(article);
  const recommendationCandidates = articles.filter(({ slug }) =>
    !/-1$/.test(slug) && !canonicalRedirects[slug] && !blogCorrections.slugRenames[slug] &&
    !Object.hasOwn(blogCorrections.retiredRecommendations, slug)
  ).sort((a, b) => compareBlogRecency(a, b) || a.slug.localeCompare(b.slug));
  for (let i = 0; i < articles.length; i++) {
    const article = articles[i];
    const sourceSlug = article.slug;
    const publishSlug = resolveBlogPublishSlug(sourceSlug, blogCorrections);
    const titleOverride = blogCorrections.titleBySourceSlug[sourceSlug] || '';
    const full = await fetchFullArticle(article);
    article.content = full.content;
    article.structuredContent = full.structuredContent;
    // Backfill thumbnail/hero from full article detail if the summary omitted them or
    // only returned a gradient SVG placeholder.
    if ((!article.thumbnailUrl || isGradientSvgDataUrl(article.thumbnailUrl)) && full.thumbnailUrl && !isGradientSvgDataUrl(full.thumbnailUrl))
      article.thumbnailUrl = full.thumbnailUrl;
    if ((!article.heroImageUrl || isGradientSvgDataUrl(article.heroImageUrl)) && full.heroImageUrl && !isGradientSvgDataUrl(full.heroImageUrl))
      article.heroImageUrl = full.heroImageUrl;
    sanitizeArticleCopy(article);
    let bodyHtml = await getArticleBodyHtml(article);
    // Store processed bodyHtml so pickCardImage/extractFirstRasterImageFromContent
    // can scan it for raster images when heroImageUrl/thumbnailUrl is absent or SVG-only.
    article._processedBodyHtml = bodyHtml;
    const prev = i > 0 ? articles[i - 1] : null;
    const next = i < articles.length - 1 ? articles[i + 1] : null;
    const recommendations = reviewedRecommendations.get(publishSlug);
    const previousSchema = reviewedPresentation(article, recommendations, overrideMetaBySlug[sourceSlug]);
    const more = recommendations ? [] : selectMoreToReadArticles(article, recommendationCandidates, 12);
    bodyHtml = prepareBlogBodyForRender(article, bodyHtml, recommendationCandidates, more, seoPorts, seoShips, repoRoot, recommendations);
    const sameTagArticles = recommendations ? [] : findSameTagArticles(article, recommendationCandidates, 6);
    const generated = replaceSignedStorageImgSrcInHtml(
      await buildArticleHtml(article, bodyHtml, prev, next, more, sameTagArticles, {
        publishSlug,
        sourceSlug,
        titleOverride,
        recommendations,
      })
    );
    const html = preserveReviewedLayout(previousSchema, recommendations, generated);
    const articleDir = path.join(blogDir, publishSlug);
    const indexPath = path.join(articleDir, 'index.html');
    const redirectPath = path.join(blogDir, publishSlug + '.html');
    fs.mkdirSync(articleDir, { recursive: true });
    fs.writeFileSync(indexPath, html, 'utf8');
    renderedBlogSlugs.add(publishSlug);
    writeBlogRedirect(redirectPath, buildRedirectPage(publishSlug));
    if (publishSlug !== sourceSlug) {
      const stub = buildBlogDuplicateRedirectHtml(publishSlug, titleOverride || article.title || publishSlug);
      const legacyDir = path.join(blogDir, sourceSlug);
      fs.mkdirSync(legacyDir, { recursive: true });
      writeBlogRedirect(path.join(legacyDir, 'index.html'), stub);
      writeBlogRedirect(path.join(blogDir, sourceSlug + '.html'), stub);
      console.log(`  redirect blog/${sourceSlug}/ → /blog/${publishSlug}/`);
    }
    const sizeBytes = Buffer.byteLength(html, 'utf8');
    const sizeKb = Math.round(sizeBytes / 1024);
    if (sizeBytes > SIZE_WARN_KB * 1024) {
      console.warn(`  [warn] blog/${article.slug}/index.html is ${sizeKb}KB (over ${SIZE_WARN_KB}KB threshold)`);
    }
    console.log(`  wrote blog/${article.slug}/index.html (${sizeKb}KB)`);
    console.log(`  wrote blog/${article.slug}.html (redirect)`);
  }

  if (featuredSlugs.length) {
    console.log('[generateBlogs] featured slugs from CMS:', featuredSlugs.join(', '));
  }
  const sitemapFile = path.join(repoRoot, 'sitemap.xml');
  const directory = directoryArticles(articles, reviewedRecommendations,
    fs.existsSync(sitemapFile) ? fs.readFileSync(sitemapFile, 'utf8') : '');
  const indexHtml = await buildIndexHtml(directory.sort(compareBlogRecency), featuredSlugs);
  const directoryPath = path.join(blogDir, 'index.html');
  const previousDirectory = fs.existsSync(directoryPath) ? fs.readFileSync(directoryPath, 'utf8') : '';
  fs.writeFileSync(directoryPath, keepDirectoryImageSources(previousDirectory, indexHtml), 'utf8');
  const indexSizeKb = Math.round(Buffer.byteLength(indexHtml, 'utf8') / 1024);
  console.log(`  wrote blog/index.html (${indexSizeKb}KB)`);
  const dupNoindex = noindexDuplicateBlogFolders(repoRoot);
  if (dupNoindex) console.log(`  noindexed ${dupNoindex} duplicate blog slug(s) (*-1)`);

  const indexPath = path.join(repoRoot, 'index.html');
  if (fs.existsSync(indexPath)) {
    const homeCardsHtml = await buildHomePageBlogCards(selectHomepageBlogArticles(articles), repoRoot);
    let homeHtml = fs.readFileSync(indexPath, 'utf8');
    const startMarker = '<!-- INJECT_BLOG_CARDS_START -->';
    const endMarker = '<!-- INJECT_BLOG_CARDS_END -->';
    const startIdx = homeHtml.indexOf(startMarker);
    const endIdx = homeHtml.indexOf(endMarker);
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      const before = homeHtml.slice(0, startIdx + startMarker.length);
      const after = homeHtml.slice(endIdx + endMarker.length);
      homeHtml = before + '\n                ' + homeCardsHtml + '\n                ' + endMarker + after;
      fs.writeFileSync(indexPath, homeHtml, 'utf8');
      console.log('  updated index.html with static blog cards');
    } else {
      console.warn('  [warn] index.html markers not found, skipping home page injection');
    }
  }
  }

  for (const [slug, recommendation] of reviewedRecommendations) {
    if (!renderedBlogSlugs.has(slug) && recommendation.html !== recommendation.original) {
      // Approved decisions also apply to articles outside the bounded CMS feed.
      const file = path.join(blogDir, slug, 'index.html');
      const current = fs.readFileSync(file, 'utf8');
      if (current !== recommendation.original) {
        throw new Error('Article changed while applying reviewed recommendations: ' + slug);
      }
      fs.writeFileSync(file, recommendation.html, 'utf8');
    }
  }

  if (skipBlogRewrite && mode.blogs) rewritePublicationMetadataOnDisk(repoRoot);

  console.log(`\nImage stats: ${imageStats.uploaded} uploaded, ${imageStats.removed} removed (base64)`);
  const total = imageQualityStats.supabase + imageQualityStats.external + imageQualityStats.fallback;
  console.log(
    `\n[summary] Image quality across ${total} articles:\n` +
    `  supabase : ${imageQualityStats.supabase} (${total ? Math.round(imageQualityStats.supabase / total * 100) : 0}%)\n` +
    `  external : ${imageQualityStats.external} (${total ? Math.round(imageQualityStats.external / total * 100) : 0}%)\n` +
    `  fallback : ${imageQualityStats.fallback} (${total ? Math.round(imageQualityStats.fallback / total * 100) : 0}%)`
  );
  if (imageQualityStats.fallback > 0) {
    console.warn(`  [summary-warn] ${imageQualityStats.fallback} article(s) using fallback image — add thumbnails in CMS`);
  }

  const dupNoindexAlways = preserveGlobalSite || targetedOnly ? 0 : noindexDuplicateBlogFolders(repoRoot);
  if (dupNoindexAlways) console.log(`[generateBlogs] noindexed ${dupNoindexAlways} duplicate blog slug(s) (*-1)`);

  const { xml: sitemap, count: sitemapCount } = buildSitemapXml(repoRoot, {
    articles,
    seoShips: mode.ships ? seoShips : [],
    seoPorts: mode.ports ? seoPorts : [],
  });
  if (preserveGlobalSite || targetedOnly) {
    console.log(
      `[generateBlogs] ${preserveGlobalSite ? 'banner-only ports scope' : 'targeted --only= mode'}: preserving existing sitemap.xml (not rewritten)`
    );
  } else {
    if (!skipBlogRewrite) assertDirectoryCoverage(fs.readFileSync(path.join(blogDir, 'index.html'), 'utf8'), sitemap);
    fs.writeFileSync(path.join(repoRoot, 'sitemap.xml'), sitemap, 'utf8');
    const sitemapValid = sitemap.includes('<?xml') && sitemap.includes('<urlset') && sitemap.includes('</urlset>');
    if (!sitemapValid) console.warn('[warn] sitemap.xml may be invalid');
    console.log('Wrote sitemap.xml with', sitemapCount, 'URLs (no duplicates)');
  }

  const adsTxtBody = getAdsTxtFileContents();
  const adsTxtPath = path.join(repoRoot, 'ads.txt');
  if (preserveGlobalSite || targetedOnly) {
    console.log(
      `[generateBlogs] ${preserveGlobalSite ? 'banner-only ports scope' : 'targeted --only= mode'}: preserving existing ads.txt`
    );
  } else if (adsTxtBody) {
    fs.writeFileSync(adsTxtPath, adsTxtBody, 'utf8');
    console.log('Wrote ads.txt (AdSense configured)');
  } else if (fs.existsSync(adsTxtPath)) {
    console.warn(
      '[adsense] AdSense publisher/slot not configured — leaving existing ads.txt untouched. ' +
        'Set SEADAYS_ADSENSE_CLIENT_ID + SEADAYS_ADSENSE_ARTICLE_MID_SLOT to generate ads.txt.'
    );
  } else {
    console.warn(
      '[adsense] AdSense not configured — skipped ads.txt and article ad slots. ' +
        'Provide ca-pub-… client ID and ad unit slot ID before deploy.'
    );
  }
  if (!isAdSenseConfigured()) {
    console.warn('[adsense] Blog mid-article slots will not be emitted until AdSense is configured.');
  }

  // Scan every generated file for CDN URLs, SVG thumbnails, nested anchors,
  // and HTTP reachability. Throws on any violation — build fails loudly.
  const validationShips =
    mode.ships && targetedOnly
      ? seoShips.filter((s) => shouldWriteShipDetail(mode, s.slug))
      : mode.ships
        ? seoShips
        : [];
  const validationPorts =
    mode.ports && targetedOnly
      ? seoPorts.filter((p) => shouldWritePortDetail(mode, p.slug))
      : mode.ports
        ? seoPorts
        : [];
  await runPostBuildValidation(
    blogDir,
    repoRoot,
    mode.blogs ? articles : [],
    validationShips,
    validationPorts
  );

  console.log('Done.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  buildHomePageBlogCards,
  httpsGet,
  httpsPostJson,
  prepareBlogBodyForRender,
  buildArticleHtml,
  getArticleBodyHtml,
  generatedShips,
  directoryShips,
  buildShipDirectoryRatingHtml,
  buildShipsIndexHtml,
  isSignedStorageUrl,
  classifyImageUrl,
  validateImageUrl,
  resolveImageUrl,
  replaceSignedStorageImgSrcInHtml,
  getFallbackImage,
  pickCardImage,
  materializeSignedImageToPublic,
  formatIsoDate,
  formatDate,
  injectContextualLinks,
  resolveArticleModifiedIso,
  resolveArticlePublicationDates,
  buildArticleAuthorJsonLd,
  articleAuthorDisplayName,
  articleAuthorBylineLabel,
  patchArticleHtmlPublicationMetadata,
  rewritePublicationMetadataOnDisk,
  extractArticleLastmodFromHtml,
  publicStaticSitemapUrls,
  buildSitemapXml,
  parseGenerateMode,
  removeOrphanShipPortDirectories,
  loadBlogCanonicalMap,
  isBlogCanonicalRedirectSlug,
  noindexDuplicateBlogFolders,
  selectHomepageBlogArticles,
  HOME_BLOG_PREFERRED_SLUGS,
  SITE_OG_IMAGE,
  resolveBlogIndexCardFields,
  buildIndexArticleCardHtml,
  keepDirectoryImageSources,
};
