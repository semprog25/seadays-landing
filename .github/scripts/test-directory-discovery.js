'use strict';

const path = require('node:path');
const test = require('node:test');
const { runInChrome } = require('./run-chrome-regression');

const site = path.resolve(process.env.SEADAYS_BROWSER_TEST_SITE || path.join(__dirname, '../..'));

async function exerciseDirectories() {
  const iframe = document.createElement('iframe');
  iframe.height = 760;
  document.body.append(iframe);
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  let frame;
  let page;
  const find = id => page.getElementById(id);
  const open = async route => {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = route;
    });
    frame = iframe.contentWindow;
    page = iframe.contentDocument;
  };
  const change = (element, value, type) => {
    element.value = value;
    element.dispatchEvent(new frame.Event(type, { bubbles: true }));
  };
  const press = (element, key) => {
    element.dispatchEvent(new frame.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };

  try {
    for (const width of [320, 1280]) {
      iframe.width = width;
      await open('/ships/');
      change(find('filterLine'), 'Ponant', 'change');
      change(find('shipSearch'), 'Le Laperouse', 'input');
      const ship = page.querySelector('#directoryGrid a[data-item="le-laperouse"]');
      check(ship?.getAttribute('href') === '/ships/le-laperouse/', 'accent-free ship query finds the canonical result');
      check(find('popularLinePills').getAttribute('role') === 'group', 'cruise-line buttons are grouped as filters');
      check(new URLSearchParams(frame.location.search).get('line') === 'Ponant', 'selected line is retained');

      await open('/ports/');
      change(find('filterRegion'), 'Northern Europe', 'change');
      change(find('filterCountry'), 'iceland', 'change');
      const filtered = page.querySelector('#directoryGrid [data-item="reykjavik-iceland"]');
      check(filtered && !filtered.classList.contains('is-filter-hidden'), 'region and country filters lead to the relevant port guide');
      check(new URLSearchParams(frame.location.search).get('country') === 'iceland', 'country filter is retained');
      const search = find('portSearch');
      const results = find('portSearchResults');
      const expanded = () => search.getAttribute('aria-expanded') === 'true';
      change(search, 'Reykjavík', 'input');
      const port = results.querySelector('[role="option"]');
      check(port?.getAttribute('href') === '/ports/reykjavik-iceland/', 'accented port query finds the canonical result');
      check(expanded(), 'typing opens suggestions');
      check(new URLSearchParams(frame.location.search).get('q') === 'Reykjavík', 'URL retains the entered query');
      press(search, 'Escape');
      check(!expanded() && !results.classList.contains('is-open'), 'Escape closes suggestions');
      press(search, 'ArrowUp');
      check(expanded() && results.classList.contains('is-open'), 'arrow key reopens suggestions visually and semantically');
      check(search.getAttribute('aria-activedescendant') === port.id, 'active suggestion points to an existing option');
      press(search, 'Tab');
      check(!expanded() && !results.classList.contains('is-open'), 'Tab leaves a closed popup');
      check(!search.hasAttribute('aria-activedescendant'), 'closed popup clears the active descendant');

      const bookable = find('filterBookable');
      change(bookable, 'bookable', 'change');
      press(search, 'ArrowDown');
      const filteredUrl = frame.location.href;
      frame.dispatchEvent(new frame.PageTransitionEvent('pageshow', { persisted: false }));
      check(expanded(), 'ordinary pageshow keeps an open popup');
      frame.dispatchEvent(new frame.PageTransitionEvent('pageshow', { persisted: true }));
      check(!expanded() && !results.classList.contains('is-open'), 'persisted pageshow dismisses the restored popup');
      check(!search.hasAttribute('aria-activedescendant'), 'cached restoration clears the active descendant');
      check(!results.querySelector('[aria-selected="true"]'), 'cached restoration clears the selected option');
      check(search.value === 'Reykjavík' && bookable.value === 'bookable', 'cached restoration retains query and filter');
      check(frame.location.href === filteredUrl, 'cached restoration leaves the URL unchanged');
      press(search, 'ArrowDown');
      check(expanded() && search.getAttribute('aria-activedescendant') === port.id, 'restored suggestions reopen on demand');

      await open('/ports/?q=Reykjav%C3%ADk');
      check(find('portSearch').value === 'Reykjavík', 'restoration retains the exact query');
      check(find('portSearch').getAttribute('aria-expanded') === 'false', 'restoration leaves the popup dismissed');
      const restored = page.querySelector('#directoryGrid [data-item="reykjavik-iceland"]');
      check(restored && !restored.classList.contains('is-filter-hidden'), 'restoration keeps the relevant guide visible');
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

test('Ships and Ports search, keyboard suggestions and query restoration in Chrome', async () => {
  await runInChrome(site, exerciseDirectories);
});

require('./test-reviewed-ports.js');
require('../../scripts/test-ship-lifecycle.js');

// These editorial guides describe ships. Vehicle is a Product subtype in Schema.org.
test('Inaugural guides identify the ship without product snippet markup', () => {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const subjects = {
    'seven-seas-prestige': { name: 'Seven Seas Prestige' },
    'margaritaville-at-sea-beachcomber': {
      name: 'Margaritaville at Sea Beachcomber', alternateName: 'Costa Fortuna', identifier: 'IMO 9239783',
    },
    'norwegian-aura': { name: 'Norwegian Aura' },
    'carnival-festivale': { name: 'Carnival Festivale' },
  };
  for (const [slug, subject] of Object.entries(subjects)) {
    const html = fs.readFileSync(path.join(site, 'ships', slug, 'index.html'), 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1]));
    assert.deepEqual(blocks.map(block => block['@type']).sort(), ['BreadcrumbList', 'FAQPage', 'WebPage'], slug);
    const page = blocks.find(block => block['@type'] === 'WebPage');
    assert.deepEqual(page.about, { '@type': 'Thing', ...subject }, slug);
  }
});

test('Celebrity Solstice describes an editorial subject without a product snippet', () => {
  const assert = require('node:assert/strict');
  const html = require('node:fs').readFileSync(path.join(site, 'ships/celebrity-solstice/index.html'), 'utf8');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.deepEqual(blocks.map(block => block['@type']).sort(), ['BreadcrumbList', 'FAQPage', 'WebPage']);
  const page = blocks.find(block => block['@type'] === 'WebPage');
  assert.equal(page.url, 'https://seadays.app/ships/celebrity-solstice/');
  assert.deepEqual(page.about, { '@type': 'Thing', name: 'Celebrity Solstice', url: page.url });
  assert.equal(blocks.find(block => block['@type'] === 'FAQPage').mainEntity.length, 8);
});

test('Prestige uses the verified ship lifecycle record', () => {
  const assert = require('node:assert/strict');
  const html = require('node:fs').readFileSync(path.join(site, 'ships/seven-seas-prestige/index.html'), 'utf8');
  assert.equal(require('../../scripts/render-ship-lifecycle').refresh(html), html);
  const ships = require('node:fs').readFileSync(path.join(site, 'ships/index.html'), 'utf8');
  assert(ships.includes(require('../../scripts/lib/shipsDirectoryClient')()));
  assert.equal(ships.split('id="shipsNew"').length, 2);
});

async function exercisePrestige(expectedDark) {
  const iframe = document.createElement('iframe');
  iframe.height = 844;
  iframe.style.colorScheme = expectedDark ? 'dark' : 'light';
  document.body.append(iframe);
  const route = '/ships/seven-seas-prestige/';
  let archived;
  const open = async url => {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = url;
    });
    return iframe.contentDocument;
  };
  const check = (ok, message) => {
    if (!ok) throw new Error(iframe.width + 'px ' + message);
  };
  try {
    for (const width of [320, 390, 768, 1024, 1440]) {
      iframe.width = width;
      const doc = await open(route);
      const win = iframe.contentWindow;
      const dark = win.matchMedia('(prefers-color-scheme: dark)').matches;
      const main = doc.querySelector('main');
      doc.querySelector('[data-seadays-consent-choice="decline"]')?.click();
      check(dark === expectedDark, 'browser colour preference');
      check(win.innerWidth === width, 'viewport');
      check(win.getComputedStyle(main).backgroundColor === (dark ? 'rgb(16, 17, 20)' : 'rgb(255, 255, 255)'), 'theme');
      check(doc.documentElement.scrollWidth <= width, 'overflow');
      check(doc.querySelectorAll('tbody tr').length === 12, 'itinerary');
      check(!doc.querySelector('ins.adsbygoogle, .seadays-ad-slot'), 'unexpected ad');
      archived = !!main.querySelector('.voyage-history');
      check(archived ? !main.querySelector('.voyage-action, .voyage-clock, .ship-state')
        : main.querySelector('.seadays-contextual-cta a')?.pathname === '/download/', 'lifecycle action');
      const img = main.querySelector('figure img');
      check(img.complete && img.naturalWidth && Math.abs(img.width - img.height * img.naturalWidth / img.naturalHeight) < 2, 'photo');
      const links = main.querySelectorAll('.contents a');
      check(links.length === 6, 'guide navigation');
      for (const link of links) {
        link.click();
        check(doc.querySelector(link.hash)?.tagName === 'H2' && win.location.hash === link.hash, 'jump ' + link.hash);
      }
      const preview = main.querySelector('.voyage details');
      check((archived || main.querySelector('.ship-state')) && preview && main.querySelectorAll('table').length === 1, 'lifecycle');
      check(preview.open && doc.documentElement.scrollWidth <= width, 'itinerary jump opens schedule');
      preview.querySelector('summary').click();
      check(!preview.open, 'itinerary collapse');
      preview.querySelector('summary').click();
      check(preview.open && doc.documentElement.scrollWidth <= width, 'planned itinerary');
      preview.querySelector('summary').click();
      const faq = main.querySelectorAll('.seo-faq details');
      check(faq.length === 5, 'FAQ count');
      for (const item of faq) {
        item.querySelector('summary').click();
        check(item.open && doc.documentElement.scrollWidth <= width, 'FAQ expansion');
        item.querySelector('summary').click();
        check(!item.open, 'FAQ collapse');
      }
    }
    const directory = await open('/ships/?q=Prestige');
    const card = directory.querySelector('#directoryGrid a[data-item="seven-seas-prestige"]');
    check(card?.pathname === route, 'directory result');
    const rendering = card.querySelector('img');
    check(rendering?.complete && rendering.naturalWidth === 800 && rendering.naturalHeight === 600, 'RSSC rendering loaded');
    check(rendering.alt.includes('rendering') && !card.hasAttribute('data-verified-photo'), 'rendering label');
    check(card.querySelector('.directory-photo-credit')?.textContent === 'Artist’s rendering ©RSSC', 'rendering credit');
    for (const width of [320, 390, 768, 1024, 1440]) {
      iframe.width = width;
      const frame = iframe.contentWindow;
      const bounds = card.getBoundingClientRect();
      const rect = rendering.getBoundingClientRect();
      check(frame.innerWidth === width && frame.matchMedia('(prefers-color-scheme: dark)').matches === expectedDark, 'directory viewport and theme');
      check(frame.getComputedStyle(rendering).objectFit === 'cover', 'RSSC thumbnail fills its frame');
      check(rect.width > 0 && Math.abs(rect.width - rect.height * 1.5) < 1, '3:2 rendering thumbnail');
      check(rect.left >= 0 && rect.right <= width && rect.left >= bounds.left && rect.right <= bounds.right &&
        rect.top >= bounds.top && rect.bottom <= bounds.bottom, 'rendering within card and viewport');
    }
    check(Boolean(card.querySelector('.ship-state')) === !archived, 'Prestige card status');
    const upcoming = await open('/ships/?status=new');
    const chip = upcoming.getElementById('shipsNew');
    check(chip.getAttribute('aria-pressed') === 'true', 'new ships deep link');
    check(Boolean(upcoming.querySelector('#directoryGrid [data-item="seven-seas-prestige"]')) === !archived, 'new ship membership');
    upcoming.getElementById('shipsReset').click();
    check(chip.getAttribute('aria-pressed') === 'false' && upcoming.querySelectorAll('#directoryGrid a').length === 6, 'all ships reset');
    const rollCalls = await open('/cruise-roll-calls/');
    check(rollCalls.querySelector('.related-links a[href="' + route + '"]'), 'related guide');
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('Prestige, five widths in Chrome, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exercisePrestige, { dark });
  });
}

async function exerciseShipCards(dark) {
  const iframe = document.createElement('iframe');
  iframe.width = 390;
  iframe.height = 844;
  iframe.style.colorScheme = dark ? 'dark' : 'light';
  document.body.append(iframe);
  const check = (ok, message) => {
    if (!ok) throw new Error(iframe.width + 'px ' + message);
  };
  try {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = '/ships/';
    });
    const page = iframe.contentDocument;
    const frame = iframe.contentWindow;
    const records = JSON.parse(page.getElementById('shipsDirectoryCatalog').textContent);
    const grid = page.getElementById('directoryGrid');
    const more = page.getElementById('shipsLoadMore');
    check(records.length > 6 && grid.children.length === 6, 'first six ships');
    const view = page.querySelector('.ship-media-toggle');
    check(view && view.hidden && view.getAttribute('aria-controls') === grid.id, 'hide unused view switch');
    page.getElementById('shipsNew').click();
    const illustrated = ['carnival-festivale', 'norwegian-aura', 'margaritaville-at-sea-beachcomber'];
    check(!view.hidden && grid.querySelectorAll('.ship-profile').length === 3, 'three illustrated ships');
    for (const width of [320, 390, 728, 945, 1440]) {
      iframe.width = width;
      check(page.documentElement.scrollWidth <= width, 'profiles fit');
      if (grid.children.length === 4) {
        const columns = frame.getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        check(columns === (width >= 880 ? 4 : 2), 'no orphan card');
      }
      for (const slug of illustrated) {
        const card = grid.querySelector('[data-item="' + slug + '"]');
        const profile = card.querySelector('.ship-profile');
        const svg = profile.querySelector('svg');
        const rect = svg.getBoundingClientRect();
        const length = slug.includes('beachcomber') ? 272 : 344;
        check(Math.abs(rect.width - card.clientWidth) <= 1 && Math.abs(rect.width - rect.height * 1.5) <= 1 &&
          parseFloat(frame.getComputedStyle(profile).borderTopLeftRadius) >= 14 &&
          profile.textContent.includes('Illustration') && profile.textContent.includes('≈ ' + length + ' m') &&
          card.scrollWidth <= card.clientWidth && !card.querySelector('img').offsetWidth &&
          !card.querySelector('.directory-photo-credit').offsetWidth, slug + ' default profile');
        check([...svg.querySelectorAll('[fill^="url"]')].every(node =>
          svg.querySelector(node.getAttribute('fill').slice(4, -1))), slug + ' local SVG definitions');
      }
      view.click();
      for (const card of grid.querySelectorAll('.has-ship-profile')) {
        const photo = card.querySelector('img');
        const style = frame.getComputedStyle(photo);
        check(!card.querySelector('.ship-profile').offsetWidth && photo.offsetWidth &&
          style.objectPosition === '50% 0%' && style.objectFit === 'contain' &&
          parseFloat(style.borderTopLeftRadius) >= 14 && parseFloat(style.borderTopRightRadius) >= 14 &&
          card.querySelector('.directory-photo-credit').offsetWidth, 'full contextual photo with credit');
      }
      view.click();
    }
    page.getElementById('shipsNew').click();
    check(view.hidden && grid.children.length === 6, 'return to initial filter');
    while (grid.children.length < records.length) {
      const before = grid.children.length;
      more.click();
      check(grid.children.length === Math.min(before + 6, records.length), 'load more');
    }
    const cards = Array.from(grid.children);
    check(cards.length === records.length && more.disabled, 'last page');
    check(!view.hidden, 'photo switch on full directory');
    view.click();
    // CI isolates the network. Load the production site's own assets from the
    // Pages build and check layout only for externally hosted photographs.
    document.body.dataset.result = 'waiting for directory images';
    const localImages = [];
    cards.forEach((card, i) => {
      const ship = records[i];
      check(card.pathname === '/ships/' + ship.slug + '/', ship.slug + ' link');
      const img = card.querySelector('img');
      if (!ship.imgUrl) return;
      check(img && img.getAttribute('src') === ship.imgUrl, ship.slug + ' image');
      const credit = ship.renderingCredit || (ship.photoCredit ? 'Photo by ' + ship.photoCredit : '');
      check((card.querySelector('.directory-photo-credit')?.textContent || '') === credit, ship.slug + ' credit');
      const url = new URL(ship.imgUrl, 'https://seadays.app');
      if (url.origin !== 'https://seadays.app') return;
      // Use load events here. Offscreen decode promises may outlive --dump-dom.
      localImages.push(new Promise((resolve, reject) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', () => reject(new Error(ship.slug + ' load failed')), { once: true });
        img.loading = 'eager';
        if (img.src !== frame.location.origin + url.pathname) img.src = url.pathname;
        if (img.complete && img.naturalWidth) resolve();
      }).then(() => check(img.naturalWidth && img.getAttribute('src') === url.pathname, ship.slug + ' loaded')));
    });
    await Promise.all(localImages);
    for (const width of [320, 390, 497, 768, 1024, 1440]) {
      iframe.width = width;
      check(frame.innerWidth === width && frame.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'viewport and theme');
      check(page.documentElement.scrollWidth <= width, 'page overflow');
      for (const card of cards) {
        const slug = card.dataset.item;
        const bounds = card.getBoundingClientRect();
        check(bounds.left >= 0 && bounds.right <= width && card.scrollWidth <= card.clientWidth &&
          card.scrollHeight <= card.clientHeight + 1, slug + ' clipped card');
        const img = card.querySelector('img');
        if (!img) continue;
        const rect = img.getBoundingClientRect();
        const style = frame.getComputedStyle(img);
        const body = card.querySelector('.directory-card-body').getBoundingClientRect();
        const n = width <= 720 ? 2 : width <= 1000 ? 3 : 4;
        const expected = (Math.min(page.documentElement.clientWidth, 1200) - (width <= 720 ? 32 : 40) - (n - 1) * (width <= 720 ? 12 : 18)) / n;
        check(Math.abs(rect.width - expected) < 1, slug + ' uniform width ' + [rect.width, expected, page.documentElement.clientWidth]);
        check(Math.abs(rect.width - rect.height * 1.5) < 1 && style.transform === 'none', slug + ' 3:2 thumbnail');
        const fit = ['margaritaville-at-sea-beachcomber', 'norwegian-aura', 'carnival-festivale'].includes(slug) ? 'contain' : 'cover';
        check(style.objectFit === fit && style.filter === 'none', slug + ' expected photo fit ' + fit);
        check(rect.width > 0 && rect.height > 0 && Math.abs(rect.left - bounds.left) < 1 &&
          Math.abs(rect.right - bounds.right) < 1 && Math.abs(rect.top - bounds.top) < 1 &&
          Math.abs(rect.bottom - body.top) < 1 && style.borderBottomLeftRadius === '0px' &&
          parseFloat(frame.getComputedStyle(card).borderTopLeftRadius) >= 14, slug + ' flush photo');
      }
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('All ship cards preserve their expected photo fit, six widths, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exerciseShipCards, { dark });
  });
}

test('Photo guides use the shared frame stylesheet', () => {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  for (const section of ['ports', 'ships']) {
    let count = 0;
    const root = path.join(site, section);
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      const file = path.join(root, entry.name, 'index.html');
      if (!entry.isDirectory() || !fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, 'utf8');
      if (!/<img [^>]*class="seo-hero-img/.test(html)) {
        if (section === 'ports' && html.includes('site-shell.css')) console.log('No hero: ' + entry.name);
        continue;
      }
      assert.ok(html.includes('/assets/css/site-shell.css'), entry.name);
      assert.ok(html.includes('class="seo-detail'), entry.name);
      count++;
    }
    assert.ok(count > 200, section + ' guide coverage');
    console.log(section + ' guides with hero images: ' + count);
  }
});

async function exercisePortFrames(dark) {
  const iframe = document.createElement('iframe');
  iframe.width = 390;
  iframe.height = 844;
  iframe.style.colorScheme = dark ? 'dark' : 'light';
  document.body.append(iframe);
  const widths = [320, 390, 720, 721, 1024, 1440];
  const open = async route => {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = route;
    });
    return iframe.contentDocument;
  };
  const check = (ok, message) => {
    if (!ok) throw new Error(iframe.width + 'px ' + message);
  };
  const checkPhoto = (img, label) => {
    const rect = img.getBoundingClientRect();
    const style = iframe.contentWindow.getComputedStyle(img);
    check(img.complete && img.naturalWidth && rect.width && rect.height, label + ' loaded');
    check(style.objectFit === 'contain' && style.transform === 'none' && parseFloat(style.borderRadius) >= 12,
      label + ' rounded full photo');
    check(Math.abs(rect.width - rect.height * img.naturalWidth / img.naturalHeight) < 1, label + ' natural ratio');
    check(rect.left >= 0 && rect.right <= iframe.contentWindow.innerWidth, label + ' viewport');
    return rect;
  };
  try {
    const guide = await open('/ports/hamburg-germany/');
    const hero = guide.querySelector('.seo-hero');
    const caption = hero.querySelector('figcaption');
    check(caption.textContent.includes('Sebastian Sollfrank') && caption.querySelector('a[href]'), 'Hamburg credit');
    for (const width of widths) {
      iframe.width = width;
      const photo = checkPhoto(hero.querySelector('img'), 'Hamburg');
      const credit = caption.getBoundingClientRect();
      check(photo.bottom <= credit.top && credit.bottom <= hero.getBoundingClientRect().bottom + 1, 'Hamburg caption');
      check(iframe.contentWindow.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'theme');
    }

    const page = await open('/ports/');
    const checkEdges = (card, img, label) => {
      const bounds = card.getBoundingClientRect();
      const rect = img.getBoundingClientRect();
      const win = iframe.contentWindow;
      const style = win.getComputedStyle(img);
      check(style.objectFit === 'cover' && style.filter === 'none' && style.transform === 'none',
        label + ' edge-to-edge directory photo');
      check(rect.width > 0 && rect.height > 0 && Math.abs(rect.left - bounds.left) < 1 &&
        Math.abs(rect.right - bounds.right) < 1 && Math.abs(rect.top - bounds.top) < 1 &&
        win.getComputedStyle(img).borderBottomLeftRadius === '0px' &&
        parseFloat(win.getComputedStyle(card).borderTopLeftRadius) >= 14, label + ' flush photo');
      return rect;
    };
    const browse = page.getElementById('regionBrowse');
    const toggle = page.getElementById('regionExpandToggle');
    const columns = width => width <= 720 ? 2 : width <= 1000 ? 3 : 4;
    for (const width of widths) {
      iframe.width = width;
      const regions = Array.from(browse.querySelectorAll('.region-card'));
      const area = browse.getBoundingClientRect();
      const rows = new Set(regions.map(card => card.offsetTop));
      check(rows.size === 2 && browse.scrollWidth > browse.clientWidth, 'two scrollable region rows');
      const visible = regions.filter(card => {
        const rect = card.getBoundingClientRect();
        return rect.left >= area.left - 1 && rect.right <= area.right + 1;
      });
      check(visible.length === 2 * columns(width), 'visible regions ' + visible.length);
      for (const img of browse.querySelectorAll('.region-card img')) {
        const rect = checkEdges(img.closest('.region-card'), img, img.alt);
        check(Math.abs(rect.width - rect.height * 1.5) < 1, 'region ratio');
      }
    }
    toggle.click();
    check(toggle.getAttribute('aria-expanded') === 'true' && browse.scrollWidth <= browse.clientWidth + 1, 'expand regions');
    toggle.click();
    check(toggle.getAttribute('aria-expanded') === 'false', 'collapse regions');
    browse.querySelector('.region-card').click();
    const countries = page.querySelectorAll('.country-card img');
    check(countries.length, 'country drill-down');
    for (const img of countries) {
      const rect = checkEdges(img.closest('.country-card'), img, 'country');
      check(Math.abs(rect.width - rect.height * 1.5) < 1, 'country ratio');
    }
    page.getElementById('directoryBack').click();
    // Expose all paginated cards in this test frame only. Discovery is exercised separately.
    page.getElementById('directoryPortsWrap').hidden = false;
    const cards = Array.from(page.querySelectorAll('#directoryGrid .directory-card'));
    check(cards.length > 300, 'port catalogue');
    document.body.dataset.result = 'loading port cards';
    await Promise.all(cards.map(card => {
      card.classList.remove('is-filter-hidden', 'is-page-hidden');
      const img = card.querySelector('img');
      const src = img.getAttribute('src');
      return new Promise((resolve, reject) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', () => reject(new Error(card.dataset.item + ' load failed')), { once: true });
        img.loading = 'eager';
        if (img.complete && img.naturalWidth) resolve();
      }).then(() => check(img.getAttribute('src') === src, card.dataset.item + ' source'));
    }));
    for (const width of widths) {
      iframe.width = width;
      const win = iframe.contentWindow;
      check(win.innerWidth === width && page.documentElement.scrollWidth <= width, 'port directory overflow');
      for (const card of cards) {
        const slug = card.dataset.item;
        const img = card.querySelector('img');
        const rect = checkEdges(card, img, slug);
        const body = card.querySelector('.directory-card-body').getBoundingClientRect();
        check(Math.abs(rect.bottom - body.top) <= 1 && card.scrollWidth <= card.clientWidth, slug + ' caption');
        const expected = (Math.min(page.documentElement.clientWidth, 1200) - (width <= 720 ? 32 : 40) -
          (columns(width) - 1) * (width <= 720 ? 12 : 18)) / columns(width);
        check(Math.abs(rect.width - expected) < 1 && Math.abs(rect.width - rect.height * 1.5) < 1, slug + ' uniform size ' + [rect.width, rect.height, expected, page.documentElement.clientWidth]);
      }
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('Hamburg and all port cards, six widths, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exercisePortFrames, { dark });
  });
}

test('Ship guide photo, attribution and passenger advice match the ship route', () => {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  const { buildShipPlanner } = require('../../scripts/lib/seoShipPortPages');
  const seen = new Set();
  for (const { ships } of require('../../scripts/lib/shipPassengerTips.json')) {
    for (const slug of ships) {
      assert(!seen.has(slug), slug);
      seen.add(slug);
      const html = fs.readFileSync(path.join(site, 'ships', slug, 'index.html'), 'utf8');
      const panel = html.match(/<section class="ship-planner"[\s\S]*?<\/section>/)?.[0];
      assert(panel && !html.includes('class="seo-visual-art"'), slug);
      const name = JSON.parse([...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .find(m => JSON.parse(m[1])['@type'] === 'WebPage')[1]).about.name;
      const photo = panel.match(/<figure class="seo-hero">[\s\S]*?<\/figure>/)?.[0];
      assert(photo && html.split('class="seo-hero-img"').length === 2, slug);
      assert(photo.includes('<figcaption>'), slug);
      assert.equal(panel, buildShipPlanner(slug, name, photo), slug);
      assert.equal(panel.split('<li>').length, 3, slug);
      assert(!panel.includes('undefined') && !panel.includes('[VERIFY'), slug);
    }
  }
  assert(!seen.has('seven-seas-prestige'));
});

test('Carnival Encounter keeps one credited historic photo on the guide and directory', () => {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  const { createHash } = require('node:crypto');
  const { photos, noPhotoSlugs } = require('../../data/owner-reviewed-ship-photography.json');
  const slug = 'pacific-encounter';
  const p = photos[slug];
  assert(!noPhotoSlugs.includes(slug));
  const file = fs.readFileSync(path.join(site, p.imagePath));
  assert.equal(createHash('sha256').update(file).digest('hex'), p.sha256);
  const guide = fs.readFileSync(path.join(site, 'ships', slug, 'index.html'), 'utf8');
  const directory = fs.readFileSync(path.join(site, 'ships/index.html'), 'utf8');
  const catalog = JSON.parse(directory.match(/id="shipsDirectoryCatalog">([\s\S]*?)<\/script>/)[1]);
  const card = catalog.find(ship => ship.slug === slug);
  assert.equal(card.imgUrl, p.imagePath);
  assert.equal(card.imgAlt, p.alt);
  assert.equal(card.photoCredit, p.directoryCredit);
  for (const label of ['Philip Mallis', 'CC BY-SA 2.0', 'Pacific Encounter', '2022']) {
    assert(card.photoCredit.includes(label) && guide.includes(label), label);
  }
  assert(guide.includes('class="seo-hero-img" src="' + p.imagePath + '"'));
  assert(guide.includes('href="' + p.licenseUrl + '"') && guide.includes('href="' + p.sourceUrl + '"'));
  for (const property of ['og:image', 'twitter:image']) {
    assert(guide.includes('property="' + property + '" content="https://seadays.app' + p.imagePath + '"'));
  }
});

async function exerciseShipAdvice(dark) {
  const iframe = document.createElement('iframe');
  iframe.height = 844;
  document.body.append(iframe);
  try {
    for (const slug of ['aidablu', 'icon-of-the-seas', 'carnival-breeze', 'pacific-encounter', 'independence-of-the-seas']) {
      const check = (ok, label) => { if (!ok) throw new Error(slug + ' ' + iframe.width + ' ' + label); };
      await new Promise(resolve => {
        iframe.addEventListener('load', resolve, { once: true });
        iframe.src = '/ships/' + slug + '/';
      });
      const doc = iframe.contentDocument;
      const panel = doc.querySelector('.ship-planner');
      const photo = panel.querySelector('img');
      // CI has no external network. Map absolute SeaDays asset URLs onto this Pages build.
      if (photo.src.startsWith('https://seadays.app/')) {
        photo.src = new URL(photo.src).pathname;
        await new Promise((resolve, reject) => {
          photo.onload = resolve;
          photo.onerror = () => reject(new Error(slug + ' local photo'));
          if (photo.complete && photo.naturalWidth) resolve();
        });
      }
      const win = iframe.contentWindow;
      check(win.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'theme');
      for (const width of [320, 390, 640, 641, 768, 1440]) {
        iframe.width = width;
        const [left, right] = Array.from(panel.querySelectorAll('li'), el => el.getBoundingClientRect());
        const img = photo.getBoundingClientRect();
        check(img.width && img.height && win.getComputedStyle(photo).objectFit === 'contain', 'photo fit');
        check(Math.abs(img.width - img.height * photo.naturalWidth / photo.naturalHeight) < 1, 'photo ratio');
        check(doc.documentElement.scrollWidth <= width && panel.scrollWidth <= panel.clientWidth + 1, 'overflow');
        check(img.bottom <= left.top, 'photo placement');
        check(width <= 640 ? right.top >= left.bottom : right.left >= left.right, 'tips layout');
        check(panel.querySelector('.ship-references a').getBoundingClientRect().top >= right.bottom, 'sources');
      }
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}
for (const dark of [false, true]) {
  test('Ship advice, six widths in Chrome, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exerciseShipAdvice, { dark });
  });
}

test('Beachcomber keeps its operator debut, full planned itinerary and historical photo credit', () => {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const { render, records } = require('../../scripts/lib/shipLifecycle');
  const slug = 'margaritaville-at-sea-beachcomber';
  const route = '/ships/' + slug + '/';
  const html = fs.readFileSync(path.join(site, route, 'index.html'), 'utf8');
  const ships = fs.readFileSync(path.join(site, 'ships/index.html'), 'utf8');
  const catalog = JSON.parse(ships.match(/id="shipsDirectoryCatalog">([\s\S]*?)<\/script>/)[1]);
  const cards = catalog.filter(x => x.slug === slug);
  assert.equal(cards.length, 1);
  assert.match(cards[0].photoCredit, /Simo Räsänen.*CC BY-SA 4.0.*Costa Fortuna.*before refit/);
  assert(cards[0].imgAlt.includes('before refit') && html.includes(cards[0].imgAlt));
  assert(html.includes('https://creativecommons.org/licenses/by-sa/4.0/') && html.includes('https://commons.wikimedia.org/wiki/File:Costa_Fortuna'));
  for (const [part, expected] of Object.entries(render(slug))) {
    assert(html.includes('<!-- lifecycle:' + part + ' -->' + expected + '<!-- /lifecycle:' + part + ' -->'), part);
  }
  assert.equal(records[slug].preview.departure, '2027-01-09T18:30:00-05:00');
  assert.equal((html.match(/<th scope="row">/g) || []).length, 8);
  assert.equal((html.match(/class="seo-faq-item"/g) || []).length, 6);
  assert(html.includes('14:30') && html.includes('18:30'));
  assert.match(html, /class="seadays-contextual-cta voyage-action"><a href="\/download\/\?[^"]*utm_medium=ship_guide/);
  const { generatedShips, directoryShips } = require('../../scripts/generateBlogs');
  const collision = [{slug}, {slug: 'other-ship'}];
  assert.deepEqual(generatedShips(collision), [collision[1]]);
  const entries = directoryShips(collision, site).filter(ship => ship.slug === slug);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].directoryImageUrl, cards[0].imgUrl);
  assert(!/Join this sailing|aggregateRating|reviewRating|Seven Seas Prestige|RSSC|noindex/i.test(html));
  const canonical = 'https://seadays.app' + route;
  assert(html.includes('rel="canonical" href="' + canonical + '"'));
  assert.equal(fs.readFileSync(path.join(site, 'sitemap.xml'), 'utf8').split('<loc>' + canonical + '</loc>').length, 2);
});

async function exerciseBeachcomber(dark) {
  const iframe = document.createElement('iframe');
  iframe.height = 844;
  iframe.style.colorScheme = dark ? 'dark' : 'light';
  document.body.append(iframe);
  const check = (ok, label) => {
    if (!ok) throw Error(iframe.width + 'px Beachcomber ' + label);
  };
  try {
    for (const width of [320, 390, 1440]) {
      iframe.width = width;
      await new Promise(resolve => {
        iframe.addEventListener('load', resolve, { once: true });
        iframe.src = '/ships/margaritaville-at-sea-beachcomber/';
      });
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      check(win.innerWidth === width && win.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'viewport');
      const img = doc.querySelector('main figure img');
      check(img.naturalWidth && Math.abs(img.width - img.height * img.naturalWidth / img.naturalHeight) < 2, 'full photograph');
      check(doc.querySelector('main figcaption').textContent.includes('Before the refit'), 'photo context');
      const clock = doc.querySelector('.voyage-clock');
      check(clock.dataset.shipDeparture === '2027-01-09T18:30:00-05:00' &&
        /^(?:[0-9]+[dh] [0-9]+[hm] to departure|Check sailing status)$/.test(clock.textContent), 'departure clock');
      doc.querySelector('.contents a[href="#itinerary"]').click();
      check(doc.querySelector('.voyage details').open && doc.documentElement.scrollWidth <= width, 'open itinerary');
      const schedule = Array.from(doc.querySelectorAll('.voyage tbody tr'), row => row.lastElementChild.textContent);
      check(schedule.join('|') === 'Departs 18:30|At sea|At sea|10:00–18:00|07:00–15:00|09:00–16:00|At sea|Arrives 07:00', 'schedule');
      check(doc.querySelector('.voyage-action a').pathname === '/download/', 'general app link');
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('Beachcomber, three widths in Chrome, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exerciseBeachcomber, { dark });
  });
}

test('Norwegian Aura keeps its earlier sailing and standalone guide', () => {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const { render, records } = require('../../scripts/lib/shipLifecycle');
  const { generatedShips, directoryShips } = require('../../scripts/generateBlogs');
  const slug = 'norwegian-aura';
  const page = fs.readFileSync(path.join(site, 'ships', slug, 'index.html'), 'utf8');
  for (const [part, value] of Object.entries(render(slug))) {
    assert(page.includes('<!-- lifecycle:' + part + ' -->' + value + '<!-- /lifecycle:' + part + ' -->'), part);
  }
  assert.equal(records[slug].preview.departure, '2027-05-02T20:00:00+02:00');
  const collision = [{slug}, {slug: 'other-ship'}];
  assert.deepEqual(generatedShips(collision), [collision[1]]);
  assert.equal(directoryShips(collision, site).filter(s => s.slug === slug).length, 1);
  assert(page.includes('Joergsam') && page.includes('creativecommons.org/licenses/by-sa/4.0/'));
  assert(!/Join this sailing|aggregateRating|reviewRating|noindex|Beachcomber/i.test(page));
});

async function exerciseAura(dark) {
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.height = 844;
  frame.style.colorScheme = dark ? 'dark' : 'light';
  const open = url => new Promise(resolve => {
    frame.addEventListener('load', () => resolve(frame.contentDocument), { once: true });
    frame.src = url;
  });
  const check = (ok, label) => { if (!ok) throw Error(frame.width + 'px Aura ' + label); };
  try {
    frame.width = 390;
    const directory = await open('/ships/?status=new');
    const card = directory.querySelector('#directoryGrid [data-item="norwegian-aura"]');
    check(card && card.textContent.includes('Joergsam') && card.textContent.includes('Trieste'), 'departure city credit');
    for (const width of [320, 390, 801, 1440]) {
      frame.width = width;
      const doc = await open('/ships/norwegian-aura/');
      const win = frame.contentWindow;
      check(win.innerWidth === width && win.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'viewport');
      const img = doc.querySelector('main figure img');
      check(img.naturalWidth && win.getComputedStyle(img).objectFit === 'contain', 'full photo');
      doc.querySelector('.contents a[href="#itinerary"]').click();
      check(doc.querySelector('.voyage details').open && doc.documentElement.scrollWidth <= width, 'layout');
      const cells = Array.from(doc.querySelectorAll('.voyage tbody tr'), row => row.lastElementChild.textContent);
      check(cells.join('|') === 'Departs 20:00|At sea|At sea|07:00–19:00|07:00–17:00|07:00–17:00|07:00–20:00|At sea|07:00–21:00|07:00–17:00|Arrives 05:30', 'hours');
      check(doc.querySelector('.voyage-action a').pathname === '/download/', 'general app link');
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('Norwegian Aura directory and guide in Chrome, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exerciseAura, { dark });
  });
}

test('Festivale keeps one website guide, including during catalogue cleanup', t => {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const { render, records } = require('../../scripts/lib/shipLifecycle');
  const { generatedShips, directoryShips, removeOrphanShipPortDirectories } = require('../../scripts/generateBlogs');
  const slug = 'carnival-festivale';
  const page = fs.readFileSync(path.join(site, 'ships', slug, 'index.html'), 'utf8');
  for (const [part, html] of Object.entries(render(slug))) {
    assert(page.includes('<!-- lifecycle:' + part + ' -->' + html + '<!-- /lifecycle:' + part + ' -->'), part);
  }
  const { departure, rows, source } = records[slug].preview;
  assert.equal(new Date(departure).toISOString(), '2027-05-02T16:00:00.000Z');
  assert.equal(source, 'https://www.carnival.com/itinerary/15-day-transatlantic-cruise/london/festivale/15-days/jt3?sailDate=05022027');
  assert.equal(rows.length, 16);
  assert.equal(rows.filter(row => row[1] === 'At sea').length, 9);
  assert.deepEqual(rows.slice(7, 13).map(row => row[1]), Array(6).fill('At sea'));
  assert.deepEqual(rows.filter(row => row[1] !== 'At sea').map(row => row[1]),
    ['Departs 17:00', '08:00–17:00', '07:00–16:00', '07:00–16:00', '08:00–17:30', '09:00–17:00', 'Arrives 08:00']);
  assert(page.includes('datetime="2027-05-17"'));
  assert.match(page, /Colin Osborne.*unsplash.com\/license/);
  assert(page.includes('href="https://www.carnival-news.com/assets/file/carnival-festivale-floats-out-at-meyer-werft-shipyard-in-papenburg-germany"'), 'official float-out photo');
  assert(page.includes('href="https://www.carnival-news.com/assets/file/carnival-festivale-keel-laying-ceremony-in-papenburg-germany"'), 'official keel-laying photo');
  assert.doesNotMatch(page, /Join this sailing|aggregateRating|reviewRating|noindex|Norwegian Aura/i);
  const ships = [{ slug }, { slug }, { slug: 'other' }];
  assert.deepEqual(generatedShips(ships), [ships[2]]);
  assert.equal(directoryShips(ships, site).filter(s => s.slug === slug).length, 1);
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'festivale-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = name => path.join(root, 'ships', name);
  for (const name of [slug, 'orphan']) fs.mkdirSync(folder(name), { recursive: true });
  removeOrphanShipPortDirectories(root, [], []);
  assert(fs.existsSync(folder(slug)));
  assert(!fs.existsSync(folder('orphan')));
});

async function exerciseFestivale(dark) {
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.height = 844;
  frame.style.colorScheme = dark ? 'dark' : 'light';
  const open = url => new Promise(resolve => {
    frame.addEventListener('load', () => resolve(frame.contentDocument), { once: true });
    frame.src = url;
  });
  const check = (ok, label) => { if (!ok) throw Error(frame.width + 'px Festivale ' + label); };
  try {
    frame.width = 390;
    const directory = await open('/ships/?status=new');
    const cards = directory.querySelectorAll('#directoryGrid [data-item="carnival-festivale"]');
    check(cards.length === 1 && cards[0].textContent.includes('Colin Osborne') &&
      cards[0].textContent.includes('Southampton'), 'credited departure city');
    const photo = cards[0].querySelector('img');
    check(frame.contentWindow.getComputedStyle(photo).objectFit === 'contain', 'full card photo');
    const src = photo.src;
    for (const width of [320, 390, 801, 1440]) {
      frame.width = width;
      const doc = await open('/ships/carnival-festivale/');
      const win = frame.contentWindow;
      check(win.innerWidth === width && win.matchMedia('(prefers-color-scheme: dark)').matches === dark, 'viewport');
      const img = doc.querySelector('main figure img');
      check(img.naturalWidth && src === img.src && win.getComputedStyle(img).objectFit === 'contain', 'full photo');
      doc.querySelector('.contents a[href="#itinerary"]').click();
      check(doc.querySelector('.voyage details').open && doc.documentElement.scrollWidth <= width, 'layout');
      const rows = Array.from(doc.querySelectorAll('.voyage tbody tr'));
      check(rows.length === 16 && rows.every((r, i) =>
        r.querySelector('time').dateTime === '2027-05-' + String(i + 2).padStart(2, '0')), 'dates');
      check(rows.map(r => r.lastElementChild.textContent).join('|') ===
        'Departs 17:00|At sea|08:00–17:00|07:00–16:00|At sea|07:00–16:00|08:00–17:30|At sea|At sea|At sea|At sea|At sea|At sea|09:00–17:00|At sea|Arrives 08:00', 'hours');
      check(doc.querySelector('.voyage-action a').pathname === '/download/', 'general app link');
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

for (const dark of [false, true]) {
  test('Festivale directory and guide in Chrome, ' + (dark ? 'dark' : 'light'), async () => {
    await runInChrome(site, exerciseFestivale, { dark });
  });
}

test('Costa Fortuna resolves to the same ship without a second directory listing', () => {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const alias = 'ships/costa-fortuna';
  const destination = '/ships/margaritaville-at-sea-beachcomber/';
  const source = fs.readFileSync(path.join(__dirname, '../..', alias + '.html'), 'utf8');
  assert.match(source, /^---\nlayout: null\npermalink: \/ships\/costa-fortuna\/\n---\n/);
  const built = path.join(site, alias, 'index.html');
  // Local source-only runs lack Jekyll. Pages must emit the slash URL.
  if (process.env.GITHUB_ACTIONS && process.env.SEADAYS_BROWSER_TEST_SITE) {
    assert.ok(fs.existsSync(built), 'Jekyll must render the former ship URL');
  }
  const redirect = fs.existsSync(built) ? fs.readFileSync(built, 'utf8') : source;
  assert.ok(redirect.includes('http-equiv="refresh" content="0;url=https://seadays.app' + destination + '"'));
  assert.ok(redirect.includes('rel="canonical" href="https://seadays.app' + destination + '"'));
  assert.ok(redirect.includes('<a href="' + destination + '"'));
  assert.doesNotMatch(redirect, /<script\b/i);
  assert.match(fs.readFileSync(path.join(site, destination, 'index.html'), 'utf8'), /Costa Fortuna/);
  for (const file of ['sitemap.xml', 'ships/index.html']) {
    assert.ok(!fs.readFileSync(path.join(site, file), 'utf8').includes('/' + alias + '/'));
  }
});
