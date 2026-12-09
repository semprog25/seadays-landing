'use strict';

const fs = require('fs');
const { createHash } = require('node:crypto');
const path = require('path');
const { assessPortDirectoryThumbnail, loadReviewState, ownerPortsDirectoryAssetExists } = require('./directoryThumbnailQuality');
const {
  isApprovedDestinationPhotographyUrl,
  isCatalogRecordApprovedForDestinationDisplay,
} = require('./destinationImageSourcePolicy');
const { isExcludedFromPublicDirectoryRender } = require('./destinationPhotoBatch02GeoPolicy');
const {
  validateCatalogImageRecordV1,
  isCatalogImageRecordDisplayable,
} = require('./catalogImage/validateCatalogImageRecord');
const { parseFocalPercent } = require('./ownerImagePresentation');
const { SEADAYS_NO_PHOTO_WEBP_PATH } = require('./seadaysNoPhotoAsset');

const DESTINATION_KV_PREFIX = 'port:image:destination:';
const SHIP_HERO_KV_PREFIX = 'ship:image:hero:';

function readJsonFileHarvest(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function reviewStateRejectedCommons(repoRoot) {
  const filePath = path.join(repoRoot, 'data', 'ports-directory-image-review-state.json');
  if (!fs.existsSync(filePath)) return [];
  try {
    const payload = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(payload.rejectedCommonsFiles) ? payload.rejectedCommonsFiles : [];
  } catch {
    return [];
  }
}

let verifiedDestinationUrlBySlugCache = null;
let verifiedShipHeroBySlugCache = null;
let verifiedShipHeroUrlBySlugCache = null;
let destinationOwnerCandidatesCache = null;
let destinationOwnerPortEntriesCache = null;
const destinationOwnerPayloads = new Map();

function resetPortsDirectoryImageCachesForTests() {
  verifiedDestinationUrlBySlugCache = null;
  destinationOwnerCandidatesCache = null;
  destinationOwnerPortEntriesCache = null;
  destinationOwnerPayloads.clear();
  verifiedShipHeroUrlBySlugCache = null;
  verifiedShipHeroBySlugCache = null;
}

function verifiedShipHeroGuideFromRecord(raw, url) {
  const creator = String(raw?.attribution?.creator || '').trim();
  const license = String(raw?.attribution?.license || '').trim();
  const licenseUrl = String(raw?.attribution?.licenseUrl || '').trim();
  if (!url || !creator || !license || !licenseUrl) return null;
  return {
    url,
    alt: String(raw?.media?.alt || '').trim(),
    author: creator,
    license,
    licenseUrl,
    sourceName: 'Wikimedia Commons',
    sourceUrl: String(raw?.commons?.pageUrl || '').trim(),
  };
}

function shipImageUrlLooksGeneric(url) {
  const u = String(url || '').trim();
  if (!u) return true;
  if (/seadaysfav\.png/i.test(u)) return true;
  if (/Websitehomebucket\/Cruise/i.test(u)) return true;
  if (/Cruise_ships\.jpg/i.test(u)) return true;
  if (/blog-images\/materialized/i.test(u)) return true;
  return false;
}

function readDestinationOwnerPayload(repoRoot) {
  if (!destinationOwnerPayloads.has(repoRoot)) {
    const file = path.join(repoRoot, 'data', 'ports-directory-destination-owner-candidates.json');
    let payload = null;
    if (fs.existsSync(file)) {
      try {
        payload = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        // Treat an unreadable candidate manifest as unavailable.
      }
    }
    destinationOwnerPayloads.set(repoRoot, payload);
  }
  return destinationOwnerPayloads.get(repoRoot);
}

// These local files have a source and a visual review under the delegated photo programme.
function isReviewedPortPhoto(slug, entry, repoRoot) {
  const authority = entry?.visualApproval?.authority;
  const frozen = authority === 'FROZEN_OWNER';
  if (!frozen && (entry?.verificationStatus !== 'VERIFIED_PORT_PHOTO' || slug === 'nice-france')) return false;
  if (isExcludedFromPublicDirectoryRender(slug)) return false;
  const url = entry.directoryImageUrl;
  const geographyApproved = frozen ||
    (authority === 'DELEGATED_CODEX' && entry.productionGeoVerified === true);
  return entry.productionLicenseVerified === true && geographyApproved &&
    Boolean(entry.sourcePageUrl && entry.photographer && entry.licenseTerms && entry.licenseUrl) &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    url === `/assets/img/ports-directory/ports/${slug}/reviewed-destination.webp` &&
    isApprovedDestinationPhotographyUrl(url) && url === entry.heroImageUrl &&
    fs.existsSync(path.join(repoRoot, url.slice(1)));
}

function loadDestinationOwnerPortEntryBySlug(repoRoot) {
  if (destinationOwnerPortEntriesCache) return destinationOwnerPortEntriesCache;
  const map = Object.create(null);
  const payload = readDestinationOwnerPayload(repoRoot);
  const ports =
    payload?.ports && typeof payload.ports === 'object' ? payload.ports : {};
  for (const [slug, entry] of Object.entries(ports)) {
    if (!entry || typeof entry !== 'object') continue;
    const reviewed = entry.verificationStatus === 'VERIFIED_PORT_PHOTO' || entry.visualApproval?.authority === 'FROZEN_OWNER';
    if (reviewed && !isReviewedPortPhoto(slug, entry, repoRoot)) continue;
    map[slug] = entry;
  }
  destinationOwnerPortEntriesCache = map;
  return map;
}

function loadDestinationOwnerCandidatesBySlug(repoRoot) {
  if (destinationOwnerCandidatesCache) return destinationOwnerCandidatesCache;
  const map = Object.create(null);
  const ports = loadDestinationOwnerPortEntryBySlug(repoRoot);
  for (const [slug, entry] of Object.entries(ports)) {
    if (!['NEEDS_REVIEW', 'VERIFIED_PORT_PHOTO'].includes(entry.verificationStatus)) continue;
    const url = String(entry.directoryImageUrl || '').trim();
    if (!url.startsWith('/assets/') && !url.startsWith('https://')) continue;
    map[slug] = url;
  }
  destinationOwnerCandidatesCache = map;
  return map;
}

function extractOgImageFromPortPage(repoRoot, slug) {
  const pagePath = path.join(repoRoot, 'ports', slug, 'index.html');
  if (!fs.existsSync(pagePath)) return '';
  const html = fs.readFileSync(pagePath, 'utf8');
  const og =
    html.match(/property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
    html.match(/content=["']([^"']+)["']\s+property=["']og:image["']/i);
  let url = og ? String(og[1]).trim() : '';
  if (!url || url.includes('seadaysfav.png')) {
    const hero = html.match(/class="seo-hero-img"\s+src="([^"]+)"/i);
    if (hero) url = String(hero[1]).trim();
  }
  return url;
}

function loadVerifiedPortDestinationUrlBySlug(repoRoot) {
  if (verifiedDestinationUrlBySlugCache) return verifiedDestinationUrlBySlugCache;
  const map = Object.create(null);
  const filePath = path.join(
    repoRoot,
    'data',
    'catalog-image-verified-fixtures',
    'kv-records-by-key.json'
  );
  if (!fs.existsSync(filePath)) {
    verifiedDestinationUrlBySlugCache = map;
    return map;
  }
  let records;
  try {
    records = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    verifiedDestinationUrlBySlugCache = map;
    return map;
  }
  for (const [key, raw] of Object.entries(records)) {
    if (!key.startsWith(DESTINATION_KV_PREFIX)) continue;
    const slug = key.slice(DESTINATION_KV_PREFIX.length).trim();
    if (!slug) continue;
    if (!raw || String(raw.status) !== 'verified') continue;
    const validation = validateCatalogImageRecordV1(raw, {});
    if (!validation.ok || !validation.record || !isCatalogImageRecordDisplayable(raw)) continue;
    const entitySlug = String(raw.entity?.canonicalSlug || slug).trim();
    if (entitySlug && entitySlug !== slug) continue;
    const media = raw.media || {};
    const url = String(media.thumbUrl || media.url || '').trim();
    if (!url.startsWith('https://') || url.includes('seadaysfav.png')) continue;
    if (!isCatalogRecordApprovedForDestinationDisplay(raw)) continue;
    const quality = assessPortDirectoryThumbnail(url, {
      slug,
      commonsFile: raw?.commons?.file,
      alt: raw?.media?.alt,
      categories: raw?.commons?.categories,
    }, repoRoot);
    if (!quality.ok) continue;
    map[slug] = url;
  }
  const harvestPath = path.join(repoRoot, 'data', 'wikimedia-harvest', 'local-verified-records.json');
  const harvestPayload = readJsonFileHarvest(harvestPath);
  const harvestRecords =
    harvestPayload?.recordsByKey && typeof harvestPayload.recordsByKey === 'object'
      ? harvestPayload.recordsByKey
      : {};
  for (const [key, raw] of Object.entries(harvestRecords)) {
    if (!key.startsWith(DESTINATION_KV_PREFIX)) continue;
    const slug = key.slice(DESTINATION_KV_PREFIX.length).trim();
    if (!slug || map[slug]) continue;
    if (!raw || String(raw.status) !== 'verified') continue;
    const validation = validateCatalogImageRecordV1(raw, {});
    if (!validation.ok || !isCatalogImageRecordDisplayable(raw)) continue;
    const media = raw.media || {};
    const url = String(media.thumbUrl || media.url || '').trim();
    if (!url.startsWith('https://') || url.includes('seadaysfav.png')) continue;
    if (!isCatalogRecordApprovedForDestinationDisplay(raw)) continue;
    const quality = assessPortDirectoryThumbnail(url, {
      slug,
      commonsFile: raw?.commons?.file,
      alt: raw?.media?.alt,
      categories: raw?.commons?.categories,
    }, repoRoot);
    if (!quality.ok) continue;
    map[slug] = url;
  }
  verifiedDestinationUrlBySlugCache = map;
  return map;
}

function loadRecordedOwnerPortPhoto(slug, repoRoot) {
  const explicit = loadReviewState(repoRoot).humanApproved[slug];
  if (explicit) return explicit;
  const entry = readDestinationOwnerPayload(repoRoot)?.ports?.[slug];
  return entry?.visualApproval?.authority === 'FROZEN_OWNER' ? entry : null;
}

function resolveOwnerApprovedPortPhotoUrl(slug, approved, repoRoot) {
  if (isExcludedFromPublicDirectoryRender(slug, approved)) return '';
  if (approved?.visualApproval?.authority === 'FROZEN_OWNER') {
    return isReviewedPortPhoto(slug, approved, repoRoot) ? approved.directoryImageUrl : '';
  }
  const url = String(approved?.url || '').trim();
  if (!isApprovedDestinationPhotographyUrl(url)) return '';
  if (url.startsWith('/') && !ownerPortsDirectoryAssetExists(url, repoRoot)) return '';
  const confirmation = approved?.geographyVerification;
  if (confirmation?.authority === 'owner' && confirmation.assetBlob) {
    if (!url.startsWith('/')) return '';
    const bytes = fs.readFileSync(path.join(repoRoot, url.slice(1)));
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (blob !== confirmation.assetBlob) return '';
  }
  return url;
}

function resolveDirectoryImageUrl(port, portGuide, repoRoot, verifiedBySlug) {
  const slug = port?.slug ? String(port.slug).trim() : '';
  const approved = loadRecordedOwnerPortPhoto(slug, repoRoot);
  // An unavailable or withheld owner binding cannot authorize a different photo.
  if (approved) return resolveOwnerApprovedPortPhotoUrl(slug, approved, repoRoot);

  // A cleared replacement can only be used through its verified approval above.
  if (isExcludedFromPublicDirectoryRender(slug)) return '';
  const ownerCandidates = loadDestinationOwnerCandidatesBySlug(repoRoot);
  const ownerPreview =
    slug && ownerCandidates[slug] ? String(ownerCandidates[slug]).trim() : '';
  if (ownerPreview) {
    const ownerQuality = assessPortDirectoryThumbnail(ownerPreview, { slug }, repoRoot);
    if (ownerQuality.ok) return ownerPreview;
  }

  const verified =
    verifiedBySlug && slug ? String(verifiedBySlug[slug] || '').trim() : '';
  if (verified) {
    const verifiedQuality = assessPortDirectoryThumbnail(verified, { slug }, repoRoot);
    if (verifiedQuality.ok) return verified;
  }

  const heroUrl = portGuide?.hero?.url ? String(portGuide.hero.url).trim() : '';
  if (heroUrl && !heroUrl.includes('seadaysfav.png')) {
    const heroQuality = assessPortDirectoryThumbnail(heroUrl, { slug }, repoRoot);
    if (heroQuality.ok) return heroUrl;
  }
  const fromRecord = String(port.image_url || '').trim();
  if (fromRecord && !fromRecord.includes('seadaysfav.png')) {
    const recordQuality = assessPortDirectoryThumbnail(fromRecord, { slug }, repoRoot);
    if (recordQuality.ok) return fromRecord;
  }
  const fromPage = slug ? extractOgImageFromPortPage(repoRoot, slug) : '';
  if (fromPage && !fromPage.includes('seadaysfav.png')) {
    const pageQuality = assessPortDirectoryThumbnail(fromPage, { slug }, repoRoot);
    if (pageQuality.ok && isApprovedDestinationPhotographyUrl(fromPage)) return fromPage;
  }
  return '';
}

/**
 * Approved destination URL for directory tiles and port guide heroes (not terminal infra).
 */
function resolveApprovedPortDestinationDisplayUrl({ slug, repoRoot, portGuide, portImageUrl }) {
  const verifiedBySlug = loadVerifiedPortDestinationUrlBySlug(repoRoot);
  const url = resolveDirectoryImageUrl(
    { slug },
    portGuide,
    repoRoot,
    verifiedBySlug
  );
  if (url) return url;
  if (loadRecordedOwnerPortPhoto(slug, repoRoot) || isExcludedFromPublicDirectoryRender(slug)) return '';
  const fromPort = String(portImageUrl || '').trim();
  if (fromPort && isApprovedDestinationPhotographyUrl(fromPort)) {
    const q = assessPortDirectoryThumbnail(fromPort, { slug }, repoRoot);
    if (q.ok) return fromPort;
  }
  return '';
}

function enrichSeoPortsForDirectoryIndex(
  seoPorts,
  { repoRoot, slugToAppPortId, publicGuidesByAppPortId = {} }
) {
  const verifiedBySlug = loadVerifiedPortDestinationUrlBySlug(repoRoot);
  const ownerEntries = loadDestinationOwnerPortEntryBySlug(repoRoot);
  for (const port of seoPorts) {
    const approval = loadRecordedOwnerPortPhoto(port.slug, repoRoot);
    const appPortId = slugToAppPortId[port.slug] || '';
    const portGuide =
      (appPortId && publicGuidesByAppPortId[appPortId]) || null;
    port.directoryImageUrl = resolveDirectoryImageUrl(
      port,
      portGuide,
      repoRoot,
      verifiedBySlug
    );
    if (!port.directoryImageUrl && (approval || isExcludedFromPublicDirectoryRender(port.slug))) {
      port.directoryImageUrl = SEADAYS_NO_PHOTO_WEBP_PATH;
    }
    const preserveFullComposition = approval?.geographyVerification?.authority === 'owner';
    if ((approval?.ownerReview || approval?.useLocationCaptionForDirectory || preserveFullComposition) && port.directoryImageUrl === approval.url) {
      port.directoryImageAlt = approval.useLocationCaptionForDirectory ? approval.locationCaption : approval.depictedDestination;
      port.preserveDirectoryImageComposition = preserveFullComposition;
      continue;
    }
    const ownerEntry = port?.slug ? ownerEntries[port.slug] : null;
    if (ownerEntry?.locationCaption && port.directoryImageUrl === ownerEntry.directoryImageUrl) {
      port.directoryImageAlt = ownerEntry.depictedDestination;
    }
    const focal = ownerEntry?.cropFocal?.directory;
    const objectPosition = parseFocalPercent(focal);
    if (objectPosition) port.directoryImageObjectPosition = objectPosition;
  }
  return seoPorts;
}

function loadOwnerReviewedShipPhotography(repoRoot) {
  const file = path.join(repoRoot, 'data', 'owner-reviewed-ship-photography.json');
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { photos: {}, noPhotoSlugs: [] };
}

function loadVerifiedShipHeroBySlug(repoRoot) {
  if (verifiedShipHeroBySlugCache) return verifiedShipHeroBySlugCache;
  const map = Object.create(null);
  const harvestPath = path.join(repoRoot, 'data', 'wikimedia-harvest', 'local-verified-records.json');
  const harvestPayload = readJsonFileHarvest(harvestPath);
  const harvestRecords =
    harvestPayload?.recordsByKey && typeof harvestPayload.recordsByKey === 'object'
      ? harvestPayload.recordsByKey
      : {};
  for (const [key, raw] of Object.entries(harvestRecords)) {
    if (!key.startsWith(SHIP_HERO_KV_PREFIX)) continue;
    const slug = key.slice(SHIP_HERO_KV_PREFIX.length).trim();
    if (!slug) continue;
    if (!raw || String(raw.status) !== 'verified') continue;
    const validation = validateCatalogImageRecordV1(raw, {});
    if (!validation.ok || !isCatalogImageRecordDisplayable(raw)) continue;
    const entitySlug = String(raw.entity?.canonicalSlug || slug).trim();
    if (entitySlug && entitySlug !== slug) continue;
    const media = raw.media || {};
    const url = String(media.thumbUrl || media.url || '').trim();
    if (!url.startsWith('https://') || url.includes('seadaysfav.png')) continue;
    const commonsFile = String(raw.commons?.file || '').trim();
    if (
      commonsFile &&
      reviewStateRejectedCommons(repoRoot).some(
        (name) => name.toLowerCase() === commonsFile.toLowerCase()
      )
    ) {
      continue;
    }
    if (/commons\/5\/56\/Cruise_ships\.jpg/i.test(url) || /\/Cruise_ships\.jpg/i.test(url)) {
      continue;
    }
    const guide = verifiedShipHeroGuideFromRecord(raw, url);
    map[slug] = { url, guide };
  }
  for (const [slug, { imagePath, ...credit }] of Object.entries(loadOwnerReviewedShipPhotography(repoRoot).photos)) {
    if (!fs.existsSync(path.join(repoRoot, imagePath.slice(1)))) {
      throw new Error(`Missing owner-reviewed ship photograph for ${slug}: ${imagePath}`);
    }
    const url = `https://seadays.app${imagePath}`;
    map[slug] = { url, guide: { ...credit, url, approvedShipPhotoPath: imagePath } };
  }
  verifiedShipHeroBySlugCache = map;
  return map;
}

function loadVerifiedShipHeroUrlBySlug(repoRoot) {
  if (verifiedShipHeroUrlBySlugCache) return verifiedShipHeroUrlBySlugCache;
  const bySlug = loadVerifiedShipHeroBySlug(repoRoot);
  const map = Object.create(null);
  for (const [slug, entry] of Object.entries(bySlug)) {
    map[slug] = entry.url;
  }
  verifiedShipHeroUrlBySlugCache = map;
  return map;
}

function enrichSeoShipsForDirectoryIndex(seoShips, { repoRoot }) {
  const verifiedBySlug = loadVerifiedShipHeroBySlug(repoRoot);
  const { noPhotoSlugs } = loadOwnerReviewedShipPhotography(repoRoot);
  for (const ship of seoShips) {
    if (noPhotoSlugs.includes(ship.slug)) {
      ship.directoryImageUrl = SEADAYS_NO_PHOTO_WEBP_PATH;
      ship.noPhotoHero = true;
      continue;
    }
    const entry = ship?.slug ? verifiedBySlug[ship.slug] : null;
    const url = entry?.url ? String(entry.url).trim() : '';
    ship.directoryImageUrl = entry?.guide?.approvedShipPhotoPath || url;
    if (!url) continue;
    if (shipImageUrlLooksGeneric(ship.image_url)) {
      ship.image_url = url;
    }
    if (entry.guide) ship.verifiedHeroGuide = entry.guide;
  }
  return seoShips;
}

module.exports = {
  extractOgImageFromPortPage,
  loadVerifiedPortDestinationUrlBySlug,
  loadOwnerReviewedShipPhotography,
  loadVerifiedShipHeroUrlBySlug,
  loadVerifiedShipHeroBySlug,
  loadDestinationOwnerCandidatesBySlug,
  loadDestinationOwnerPortEntryBySlug,
  resolveDirectoryImageUrl,
  loadRecordedOwnerPortPhoto,
  resolveOwnerApprovedPortPhotoUrl,
  enrichSeoPortsForDirectoryIndex,
  enrichSeoShipsForDirectoryIndex,
  resetPortsDirectoryImageCachesForTests,
  resolveApprovedPortDestinationDisplayUrl,
  shipImageUrlLooksGeneric,
};
