'use strict';

const { readTcfEvent } = require('./tcfDecision');
const { isCmpRegulatedRegion, resolveEffectiveConsentPrefs } = require('./seadaysGoogleCmp');

function install() {
  if (window.__SEADAYS_GOOGLE_CMP_BRIDGE__) return;
  window.__SEADAYS_GOOGLE_CMP_BRIDGE__ = true;
  const enabled = window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ === true;
  let modeReady = false;
  let decision = null;
  let loadFailed = false;
  let generation = 0;
  let listenerId;
  let subscribedApi;
  let awaitingAction = window.__SEADAYS_CMP_SETTINGS_REQUESTED__ === true;
  let interacted = false;
  let uiListenerId = null;
  let revision = 0;
  let lastUpdated = 0;

  function readValues() {
    try {
      return modeReady ? window.googlefc.getGoogleConsentModeValues() : null;
    } catch { return null; }
  }
  function prefs(localStoragePrefs, appClient) {
    return resolveEffectiveConsentPrefs({ cmpEnabled: enabled, appClient, localStoragePrefs,
      consentModeValues: readValues(), cmpLoadFailed: loadFailed || window.__tcfapi !== subscribedApi }, decision);
  }
  function notify() {
    window.seadaysOnGoogleCmpReady?.(window.seadaysGoogleCmpGetState());
  }
  function refresh() {
    loadFailed = false;
    notify();
  }
  function subscribe() {
    const current = ++generation;
    const previous = listenerId;
    listenerId = undefined;
    subscribedApi = undefined;
    modeReady = false;
    decision = null;
    uiListenerId = null;
    loadFailed = false;
    notify();
    if (previous !== undefined) {
      try { window.__tcfapi('removeEventListener', 2, () => {}, previous); } catch {}
    }
    const fc = window.googlefc = window.googlefc || {};
    const queue = fc.callbackQueue = fc.callbackQueue || [];
    let subscribed = false;
    queue.push({ CONSENT_MODE_DATA_READY() {
      if (current !== generation) return;
      modeReady = true;
      refresh();
    } });
    queue.push({ CONSENT_API_READY() {
      if (current !== generation || subscribed) return;
      subscribed = true;
      try {
        subscribedApi = window.__tcfapi;
        window.__tcfapi('addEventListener', 2, (data, success) => {
          if (current !== generation) return;
          if (data?.listenerId !== undefined) listenerId = data.listenerId;
          const next = readTcfEvent(data, success);
          const previousDecision = decision;
          const completesUi = uiListenerId !== null && data?.listenerId === uiListenerId;
          uiListenerId = null;
          const eventRevision = ++revision;
          decision = null;
          if (data?.eventStatus === 'cmpuishown') awaitingAction = true;
          if (!next || next.updated < lastUpdated) {
            refresh();
            return;
          }
          if (next.uiShown) {
            lastUpdated = next.updated;
            if (Number.isInteger(data.listenerId) && data.listenerId >= 0) uiListenerId = data.listenerId;
            refresh();
            return;
          }
          if (next.applicable) lastUpdated = next.updated;
          if (data.eventStatus === 'useractioncomplete') {
            interacted = true;
            // LastUpdated has UTC-day precision. A completion outside a fresh UI
            // cycle is indistinguishable from a replay, even with a valid TC string.
            if (next.applicable && !completesUi) {
              refresh();
              return;
            }
            awaitingAction = false;
            refresh();
            // The TCF listener can run before Google's Consent Mode handler.
            // Close immediately, then join the current Google values after dispatch.
            window.setTimeout(() => {
              if (current !== generation || eventRevision !== revision) return;
              decision = next;
              refresh();
            }, 0);
          } else if (next.applicable && (awaitingAction || interacted)) {
            // A saved decision can narrow an established grant. It cannot
            // establish authority or reinstate a withdrawn or pending grant.
            if (!awaitingAction && previousDecision?.applicable) {
              // Google can withdraw an ad purpose without changing the TC string.
              // Its current getter cannot establish what it returned for the old grant.
              decision = { ...next, advertising: false };
            }
            refresh();
          } else {
            decision = next;
            refresh();
          }
        });
      } catch {
        ++revision;
        decision = null;
        refresh();
      }
    } });
    window.setTimeout(() => {
      if (current === generation && prefs().authority === 'cmp_fail_closed') {
        loadFailed = true;
        notify();
      }
    }, 8000);
  }

  window.seadaysGoogleCmpIsRegulatedRegion = isCmpRegulatedRegion;
  window.seadaysGoogleCmpGetState = () => ({
    enabled, ready: !enabled || modeReady || loadFailed, loadFailed,
    authority: prefs().authority,
    regulated: enabled && prefs().authority !== 'custom_banner', consentModeValues: readValues(),
  });
  window.seadaysGoogleCmpResolveEffectivePrefs = (local, app) => {
    if (!enabled) return null;
    const { analytics, advertising } = prefs(local, app);
    return { analytics, advertising };
  };
  window.seadaysGoogleCmpShouldShowCustomBanner = app => enabled && prefs(null, app).authority === 'custom_banner';
  window.seadaysGoogleCmpShouldDeferLocalStorageWrite = () => !window.seadaysGoogleCmpShouldShowCustomBanner(false);
  window.seadaysGoogleCmpHasAdvertisingConsent = (local, app) => enabled && prefs(local, app).advertising === 'granted';
  window.seadaysGoogleCmpShouldRequestNpa = () =>
    window.seadaysGoogleCmpShouldShowCustomBanner(false) || typeof window.__tcfapi !== 'function';
  window.seadaysGoogleCmpShowRevocation = () => {
    if (!enabled) return false;
    awaitingAction = true;
    uiListenerId = null;
    ++revision;
    decision = null;
    notify();
    try {
      if (typeof window.googlefc?.showRevocationMessage !== 'function') return false;
      window.googlefc.showRevocationMessage();
      return true;
    } catch { return false; }
  };
  if (enabled) {
    subscribe();
    window.addEventListener('pageshow', event => { if (event.persisted) subscribe(); });
  }
}
install();
