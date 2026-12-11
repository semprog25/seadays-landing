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
