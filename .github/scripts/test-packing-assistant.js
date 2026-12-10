'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { promisify } = require('node:util');
const { getAnalyticsHeadHtml, injectAnalyticsHead } = require('../../scripts/lib/analyticsSnippet');

const root = path.resolve(process.env.PACKING_TEST_SITE || path.join(__dirname, '../..'));
const pages = ['checklist/index.html', 'meet-saili/index.html'];
const trackers = /googletagmanager|__SEADAYS_GOOGLE_CMP|google-adsense-account|adsbygoogle|seadays-(?:analytics|ads|google-cmp)\.js|\.seadays-ad-slot|data-ad-slot|gtag\(/i;

test('Regeneration keeps Saili and the packing hub free of advertising and analytics tags', async () => {
  for (const page of pages) {
    const html = await fs.readFile(path.join(root, page), 'utf8');
    assert.doesNotMatch(html, trackers, page);
    assert.match(html, /apple-itunes-app/);
    assert.equal(injectAnalyticsHead(html, page), html);

    const legacy = html.replace(/<meta name="apple-itunes-app"[^>]+>/, getAnalyticsHeadHtml());
    assert.match(legacy, trackers);
    const cleaned = injectAnalyticsHead(legacy, page);
    assert.doesNotMatch(cleaned, trackers);
    assert.match(cleaned, /apple-itunes-app/);
    assert.equal(injectAnalyticsHead(cleaned, page), cleaned);
  }

  const otherPage = getAnalyticsHeadHtml();
  assert.match(otherPage, /adsbygoogle\.js/);
  const portChecklist = await fs.readFile(path.join(root, 'checklist/port/index.html'), 'utf8');
  assert.match(portChecklist, /__SEADAYS_GOOGLE_CMP_HEAD_BOOTSTRAP__/);
  assert.match(portChecklist, /seadays-port-day-checklist\.pdf/);
  const sitemap = await fs.readFile(path.join(root, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/seadays\.app\/checklist\/<\/loc>/);
  assert.doesNotMatch(sitemap, /<loc>[^<]*#packing-assistant/);
});

async function exercisePacking() {
  const section = document.createElement('iframe');
  section.width = 380;
  section.height = 760;
  document.body.append(section);
  let frame;
  let page;
  const query = selector => page.querySelector(selector);
  const rows = () => [...page.querySelectorAll('#packing-items li')];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const open = async url => {
    await new Promise(resolve => {
      section.addEventListener('load', resolve, { once: true });
      section.src = url;
    });
    frame = section.contentWindow;
    page = section.contentDocument;
  };
  const fill = (selector, value) => {
    const field = query(selector);
    field.value = value;
    field.dispatchEvent(new frame.Event('input', { bubbles: true }));
    return field;
  };
  const add = name => {
    const field = fill('#packing-name', name);
    query('#packing-add button').click();
    return field;
  };
  const assertAdFree = () => {
    const traffic = frame.performance.getEntriesByType('resource').map(resource => resource.name);
    check(!traffic.some(url => /googlesyndication|doubleclick|fundingchoices|googletagmanager|seadays-(analytics|ads|google-cmp)\.js/i.test(url)), 'Tracking request on protected page');
    check(!query('.seadays-ad-slot, ins.adsbygoogle, [data-ad-slot]'), 'Ad placement on protected page');
    check(!frame.adsbygoogle && !frame.googlefc && frame.packingTestAnalytics.length === 0, 'Advertising or analytics initialized');
  };
  const storeKey = 'seadays_packing_list_v1';
  const consentKey = 'seadays_consent_prefs_v2';

  try {
    localStorage.removeItem(consentKey);
    await open('/meet-saili/');
    assertAdFree();
    const card = query('a[href="/checklist/#packing-assistant"]');
    check(card && card.textContent.includes('Start packing'), 'Meet Saili packing slot is inactive');
    check(query('a[href*="/checklist/port/"]'), 'Meet Saili port-day checklist missing');

    for (const cmp of [false, true]) {
      for (const prefs of [null, { analytics: 'denied', advertising: 'denied' },
        { analytics: 'granted', advertising: 'denied' }, { analytics: 'denied', advertising: 'granted' },
        { analytics: 'granted', advertising: 'granted' }]) {
        if (prefs) localStorage.setItem(consentKey, JSON.stringify(prefs));
        else localStorage.removeItem(consentKey);
        for (const route of ['/checklist/', '/meet-saili/']) {
          await open(route + (cmp ? '?cmp=on' : ''));
          assertAdFree();
        }
      }
    }

    localStorage.removeItem(storeKey);
    await open('/checklist/?cmp=on#packing-assistant');
    check(!query('.cl-pack-workspace').hidden && rows().length === 0, 'Empty list cannot be used');
    check(page.documentElement.scrollWidth <= frame.innerWidth, 'Mobile layout overflows');
    check(query('.cl-card[href="/checklist/port/"]') && query('.download-store-apple') && query('.download-store-play'), 'Existing checklist and store links missing');

    add('  sunscreen  ');
    query('[data-packing-template="essentials"]').click();
    check(rows().length === 8, 'Template does not deduplicate custom item');
    query('[data-packing-template="essentials"]').click();
    check(rows().length === 8, 'Repeated template added duplicates');
    for (const name of ['beach', 'cold', 'formal']) query('[data-packing-template="' + name + '"]').click();
    check(rows().length === 30 && !/power strip|surge protector/i.test(query('#packing-items').textContent), 'Template inventory is missing or unsafe');
    const duplicate = add('  SUNSCREEN ');
    check(rows().length === 30 && duplicate.validationMessage.includes('already'), 'Duplicate name accepted');
    const markup = '<img src=x onerror=alert(1)>';
    add(markup);
    check(rows()[30].textContent.includes(markup) && !rows()[30].querySelector('img'), 'User text rendered as HTML');
    rows()[0].querySelector('input').click();
    check(query('#packing-count').textContent === '1 of 31 packed' && query('#packing-progress').value === 1, 'Packing progress incorrect');

    rows()[0].querySelector('[data-packing-edit]').click();
    const rename = fill('.cl-pack-editor input', ' cruise   tickets ');
    query('.cl-pack-editor [type=submit]').click();
    check(rename.validationMessage.includes('already'), 'Editing permits duplicate name');
    fill('.cl-pack-editor input', 'Sun cream');
    query('.cl-pack-editor [type=submit]').click();
    check(rows()[0].textContent.includes('Sun cream') && rows()[0].querySelector('input').checked, 'Edit did not preserve packed status');

    await open('/checklist/?cmp=on');
    check(rows().length === 31 && rows()[30].textContent.includes(markup) && !rows()[30].querySelector('img'), 'Saved text or list failed a reload');
    check(rows()[0].querySelector('input').checked && rows()[0].textContent.includes('Sun cream'), 'Saved edit or check was lost');
    rows()[30].querySelector('[data-packing-remove]').click();
    check(rows().length === 30 && !query('#packing-items').textContent.includes(markup), 'Remove did not delete the chosen row');
    frame.print = () => { frame.printed = true; };
    query('#packing-print').click();
    check(frame.printed, 'Print action did not invoke browser print');
    query('#packing-reset').click();
    check(rows().length === 30 && query('#packing-progress').value === 0, 'Reset did not retain the unchecked list');
    frame.confirm = () => false;
    query('#packing-clear').click();
    check(rows().length === 30, 'Cancelled clear deleted the list');
    frame.confirm = () => true;
    query('#packing-clear').click();
    check(rows().length === 0 && !localStorage.getItem(storeKey), 'Clear did not empty storage or the list');
    assertAdFree();

    localStorage.setItem(storeKey, '{');
    await open('/checklist/');
    check(rows().length === 0 && query('.cl-pack-storage').textContent.includes('couldn’t be read'), 'Malformed JSON was not recoverable');
    add('Travel notebook');
    check(JSON.parse(localStorage.getItem(storeKey))[0].name === 'Travel notebook', 'Unable to save after malformed JSON');

    localStorage.setItem(storeKey, JSON.stringify([null, { name: 'Useful item', packed: true }, { name: 'USEFUL ITEM', packed: false }, { name: 'Bad', packed: 1 }]));
    await open('/checklist/');
    check(rows().length === 1 && rows()[0].querySelector('input').checked && query('.cl-pack-storage').textContent.includes('couldn’t be restored'), 'Corrupted rows were not safely recovered');

    await open('/checklist/?storage=quota');
    add('Spare glasses');
    check(rows().length === 2 && query('.cl-pack-storage').textContent.includes('couldn’t be saved'), 'Write error broke the current list');

    await open('/checklist/?storage=blocked');
    check(rows().length === 0 && query('.cl-pack-storage').textContent.includes('unavailable'), 'Storage read denial was not handled');
    add('Book');
    check(rows().length === 1 && query('.cl-pack-storage').textContent.includes('couldn’t be saved'), 'Blocked storage broke the current list');
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = 'failed';
    document.body.append(error.stack);
  }
}

test('Browser checklist regressions and 2-route consent matrix', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'seadays-packing-chrome-'));
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/run-packing-tests') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end('<!doctype html><body><script>(' + exercisePacking.toString() + ')()</script></body>');
      return;
    }
    const pathname = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    const filename = path.resolve(root, '.' + pathname);
    if (!filename.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      let contents = await fs.readFile(filename);
      if (pathname.endsWith('.html')) {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        const init = ['window.packingTestAnalytics = []; window.gtag = (...args) => window.packingTestAnalytics.push(args);'];
        if (url.searchParams.get('cmp') === 'on') init.push('window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ = true;');
        if (url.searchParams.get('storage') === 'blocked') {
          init.push('Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });');
        }
        if (url.searchParams.get('storage') === 'quota') {
          init.push('Storage.prototype.setItem = function () { throw new Error("quota exceeded"); };');
        }
        contents = contents.toString().replace('<head>', '<head><script>' + init.join('\n') + '</script>');
      }
      if (pathname.endsWith('.js')) res.setHeader('content-type', 'text/javascript');
      if (pathname.endsWith('.css')) res.setHeader('content-type', 'text/css');
      res.end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { stdout } = await promisify(execFile)(process.env.CHROME_BIN || 'google-chrome', [
      '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--user-data-dir=' + profile, '--virtual-time-budget=20000', '--dump-dom',
      'http://127.0.0.1:' + server.address().port + '/run-packing-tests',
    ], { timeout: 60000 });
    assert.match(stdout, /data-result="passed"/, stdout.slice(-2000));
  } finally {
    server.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
});
