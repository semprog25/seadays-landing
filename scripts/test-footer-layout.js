#!/usr/bin/env node
/**
 * Footer / empty-space layout tests. Structural, not pixel-perfect.
 * Catches missing/duplicate footers, homepage-style snap leaking onto
 * inner pages, and shared-shell stacking that hides the footer.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { getSiteShellCss, getSiteFooterHtml } = require('./lib/siteShell');

const ROOT = path.join(__dirname, '..');
const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'docs',
  'data',
  'scripts',
  'auth',
  'downloads',
  'logos',
  'marketing',
  'mockups',
  'screenshots',
  'icons',
  'css',
  'js',
]);

function test(name, fn) {
  fn();
  console.log('PASS', name);
}

function walkHtmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      walkHtmlFiles(full, out);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function isRedirectStub(html) {
  return /http-equiv=["']refresh["']/i.test(html);
}

function isAdminOrToolPage(rel) {
  return /(?:^|\/)(?:seo-admin|waitlist-admin|landing-page|redirect)\.html$/.test(rel);
}

function classify(rel) {
  if (rel === 'index.html') return 'home';
  if (rel === 'press/index.html') return 'press';
  if (rel === 'download/index.html') return 'download';
  if (rel === 'blog/index.html') return 'blog-index';
  if (rel.startsWith('blog/')) return 'blog-article';
  if (rel === 'ships/index.html') return 'ships-index';
  if (rel.startsWith('ships/')) return 'ship-guide';
  if (rel === 'ports/index.html') return 'ports-index';
  if (rel.startsWith('ports/')) return 'port-guide';
  if (/^(about|help|faq|contact|privacy|terms|cookies|gdpr|impressum|security|community)\.html$/.test(rel)) {
    return 'legal-company';
  }
  if (rel === 'co2/index.html') return 'sustainability';
  if (
    /^(cruise-planner|cruise-roll-calls|cruise-community|cruise-budget-planner|cruise-drink-calculator)\//.test(
      rel
    )
  ) {
    return 'feature-landing';
  }
  return 'other';
}

const publicFiles = walkHtmlFiles(ROOT).filter((file) => {
  const rel = path.relative(ROOT, file);
  const html = fs.readFileSync(file, 'utf8');
  return !isRedirectStub(html) && !isAdminOrToolPage(rel);
});

const byType = {};
for (const file of publicFiles) {
  const type = classify(path.relative(ROOT, file));
  byType[type] = (byType[type] || 0) + 1;
}

test('shared footer is a stacking context above decorative layers', () => {
  const css = getSiteShellCss();
  const footerBlock = css.match(/footer:has\(\.footer-shell\),[\s\S]*?footer\.site-footer \{[\s\S]*?\}/);
  assert.ok(footerBlock, 'canonical footer rule');
  assert.match(footerBlock[0], /position:\s*relative/);
  assert.match(footerBlock[0], /z-index:\s*10/);
  assert.match(footerBlock[0], /scroll-snap-align:\s*none/);
  assert.doesNotMatch(footerBlock[0], /scroll-snap-align:\s*start/);
});

test('shared footer owns .container width so download/legal pages cannot leak page layout', () => {
  const css = getSiteShellCss();
  const containerBlock = css.match(
    /footer:has\(\.footer-shell\) > \.container,[\s\S]*?footer\.site-footer > \.container \{[\s\S]*?\}/
  );
  assert.ok(containerBlock, 'footer container rule');
  assert.match(containerBlock[0], /max-width:\s*1200px/);
  assert.match(containerBlock[0], /padding-left:\s*max\(20px/);
  assert.match(containerBlock[0], /padding-top:\s*0/);
  const downloadHtml = fs.readFileSync(path.join(ROOT, 'download/index.html'), 'utf8');
  assert.doesNotMatch(downloadHtml, /\*\s*\{\s*margin:\s*0;\s*padding:\s*0/);
  assert.match(downloadHtml, /footer-shell/);
});

test('legal pages do not publish placeholder Inc. or EU address copy', () => {
  const files = ['gdpr.html', 'privacy.html', 'terms.html', 'cookies.html', 'security.html', 'impressum.html'];
  const leaks = [];
  for (const rel of files) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (/SeaDays Inc/i.test(html) || /Your EU Address Here/i.test(html)) leaks.push(rel);
  }
  assert.deepStrictEqual(leaks, []);
  const gdpr = fs.readFileSync(path.join(ROOT, 'gdpr.html'), 'utf8');
  assert.match(gdpr, /class="content-layer"/);
  assert.match(gdpr, /class="container legal-article"/);
  assert.doesNotMatch(gdpr, /body\s*\{[^}]*padding:\s*40px 20px/);
});

test('impressum Kontakt is email plus the existing contact form, with no phone number', () => {
  const html = fs.readFileSync(path.join(ROOT, 'impressum.html'), 'utf8');
  assert.match(
    html,
    /<h2>Kontakt<\/h2>\s*<p>E-Mail: <a href="mailto:info@semprog\.de">info@semprog\.de<\/a><\/p>\s*<p><a href="https:\/\/seadays\.app\/contact\.html">Kontaktformular<\/a><\/p>/
  );
  assert.ok(fs.existsSync(path.join(ROOT, 'contact.html')));
  const hits = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'test-footer-layout.js') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(html|js|json|xml|txt|md)$/.test(entry.name)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (/55370971|tel:\+4917655370971|Telefon:/i.test(text)) hits.push(path.relative(ROOT, full));
    }
  }
  walk(ROOT);
  assert.deepStrictEqual(hits, []);
});

test('canonical footer contains brand, nav, Get SeaDays, legal, and copyright', () => {
  const footer = getSiteFooterHtml();
  for (const needle of [
    'footer-shell',
    'SeaDays',
    '/ships/',
    '/ports/',
    '/blog/',
    '/press/',
    '/download/',
    '/meet-saili/',
    'Meet Saili',
    'Get SeaDays',
    '/privacy.html',
    '/terms.html',
    '/help.html',
    '/impressum.html',
    'Impressum',
    '© 2026 SeaDays',
    'Developed and built by',
    'https://semprog.de',
    'https://www.instagram.com/seadaysapp/',
    'https://www.tiktok.com/@seadaysapp',
    'https://x.com/SeadaysApp',
  ]) {
    assert.match(footer, new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), needle);
  }
  assert.match(
    footer,
    /href="https:\/\/x\.com\/SeadaysApp" target="_blank" rel="noopener noreferrer">X<\/a>/
  );
  assert.doesNotMatch(footer, /left:\s*-9999px/);
  assert.doesNotMatch(footer, /SeaDays Cruise Planner/);
  assert.match(
    footer,
    /<p class="footer-developer">Developed and built by <a href="https:\/\/semprog\.de" target="_blank" rel="noopener">SEMPROG<\/a><\/p>/
  );
  assert.match(
    footer,
    /<div class="footer-bottom">\s*<p>© 2026 SeaDays\. All rights reserved\.<\/p>\s*<p class="footer-developer">/
  );
  assert.doesNotMatch(footer, /<a[^>]*>\s*Developed and built by SEMPROG\s*<\/a>/);
  const css = getSiteShellCss();
  assert.match(css, /\.footer-developer \{\s*margin: 0;\s*color: rgba\(255, 255, 255, 0\.55\);/);
  assert.match(css, /\.footer-developer a \{\s*color: inherit;/);
});

test('homepage Organization JSON-LD sameAs includes Instagram, TikTok, and X', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const script = html.match(
    /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/
  );
  assert.ok(script, 'homepage JSON-LD');
  const data = JSON.parse(script[1]);
  const org = (data['@graph'] || []).find((node) => node['@type'] === 'Organization');
  assert.ok(org, 'Organization node');
  assert.deepStrictEqual(org.sameAs, [
    'https://www.instagram.com/seadaysapp/',
    'https://www.tiktok.com/@seadaysapp',
    'https://x.com/SeadaysApp',
  ]);
});

test('canonical footer destinations exist as public files', () => {
  const footer = getSiteFooterHtml();
  const hrefs = [...footer.matchAll(/href="(\/[^"#?]+)/g)].map((m) => m[1]);
  const missing = [];
  for (const href of hrefs) {
    if (href === '/') continue;
    const candidates = [];
    if (href.endsWith('/')) {
      candidates.push(path.join(ROOT, href, 'index.html'));
    } else {
      candidates.push(path.join(ROOT, href));
      candidates.push(path.join(ROOT, href, 'index.html'));
    }
    if (!candidates.some((p) => fs.existsSync(p))) missing.push(href);
  }
  assert.deepStrictEqual(missing, []);
});

const missingFooter = [];
const duplicateFooter = [];
for (const file of publicFiles) {
  const rel = path.relative(ROOT, file);
  const html = fs.readFileSync(file, 'utf8');
  const footers = html.match(/<footer\b/gi) || [];
  if (footers.length === 0) missingFooter.push(rel);
  if (footers.length > 1) duplicateFooter.push(rel);
}

test('public content pages include exactly one footer', () => {
  assert.deepStrictEqual(missingFooter, []);
  assert.deepStrictEqual(duplicateFooter, []);
});

test('every public page footer links to Impressum', () => {
  const missing = [];
  for (const file of publicFiles) {
    const rel = path.relative(ROOT, file);
    const html = fs.readFileSync(file, 'utf8');
    const footer = html.match(/<footer\b[\s\S]*?<\/footer>/i);
    if (!footer || !/href="\/impressum\.html"[^>]*>Impressum<\/a>/.test(footer[0])) {
      missing.push(rel);
    }
  }
  assert.deepStrictEqual(missing, []);
});

test('every public page footer credits SEMPROG with a link on the name only', () => {
  const credit =
    /<p class="footer-developer">Developed and built by <a href="https:\/\/semprog\.de" target="_blank" rel="noopener">SEMPROG<\/a><\/p>/;
  const missing = [];
  for (const file of publicFiles) {
    const rel = path.relative(ROOT, file);
    const html = fs.readFileSync(file, 'utf8');
    const footer = html.match(/<footer\b[\s\S]*?<\/footer>/i);
    if (!footer || !credit.test(footer[0])) missing.push(rel);
    else if (!/<p>© 2026 SeaDays\. All rights reserved\.<\/p>/.test(footer[0])) missing.push(rel + ' copyright');
  }
  assert.deepStrictEqual(missing, []);
});

test('homepage footer is a sibling of Press, not a nested fullpage snap section', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const close = html.match(/<div class="site-close">([\s\S]*?)<\/div>\s*<!--\s*Consent/i) || html.match(/<div class="site-close">([\s\S]*?)<\/main>/i);
  assert.ok(close, 'site-close wrapper');
  assert.match(close[1], /id="press-media"/);
  assert.match(close[1], /<footer\b/);
  assert.doesNotMatch(close[1], /<section[^>]*id="press-media"[^>]*>[\s\S]*<footer\b[\s\S]*<\/section>/);
});

test('inner page families do not leak homepage snap into their HTML', () => {
  const samples = [
    'download/index.html',
    'about.html',
    'help.html',
    'privacy.html',
    'terms.html',
    'blog/index.html',
    'ships/index.html',
    'ports/index.html',
    'cruise-planner/index.html',
  ];
  const leaked = [];
  for (const rel of samples) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (/scroll-snap-type:\s*y\s+mandatory/i.test(html)) leaked.push(rel);
  }
  assert.deepStrictEqual(leaked, []);
});

test('press kit uses document scroll and does not auto-scroll', () => {
  const html = fs.readFileSync(path.join(ROOT, 'press/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'press/css/press.css'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'press/js/press-app.js'), 'utf8');
  assert.match(html, /class="press-kit"/);
  assert.match(html, /footer-shell/);
  assert.match(html, /class="press-hero press-snap-section"/);
  assert.doesNotMatch(html, /Loading press kit/);
  assert.doesNotMatch(js, /function renderFooter\(/);
  assert.doesNotMatch(js, /behavior:\s*['"]smooth['"]/);
  assert.match(js, /behavior:\s*'auto'/);
  assert.doesNotMatch(css, /html:has\(body\.press-kit\)[\s\S]*scroll-snap-type:\s*y\s+mandatory/);
  assert.doesNotMatch(css, /\.press-section\.press-snap-section[\s\S]*max-height:\s*100dvh/);
  const hero = css.match(/\.press-hero \{[^}]+\}/);
  assert.ok(hero, 'press-hero rule');
  assert.match(hero[0], /min-height:\s*100dvh/);
});

test('homepage close pane does not snap the footer as its own full viewport', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /class="site-close"/);
  const footerCss = html.match(/\/\* Footer[\s\S]*?footer \{[\s\S]*?scroll-snap-align:\s*([^;]+);/);
  assert.ok(footerCss, 'homepage footer CSS present');
  assert.strictEqual(footerCss[1].trim(), 'end');
  assert.doesNotMatch(footerCss[0], /(?:min-)?height:\s*100d?vh/);
  const press = html.match(/#press-media\.fullpage-section\.story-band \{([^}]+)\}/);
  assert.ok(press, 'Press has its own sizing rule');
  assert.match(press[1], /min-height:\s*100dvh/);
  assert.match(press[1], /max-height:\s*none/);
  assert.match(press[1], /overflow:\s*visible/);
});

console.log(
  `Footer layout inventory: ${publicFiles.length} public pages — ${Object.entries(byType)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([type, count]) => `${type}:${count}`)
    .join(', ')}`
);
