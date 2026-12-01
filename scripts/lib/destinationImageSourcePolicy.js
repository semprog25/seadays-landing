'use strict';

const { isSeadaysNoPhotoPlaceholderUrl, isSeadaysBackToRegionsNavigationUrl } = require('./seadaysNoPhotoAsset');

/**
 * Owner decisions and published owner approvals take precedence over catalogue candidates.
 * Provider ordering applies only when sourcing an alternative for owner approval.
 */

const PEXELS_IMAGE_HOST = 'images.pexels.com';
const UNSPLASH_IMAGE_HOSTS = new Set(['images.unsplash.com', 'plus.unsplash.com']);
const OWNER_ASSET_PREFIX = '/assets/img/ports-directory/';

const DESTINATION_POLICY_NOTE =
  'Photography authority: latest explicit owner decision, existing manually owner-approved website asset, verified owner-approved replacement, automatically sourced and verified photo where no owner selection exists, then the SeaDays fallback. Owner selection establishes geography without geotags or location descriptions. Catalogue generation preserves owner-approved bindings and files. When sourcing an alternative, use Pexels, Unsplash, or Wikimedia Commons for region and country browse under a commercial-reuse licence. Port heroes may use owner-approved local assets. Preserve verified credits, licence terms and full composition.';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseHttpsHost(url) {
  try {
    return new URL(String(url).trim()).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isWikimediaCommonsUrl(url) {
  const host = parseHttpsHost(url);
  return host === 'upload.wikimedia.org' || host.endsWith('.wikimedia.org');
}

function isPexelsImageUrl(url) {
  return parseHttpsHost(url) === PEXELS_IMAGE_HOST;
}

function isUnsplashImageUrl(url) {
  return UNSPLASH_IMAGE_HOSTS.has(parseHttpsHost(url));
}

function isOwnerPortsDirectoryAssetUrl(url) {
  const s = String(url || '').trim();
  return s.startsWith(OWNER_ASSET_PREFIX) && !s.includes('..');
}

/**
 * @param {string} url
 * @returns {boolean}
 */
function isCommerciallyReusableCommonsLicense(licenseShortName) {
  const name = String(licenseShortName || '').replace(/<[^>]+>/g, '').trim();
  if (!name) return false;
  if (/non-?commercial|\bNC\b|no derivative|no derivatives|\bND\b/i.test(name)) return false;
  if (/unknown|copyrighted|all rights reserved/i.test(name)) return false;
  return /^(CC0|CC BY-SA|CC BY|Public domain)/i.test(name);
}

/**
 * Region and country review candidates may use Commons. Port heroes may not.
 * @param {string} url
 * @returns {boolean}
 */
function isAllowedRegionCountrySourceUrl(url) {
  const s = String(url || '').trim();
  if (isApprovedDestinationPhotographyUrl(s)) return true;
  return isWikimediaCommonsUrl(s);
}

function isOwnerNavigationChromeAssetUrl(url) {
  const s = String(url || '').trim();
  return isSeadaysBackToRegionsNavigationUrl(s) || s.includes('/ports-directory/ui/');
}

function isApprovedDestinationPhotographyUrl(url) {
  const s = String(url || '').trim();
  if (!s || s.includes('seadaysfav.png')) return false;
  if (isSeadaysNoPhotoPlaceholderUrl(s)) return false;
  if (isOwnerNavigationChromeAssetUrl(s)) return false;
  if (isOwnerPortsDirectoryAssetUrl(s)) return true;
  if (!s.startsWith('https://')) return false;
  if (isWikimediaCommonsUrl(s)) return false;
  return isPexelsImageUrl(s) || isUnsplashImageUrl(s);
}

/**
 * @param {string} url
 * @returns {string}
 */
function destinationPhotographyRejectReason(url) {
  const s = String(url || '').trim();
  if (!s) return 'empty_url';
  if (isWikimediaCommonsUrl(s)) return 'policy_no_wikimedia_destination';
  if (s.startsWith('https://') && !isApprovedDestinationPhotographyUrl(s)) {
    return 'policy_destination_pexels_unsplash_or_owner_only';
  }
  if (s.startsWith('http://')) return 'policy_https_required';
  return '';
}

/**
 * Catalog KV records for port destination heroes must not surface Wikimedia URLs in UI.
 * @param {object} record
 * @returns {boolean}
 */
function isCatalogRecordApprovedForDestinationDisplay(record) {
  if (!record || typeof record !== 'object') return false;
  const role = String(record.role || 'destinationHero').trim();
  if (role === 'portInfrastructure') return false;
  const media = record.media || {};
  const url = String(media.thumbUrl || media.url || '').trim();
  return isApprovedDestinationPhotographyUrl(url);
}

/**
 * Owner inbox files must look like Pexels/Unsplash downloads (no Wikimedia renames).
 * @param {string} basename
 * @returns {boolean}
 */
function isAllowedOwnerDestinationSourceBasename(basename) {
  const base = String(basename || '').trim();
  if (!base || !/\.(jpe?g|webp|png)$/i.test(base)) return false;
  if (/wikimedia|commons/i.test(base)) return false;
  if (/^pexels-/i.test(base)) return true;
  if (/^Hamburg-pexels-/i.test(base)) return true;
  if (/^unsplash-/i.test(base)) return true;
  if (/^photo-\d+-unsplash/i.test(base)) return true;
  if (/^pixabay-/i.test(base)) return true;
  if (/destination-exterior-batch02-r3-pixabay-/i.test(base)) return true;
  return false;
}

module.exports = {
  DESTINATION_POLICY_NOTE,
  OWNER_ASSET_PREFIX,
  isWikimediaCommonsUrl,
  isPexelsImageUrl,
  isUnsplashImageUrl,
  isOwnerPortsDirectoryAssetUrl,
  isCommerciallyReusableCommonsLicense,
  isAllowedRegionCountrySourceUrl,
  isApprovedDestinationPhotographyUrl,
  destinationPhotographyRejectReason,
  isCatalogRecordApprovedForDestinationDisplay,
  isAllowedOwnerDestinationSourceBasename,
};
