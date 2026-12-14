'use strict';

const path = require('node:path');
const test = require('node:test');
const { runInChrome } = require('./run-chrome-regression');

async function exerciseCards() {
  const frame = document.createElement('iframe');
  frame.height = 760;
  document.body.append(frame);
  const expected = [
    '/blog/12-cruise-ship-secrets-the-crew-wont-tell-you-but-you-should-know/',
    '/blog/12-cruise-ship-secrets-the-crew-wont-tell-you-but-you-should-know/',
    '/blog/cruise-ship-secrets-only-crew-members-know-and-passengers-rarely-hear/',
    '/blog/is-unlimited-food-on-cruises-really-unlimited-what-the-buffets-dont-advertise/',
    '/blog/why-cruises-are-the-best-way-to-travel-europe-right-now/',
    '/blog/the-dark-side-of-cruises-what-cruise-lines-dont-tell-you/',
  ];
  try {
    for (const width of [320, 1280]) {
      frame.width = width;
      for (let visit = 0; visit < 2; visit++) {
        await new Promise((resolve) => {
          frame.addEventListener('load', resolve, { once: true });
          frame.src = '/blog/aida-cruises-secrets-10-things-regular-guests-know-but-newcomers-dont/?review=' + visit;
        });
        const cards = [...frame.contentDocument.querySelectorAll('.more-to-read-grid > .more-card')];
        const shown = cards.filter((card) => frame.contentWindow.getComputedStyle(card).display !== 'none');
        const hrefs = shown.map((card) => card.getAttribute('href'));
        if (cards.length !== 12 || JSON.stringify(hrefs) !== JSON.stringify(expected)) {
          throw new Error('Unexpected visible card order at ' + width + ' px: ' + hrefs.join(', '));
        }
      }
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

test('the first six reviewed cards have the same visible order on repeat visits in Chrome', async () => {
  const site = path.resolve(process.env.SEADAYS_BROWSER_TEST_SITE || path.join(__dirname, '../..'));
  await runInChrome(site, exerciseCards);
});
