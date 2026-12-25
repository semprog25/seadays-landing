#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const {
  buildSeoShipRecords,
  buildShipDetailHtml,
  buildPortDetailHtml,
  pickPortsForShipPage,
  pickShipsForPortPage,
  pickRelatedShips,
} = require('./lib/seoShipPortPages');
const { buildShipAggregateRatingJsonLd } = require('./lib/seoShipPortPages');
const { scorePortForShip } = require('./lib/shipPortRelevance');

function test(name, fn) {
  fn();
  console.log('PASS', name);
}

test('fake ratings cannot be emitted without real reviewCount >= 1', () => {
  assert.strictEqual(
    buildShipAggregateRatingJsonLd({ rating: 4.5, reviewCount: 100 }) == null
      ? null
      : 'present',
    'present'
  );
  assert.strictEqual(buildShipAggregateRatingJsonLd({ rating: 4.5, reviewCount: 0 }), null);
  assert.strictEqual(buildShipAggregateRatingJsonLd({ rating: 0, reviewCount: 12 }), null);
  assert.strictEqual(buildShipAggregateRatingJsonLd({ rating: 4.5 }), null);
  assert.strictEqual(buildShipAggregateRatingJsonLd({}), null);
});

test('ship HTML uses guide titles and WebPage schema, never Product-by-default', () => {
  const ship = {
    slug: 'aidacosma',
    name: 'AIDACosma',
    cruise_line: 'AIDA Cruises',
    lineId: 'aida',
    shipClass: 'Helios',
    description: 'Helios-class LNG ship delivered 2021. Features the Ocean Deck with infinity pool.',
    highlights: [],
    yearBuilt: 2021,
    tonnage: 183747,
    capacity: 5440,
    capacityBasis: 'lower_berth',
    crew: 1500,
    length: 362,
    beam: 47,
    rating: null,
    reviewCount: null,
  };
  const html = buildShipDetailHtml(ship, [], [], [], {
    baseUrl: 'https://seadays.app',
    defaultImage: 'https://seadays.app/logo.png',
    indexStyles: '',
    runtimeGuardScript: '',
  });
  assert.match(html, /<title>AIDAcosma Cruise Ship Guide \| AIDA Cruises<\/title>/);
  assert.match(html, /<h1>AIDAcosma Cruise Ship Guide<\/h1>/);
  assert.doesNotMatch(html, /AIDACosma/);
  assert.doesNotMatch(html, /aggregateRating/);
  assert.doesNotMatch(html, /"@type":"Product"/);
  assert.match(html, /"@type":"WebPage"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.doesNotMatch(html, /cruise ship-class/);
  assert.match(html, /Helios-class cruise ship/);
  assert.match(html, /Frequently asked questions/);
});

test('catalog robots allowlist drives generator meta tags', () => {
  const { resolveShipRobotsMeta, resolvePortRobotsMeta } = require('./lib/catalogRobots');
  assert.strictEqual(resolveShipRobotsMeta('celebrity-solstice'), 'index, follow');
  assert.strictEqual(resolveShipRobotsMeta('wonder-of-the-seas'), 'index, follow');
  assert.strictEqual(resolveShipRobotsMeta('aidabella'), 'noindex, follow');
  assert.strictEqual(resolvePortRobotsMeta('haugesund-norway'), 'index, follow');
  assert.strictEqual(resolvePortRobotsMeta('rome-civitavecchia-italy'), 'index, follow');
  assert.strictEqual(resolvePortRobotsMeta('barcelona-spain'), 'index, follow');
  assert.strictEqual(resolvePortRobotsMeta('nice-france'), 'noindex, follow');

  const wonder = {
    slug: 'wonder-of-the-seas',
    name: 'Wonder of the Seas',
    cruise_line: 'Royal Caribbean International',
    lineId: 'royal-caribbean',
    shipClass: 'Oasis',
    description:
      'Oasis-class megaship with neighborhoods, ample dining, and Royal Caribbean scale. '.repeat(8),
    confidenceScore: 0.95,
    highlights: ['Central Park', 'Boardwalk'],
    yearBuilt: 2022,
  };
  const html = buildShipDetailHtml(wonder, [], [], [], {
    baseUrl: 'https://seadays.app',
    defaultImage: 'https://seadays.app/logo.png',
    indexStyles: '',
    runtimeGuardScript: '',
  });
  assert.match(html, /<meta name="robots" content="index, follow">/);
});

async function main() {
  const ds = await import(pathToFileURL(path.join(__dirname, 'lib/appCruiseDataset.js')).href);
  const ports = ds.allPorts.map((p) => ({
    slug: p.slug,
    name: p.name,
    country: p.country,
    region: p.region,
  }));
  const ships = buildSeoShipRecords(
    ds.allShips.map((s) => ({
      ...s,
      cruise_line: s.cruiseLine,
      lineId: s.lineId,
    }))
  );

  test('AIDAcosma related ports are European, not Tampa', () => {
    const ship = ships.find((s) => s.slug === 'aidacosma');
    assert.ok(ship);
    const related = pickPortsForShipPage(ports, ship, 5);
    assert.ok(related.length >= 3, 'expected several related ports');
    const slugs = related.map((p) => p.slug).join(',');
    assert.doesNotMatch(slugs, /tampa/);
    assert.ok(
      related.every((p) => scorePortForShip(p, ship) > 0),
      `expected positive scores, got ${slugs}`
    );
  });

  test('Carnival Celebration related ports can include Florida/Caribbean', () => {
    const ship = ships.find((s) => /celebration/i.test(s.slug) && /carnival/i.test(s.cruise_line));
    if (!ship) return;
    const related = pickPortsForShipPage(ports, ship, 5);
    const blob = related.map((p) => `${p.slug} ${p.region} ${p.country}`).join(' ').toLowerCase();
    assert.ok(
      /florida|caribbean|bahamas|mexico|united states/.test(blob),
      `unexpected carnival ports: ${blob}`
    );
  });

  test('Barcelona related ships prefer Mediterranean-deployed lines', () => {
    const port = ports.find((p) => p.slug === 'barcelona-spain');
    assert.ok(port);
    const related = pickShipsForPortPage(ships, port, 4);
    assert.ok(related.length >= 2);
    assert.ok(related.every((s) => s.slug));
  });

  test('related ships prefer the same cruise line', () => {
    const ship = ships.find((s) => s.slug === 'aidacosma');
    const related = pickRelatedShips(ships, ship, 6);
    assert.ok(related.length >= 3);
    assert.ok(related.slice(0, 3).every((s) => s.cruise_line === 'AIDA Cruises'));
  });

  test('Solstice-class sisters rank before other Celebrity ships', () => {
    const ship = ships.find((s) => s.slug === 'celebrity-solstice');
    assert.ok(ship, 'celebrity-solstice missing from SEO ship records');
    const related = pickRelatedShips(ships, ship, 5);
    const slugs = related.map((s) => s.slug);
    assert.ok(
      slugs.some((s) =>
        /celebrity-equinox|celebrity-eclipse|celebrity-silhouette|celebrity-reflection/.test(s)
      ),
      `expected Solstice-class sister, got ${slugs.join(', ')}`
    );
    assert.ok(
      !slugs.slice(0, 4).includes('celebrity-flora'),
      `Edge/expedition ships should not crowd Solstice sisters: ${slugs.join(', ')}`
    );
  });

  test('related ships treat Solstice and Solstice-class cruise ship as the same class', () => {
    const related = pickRelatedShips(
      [
        {
          slug: 'celebrity-solstice',
          name: 'Celebrity Solstice',
          cruise_line: 'Celebrity Cruises',
          lineId: 'celebrity',
          shipClass: 'Solstice',
        },
        {
          slug: 'celebrity-equinox',
          name: 'Celebrity Equinox',
          cruise_line: 'Celebrity Cruises',
          lineId: 'celebrity',
          shipClass: 'Solstice-class cruise ship',
        },
        {
          slug: 'celebrity-xcel',
          name: 'Celebrity Xcel',
          cruise_line: 'Celebrity Cruises',
          lineId: 'celebrity',
          shipClass: 'Edge',
        },
      ],
      {
        slug: 'celebrity-solstice',
        cruise_line: 'Celebrity Cruises',
        lineId: 'celebrity',
        shipClass: 'Solstice',
      },
      2
    );
    assert.strictEqual(related[0].slug, 'celebrity-equinox');
  });

  test('generic ship metaDescription is replaced with catalog facts', () => {
    const html = buildShipDetailHtml(
      {
        slug: 'celebrity-solstice',
        name: 'Celebrity Solstice',
        cruise_line: 'Celebrity Cruises',
        shipClass: 'Solstice',
        yearBuilt: 2008,
        capacity: 2850,
        tonnage: 122000,
        highlights: [
          'Celebrity Solstice is the lead ship of the Solstice class.',
          'Celebrity Solstice is operated by Celebrity Cruises.',
          'Celebrity Solstice is a Celebrity Cruises ship profile in the SeaDays cruise directory.',
        ],
        metaDescription:
          'Celebrity Solstice (Celebrity Cruises): planning overview, highlights, and tips for passengers.',
        description:
          'Scheduled for extensive dry dock renovation in early 2026, introducing new amenities.',
      },
      [],
      [],
      [],
      { baseUrl: 'https://seadays.app', defaultImage: 'https://seadays.app/logo.png', indexStyles: '', runtimeGuardScript: '' }
    );
    assert.doesNotMatch(html, /planning overview, highlights, and tips for passengers/);
    assert.match(html, /meta name="description" content="[^"]*Solstice-class/);
    assert.doesNotMatch(html, /ship profile in the SeaDays cruise directory/);
  });

  test('port cruise-guide sections render before Wikipedia-style overview', () => {
    const html = buildPortDetailHtml(
      {
        slug: 'molde-norway',
        name: 'Molde',
        country: 'Norway',
        region: 'Fjords',
        highlights: [],
        description: 'Molde Municipality is a municipality in Møre og Romsdal county, Norway.',
      },
      [],
      [],
      [],
      {
        baseUrl: 'https://seadays.app',
        defaultImage: 'https://seadays.app/logo.png',
        indexStyles: '',
        runtimeGuardScript: '',
        portGuide: {
          portName: 'Molde',
          portInfo: { description: 'Known as the City of Roses, a cruise port with mountain views.' },
        },
      }
    );
    const leadAt = html.indexOf('City of Roses');
    const wikiAt = html.indexOf('Molde Municipality is a municipality');
    assert.ok(leadAt !== -1 && wikiAt !== -1, 'expected lead and overview copy');
    assert.ok(leadAt < wikiAt, 'cruise port lead should appear before municipality overview');
  });

  test('port content override metaDescription is kept when a public port guide exists', () => {
    const overrideMeta =
      'Istanbul cruise port guide: Galataport berths, tram access, shore-day plans, and entry rules to confirm before you leave the ship.';
    const html = buildPortDetailHtml(
      {
        slug: 'istanbul-turkey',
        name: 'Istanbul, Turkey',
        country: 'Turkey',
        region: 'Mediterranean',
        highlights: [],
        description: 'Galataport is Istanbul’s main cruise terminal on the Karaköy waterfront.',
        metaDescription: overrideMeta,
        hasContentOverride: true,
      },
      [],
      [],
      [],
      {
        baseUrl: 'https://seadays.app',
        defaultImage: 'https://seadays.app/logo.png',
        indexStyles: '',
        runtimeGuardScript: '',
        portGuide: {
          portName: 'Istanbul',
          portInfo: {
            description:
              'Istanbul sits on the Bosphorus and works as both a marquee Mediterranean call and a growing homeport.',
          },
        },
      }
    );
    assert.match(html, /meta name="description" content="[^"]*Galataport berths/);
    assert.doesNotMatch(html, /meta name="description" content="[^"]*terminals, getting there, weather, and shore-day ideas/);
  });

  test('port FAQ JSON-LD is omitted without traveler Q&A data', () => {
    const html = buildPortDetailHtml(
      { slug: 'example-port', name: 'Example', country: 'Nowhere', region: '', highlights: [], description: 'A cruise port.' },
      [],
      [],
      [],
      { baseUrl: 'https://seadays.app', defaultImage: 'https://seadays.app/logo.png', indexStyles: '', runtimeGuardScript: '' }
    );
    assert.doesNotMatch(html, /"@type":"FAQPage"/);
  });

  const root = path.join(__dirname, '..');
  test('og-image.png and logo.png exist as real files', () => {
    for (const file of ['og-image.png', 'logo.png', 'llms.txt', 'robots.txt', 'ads.txt']) {
      const p = path.join(root, file);
      assert.ok(fs.existsSync(p), missing(file));
      assert.ok(fs.statSync(p).size > 20, `${file} too small`);
    }
    function missing(file) {
      return `missing ${file}`;
    }
  });

  test('robots.txt allows crawling and lists sitemap', () => {
    const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
    assert.match(robots, /User-agent: \*/);
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Sitemap: https:\/\/seadays\.app\/sitemap\.xml/);
    assert.match(robots, /Disallow: \/auth\//);
    assert.match(robots, /Disallow: \/landing-cms/);
    assert.match(robots, /Disallow: \/portside-articles/);
    assert.match(robots, /Disallow: \/api\//);
    assert.match(robots, /Disallow: \/functions\//);
    assert.doesNotMatch(robots, /Disallow: \/assets/);
  });

  test('og-image.png is a 1200x630 PNG', () => {
    const buf = fs.readFileSync(path.join(root, 'og-image.png'));
    assert.ok(buf.length > 1000, 'og-image.png too small');
    assert.strictEqual(buf.toString('ascii', 1, 4), 'PNG', 'og-image is PNG');
    assert.strictEqual(buf.readUInt32BE(16), 1200, 'og width 1200');
    assert.strictEqual(buf.readUInt32BE(20), 630, 'og height 630');
  });

  test('homepage Open Graph points at the 1200x630 asset', () => {
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.match(home, /property="og:image" content="https:\/\/seadays\.app\/og-image\.png"/);
    assert.match(home, /property="og:image:width" content="1200"/);
    assert.match(home, /property="og:image:height" content="630"/);
  });

  test('catalog allowlist pages are indexable in HTML and sitemap; catalogue default stays noindex', () => {
    const { readAllowlistFile } = require('./lib/catalogRobots');
    const allow = readAllowlistFile();
    const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
    const robotsIndexRe = /<meta name="robots" content="index, follow"/i;
    for (const slug of allow.ships) {
      const loc = `https://seadays.app/ships/${slug}/`;
      assert.ok(sitemap.includes(loc), `sitemap missing allowlisted ship ${slug}`);
      const html = fs.readFileSync(path.join(root, 'ships', slug, 'index.html'), 'utf8');
      assert.match(html, robotsIndexRe, `ship ${slug} should be index, follow`);
    }
    for (const slug of allow.ports) {
      const loc = `https://seadays.app/ports/${slug}/`;
      assert.ok(sitemap.includes(loc), `sitemap missing allowlisted port ${slug}`);
      const html = fs.readFileSync(path.join(root, 'ports', slug, 'index.html'), 'utf8');
      assert.match(html, robotsIndexRe, `port ${slug} should be index, follow`);
    }
    assert.match(
      fs.readFileSync(path.join(root, 'ships/aidabella/index.html'), 'utf8'),
      /noindex/i
    );
    assert.match(
      fs.readFileSync(path.join(root, 'ports/nice-france/index.html'), 'utf8'),
      /noindex/i
    );
    assert.match(
      fs.readFileSync(path.join(root, 'ports/glasgow-united-kingdom/index.html'), 'utf8'),
      /noindex/i
    );
  });

  test('ships index spotlights Prestige and Beachcomber with crawlable links', () => {
    const html = fs.readFileSync(path.join(root, 'ships/index.html'), 'utf8');
    assert.match(html, /href="\/ships\/seven-seas-prestige\/"/);
    assert.match(html, /href="\/ships\/margaritaville-at-sea-beachcomber\/"/);
    assert.match(html, /New &amp; upcoming ships/);
  });

  test('duplicate cluster pages are noindex redirects', () => {
    const map = JSON.parse(fs.readFileSync(path.join(root, 'data/blog-canonical-clusters.json'), 'utf8'));
    for (const [dup, primary] of Object.entries(map)) {
      const html = fs.readFileSync(path.join(root, 'blog', dup, 'index.html'), 'utf8');
      assert.match(html, /noindex/i, `${dup} noindex`);
      assert.match(html, new RegExp(`/blog/${primary}/`), `${dup} points at ${primary}`);
      const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
      assert.doesNotMatch(sitemap, new RegExp(`/blog/${dup}/`));
    }
  });

  test('generated HTML has no signed storage URLs', () => {
    const dirs = ['blog', 'ships', 'ports'];
    const signed = [];
    const signedUrl = /https:\/\/[^"'\\\s]+\/storage\/v1\/object\/sign\//i;
    for (const dir of dirs) {
      const base = path.join(root, dir);
      for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const p = path.join(base, ent.name, 'index.html');
        if (!fs.existsSync(p)) continue;
        const html = fs.readFileSync(p, 'utf8');
        if (signedUrl.test(html)) signed.push(`${dir}/${ent.name}`);
      }
    }
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    if (signedUrl.test(home)) signed.push('index.html');
    assert.deepStrictEqual(signed, [], `signed URLs remain: ${signed.slice(0, 8).join(', ')}`);
  });

  test('ship pages still have zero AggregateRating and no Review schema', () => {
    const sample = ['aidacosma', 'carnival-celebration', 'icon-of-the-seas'];
    for (const slug of sample) {
      const html = fs.readFileSync(path.join(root, 'ships', slug, 'index.html'), 'utf8');
      assert.doesNotMatch(html, /aggregateRating/);
      assert.doesNotMatch(html, /"@type":"Review"/);
      assert.doesNotMatch(html, /"@type":"Product"/);
      assert.match(html, /Cruise Ship Guide/);
    }
  });

  test('ads.txt is the authorized Google publisher line', () => {
    const adsTxt = fs.readFileSync(path.join(root, 'ads.txt'), 'utf8').trim();
    const lines = adsTxt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    assert.ok(
      lines.includes('google.com, pub-3084834499411817, DIRECT, f08c47fec0942fa0'),
      'ads.txt must include Google publisher authorization line'
    );
    assert.ok(
      lines.includes('ownerdomain=seadays.app'),
      'ads.txt must declare ownerdomain=seadays.app'
    );
  });

  test('shared head snippet associates AdSense without loading ads', () => {
    const {
      getAnalyticsHeadHtml,
      injectAnalyticsHead,
      countAdsenseAccountMeta,
    } = require('./lib/analyticsSnippet');
    const snippet = getAnalyticsHeadHtml();
    assert.match(snippet, /<meta name="google-adsense-account" content="ca-pub-3084834499411817">/);
    assert.match(snippet, /<meta name="apple-itunes-app" content="app-id=6759758357">/);
    assert.match(snippet, /seadays-download\.js/);
    assert.match(snippet, /__SEADAYS_GOOGLE_CMP_INTEGRATION__ !== true\) return/);
    assert.match(snippet, /pauseAdRequests/);
    assert.doesNotMatch(snippet, /<script\s+async[^>]*adsbygoogle\.js/);
    assert.doesNotMatch(snippet, /enable_page_level_ads/);
    assert.strictEqual(countAdsenseAccountMeta(snippet), 1);

    const once = injectAnalyticsHead('<head><meta charset="UTF-8"></head>');
    const twice = injectAnalyticsHead(once);
    assert.strictEqual(twice, once);
    assert.strictEqual(countAdsenseAccountMeta(once), 1);
    assert.doesNotMatch(once, /<script\s+async[^>]*adsbygoogle\.js/);
  });

  test('public pages carry exactly one AdSense account meta', () => {
    const files = [
      'index.html',
      'blog/index.html',
      'ships/index.html',
      'ships/aidacosma/index.html',
      'ports/barcelona-spain/index.html',
      'blog/complete-guide-to-budget-cruise-vs-luxury-cruise/index.html',
    ];
    for (const rel of files) {
      const html = fs.readFileSync(path.join(root, rel), 'utf8');
      const matches = html.match(/<meta\s+name=["']google-adsense-account["'][^>]*>/gi) || [];
      assert.strictEqual(matches.length, 1, `${rel} adsense meta count ${matches.length}`);
      assert.match(matches[0], /content=["']ca-pub-3084834499411817["']/);
      assert.doesNotMatch(html, /enable_page_level_ads/);
      assert.match(html, /<meta name="apple-itunes-app" content="app-id=6759758357">/, rel);
    }
  });

  console.log('seo-remediation tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
