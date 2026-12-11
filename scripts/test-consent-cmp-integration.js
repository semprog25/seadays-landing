#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cmp = require('./lib/seadaysGoogleCmp');

const { test } = require('node:test');
const { TCModel, Segment, SegmentEncoder, PurposeRestriction } = require('@iabtechlabtcf/core');
// Exercise the consent lifecycle with website serving enabled in this fixture.
const ads = fs.readFileSync(path.join(__dirname, '../assets/js/seadays-ads.js'), 'utf8')
  .replace('var WEBSITE_AD_SERVING_ENABLED = false;', 'var WEBSITE_AD_SERVING_ENABLED = true;');

// Encode real, service-specific TCF v2.3 segments without a network-backed GVL.
function tcEvent(eventStatus = 'tcloaded', configure = () => {}) {
  const model = new TCModel();
  model.cmpId = 300;
  model.isServiceSpecific = true;
  model.vendorListVersion = 100;
  model.policyVersion = 5;
  model.created = model.lastUpdated = new Date(Math.floor(Date.now() / 86400000) * 86400000 - 86400000);
  model.vendorsDisclosed.set(755);
  model.vendorConsents.set(755);
  model.vendorLegitimateInterests.set(755);
  for (const id of [1, 3, 4]) model.purposeConsents.set(id);
  for (const id of [2, 7, 9, 10]) model.purposeLegitimateInterests.set(id);
  configure(model);
  const tcString = [Segment.CORE, Segment.VENDORS_DISCLOSED].map(s => SegmentEncoder.encode(model, s)).join('.');
  return { gdprApplies: true, cmpStatus: 'loaded', eventStatus, listenerId: 7,
    tcString, cmpId: model.cmpId, cmpVersion: model.cmpVersion, isServiceSpecific: model.isServiceSpecific, tcfPolicyVersion: model.policyVersion,
    vendor: { consents: { 755: model.vendorConsents.has(755) }, legitimateInterests: { 755: model.vendorLegitimateInterests.has(755) } },
    purpose: { consents: Object.fromEntries([...model.purposeConsents].map(([id, value]) => [id, value])),
      legitimateInterests: Object.fromEntries([...model.purposeLegitimateInterests].map(([id, value]) => [id, value])) } };
}
const outside = { gdprApplies: false, tcfPolicyVersion: 5, cmpId: 300, cmpVersion: 1 };
const flush = () => new Promise(resolve => setImmediate(resolve));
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

function browser({ stored = localGrant, appClient = false, hasTcfApi = true, withAnalytics = false, withAds = false, initialResponse } = {}) {
  let response = initialResponse;
  const timers = new Map();
  const tcfListeners = [];
  const pageListeners = {};
  const docListeners = {};
  const pushes = [];
  const scripts = [];
  const slots = [];
  function addSlot() {
    const attrs = new Map();
    slots.push({ classList: { add() {}, remove() {} },
      getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
      querySelector: () => ({ getAttribute: name => name === 'data-ad-client' ? 'ca-pub-3084834499411817' : '4330928521' }) });
  }
  if (withAds) addSlot();
  const nodes = new Map();
  const storage = new Map(stored ? [['seadays_consent_prefs_v2', JSON.stringify(stored)]] : []);
  const parent = {
    appendChild(node) { if (node.src) scripts.push(node); nodes.set(node.id, node); node.parentNode = parent; },
    removeChild(node) { nodes.delete(node.id); },
  };
  const document = {
    readyState: 'complete', head: parent, body: parent, querySelector: selector => selector === '.seadays-ad-slot' ? slots[0] : null,
    querySelectorAll: () => slots,
    getElementById: id => nodes.get(id), addEventListener(type, cb) { docListeners[type] = cb; },
    createElement: () => ({ setAttribute() {}, addEventListener(type, cb) { this[type] = cb; }, removeEventListener() {} }),
  };
  const window = {
    __SEADAYS_GOOGLE_CMP_INTEGRATION__: true,
    googlefc: { callbackQueue: [], getGoogleConsentModeValues: () => response },
    location: { pathname: '/', href: 'https://seadays.app/', search: appClient ? '?seadays_client=app' : '' },
    setTimeout(fn, ms) { if (ms === 0) return setImmediate(fn); const id = Symbol(); timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, cb) { pageListeners[type] = cb; },
  };
  if (hasTcfApi) window.__tcfapi = (command, version, cb) => {
    assert.equal(version, 2);
    if (command === 'addEventListener') tcfListeners.push(cb);
  };
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const context = vm.createContext({ window, document, localStorage, URLSearchParams, URL });
  vm.runInContext(bridge, context);
  if (withAds) vm.runInContext(ads, context);
  if (withAnalytics || withAds) vm.runInContext(analytics, context);
  function fire(key) {
    for (const item of window.googlefc.callbackQueue) item[key]?.();
  }
  return {
    window, nodes, storage, pushes, scripts, tcfListeners, addSlot,
    storeClick() {
      const anchor = { closest: () => null, getAttribute: () => 'https://play.google.com/store/apps/' };
      docListeners.click?.({ target: { closest: () => anchor } });
    },
    apiReady: () => fire('CONSENT_API_READY'),
    event: (data, success = true) => tcfListeners.at(-1)?.(data, success),
    values(v) { response = v; },
    modeReady: () => fire('CONSENT_MODE_DATA_READY'),
    restore: () => pageListeners.pageshow?.({ persisted: true }),
    loaded() {
      window.adsbygoogle = { push: entry => pushes.push(entry), pauseAdRequests: 1 };
      nodes.get('seadays-adsense-script')?.load?.();
    },
    timeout: () => { for (const fn of timers.values()) fn(); },
    respond(values) {
      response = values;
      fire('CONSENT_MODE_DATA_READY');
      fire('CONSENT_API_READY');
      const nonApplicable = values && Object.values(values).length === 4 && Object.values(values).every(v => v === 3);
      if (values) tcfListeners.at(-1)?.(nonApplicable ? outside : tcEvent(), true);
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
        const input = { cmpEnabled: true, consentModeValues: values, localStoragePrefs: localGrant, hasTcfApi: true, tcData: localAuthority ? outside : tcEvent(), tcfSuccess: true };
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

const full = googleValues(1, 1, 1, 1);
const na = googleValues(3, 3, 3, 3);
function integration() { return browser({ withAds: true }); }
function updates(h) { return (h.window.dataLayer || []).filter(args => args[0] === 'consent' && args[1] === 'update'); }
function adsAllowed(h) { return h.window.seadaysHasAdvertisingConsent(); }

for (const order of ['mode first', 'TCF first']) {
  test('actual runtimes join both callbacks once, ' + order, async () => {
    const h = integration();
    h.values(full);
    h.apiReady();
    h.apiReady();
    if (order === 'mode first') h.modeReady();
    else h.event(tcEvent());
    assert.equal(adsAllowed(h), false);
    assert.equal(h.scripts.length, 0);
    if (order === 'mode first') h.event(tcEvent());
    else h.modeReady();
    assert.equal(adsAllowed(h), true);
    assert.equal(h.tcfListeners.length, 1);
    h.loaded();
    await flush();
    assert.equal(h.pushes.length, 1);
    assert.equal(updates(h).length, 0);
  });
}

for (const [label, event, success = true] of [
  ['pending UI', { ...tcEvent(), eventStatus: 'cmpuishown' }],
  ['stub', { ...tcEvent(), cmpStatus: 'stub' }],
  ['unknown scope', { ...tcEvent(), gdprApplies: undefined }],
  ['unsuccessful callback', tcEvent(), false],
  ['missing TCData', null],
  ['missing string', { ...tcEvent(), tcString: '' }],
  ['invalid base64url', { ...tcEvent(), tcString: '!!!!' }],
  ['plausible truncated core', { ...tcEvent(), tcString: tcEvent().tcString.slice(0, 28) }],
  ['duplicate core', { ...tcEvent(), tcString: tcEvent().tcString + '.' + tcEvent().tcString.split('.')[0] }],
  ['missing disclosed segment', { ...tcEvent(), tcString: tcEvent().tcString.split('.')[0] }],
  ['non-service-specific', tcEvent('tcloaded', m => { m.isServiceSpecific = false; })],
  ['Google vendor refused', tcEvent('tcloaded', m => m.vendorConsents.unset(755))],
  ['Google undisclosed', tcEvent('tcloaded', m => m.vendorsDisclosed.unset(755))],
  ['purpose 4 refused', tcEvent('tcloaded', m => m.purposeConsents.unset(4))],
  ['missing purpose 7 LI', tcEvent('tcloaded', m => m.purposeLegitimateInterests.unset(7))],
  ['publisher restricts Google', tcEvent('tcloaded', m => m.publisherRestrictions.add(755, new PurposeRestriction(1, 0)))],
  ['contradictory surfaced vendor', { ...tcEvent(), vendor: { consents: {755: false} } }],
]) {
  test('saved grant and Google grants cannot override ' + label, async () => {
    const h = integration();
    h.values(full);
    h.apiReady();
    h.event(event, success);
    h.modeReady();
    await flush();
    assert.equal(adsAllowed(h), false);
    assert.equal(h.scripts.length, 0);
    assert.equal(h.pushes.length, 0);
    assert.equal(h.window.seadaysGoogleCmpShouldShowCustomBanner(false), false);
  });
}

test('mixed Google signals retain independent analytics and Google is the only regulated writer', async () => {
  const h = integration();
  h.respond(googleValues(1, 2, 1, 1));
  assert.deepEqual({ ...h.window.seadaysGetConsentPrefs() }, { analytics: 'granted', advertising: 'denied' });
  assert.equal(updates(h).length, 0);
  h.values(googleValues(1, 1, 1, 2));
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.deepEqual({ ...h.window.seadaysGetConsentPrefs() }, { analytics: 'denied', advertising: 'granted' });
  assert.equal(updates(h).length, 0);
});

test('withdrawal cancels pending loader and rejects stale Google grants and TCF replay until regrant', async () => {
  const h = integration();
  h.respond(full);
  assert.equal(adsAllowed(h), true);
  showCmp(h);
  assert.equal(adsAllowed(h), false);
  h.event(tcEvent('useractioncomplete', m => m.vendorConsents.unset(755)));
  h.loaded();
  await flush();
  assert.equal(h.pushes.length, 0);
  h.event(tcEvent());
  h.modeReady();
  assert.equal(adsAllowed(h), false);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.equal(h.pushes.length, 1);
  h.addSlot();
  h.values(googleValues(2, 2, 2, 2));
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  assert.equal(h.window.adsbygoogle.pauseAdRequests, 1);
  assert.equal(adsAllowed(h), false);
  h.values(full);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.equal(h.pushes.length, 2);
});

for (const revocation of ['absent', 'throws', 'replays']) {
  test('opening settings blocks before ' + revocation + ' revocation and waits for a new action', async () => {
    const h = integration();
    h.respond(full);
    if (revocation !== 'absent') h.window.googlefc.showRevocationMessage = () => {
      assert.equal(adsAllowed(h), false);
      if (revocation === 'throws') throw Error('blocked');
      h.modeReady();
      h.event(tcEvent());
    };
    h.window.seadaysOpenCookieSettings();
    h.modeReady();
    h.event(tcEvent());
    assert.equal(adsAllowed(h), false);
    assert.equal(h.nodes.has('seadays-consent-banner'), false);
    showCmp(h);
    h.event(tcEvent('useractioncomplete'));
    await flush();
    assert.equal(adsAllowed(h), true);
  });
}

test('late valid decision recovers after timeout, stored local grant alone never recovers', () => {
  const h = integration();
  h.values(full);
  h.modeReady();
  h.timeout();
  assert.equal(adsAllowed(h), false);
  h.apiReady();
  h.event(tcEvent());
  assert.equal(adsAllowed(h), true);
});

test('back-forward cache restore invalidates the old subscription before replay', () => {
  const h = integration();
  h.respond(full);
  const previous = h.tcfListeners[0];
  h.restore();
  assert.equal(adsAllowed(h), false);
  previous?.(tcEvent(), true);
  assert.equal(adsAllowed(h), false);
  h.modeReady();
  h.apiReady();
  h.event(tcEvent());
  assert.equal(adsAllowed(h), true);
});

test('contradictory non-applicability cannot expose a second consent banner', () => {
  const h = browser({ withAds: true, stored: null });
  h.apiReady();
  h.event(tcEvent());
  h.values(na);
  h.modeReady();
  h.window.seadaysOpenCookieSettings();
  assert.equal(h.nodes.has('seadays-consent-banner'), false);
  assert.equal(adsAllowed(h), false);
});

test('late CMP grant after opening settings before either callback waits for real user action', async () => {
  const h = integration();
  h.window.seadaysOpenCookieSettings();
  h.respond(full);
  assert.equal(adsAllowed(h), false);
  assert.equal(h.scripts.length, 0);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.equal(adsAllowed(h), true);
});

test('same-turn Google changes and live values at loader completion prevent stale pushes', async () => {
  const h = integration();
  h.respond(full);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  assert.equal(adsAllowed(h), false);
  h.values(googleValues(1, 1, 2, 1));
  h.loaded();
  await flush();
  assert.equal(adsAllowed(h), false);
  assert.equal(h.pushes.length, 0);
  h.values(full);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  // An error in the same dispatch invalidates the deferred grant.
  h.event(null, false);
  await flush();
  assert.equal(h.pushes.length, 0);
  assert.equal(adsAllowed(h), false);
});

test('ad loader checks live API and Google values after earlier valid TCF consent', async () => {
  for (const change of [h => h.values(null), h => { delete h.window.__tcfapi; }]) {
    const h = integration();
    h.respond(full);
    change(h);
    h.loaded();
    await flush();
    assert.equal(h.pushes.length, 0);
    assert.equal(adsAllowed(h), false);
  }
});

test('analytics events follow the independent regulated analytics choice', async () => {
  const h = integration();
  const events = () => (h.window.dataLayer || []).filter(args => args[0] === 'event');
  h.storeClick();
  h.respond(googleValues(1, 1, 1, 2));
  h.storeClick();
  assert.equal(events().length, 0);
  h.values(googleValues(2, 2, 2, 1));
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  h.storeClick();
  assert.equal(events().length, 1);
  assert.equal(events()[0][2].send_to, 'G-WSQDQ33QZD');
  assert.equal(adsAllowed(h), false);
  assert.equal(updates(h).length, 0);
});

test('explicit local fallback writes local choices; uncertainty retires the outstanding local grant once', () => {
  const h = integration();
  h.respond(na);
  assert.equal(adsAllowed(h), true);
  assert.equal(h.window.seadaysShouldRequestNonPersonalizedAds(), true);
  assert.equal(updates(h).at(-1)[2].ad_storage, 'granted');
  h.values(null);
  h.modeReady();
  assert.equal(adsAllowed(h), false);
  assert.equal(updates(h).at(-1)[2].analytics_storage, 'denied');
  const count = updates(h).length;
  h.respond(googleValues(1, 2, 1, 1));
  assert.equal(updates(h).length, count);
});

test('every local authority transition requires both explicit non-applicability signals', () => {
  const h = browser({ stored: null, withAds: true });
  h.values(na);
  h.modeReady();
  assert.equal(h.nodes.has('seadays-consent-banner'), false);
  h.apiReady();
  h.event(outside);
  const oldBanner = h.nodes.get('seadays-consent-banner');
  assert.ok(oldBanner);
  h.event({ ...outside, cmpStatus: 'error' });
  assert.equal(h.nodes.has('seadays-consent-banner'), false);
  oldBanner.click({ target: { closest: () => ({ getAttribute: () => 'all' }) } });
  assert.equal(h.storage.size, 0);
  assert.equal(adsAllowed(h), false);
});

test('an older completed action cannot supersede a newer withdrawal', async () => {
  const h = integration();
  h.respond(full);
  showCmp(h);
  h.event(tcEvent('useractioncomplete', m => m.vendorConsents.unset(755)));
  showCmp(h);
  h.event(tcEvent('useractioncomplete', m => { m.created = m.lastUpdated = new Date(2020, 0, 1); }));
  await flush();
  assert.equal(adsAllowed(h), false);
});

test('Google CMP identity, segment padding and the optional publisher TC segment are validated', () => {
  for (const wrong of [
    { ...tcEvent(), cmpId: 7 },
    tcEvent('tcloaded', m => { m.cmpId = 7; }),
    { ...tcEvent(), tcString: tcEvent().tcString + '____' },
  ]) {
    const h = integration();
    h.values(full);
    h.apiReady();
    h.event(wrong);
    h.modeReady();
    assert.equal(adsAllowed(h), false);
  }
  const h = integration();
  const data = tcEvent();
  data.tcString += '.' + SegmentEncoder.encode(new TCModel(), Segment.PUBLISHER_TC);
  h.values(full);
  h.apiReady();
  h.event(data);
  h.modeReady();
  assert.equal(adsAllowed(h), true);
});

test('flexible purpose restricted to consent needs Google purpose consent', async () => {
  const h = integration();
  h.values(full);
  h.modeReady();
  h.apiReady();
  const restrict = m => m.publisherRestrictions.add(755, new PurposeRestriction(7, 1));
  h.event(tcEvent('tcloaded', restrict));
  assert.equal(adsAllowed(h), false);
  showCmp(h);
  h.event(tcEvent('useractioncomplete', m => { restrict(m); m.purposeConsents.set(7); }));
  await flush();
  assert.equal(adsAllowed(h), true);
});

test('regrant resumes already-filled placements without a duplicate push', async () => {
  const h = integration();
  h.respond(full);
  h.loaded();
  await flush();
  assert.equal(h.pushes.length, 1);
  h.window.seadaysOpenCookieSettings();
  assert.equal(h.window.adsbygoogle.pauseAdRequests, 1);
  showCmp(h);
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.equal(h.window.adsbygoogle.pauseAdRequests, 0);
  assert.equal(h.pushes.length, 1);
});

test('CMP-enabled ad initializer never substitutes a preference getter for its missing gate', async () => {
  const h = integration();
  h.respond(full);
  delete h.window.seadaysHasAdvertisingConsent;
  h.window.seadaysGetConsentPrefs = () => ({ advertising: 'granted' });
  h.loaded();
  await flush();
  assert.equal(h.pushes.length, 0);
});

function showCmp(h) {
  h.event(tcEvent('cmpuishown', m => {
    m.vendorConsents.unset(755);
    for (const id of [1, 3, 4]) m.purposeConsents.unset(id);
  }));
}

for (const timing of ['after dispatch', 'during dispatch']) {
  test('restrictive tcloaded cancels the completed grant ' + timing, async () => {
    const h = integration();
    h.respond(full);
    showCmp(h);
    h.event(tcEvent('useractioncomplete'));
    if (timing === 'after dispatch') {
      await flush();
      assert.equal(adsAllowed(h), true);
    }
    h.event(tcEvent('tcloaded', m => m.purposeConsents.unset(4)));
    h.loaded();
    await flush();
    assert.equal(adsAllowed(h), false);
    assert.equal(h.pushes.length, 0);
    h.event(tcEvent());
    assert.equal(adsAllowed(h), false);
  });
}

test('same-day grant replay needs a fresh CMP UI cycle after withdrawal', async () => {
  const h = integration();
  h.respond(full);
  const grant = tcEvent('useractioncomplete');
  showCmp(h);
  h.event(grant);
  await flush();
  assert.equal(adsAllowed(h), true);
  showCmp(h);
  h.event(tcEvent('useractioncomplete', m => m.vendorConsents.unset(755)));
  await flush();
  assert.equal(adsAllowed(h), false);
  h.event(grant);
  h.loaded();
  await flush();
  assert.equal(adsAllowed(h), false);
  assert.equal(h.pushes.length, 0);
  showCmp(h);
  h.event(grant);
  await flush();
  assert.equal(adsAllowed(h), true);
  assert.equal(h.pushes.length, 1);
});

for (const [label, order, allowed] of [
  ['publisher before disclosure', ['core','pub','disclosed'], true],
  ['disclosure before publisher', ['core','disclosed','pub'], true],
  ['duplicate disclosure', ['core','disclosed','disclosed'], false],
  ['publisher twice', ['core','pub','pub'], false],
  ['no disclosure', ['core','pub'], false],
  ['unknown segment', ['core','disclosed','unknown'], false],
  ['core out of position', ['pub','core','disclosed'], false],
  ['empty trailing segment', ['core','disclosed','empty'], false],
]) {
  test('TCF segment identity / ' + label, () => {
    const h = integration();
    const data = tcEvent();
    const [core, disclosed] = data.tcString.split('.');
    const segments = { core, disclosed, pub: SegmentEncoder.encode(new TCModel(), Segment.PUBLISHER_TC), unknown: 'wAAA', empty: '' };
    data.tcString = order.map(id => segments[id]).join('.');
    h.values(full);
    h.apiReady();
    h.event(data);
    h.modeReady();
    assert.equal(adsAllowed(h), allowed);
  });
}

for (const reason of ['invalid UI string', 'failed UI callback', 'different listener', 'intervening error']) {
  test('unresolved UI evidence cannot authorize completion / ' + reason, async () => {
    const h = integration();
    h.respond(full);
    const ui = tcEvent('cmpuishown');
    if (reason === 'invalid UI string') ui.tcString = '';
    h.event(ui, reason !== 'failed UI callback');
    if (reason === 'intervening error') h.event(null, false);
    const completion = tcEvent('useractioncomplete');
    if (reason === 'different listener') completion.listenerId++;
    h.event(completion);
    h.loaded();
    await flush();
    assert.equal(adsAllowed(h), false);
    assert.equal(h.pushes.length, 0);
  });
}

test('saved TC grant cannot reopen a Google-only withdrawal after interaction', async () => {
  const h = integration();
  h.respond(full);
  showCmp(h);
  h.values(googleValues(1, 1, 2, 1));
  h.event(tcEvent('useractioncomplete'));
  await flush();
  assert.equal(adsAllowed(h), false);
  h.values(full);
  h.event(tcEvent());
  h.loaded();
  await flush();
  assert.equal(adsAllowed(h), false);
  assert.equal(h.pushes.length, 0);
});
