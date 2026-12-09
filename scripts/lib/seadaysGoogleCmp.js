'use strict';

/**
 * Google Privacy & messaging (googlefc) integration helpers.
 * Source of truth for consent authority rules — keep browser runtime aligned.
 * @see assets/js/seadays-google-cmp.js
 */

// GoogleFcConsentModeUserStatus and ConsentModePurposeStatusEnum:
// https://developers.google.com/funding-choices/fc-api-docs
const PURPOSE = { UNKNOWN: 0, GRANTED: 1, DENIED: 2, NOT_APPLICABLE: 3, NOT_CONFIGURED: 4 };
const FIELDS = {
  ad_storage: 'adStoragePurposeConsentStatus',
  ad_user_data: 'adUserDataPurposeConsentStatus',
  ad_personalization: 'adPersonalizationPurposeConsentStatus',
  analytics_storage: 'analyticsStoragePurposeConsentStatus',
};
const purposeFields = Object.values(FIELDS);

function validResponse(values) {
  return values != null && typeof values === 'object' && !Array.isArray(values) &&
    purposeFields.every(function (field) {
      const status = values[field];
      return Object.prototype.hasOwnProperty.call(values, field) &&
        Number.isInteger(status) && status >= PURPOSE.UNKNOWN && status <= PURPOSE.NOT_CONFIGURED;
    });
}

function isCmpRegulatedRegion(values) {
  // Retain CMP authority until every purpose explicitly reports non-applicability.
  return !validResponse(values) || !purposeFields.every(function (field) {
    return values[field] === PURPOSE.NOT_APPLICABLE;
  });
}

function consentModeUpdateFromGoogleValues(values) {
  const valid = validResponse(values);
  function decision(key) {
    return valid && values[FIELDS[key]] === PURPOSE.GRANTED ? 'granted' : 'denied';
  }
  return {
    analytics_storage: decision('analytics_storage'),
    ad_storage: decision('ad_storage'),
    ad_user_data: decision('ad_user_data'),
    ad_personalization: decision('ad_personalization'),
  };
}

function isGoogleCmpIntegrationEnabled(flag) {
  return flag === true;
}

function prefsFromConsentModeUpdate(update) {
  var analyticsGranted = update && update.analytics_storage === 'granted';
  var adsGranted =
    update &&
    update.ad_storage === 'granted' &&
    update.ad_user_data === 'granted' &&
    update.ad_personalization === 'granted';
  return {
    analytics: analyticsGranted ? 'granted' : 'denied',
    advertising: adsGranted ? 'granted' : 'denied',
  };
}

function normalizeChoice(v) {
  return v === 'granted' || v === 'denied' ? v : null;
}

/**
 * Effective prefs for seadaysGetConsentPrefs / UI.
 * When CMP owns regulated region, localStorage must not override googlefc.
 */
function resolveEffectiveConsentPrefs(input) {
  var cmpEnabled = isGoogleCmpIntegrationEnabled(input && input.cmpEnabled);
  if (!cmpEnabled) {
    return {
      analytics: normalizeChoice(input && input.localStoragePrefs && input.localStoragePrefs.analytics) || 'denied',
      advertising:
        normalizeChoice(input && input.localStoragePrefs && input.localStoragePrefs.advertising) || 'denied',
      authority: 'custom_banner',
    };
  }

  if (input && input.appClient) {
    return { analytics: 'denied', advertising: 'denied', authority: 'app_webview' };
  }

  if (input.cmpLoadFailed || !validResponse(input.consentModeValues)) {
    return { analytics: 'denied', advertising: 'denied', authority: 'cmp_fail_closed' };
  }

  var regulated = isCmpRegulatedRegion(input && input.consentModeValues);
  if (regulated) {
    var update = consentModeUpdateFromGoogleValues(input.consentModeValues);
    var fromCmp = prefsFromConsentModeUpdate(update);
    return {
      analytics: fromCmp.analytics,
      advertising: fromCmp.advertising,
      authority: 'google_cmp',
    };
  }

  return {
    analytics: normalizeChoice(input && input.localStoragePrefs && input.localStoragePrefs.analytics) || 'denied',
    advertising:
      normalizeChoice(input && input.localStoragePrefs && input.localStoragePrefs.advertising) || 'denied',
    authority: 'custom_banner',
  };
}

function shouldShowSeaDaysCustomBanner(input) {
  var cmpEnabled = isGoogleCmpIntegrationEnabled(input && input.cmpEnabled);
  if (!cmpEnabled) return !(input && input.appClient);
  if (input && input.appClient) return false;
  if (input && input.cmpLoadFailed) return false;
  if (isCmpRegulatedRegion(input && input.consentModeValues)) return false;
  return true;
}

/**
 * Ad requests require explicit advertising prefs AND (when CMP regulated) IAB TCF API.
 * ad_storage alone is not treated as full TCF authorization.
 */
function hasAdvertisingConsentForAds(input) {
  var prefs = resolveEffectiveConsentPrefs(input);
  if (prefs.advertising !== 'granted') return false;

  var cmpEnabled = isGoogleCmpIntegrationEnabled(input && input.cmpEnabled);
  if (!cmpEnabled) return true;

  if (input && input.cmpLoadFailed) return false;

  var regulated = isCmpRegulatedRegion(input && input.consentModeValues);
  if (!regulated) return true;

  return input.hasTcfApi === true;
}

function shouldRequestNonPersonalizedAds(input) {
  if (hasAdvertisingConsentForAds(input)) {
    var cmpEnabled = isGoogleCmpIntegrationEnabled(input && input.cmpEnabled);
    var regulated = cmpEnabled && isCmpRegulatedRegion(input && input.consentModeValues);
    if (regulated && input && input.hasTcfApi) return false;
  }
  if (input && input.hasTcfApi) return false;
  return true;
}

function shouldDeferLocalStorageConsentWrite(input) {
  var cmpEnabled = isGoogleCmpIntegrationEnabled(input && input.cmpEnabled);
  if (!cmpEnabled) return false;
  if (input && input.cmpLoadFailed) return true;
  return isCmpRegulatedRegion(input && input.consentModeValues);
}

module.exports = {
  PURPOSE,
  AD_PURPOSE_KEYS: ['ad_storage', 'ad_user_data', 'ad_personalization'],
  isGoogleCmpIntegrationEnabled,
  isCmpRegulatedRegion,
  consentModeUpdateFromGoogleValues,
  prefsFromConsentModeUpdate,
  resolveEffectiveConsentPrefs,
  shouldShowSeaDaysCustomBanner,
  hasAdvertisingConsentForAds,
  shouldRequestNonPersonalizedAds,
  shouldDeferLocalStorageConsentWrite,
};
