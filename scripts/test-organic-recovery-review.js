#!/usr/bin/env node
'use strict';

// Read-only checks on the complete coordinated release, including the
// production classifier. Requires a clean checkout and full base history.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { parse } = require('node-html-parser');
const { rewriteHtml } = require('./rewrite-download-ctas');
const { evaluatePublishGate } = require('./lib/publishGate');
const { mergePublishedPortHtmlPreservation: merge } = require('./lib/publishedPortHtmlPreserve');
const { reviewedArticleBodyText, extractArticleBodyFromPage } = require('./lib/blogProductionHygiene');
const { assertDirectoryCoverage } = require('./lib/blogDirectory');
const { isSitemapEligible } = require('./lib/sitemapIndexability');
const { evaluatePushReleaseGuard } = require('./lib/ciGenerationReleaseGuard');
const { resolveGenerationPlan } = require('./lib/ciClassifyGeneration');

const guard = '.github/ci-generation-release-guard.json';
const read = file => fs.readFileSync(file, 'utf8');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const guardSource = 'scripts/lib/ciGenerationReleaseGuard.js';
const { organicRecoveryRelease: candidate, ...profiles } = JSON.parse(read(guard));
const base = file => git('show', candidate.base + ':' + file);
const included = Object.keys(candidate.sha256);
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('only the exact review candidate, with every earlier manifest entry intact', () => {
  const pin = digest(guard);
  const parts = read(guardSource).split(pin);
  assert.equal(parts.length, 2);
  assert.equal(createHash('sha256').update(parts.join('0'.repeat(64))).digest('hex'), candidate.guardTemplateSha256);
  assert.deepEqual(Object.keys(candidate.sources), ['273', '274', '275', '276', '277', '278', '279']);
  assert.equal(candidate.base, '1730f70a91e82e7b5490265978720605def46c92');
  assert.deepEqual(profiles, JSON.parse(base(guard)));
  const files = git('diff', '--name-only', '--no-renames', candidate.base).trim().split('\n');
  assert.deepEqual(files.sort(), [guard, guardSource, ...included].sort());
  for (const file of included) {
    assert.ok(fs.lstatSync(file).isFile(), file);
    assert.equal(digest(file), candidate.sha256[file], file);
  }
  assert.equal(included.length, 47);
  const scheduled = resolveGenerationPlan({ eventName: 'schedule', changedFiles: files });
  assert.equal(scheduled.skip, false);
  assert.equal(scheduled.channel, 'blogs');
  assert.equal(scheduled.allowOrphanCleanup, false);
});

test('the actual production push command accepts the exact checkout and keeps scheduled generation active', () => {
  const sha = git('rev-parse', 'HEAD').trim();
  const run = (event, before, head) => {
    const env = { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_EVENT_BEFORE: before, GITHUB_SHA: head };
    for (const key of ['GITHUB_EVENT_PATH', 'GITHUB_OUTPUT', 'GENERATION_CHANNEL', 'ALLOW_ORPHAN_CLEANUP']) delete env[key];
    return execFileSync(process.execPath, ['scripts/ci-classify-generation.js'], {
      env, encoding: 'utf8', stdio: 'pipe',
    });
  };
  const push = run('push', candidate.base, sha);
  assert.match(push, /event=push files=49 channel=skip/);
  assert.match(push, /^skip=true$/m);
  assert.match(push, /^allow_orphan_cleanup=false$/m);
  const schedule = run('schedule', '', sha);
  assert.match(schedule, /^channel=blogs$/m);
  assert.match(schedule, /^skip=false$/m);
  assert.match(schedule, /^allow_orphan_cleanup=false$/m);
  assert.throws(() => run('push', git('rev-parse', candidate.base + '^').trim(), sha), /wrong base or head/);
  for (const invalid of ['', '0'.repeat(40), sha]) {
    assert.throws(() => run('push', invalid, sha), /Coordinated recovery/);
  }
  assert.throws(() => run('push', candidate.base, 'f'.repeat(40)), /Coordinated recovery/);
});

test('reject partial, expanded, redirected or stale pushes before legacy path selection', () => {
  const before = process.env.GITHUB_EVENT_BEFORE;
  const head = process.env.GITHUB_SHA;
  const files = [guard, guardSource, ...included];
  try {
    process.env.GITHUB_EVENT_BEFORE = candidate.base;
    process.env.GITHUB_SHA = git('rev-parse', 'HEAD').trim();
    assert.deepEqual(evaluatePushReleaseGuard(files), {
      action: 'suppress', reason: 'release-guard:organic-recovery-294:exact-content-match',
    });
    for (const file of files) {
      assert.equal(evaluatePushReleaseGuard(files.filter(x => x !== file)).action, 'reject', file);
    }
    for (const extra of ['index.html', 'sitemap.xml', 'scripts/lib/viatorAffiliate.js', 'data/public-port-guides.json']) {
      assert.throws(() => resolveGenerationPlan({ changedFiles: [...files, extra] }), /unexpected or missing paths/);
    }
    assert.equal(evaluatePushReleaseGuard(files.map(f => f === guard ? './' + f : f)).action, 'reject');
    process.env.GITHUB_SHA = candidate.base;
    assert.throws(() => resolveGenerationPlan({ changedFiles: files }), /checkout is not the event head/);
    // Outside this single release the ordinary Viator mixed-path rejection is still required.
    assert.throws(() => resolveGenerationPlan({
      changedFiles: ['scripts/lib/portGuideSections.js', 'index.html'],
    }), /Viator banner-only push includes unexpected paths/);
  } finally {
    if (before === undefined) delete process.env.GITHUB_EVENT_BEFORE;
    else process.env.GITHUB_EVENT_BEFORE = before;
    if (head === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = head;
  }
});

test('each of the 24 port guides passes with the other 686 catalogue pages present', () => {
  const map = read('sitemap.xml');
  assert.ok(map === base('sitemap.xml'));
  const urls = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
  assert.equal(new Set(urls).size, 216);
  assert.equal(urls.length, 216);
  for (const url of urls) assert.ok(isSitemapEligible(process.cwd(), url), url);
  assertDirectoryCoverage(read('blog/index.html'), map);
  const pages = ['port', 'ship'].flatMap(kind => fs.readdirSync(kind + 's').flatMap(slug => {
    const file = kind + 's/' + slug + '/index.html';
    return fs.existsSync(file) ? [{ kind, slug, file, html: read(file) }] : [];
  }));
  assert.equal(pages.length, 710);
  for (const page of evaluatePublishGate(pages)) {
    if (urls.includes('https://seadays.app/' + page.kind + 's/' + page.slug + '/')) {
      assert.deepEqual(page.issues, [], page.slug);
    }
  }
  const changed = included.filter(file => file.startsWith('ports/'));
  assert.equal(changed.length, 24);
  for (const file of changed) {
    assert.ok(urls.includes('https://seadays.app/' + file.replace(/index.html$/, '')), file);
    const signature = html => parse(html).querySelectorAll('img,figure figcaption,meta[name=robots],link[rel=canonical]')
      .map(tag => tag.toString());
    assert.deepEqual(signature(read(file)), signature(base(file)), file);
  }
  const prior = JSON.parse(base('data/audit-holdback.json'));
  prior.portNoindex = prior.portNoindex.filter(slug => !['oslo-norway', 'beirut-lebanon'].includes(slug));
  assert.deepEqual(JSON.parse(read('data/audit-holdback.json')), prior);
});

test('the only article differences are the verified raster badges and four visible-text corrections', () => {
  const articles = included.filter(file => file.startsWith('blog/'));
  assert.equal(articles.length, 9);
  let badges = 0;
  let corrections = 0;
  for (const file of articles) {
    const html = read(file);
    const text = reviewedArticleBodyText(extractArticleBodyFromPage(html).body);
    const expected = base(file)
      .replace(/src="(\/assets\/img\/badges\/(?:google-play|app-store))\.svg"/g, (_, prefix) => {
        badges++;
        assert.ok(fs.existsSync(prefix.slice(1) + '.png'));
        return 'src="' + prefix + '.png"';
      })
      .replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (tag, raw) => {
        const data = JSON.parse(raw);
        if (data['@type'] !== 'Article' || data.articleBody === text) return tag;
        corrections++;
        data.articleBody = text;
        return '<script type="application/ld+json">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>';
      });
    assert.ok(expected === html, file);
  }
  assert.equal(badges, 20);
  assert.equal(corrections, 4);
});

test('the 13 editorial and lifecycle ship pages keep their existing actions and photography', () => {
  const slugs = [...Object.keys(require('./lib/tierAHeldEditorialContent').ships),
    ...Object.keys(require('./lib/shipLifecycle.json'))];
  assert.equal(new Set(slugs).size, 13);
  for (const slug of slugs) {
    const file = 'ships/' + slug + '/index.html';
    const html = read(file);
    assert.ok(html === base(file) && rewriteHtml(html, file) === html, file);
  }
  assert.match(rewriteHtml('<main></main>', 'ships/example/index.html'), /seadays-contextual-cta/);
});

test('PortMiami keeps the reviewed article block and rejects any unreviewed teaser or terminal', () => {
  const file = 'ports/miami-fl-united-states/index.html';
  const original = read(file);
  const old = git('show', '0873b57cf^:' + file);
  const before = 'How PortMiami works as an embarkation port. No measured airport transfer time.';
  const after = 'Plan the night before a PortMiami cruise and the gap before a late flight.';
  const generated = old.replace(before, after).replace(/<meta name="robots"[^>]+>/, original.match(/<meta name="robots"[^>]+>/)[0]);
  assert.ok(generated.includes(after));
  const result = merge(generated, original);
  assert.ok(result.includes(before) && !result.includes(after));
  for (const changed of [generated.replace(after, after + '!'), generated.replace('portmiami-terminal-d', 'wrong-berth')]) {
    assert.ok(changed !== generated);
    assert.throws(() => merge(changed, original), /Review changed port inputs/);
  }
});

test('the directory keeps the same photo attribution without hiding a changed link or image', () => {
  const { keepDirectoryImageSources: keep } = require('./generateBlogs');
  const tag = '<a href="/blog/cruises/" class="article-card"><img src="first.jpg" data-img-source="hero">';
  const regenerated = tag.replace('hero', 'thumbnail');
  assert.equal(keep(tag, regenerated), tag);
  for (const change of [regenerated.replace('first.jpg', 'next.jpg'), regenerated.replace('cruises', 'other')]) {
    assert.equal(keep(tag, change), change);
  }
});

test('the historical ship protections and original sitemap cohort remain intact', () => {
  const renderer = 'scripts/regenerate-ship-editorial.js';
  assert.equal(digest(renderer), profiles.solsticeSchema[renderer]);
  const locs = xml => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  const historical = locs(git('show', 'd0008c776:sitemap.xml'));
  const current = locs(read('sitemap.xml'));
  assert.equal(historical.length, 180);
  assert.deepEqual(current.slice(0, historical.length), historical);
  assert.equal(evaluatePushReleaseGuard(profiles.exactPaths).action, 'suppress');
  assert.equal(evaluatePushReleaseGuard([...profiles.exactPaths, 'blog/index.html']), null);
  const solstice = 'ships/celebrity-solstice/index.html';
  const restore = require('./regenerate-ship-editorial').regenerateShipEditorial;
  const override = require('../data/landing-cruise-content-overrides.json').ships['celebrity-solstice'];
  assert.throws(() => restore(git('show', '44909abe6:' + solstice), 'celebrity-solstice', override), /not eligible/);
  assert.ok(restore(read(solstice), 'celebrity-solstice', override) === read(solstice));
});
