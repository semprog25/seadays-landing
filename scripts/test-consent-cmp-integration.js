#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cmp = require('./lib/seadaysGoogleCmp');

const { test } = require('node:test');
const vm = require('node:vm');
const bridge = fs.readFileSync(path.join(__dirname, '../assets/js/seadays-google-cmp.js'), 'utf8');
const analytics = fs.readFileSync(path.join(__dirname, '../assets/js/seadays-analytics.js'), 'utf8');

function googleValues(adStorage, adUserData, adPersonalization, analyticsStorage) {
  return {
    adStoragePurposeConsentStatus: adStorage,
    adUserDataPurposeConsentStatus: adUserData,
    adPersonalizationPurposeConsentStatus: adPersonalization,
    analyticsStoragePurposeConsentStatus: analyticsStorage,
  };
}

test('integration disabled uses custom banner authority and localStorage', () => {
  const prefs = cmp.resolveEffectiveConsentPrefs({
    cmpEnabled: false,
    localStoragePrefs: { analytics: 'granted', advertising: 'granted' },
  });
  assert.strictEqual(prefs.authority, 'custom_banner');
  assert.strictEqual(prefs.advertising, 'granted');
  assert.strictEqual(
    cmp.hasAdvertisingConsentForAds({
      cmpEnabled: false,
      localStoragePrefs: { analytics: 'granted', advertising: 'granted' },
    }),
    true
  );
});

test('analytics granted alone never grants ads when disabled path', () => {
  assert.strictEqual(
    cmp.hasAdvertisingConsentForAds({
      cmpEnabled: false,
      localStoragePrefs: { analytics: 'granted', advertising: 'denied' },
    }),
    false
  );
});

test('production assets keep CMP integration flag off by default', () => {
  assert.match(analytics, /__SEADAYS_GOOGLE_CMP_INTEGRATION__ === true/);
  assert.doesNotMatch(analytics, /__SEADAYS_GOOGLE_CMP_INTEGRATION__ = true/);
});

test('head bootstrap path exists in analytics snippet generator', () => {
  const { getAnalyticsHeadHtml } = require('./lib/analyticsSnippet');
  const snippet = getAnalyticsHeadHtml();
  assert.match(snippet, /__SEADAYS_GOOGLE_CMP_HEAD_BOOTSTRAP__/);
  assert.match(snippet, /pauseAdRequests/);
});

const localGrant = { analytics: 'granted', advertising: 'granted' };

function browser({ stored = localGrant, appClient = false, hasTcfApi = true, withAnalytics = false, initialResponse } = {}) {
  let response = initialResponse;
  let timeout;
  const nodes = new Map();
  const storage = new Map(stored ? [['seadays_consent_prefs_v2', JSON.stringify(stored)]] : []);
  const parent = {
    appendChild(node) { nodes.set(node.id, node); node.parentNode = parent; },
    removeChild(node) { nodes.delete(node.id); },
  };
  const document = {
    readyState: 'complete', head: parent, body: parent, querySelector: () => null,
    getElementById: id => nodes.get(id), addEventListener() {},
    createElement: () => ({ setAttribute() {}, addEventListener() {} }),
  };
  const window = {
    __SEADAYS_GOOGLE_CMP_INTEGRATION__: true,
    googlefc: { callbackQueue: [], getGoogleConsentModeValues: () => response },
    location: { pathname: '/', search: appClient ? '?seadays_client=app' : '' },
    setTimeout(fn) { timeout = fn; },
  };
  if (hasTcfApi) window.__tcfapi = () => {};
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const context = vm.createContext({ window, document, localStorage, URLSearchParams });
  vm.runInContext(bridge, context);
  if (withAnalytics) vm.runInContext(analytics, context);
  return {
    window, nodes, timeout: () => timeout(),
    respond(values) {
      response = values;
      window.googlefc.callbackQueue[0].CONSENT_MODE_DATA_READY();
    },
  };
}

// Literal values exercise Google's external contract independently of the helper's constants.
const cases = [
  ['full grant', googleValues(1, 1, 1, 1), true, true],
  ['full refusal', googleValues(2, 2, 2, 2), false, false],
  ['analytics only', googleValues(2, 2, 2, 1), true, false],
  ['ads only', googleValues(1, 1, 1, 2), false, true],
  ['ad storage denied', googleValues(2, 1, 1, 1), true, false],
  ['ad user data denied', googleValues(1, 2, 1, 1), true, false],
  ['personalization denied', googleValues(1, 1, 2, 1), true, false],
  ['all purposes not applicable', googleValues(3, 3, 3, 3), true, true, true],
  ['one purpose not applicable', googleValues(3, 2, 2, 2), false, false],
  ['all unconfigured', googleValues(4, 4, 4, 4), false, false],
  ['unconfigured ad purpose', googleValues(1, 4, 1, 1), true, false],
  ['null', null, false, false],
  ['missing', undefined, false, false],
  ['empty', {}, false, false],
  ['incomplete', { adStoragePurposeConsentStatus: 3 }, false, false],
  ['missing analytics', googleValues(1, 1, 1, undefined), false, false],
  ['legacy response', { ad_storage: 'CONSENT_MODE_PURPOSE_STATUS_GRANTED' }, false, false],
  ['array', [1, 1, 1, 1], false, false],
  ['string enum', googleValues('1', 1, 1, 1), false, false],
  ['boolean enum', googleValues(true, 1, 1, 1), false, false],
  ['unknown status', googleValues(0, 0, 0, 0), false, false],
  ['unknown ad storage preserves explicit analytics consent', googleValues(0, 1, 1, 1), true, false],
  ['unconfigured analytics with all ad purposes granted', googleValues(1, 1, 1, 4), false, true],
  ['unrecognized enum', googleValues(1, 1, 1, 99), false, false],
];

for (const [name, values, allowAnalytics, allowAds, localAuthority = false] of cases) {
  for (const target of ['helper', 'browser']) {
    test(target + ' / ' + name, () => {
      const expected = {
        analytics: allowAnalytics ? 'granted' : 'denied',
        advertising: allowAds ? 'granted' : 'denied',
      };
      if (target === 'helper') {
        const input = { cmpEnabled: true, consentModeValues: values, localStoragePrefs: localGrant, hasTcfApi: true };
        const { authority, ...prefs } = cmp.resolveEffectiveConsentPrefs(input);
        assert.deepStrictEqual(prefs, expected);
        assert.strictEqual(authority === 'custom_banner', localAuthority);
        assert.strictEqual(cmp.hasAdvertisingConsentForAds(input), allowAds);
        assert.strictEqual(cmp.shouldShowSeaDaysCustomBanner(input), localAuthority);
        assert.strictEqual(cmp.shouldDeferLocalStorageConsentWrite(input), !localAuthority);
      } else {
        const h = browser();
        h.respond(values);
        const w = h.window;
        assert.deepStrictEqual({ ...w.seadaysGoogleCmpResolveEffectivePrefs(localGrant, false) }, expected);
        assert.strictEqual(w.seadaysGoogleCmpHasAdvertisingConsent(localGrant, false), allowAds);
        assert.strictEqual(w.seadaysGoogleCmpShouldShowCustomBanner(false), localAuthority);
        assert.strictEqual(w.seadaysGoogleCmpShouldDeferLocalStorageWrite(), !localAuthority);
      }
    });
  }
}

test('regulated ads still require TCF and app clients remain denied', () => {
  for (const appClient of [true, false]) {
    const values = googleValues(1, 1, 1, 1);
    const input = { cmpEnabled: true, appClient, hasTcfApi: appClient, consentModeValues: values };
    const h = browser({ appClient, hasTcfApi: appClient });
    h.respond(values);
    assert.strictEqual(h.window.seadaysGoogleCmpHasAdvertisingConsent(localGrant, appClient), false);
    assert.strictEqual(cmp.hasAdvertisingConsentForAds(input), false);
    assert.strictEqual(cmp.shouldRequestNonPersonalizedAds(input), !appClient);
    assert.strictEqual(h.window.seadaysGoogleCmpShouldRequestNpa(localGrant, appClient), !appClient);
    if (appClient) {
      h.respond(googleValues(3, 3, 3, 3));
      assert.strictEqual(h.window.seadaysGoogleCmpShouldShowCustomBanner(true), false);
      assert.strictEqual(h.window.seadaysGoogleCmpHasAdvertisingConsent(localGrant, true), false);
    }
  }
});

test('pending, timeout and late invalid callback keep a stored grant closed', () => {
  const h = browser({ withAnalytics: true });
  const w = h.window;
  function assertClosed() {
    assert.strictEqual(w.seadaysGoogleCmpHasAdvertisingConsent(localGrant, false), false);
    assert.strictEqual(w.seadaysHasAdvertisingConsent(), false);
    assert.strictEqual(w.seadaysGoogleCmpShouldShowCustomBanner(false), false);
    w.seadaysOpenCookieSettings();
    assert.strictEqual(h.nodes.has('seadays-consent-banner'), false);
  }
  assertClosed();
  h.timeout();
  assert.strictEqual(w.seadaysGoogleCmpGetState().loadFailed, true);
  assertClosed();
  h.respond(null);
  assertClosed();
  h.respond(googleValues(3, 3, 3, 3));
  assert.strictEqual(w.seadaysHasAdvertisingConsent(), true);
  h.respond(undefined);
  assertClosed();
  const failed = { cmpEnabled: true, cmpLoadFailed: true, consentModeValues: googleValues(3, 3, 3, 3), localStoragePrefs: localGrant };
  assert.strictEqual(cmp.hasAdvertisingConsentForAds(failed), false);
  assert.strictEqual(cmp.shouldShowSeaDaysCustomBanner(failed), false);
});

test('late non-applicability offers the local banner only while local authority holds', () => {
  const h = browser({ withAnalytics: true, stored: null });
  h.timeout();
  h.respond(googleValues(3, 3, 3, 3));
  assert.strictEqual(h.nodes.has('seadays-consent-banner'), true);
  h.respond(null);
  assert.strictEqual(h.nodes.has('seadays-consent-banner'), false);
});

test('readable Google values before its readiness callback cannot grant authority', () => {
  const values = googleValues(3, 3, 3, 3);
  const h = browser({ initialResponse: values, withAnalytics: true });
  assert.strictEqual(h.window.seadaysGoogleCmpGetState().ready, false);
  assert.strictEqual(h.window.seadaysHasAdvertisingConsent(), false);
  h.respond(values);
  assert.strictEqual(h.window.seadaysHasAdvertisingConsent(), true);
});

test('confirmed non-applicability honors a locally refused ad choice', () => {
  const stored = { analytics: 'granted', advertising: 'denied' };
  const values = googleValues(3, 3, 3, 3);
  const h = browser({ stored, withAnalytics: true });
  h.respond(values);
  assert.deepStrictEqual({ ...h.window.seadaysGetConsentPrefs() }, stored);
  assert.strictEqual(h.window.seadaysHasAdvertisingConsent(), false);
  assert.strictEqual(cmp.hasAdvertisingConsentForAds({ cmpEnabled: true, consentModeValues: values, localStoragePrefs: stored }), false);
  h.window.seadaysOpenCookieSettings();
  assert.strictEqual(h.nodes.has('seadays-consent-banner'), true);
});

test('a getter failure supersedes an earlier regulated grant', () => {
  const h = browser({ withAnalytics: true });
  h.respond(googleValues(1, 1, 1, 1));
  assert.strictEqual(h.window.seadaysHasAdvertisingConsent(), true);
  h.window.googlefc.getGoogleConsentModeValues = () => { throw Error('mock CMP unavailable'); };
  h.respond(undefined);
  assert.strictEqual(h.window.seadaysHasAdvertisingConsent(), false);
  assert.strictEqual(h.window.seadaysGoogleCmpShouldShowCustomBanner(false), false);
});

test('opening CMP settings ends denied even if revocation synchronously repeats the previous decision', () => {
  const h = browser({ withAnalytics: true });
  const granted = googleValues(1, 1, 1, 1);
  h.respond(granted);
  const w = h.window;
  w.googlefc.showRevocationMessage = () => h.respond(granted);
  w.seadaysOpenCookieSettings();
  assert.strictEqual(w.seadaysHasAdvertisingConsent(), false);
});
