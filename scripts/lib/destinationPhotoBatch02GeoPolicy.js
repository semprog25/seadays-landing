'use strict';

/**
 * Batch 02 destination approval — owner visual approval is primary.
 * Separate: licence verification, provider geo contradiction (not missing metadata).
 */

const PROVIDER_GEO_CONTRADICTIONS = Object.freeze({
  'curacao-willemstad-curacao': {
    assignedPort: 'Curaçao (Willemstad)',
    providerImageId: 1450360,
    evidenceUrl: 'https://www.pexels.com/photo/photo-of-beach-during-golden-hour-1450360/',
    providerLocationClaim: 'Maldives',
    summary:
      'Pexels structured location lists Maldives while this port is Curaçao. Owner selection retained; public directory render withheld pending explicit override.',
  },
  'costa-maya-mexico': {
    assignedPort: 'Costa Maya, Mexico',
    providerImageId: 1450352,
    evidenceUrl: 'https://www.pexels.com/photo/photo-of-ocean-1450352/',
    providerLocationClaim: 'Maldives',
    summary:
      'Pexels structured location lists Maldives while this port is Costa Maya, Mexico. Owner selection retained; public directory render withheld pending explicit override.',
  },
});

function getProviderGeoContradiction(slug) {
  if (!slug) return null;
  return PROVIDER_GEO_CONTRADICTIONS[slug] || null;
}

// The historical hold still applies to the superseded source and any unverified replacement.
const CURACAO_OWNER_REPLACEMENT_URL = '/assets/img/ports-directory/ports/curacao-willemstad-curacao/destination-owner-downloads-53-curacao-willemstad-curacao.webp';
const CURACAO_OWNER_ORIGINAL_SHA256 = '3708853b8112a480c1d159b7533a694ee32e4299913193acbc5177cbf6e563a9';
const COSTA_MAYA_OWNER_REPLACEMENT_URL = '/assets/img/ports-directory/ports/costa-maya-mexico/destination-owner-approved-20261201.jpg';
const COSTA_MAYA_OWNER_SOURCE_PAGE = 'https://commons.wikimedia.org/wiki/File:Cruise_Port_Costa_Maya_Quintana_Roo_2023.jpg';
const COSTA_MAYA_OWNER_PREVIEW_SHA256 = '50f8f029de0a3187c91c2db8bd4013c7db003fece4b95544aef2bda2550db947';

function isExcludedFromPublicDirectoryRender(slug, approvedPhoto) {
  if (approvedPhoto?.excludedFromPublicDirectoryRender === true) return true;
  if (!getProviderGeoContradiction(slug)) return false;
  if (approvedPhoto?.productionLicenseVerified !== true) return true;
  // This authority is tied to the exact asset. The resolver checks its recorded Git blob.
  const ownerConfirmation = approvedPhoto.geographyVerification;
  if (ownerConfirmation?.authority === 'owner' && /^[a-f0-9]{40}$/.test(ownerConfirmation.assetBlob)) return false;
  if (slug === 'costa-maya-mexico') {
    return !(
      approvedPhoto.url === COSTA_MAYA_OWNER_REPLACEMENT_URL &&
      approvedPhoto.sourcePageUrl === COSTA_MAYA_OWNER_SOURCE_PAGE &&
      approvedPhoto.ownerReview?.previewSha256 === COSTA_MAYA_OWNER_PREVIEW_SHA256
    );
  }
  return !(
    slug === 'curacao-willemstad-curacao' &&
    approvedPhoto.url === CURACAO_OWNER_REPLACEMENT_URL &&
    approvedPhoto.providerImageId === 16215570 &&
    approvedPhoto.ownerDownloadsApply?.sourceSha256 === CURACAO_OWNER_ORIGINAL_SHA256
  );
}

/** @deprecated Use isExcludedFromPublicDirectoryRender — only contradictions, not missing metadata */
function isProductionGeoBlocked(slug) {
  return isExcludedFromPublicDirectoryRender(slug);
}

module.exports = {
  PROVIDER_GEO_CONTRADICTIONS,
  getProviderGeoContradiction,
  isExcludedFromPublicDirectoryRender,
  isProductionGeoBlocked,
  PRODUCTION_GEO_BLOCK_SLUGS: new Set(Object.keys(PROVIDER_GEO_CONTRADICTIONS)),
};
