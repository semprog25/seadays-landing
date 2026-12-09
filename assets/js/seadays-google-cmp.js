/**
 * Google Privacy & messaging (googlefc) bridge — inactive unless
 * window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ === true before seadays-analytics.js runs.
 */
(function () {
  'use strict';

  if (window.__SEADAYS_GOOGLE_CMP_BRIDGE__) return;
  window.__SEADAYS_GOOGLE_CMP_BRIDGE__ = true;

  var ENABLED = window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ === true;
  var LOAD_TIMEOUT_MS = 8000;
  var state = {
    enabled: ENABLED,
    ready: !ENABLED,
    loadFailed: false,
    regulated: false,
    consentModeValues: null,
  };

  function readGoogleConsentModeValues() {
    try {
      if (window.googlefc && typeof window.googlefc.getGoogleConsentModeValues === 'function') {
        return window.googlefc.getGoogleConsentModeValues() || null;
      }
    } catch (e) {}
    return null;
  }

  function refreshFromGoogleFc() {
    state.consentModeValues = readGoogleConsentModeValues();
    state.regulated = window.seadaysGoogleCmpIsRegulatedRegion(state.consentModeValues);
    state.ready = true;
    state.loadFailed = false;
    if (typeof window.seadaysOnGoogleCmpReady === 'function') {
      window.seadaysOnGoogleCmpReady(state);
    }
  }

  function markLoadFailed() {
    state.loadFailed = true;
    state.ready = true;
    state.regulated = false;
    state.consentModeValues = null;
    if (typeof window.seadaysOnGoogleCmpReady === 'function') {
      window.seadaysOnGoogleCmpReady(state);
    }
  }

  function bootstrapGoogleFcCallbacks() {
    window.googlefc = window.googlefc || {};
    window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
    window.googlefc.callbackQueue.push({
      CONSENT_MODE_DATA_READY: function () {
        refreshFromGoogleFc();
      },
    });
  }

  function start() {
    if (!ENABLED) return;
    bootstrapGoogleFcCallbacks();
    if (window.__SEADAYS_GOOGLE_CMP_CONSENT_MODE_READY__) {
      refreshFromGoogleFc();
    }
    window.setTimeout(function () {
      if (!state.ready) markLoadFailed();
    }, LOAD_TIMEOUT_MS);
  }

  window.seadaysGoogleCmpGetState = function () {
    return {
      enabled: state.enabled,
      ready: state.ready,
      loadFailed: state.loadFailed,
      regulated: state.regulated,
      consentModeValues: state.consentModeValues,
    };
  };

  window.seadaysGoogleCmpShowRevocation = function () {
    try {
      if (window.googlefc && typeof window.googlefc.showRevocationMessage === 'function') {
        window.googlefc.showRevocationMessage();
        return true;
      }
    } catch (e) {}
    return false;
  };

  // GoogleFcConsentModeUserStatus and ConsentModePurposeStatusEnum:
  // https://developers.google.com/funding-choices/fc-api-docs
  var PURPOSE = { UNKNOWN: 0, GRANTED: 1, DENIED: 2, NOT_APPLICABLE: 3, NOT_CONFIGURED: 4 };
  var FIELDS = {
    ad_storage: 'adStoragePurposeConsentStatus',
    ad_user_data: 'adUserDataPurposeConsentStatus',
    ad_personalization: 'adPersonalizationPurposeConsentStatus',
    analytics_storage: 'analyticsStoragePurposeConsentStatus',
  };
  var purposeFields = Object.values(FIELDS);

  function validResponse(values) {
    return values != null && typeof values === 'object' && !Array.isArray(values) &&
      purposeFields.every(function (field) {
        var status = values[field];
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
    var valid = validResponse(values);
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

  window.seadaysGoogleCmpIsRegulatedRegion = isCmpRegulatedRegion;

  /** Keep aligned with scripts/lib/seadaysGoogleCmp.js */
  window.seadaysGoogleCmpResolveEffectivePrefs = function (localStoragePrefs, appClient) {
    if (!ENABLED) return null;
    if (appClient) return { analytics: 'denied', advertising: 'denied' };
    if (!state.ready || state.loadFailed) return { analytics: 'denied', advertising: 'denied' };
    if (window.seadaysGoogleCmpIsRegulatedRegion(state.consentModeValues)) {
      var u = consentModeUpdateFromGoogleValues(state.consentModeValues);
      var adsOk =
        u.ad_storage === 'granted' && u.ad_user_data === 'granted' && u.ad_personalization === 'granted';
      return {
        analytics: u.analytics_storage === 'granted' ? 'granted' : 'denied',
        advertising: adsOk ? 'granted' : 'denied',
      };
    }
    var a = localStoragePrefs && localStoragePrefs.analytics;
    var d = localStoragePrefs && localStoragePrefs.advertising;
    return {
      analytics: a === 'granted' || a === 'denied' ? a : 'denied',
      advertising: d === 'granted' || d === 'denied' ? d : 'denied',
    };
  };

  window.seadaysGoogleCmpShouldShowCustomBanner = function (appClient) {
    if (!ENABLED || appClient) return false;
    if (state.loadFailed) return false;
    if (!state.ready) return false;
    return !window.seadaysGoogleCmpIsRegulatedRegion(state.consentModeValues);
  };

  window.seadaysGoogleCmpHasAdvertisingConsent = function (localStoragePrefs, appClient) {
    var prefs = window.seadaysGoogleCmpResolveEffectivePrefs(localStoragePrefs, appClient);
    if (!prefs || prefs.advertising !== 'granted') return false;
    return !isCmpRegulatedRegion(state.consentModeValues) || typeof window.__tcfapi === 'function';
  };

  window.seadaysGoogleCmpShouldRequestNpa = function (localStoragePrefs, appClient) {
    if (window.seadaysGoogleCmpHasAdvertisingConsent(localStoragePrefs, appClient)) {
      if (
        ENABLED &&
        window.seadaysGoogleCmpIsRegulatedRegion(state.consentModeValues) &&
        typeof window.__tcfapi === 'function'
      ) {
        return false;
      }
    }
    if (typeof window.__tcfapi === 'function') return false;
    return true;
  };

  window.seadaysGoogleCmpShouldDeferLocalStorageWrite = function () {
    if (!ENABLED || state.loadFailed) return true;
    return window.seadaysGoogleCmpIsRegulatedRegion(state.consentModeValues);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
