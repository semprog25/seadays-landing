'use strict';

const { TCString, Base64Url, RestrictionType } = require('@iabtechlabtcf/core');

const GOOGLE_CMP = 300;
const GOOGLE_VENDOR = 755;

function segmentFits(segment, bits) {
  // TC encoders may pad to an octet or to the next 24-bit base64 block.
  const bytes = Math.ceil(bits / 8);
  const paddedLength = 4 * Math.ceil(bytes / 3);
  const unpaddedLength = Math.ceil(bytes * 8 / 6);
  return (segment.length === paddedLength || segment.length === unpaddedLength) &&
    !Base64Url.decode(segment).slice(bits).includes('1');
}

function allowsGoogleAds(model, data) {
  if (!model.vendorsDisclosed.has(GOOGLE_VENDOR) || !model.vendorConsents.has(GOOGLE_VENDOR) ||
      data.vendor?.consents?.[GOOGLE_VENDOR] !== true) return false;

  // Google defaults to consent for 1/3/4 and LI for 2/7/9/10. A publisher
  // restriction can require consent for a flexible purpose or prohibit use.
  return [1, 3, 4, 2, 7, 9, 10].every(id => {
    const restriction = model.publisherRestrictions.getRestrictionType(GOOGLE_VENDOR, id);
    const surfaced = data.publisher?.restrictions?.[id]?.[GOOGLE_VENDOR];
    if (surfaced !== undefined && surfaced !== restriction) return false;
    if (restriction !== undefined && restriction !== RestrictionType.REQUIRE_CONSENT &&
        restriction !== RestrictionType.REQUIRE_LI) return false;
    if ([1, 3, 4].includes(id) || restriction === RestrictionType.REQUIRE_CONSENT) {
      return restriction !== RestrictionType.REQUIRE_LI && model.purposeConsents.has(id) &&
        data.purpose?.consents?.[id] === true;
    }
    return model.purposeLegitimateInterests.has(id) && data.purpose?.legitimateInterests?.[id] === true &&
      model.vendorLegitimateInterests.has(GOOGLE_VENDOR) && data.vendor?.legitimateInterests?.[GOOGLE_VENDOR] === true;
  });
}

// Read the authoritative callback and its TC string together. Nothing here loads a GVL or contacts a vendor.
function readTcfDecision(data, success) {
  if (success !== true || data?.cmpId !== GOOGLE_CMP || !Number.isInteger(data.cmpVersion) ||
      !Number.isInteger(data.tcfPolicyVersion) || data.tcfPolicyVersion < 4) return null;
  // Outside scope, the IAB permits TCData without cmpStatus, eventStatus or tcString.
  const complete = ['tcloaded', 'useractioncomplete'].includes(data.eventStatus);
  if (data.gdprApplies === false) {
    return (data.cmpStatus === undefined || data.cmpStatus === 'loaded') &&
      (data.eventStatus === undefined || complete) ? { applicable: false } : null;
  }
  if (data.cmpStatus !== 'loaded' || !complete) return null;
  if (data.gdprApplies !== true || typeof data.tcString !== 'string') return null;
  if (![data.purpose?.consents, data.purpose?.legitimateInterests, data.vendor?.consents, data.vendor?.legitimateInterests]
    .every(map => map && typeof map === 'object' && !Array.isArray(map))) return null;
  try {
    const segments = data.tcString.split('.');
    // v2 service-specific core, mandatory v2.3 disclosed vendors, optional publisher TC.
    if (segments.length < 2 || segments.length > 3 || !segments[0].startsWith('C') ||
        !/^[I-P]/.test(segments[1]) || (segments[2] && !/^[Y-Za-f]/.test(segments[2]))) return null;
    const tc = TCString.decode(data.tcString);
    const coreBits = 213 + tc.vendorConsents.bitLength + tc.vendorLegitimateInterests.bitLength + tc.publisherRestrictions.bitLength;
    if (!segmentFits(segments[0], coreBits) || !segmentFits(segments[1], 3 + tc.vendorsDisclosed.bitLength) ||
        (segments.length === 3 && !segmentFits(segments[2], 57 + 2 * tc.numCustomPurposes))) return null;
    if (tc.version !== 2 || !tc.isServiceSpecific || tc.cmpId !== data.cmpId || tc.cmpVersion !== data.cmpVersion ||
        data.isServiceSpecific !== true ||
        tc.policyVersion < 4 || tc.policyVersion !== data.tcfPolicyVersion || tc.vendorListVersion < 1 ||
        tc.created.getTime() <= 0 || tc.created > tc.lastUpdated || tc.lastUpdated.getTime() > Date.now()) return null;
    return { applicable: true, updated: tc.lastUpdated.getTime(), advertising: allowsGoogleAds(tc, data) };
  } catch {
    return null;
  }
}
module.exports = { readTcfDecision };
