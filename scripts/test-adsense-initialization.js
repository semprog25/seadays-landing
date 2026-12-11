#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { ADSENSE_CLIENT_ID, ADSENSE_ARTICLE_MID_SLOT, ADSENSE_CO2_SLOT } = require('./lib/adsenseConfig');

const root = path.join(__dirname, '..');
const ads = fs.readFileSync(path.join(root, 'assets/js/seadays-ads.js'), 'utf8');
const enabledAds = ads.replace('var WEBSITE_AD_SERVING_ENABLED = false;', 'var WEBSITE_AD_SERVING_ENABLED = true;');
const analytics = fs.readFileSync(path.join(root, 'assets/js/seadays-analytics.js'), 'utf8');
const scriptId = 'seadays-adsense-script';
const loaderUrl = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`;
const placement = '.seadays-ad-slot[data-ad-placement="article-mid"]';
const flush = () => new Promise((resolve) => setImmediate(resolve));

function element(attrs = {}) {
  const handlers = new Map();
  const classes = new Set();
  return {
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
    querySelector() { return null; },
    addEventListener(type, cb) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(cb);
    },
    removeEventListener(type, cb) { handlers.get(type)?.delete(cb); },
    dispatch(type) {
      this[`on${type}`]?.();
      for (const cb of [...(handlers.get(type) ?? [])]) cb();
    },
  };
}

function slot(client = ADSENSE_CLIENT_ID, unit = ADSENSE_ARTICLE_MID_SLOT) {
  const aside = element();
  const ins = element({ 'data-ad-client': client, 'data-ad-slot': unit });
  aside.querySelector = (selector) => selector === 'ins.adsbygoogle' ? ins : null;
  return aside;
}

function harness({
  blocked = false, existing = false, alreadyLoaded = false, cmp = false, analyticsConsent = false,
  servingEnabled = true, storedAdsGrant = false,
} = {}) {
  const slots = [slot()];
  const scripts = [];
  const timers = new Map();
  const requests = [];
  const preferenceAtInsertion = [];
  const applied = {};
  let vendorPush = (args) => { requests.push(args); };
  const domReady = element();
  const mem = new Map();
  if (storedAdsGrant) {
    mem.set('seadays_consent_prefs_v2', JSON.stringify({ analytics: 'denied', advertising: 'granted' }));
  }
  let timeId = 0;
  let consent = true;
  let cmpAdvertising = true;
  const document = {
    readyState: 'complete',
    querySelectorAll(selector) { return selector === placement ? slots : []; },
    querySelector(selector) { return selector === '.seadays-ad-slot' ? slots[0] : null; },
    createElement() { return element(); },
    getElementById(id) { return scripts.find((node) => node.id === id) || null; },
    addEventListener: domReady.addEventListener,
    head: {
      appendChild(script) {
        if (blocked) throw new Error('test blocker rejected the script element');
        preferenceAtInsertion.push(window.adsbygoogle?.requestNonPersonalizedAds);
        scripts.push(script);
      },
    },
  };
  const window = {
    __SEADAYS_GOOGLE_CMP_INTEGRATION__: cmp,
    seadaysHasAdvertisingConsent: () => consent,
    setTimeout(fn) { timers.set(++timeId, fn); return timeId; },
    clearTimeout(id) { timers.delete(id); },
    location: { pathname: '/blog/mock/', search: '', href: 'https://seadays.app/blog/mock/' },
  };
  const localStorage = {
    getItem: (key) => mem.get(key) ?? null,
    setItem: (key, value) => mem.set(key, value),
    removeItem: (key) => mem.delete(key),
  };
  const context = vm.createContext({ window, document, localStorage, URL, URLSearchParams });
  window.adsbygoogle = vm.runInContext('[]', context);
  if (existing) {
    scripts.push(Object.assign(element(), { id: scriptId, src: loaderUrl }));
    window.adsbygoogle.pauseAdRequests = 1;
  }
  function installVendorApi() {
    const queued = window.adsbygoogle;
    window.adsbygoogle = {
      push(args) { vendorPush(args); },
      set requestNonPersonalizedAds(value) { applied.requestNonPersonalizedAds = value; },
      set pauseAdRequests(value) { applied.pauseAdRequests = value; },
    };
    for (const key of ['requestNonPersonalizedAds', 'pauseAdRequests']) {
      if (queued[key] !== undefined) window.adsbygoogle[key] = queued[key];
    }
  }
  if (alreadyLoaded) installVendorApi();
  if (analyticsConsent) {
    window.__SEADAYS_ADS_RUNTIME__ = true;
    window.__SEADAYS_GOOGLE_CMP_BRIDGE__ = true;
    window.seadaysGoogleCmpGetState = () => ({ regulated: true, ready: true, consentModeValues: {} });
    window.seadaysGoogleCmpResolveEffectivePrefs = () => ({
      analytics: 'granted', advertising: cmpAdvertising ? 'granted' : 'denied',
    });
    window.seadaysGoogleCmpHasAdvertisingConsent = () => cmpAdvertising;
    window.seadaysGoogleCmpShowRevocation = () => true;
    window.seadaysGoogleCmpShouldRequestNpa = () => false;
    vm.runInContext(analytics, context);
    window.__SEADAYS_ADS_RUNTIME__ = false;
  }
  return {
    slots, scripts, requests, timers, window, preferenceAtInsertion,
    preference(name) { return applied[name] ?? window.adsbygoogle[name]; },
    setVendorPush(push) {
      const previous = vendorPush;
      vendorPush = push;
      return previous;
    },
    start() { vm.runInContext(servingEnabled ? enabledAds : ads, context); },
    consent(next) { consent = next; },
    approveCmp(next) { cmpAdvertising = next; window.seadaysOnGoogleCmpReady(); },
    sync() { window.seadaysSyncAdSlots(); },
    loaded() { installVendorApi(); scripts[0].dispatch('load'); },
    failed() { scripts[0].dispatch('error'); },
    timeout() {
      for (const [id, cb] of [...timers]) {
        timers.delete(id);
        cb();
      }
    },
  };
}

test('the shipped website hold blocks both placement types despite a stored local advertising grant', async () => {
  const h = harness({ servingEnabled: false, analyticsConsent: true, storedAdsGrant: true });
  h.slots.push(slot(ADSENSE_CLIENT_ID, ADSENSE_CO2_SLOT));

  assert.equal(h.window.seadaysHasAdvertisingConsent(), true);
  h.start();
  h.sync();
  await flush();

  assert.equal(h.scripts.length, 0);
  assert.equal(h.requests.length, 0);
  assert.equal(h.timers.size, 0);
  for (const placement of h.slots) {
    assert.equal(placement.getAttribute('data-ad-filled'), null);
    assert.ok(placement.classList.contains('seadays-ad-slot--inactive'));
  }
});

test('the shipped website hold cannot unpause a ready CMP loader after consent', async () => {
  const h = harness({
    servingEnabled: false, cmp: true, analyticsConsent: true, existing: true, alreadyLoaded: true,
  });

  h.start();
  h.approveCmp(true);
  await flush();

  assert.equal(h.window.seadaysHasAdvertisingConsent(), true);
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 0);
  assert.equal(h.preference('pauseAdRequests'), 1);
  assert.equal(h.slots[0].getAttribute('data-ad-filled'), null);
  assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
});

test('correction reproduction: a loader-managed push API works without a loaded marker', async () => {
  const h = harness();
  h.start();
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 1);
});

test('correction reproduction: the privacy preference reaches the queue before script insertion', async () => {
  const h = harness();
  h.start();
  assert.deepEqual(h.preferenceAtInsertion, [1]);
});

test('the explicit preference authority can decline the non-personalized setting', async () => {
  const h = harness();
  h.window.seadaysShouldRequestNonPersonalizedAds = () => false;
  h.start();
  assert.deepEqual(h.preferenceAtInsertion, [undefined]);
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.preference('requestNonPersonalizedAds'), undefined);
});

test('withdrawal while reading the initial privacy preference prevents insertion', async () => {
  const h = harness();
  h.window.seadaysShouldRequestNonPersonalizedAds = () => {
    h.consent(false);
    return true;
  };
  h.start();
  await flush();
  assert.equal(h.scripts.length, 0);
  assert.equal(h.requests.length, 0);
  assert.equal(h.preference('requestNonPersonalizedAds'), undefined);
});

test('reproduction: concurrent and repeated grant pushes one time', async () => {
  const h = harness();
  h.start();
  h.sync();
  h.sync();
  h.loaded();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 1);
});

test('reproduction: repeated grant cannot push after loader error', async () => {
  const h = harness();
  h.start();
  h.sync();
  h.failed();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 0);
});

for (const [label, consent, prefs] of [
  ['absent', undefined, undefined],
  ['reject', false, { analytics: 'denied', advertising: 'denied' }],
  ['analytics only', false, { analytics: 'granted', advertising: 'denied' }],
  ['malformed authority', 'granted', undefined],
  ['malformed preference', undefined, { analytics: 'granted', advertising: true }],
  ['inherited preference', undefined, Object.create({ advertising: 'granted' })],
]) {
  test(`${label} never loads or pushes`, async () => {
    const h = harness();
    h.consent(consent);
    if (consent === undefined) delete h.window.seadaysHasAdvertisingConsent;
    h.window.seadaysGetConsentPrefs = () => prefs;
    h.start();
    h.sync();
    await flush();
    assert.equal(h.scripts.length, 0);
    assert.equal(h.requests.length, 0);
    assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
  });
}

test('load success with current explicit consent initializes every eligible slot', async () => {
  const h = harness();
  h.slots.push(slot(), slot('bad-client'));
  h.start();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.ok(!h.slots[0].classList.contains('seadays-ad-slot--ready'));
  h.loaded();
  await flush();
  assert.equal(h.scripts[0].src, loaderUrl);
  assert.equal(h.requests.length, 2);
  assert.equal(h.timers.size, 0);
  assert.equal(h.preference('requestNonPersonalizedAds'), 1);
  assert.equal(h.slots[0].getAttribute('data-ad-filled'), '1');
  assert.equal(h.slots[1].getAttribute('data-ad-filled'), '1');
  assert.equal(h.slots[2].getAttribute('data-ad-filled'), null);
  h.sync();
  await flush();
  assert.equal(h.requests.length, 2);
});

test('no article placement creates no AdSense loader even on grant', async () => {
  const h = harness();
  h.slots.length = 0;
  h.start();
  await flush();
  assert.equal(h.scripts.length, 0);
  assert.equal(h.requests.length, 0);
});

test('explicit grant from the legacy preference hook can use a successful load', async () => {
  const h = harness();
  delete h.window.seadaysHasAdvertisingConsent;
  h.window.seadaysGetConsentPrefs = () => ({ analytics: 'denied', advertising: 'granted' });
  h.start();
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 1);
});

test('attempted slot with a throwing push stays inactive and does not retry', async () => {
  const h = harness();
  let calls = 0;
  h.setVendorPush(() => { calls++; throw new Error('vendor rejected slot'); });
  h.start();
  h.loaded();
  await flush();
  h.sync();
  await flush();
  assert.equal(calls, 1);
  assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
});

test('blocked script insertion settles and does not retry during the visit', async () => {
  const h = harness({ blocked: true });
  h.start();
  await flush();
  h.sync();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.timers.size, 0);
  assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
});

test('silent block times out, clears listeners and ignores a late load on the same visit', async () => {
  const h = harness();
  h.start();
  assert.equal(h.timers.size, 1);
  h.timeout();
  await flush();
  h.loaded();
  h.sync();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 0);
  assert.equal(h.timers.size, 0);
});

test('load without initialized vendor API fails closed even when a push queue exists', async () => {
  const h = harness({ existing: true, cmp: true });
  h.start();
  h.scripts[0].dispatch('load');
  await flush();
  h.sync();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.preference('pauseAdRequests'), 1);
  assert.equal(h.scripts.length, 1);
  assert.equal(h.timers.size, 0);
});

test('existing CMP loader and queue wait for confirmed load before push or unpause', async () => {
  const h = harness({ existing: true, cmp: true });
  h.start();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.preference('pauseAdRequests'), 1);
  h.loaded();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 1);
  assert.equal(h.preference('pauseAdRequests'), 0);
  assert.equal(h.window.adsbygoogle.pauseAdRequests, undefined, 'vendor pause setting has no getter');
});

test('already loaded CMP script with vendor readiness can be reused', async () => {
  const h = harness({ existing: true, alreadyLoaded: true, cmp: true });
  h.start();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 1);
  assert.equal(h.timers.size, 0);
});

test('existing CMP script with no observable successful load fails closed', async () => {
  const h = harness({ existing: true, cmp: true });
  h.start();
  h.timeout();
  await flush();
  h.sync();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.scripts.length, 1);
  assert.equal(h.preference('pauseAdRequests'), 1);
});

test('withdrawal during a load rejects pending and stale callbacks', async () => {
  const h = harness();
  h.start();
  h.consent(false);
  h.sync();
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
  h.consent(true);
  h.sync();
  await flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.scripts.length, 1);
});

test('withdraw and regrant before load shares one fetch and initializes once for the fresh grant', async () => {
  const h = harness();
  h.start();
  h.consent(false);
  h.sync();
  h.consent(true);
  h.sync();
  h.loaded();
  await flush();
  assert.equal(h.scripts.length, 1);
  assert.equal(h.requests.length, 1);
});

test('withdrawal after load prevents new initialization and regrant only fills unattempted slots', async () => {
  const h = harness();
  h.start();
  h.loaded();
  await flush();
  h.slots.push(slot());
  h.consent(false);
  h.sync();
  await flush();
  assert.equal(h.requests.length, 1);
  assert.ok(h.slots[0].classList.contains('seadays-ad-slot--inactive'));
  h.consent(true);
  h.sync();
  await flush();
  assert.equal(h.requests.length, 2);
  assert.equal(h.scripts.length, 1);
});

test('a withdrawal during one push leaves the next slot uninitialized', async () => {
  const h = harness();
  h.slots.push(slot());
  const push = h.setVendorPush((args) => {
    push(args);
    h.consent(false);
    h.sync();
  });
  h.start();
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.slots[1].getAttribute('data-ad-filled'), null);
  assert.ok(h.slots[1].classList.contains('seadays-ad-slot--inactive'));
});

test('readiness callback rechecks live consent even without another synchronization event', async () => {
  const h = harness();
  h.start();
  h.consent(false);
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 0);
});

test('CMP revocation action invalidates pending work while Google still reports the old grant', async () => {
  const h = harness({ analyticsConsent: true, existing: true, cmp: true });
  h.start();
  h.window.seadaysOpenCookieSettings();
  h.loaded();
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.preference('pauseAdRequests'), 1);
  h.approveCmp(false);
  h.approveCmp(true);
  await flush();
  assert.equal(h.requests.length, 1);
});

test('reload starts a new bounded attempt after a failed visit', async () => {
  const failed = harness();
  failed.start();
  failed.failed();
  await flush();
  assert.equal(failed.requests.length, 0);
  const reloaded = harness();
  reloaded.start();
  reloaded.loaded();
  await flush();
  assert.equal(reloaded.scripts.length, 1);
  assert.equal(reloaded.requests.length, 1);
});
