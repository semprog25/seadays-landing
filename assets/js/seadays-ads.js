/**
 * SeaDays AdSense runtime (manual units only — no Auto Ads).
 * Loads only when:
 *  - website ad serving is enabled
 *  - page contains .seadays-ad-slot
 *  - advertising consent is granted (Consent Mode ad_* signals)
 *  - slot has data-ad-client + data-ad-slot
 * Does not track ad impressions/clicks.
 */
(function () {
  'use strict';

  if (window.__SEADAYS_ADS_RUNTIME__) return;
  window.__SEADAYS_ADS_RUNTIME__ = true;

  // Hold serving until the website is cleared to show ads.
  var WEBSITE_AD_SERVING_ENABLED = false;
  var SCRIPT_ID = 'seadays-adsense-script';
  var SCRIPT_SRC = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
  var LOAD_TIMEOUT_MS = 8000;
  var loaderPromise;
  var loaderClient;
  var pendingInitialization;
  var cmpRequestsResumed = false;
  var attemptedSlots = new WeakSet();

  function getSlots() {
    return Array.prototype.slice.call(
      document.querySelectorAll('.seadays-ad-slot[data-ad-placement="article-mid"]')
    );
  }

  function hasAdvertisingConsent() {
    try {
      if (typeof window.seadaysHasAdvertisingConsent === 'function') {
        return window.seadaysHasAdvertisingConsent() === true;
      }
      if (isCmpIntegrationEnabled()) return false;
      if (typeof window.seadaysGetConsentPrefs === 'function') {
        var prefs = window.seadaysGetConsentPrefs();
        return !!prefs && typeof prefs === 'object' && !Array.isArray(prefs) &&
          Object.prototype.hasOwnProperty.call(prefs, 'advertising') && prefs.advertising === 'granted';
      }
    } catch (e) {}
    return false;
  }

  function setSlotInactive(slot, inactive) {
    if (!slot) return;
    if (inactive) {
      slot.classList.add('seadays-ad-slot--inactive');
      slot.classList.remove('seadays-ad-slot--ready');
    } else {
      slot.classList.remove('seadays-ad-slot--inactive');
      slot.classList.add('seadays-ad-slot--ready');
    }
  }

  function isCmpIntegrationEnabled() {
    return window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ === true;
  }

  function applyAdvertisingPreference() {
    if (!hasAdvertisingConsent()) return false;
    try {
      var nonPersonalized = typeof window.seadaysShouldRequestNonPersonalizedAds === 'function'
        ? window.seadaysShouldRequestNonPersonalizedAds()
        : typeof window.__tcfapi !== 'function';
      if (!hasAdvertisingConsent()) return false;
      window.adsbygoogle = window.adsbygoogle || [];
      if (nonPersonalized) window.adsbygoogle.requestNonPersonalizedAds = 1;
      return true;
    } catch (e) {
      return false;
    }
  }

  function resumePausedAdRequestsIfAllowed() {
    if (cmpRequestsResumed || !isCmpIntegrationEnabled() || !hasAdvertisingConsent()) return;
    // The active vendor API exposes pauseAdRequests as a setter.
    cmpRequestsResumed = true;
    window.adsbygoogle.pauseAdRequests = 0;
  }

  function isAdLoaderReady() {
    var api = window.adsbygoogle;
    // Google's loader installs a push handler in place of the ordinary queue.
    return !!api && typeof api.push === 'function' && api.push !== Array.prototype.push;
  }

  function ensureAdsByGoogle(clientId) {
    if (loaderPromise) return loaderPromise;
    loaderClient = clientId;
    // Keep failures terminal for this document. Reload starts a new attempt.
    loaderPromise = new Promise(function (resolve) {
      var src = SCRIPT_SRC + '?client=' + encodeURIComponent(clientId);
      var script;
      var timer;

      function finish(ready) {
        window.clearTimeout(timer);
        if (script) {
          script.removeEventListener('load', onLoad);
          script.removeEventListener('error', onFailure);
        }
        resolve(ready);
      }

      function onLoad() {
        finish(isAdLoaderReady());
      }

      function onFailure() {
        finish(false);
      }

      try {
        script = document.getElementById(SCRIPT_ID);
        var create = !script;
        if (create) {
          script = document.createElement('script');
          script.id = SCRIPT_ID;
          script.async = true;
          script.src = src;
          script.crossOrigin = 'anonymous';
        } else if (script.src !== src) {
          finish(false);
          return;
        } else if (isAdLoaderReady()) {
          // The CMP head may have loaded the vendor library before this runtime.
          finish(true);
          return;
        }
        script.addEventListener('load', onLoad);
        script.addEventListener('error', onFailure);
        timer = window.setTimeout(onFailure, LOAD_TIMEOUT_MS);
        if (create) document.head.appendChild(script);
      } catch (e) {
        finish(false);
      }
    });
    return loaderPromise;
  }

  function getEligibleClient(slot) {
    if (attemptedSlots.has(slot) || slot.getAttribute('data-ad-filled') === '1') return '';
    var ins = slot.querySelector('ins.adsbygoogle');
    if (!ins) return '';
    var client = (ins.getAttribute('data-ad-client') || '').trim();
    var unit = (ins.getAttribute('data-ad-slot') || '').trim();
    return /^ca-pub-\d{10,}$/.test(client) && /^\d{5,}$/.test(unit) ? client : '';
  }

  function fillSlot(slot) {
    attemptedSlots.add(slot);
    setSlotInactive(slot, false);
    try {
      // Manual unit only — never enable_page_level_ads / Auto Ads.
      window.adsbygoogle.push({});
      slot.setAttribute('data-ad-filled', '1');
    } catch (e) {
      setSlotInactive(slot, true);
    }
  }

  function stopInitialization(slots) {
    pendingInitialization = null;
    slots.forEach(function (slot) {
      setSlotInactive(slot, true);
    });
  }

  function syncAdSlots() {
    var slots = getSlots();
    if (!WEBSITE_AD_SERVING_ENABLED || !hasAdvertisingConsent()) {
      stopInitialization(slots);
      if (cmpRequestsResumed) {
        cmpRequestsResumed = false;
        window.adsbygoogle.pauseAdRequests = 1;
      }
      return;
    }
    if (isCmpIntegrationEnabled() && !cmpRequestsResumed) {
      // Re-show previously filled units on regrant without pushing them again.
      var filled = slots.filter(function (slot) {
        return attemptedSlots.has(slot) && slot.getAttribute('data-ad-filled') === '1';
      });
      if (filled.length && applyAdvertisingPreference()) {
        resumePausedAdRequestsIfAllowed();
        if (hasAdvertisingConsent()) filled.forEach(function (slot) { setSlotInactive(slot, false); });
      }
    }
    if (pendingInitialization) return;

    var client = slots.map(getEligibleClient).find(function (eligibleClient) {
      return eligibleClient && (!loaderClient || eligibleClient === loaderClient);
    });
    if (!client) return;

    // Identity distinguishes the current consent attempt from callbacks queued before withdrawal.
    var initialization = {};
    pendingInitialization = initialization;
    // Set the queue preference before a runtime-owned script can execute.
    if (!applyAdvertisingPreference() || pendingInitialization !== initialization) {
      if (pendingInitialization === initialization) stopInitialization(slots);
      return;
    }
    ensureAdsByGoogle(client)
      .then(function (ready) {
        if (pendingInitialization !== initialization) return;
        if (!ready || !isAdLoaderReady() || !applyAdvertisingPreference()) {
          if (pendingInitialization === initialization) stopInitialization(getSlots());
          return;
        }
        if (pendingInitialization !== initialization) return;
        resumePausedAdRequestsIfAllowed();

        getSlots().forEach(function (slot) {
          if (pendingInitialization === initialization && hasAdvertisingConsent() && getEligibleClient(slot) === client) {
            fillSlot(slot);
          }
        });
        if (pendingInitialization === initialization) pendingInitialization = null;
      })
      .catch(function () {
        if (pendingInitialization === initialization) stopInitialization(getSlots());
      });
  }

  window.seadaysSyncAdSlots = syncAdSlots;

  function init() {
    syncAdSlots();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
