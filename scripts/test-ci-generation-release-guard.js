#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  evaluatePushReleaseGuard,
  loadReleaseGuard,
} = require('./lib/ciGenerationReleaseGuard');
const { classifyChangedFiles, resolveGenerationPlan } = require('./lib/ciClassifyGeneration');

const GUEST_REVIEW_EXACT = [
  '.github/ci-generation-release-guard.json',
  'package.json',
  'ports/halifax-ns-canada/index.html',
  'scripts/generateBlogs.js',
  'scripts/lib/ciClassifyGeneration.js',
  'scripts/lib/ciGenerationReleaseGuard.js',
  'scripts/lib/generateMode.js',
  'scripts/lib/guestReviewsSection.js',
  'scripts/lib/portGuideSections.js',
  'scripts/lib/seoShipPortPages.js',
  'scripts/test-ci-classify-generation.js',
  'scripts/test-ci-generation-release-guard.js',
  'scripts/test-generate-mode.js',
  'scripts/test-generate-only-slugs.js',
  'scripts/test-guest-reviews-section.js',
  'ships/celebrity-solstice/index.html',
];

const SHIP_PHOTO_MANIFEST = 'data/owner-reviewed-ship-photography.json';
const SHIP_PHOTO = 'assets/img/ships-directory/ships/example-ship/example-ship-123456789abc.webp';
const SHIP_PHOTO_OUTPUTS = [
  SHIP_PHOTO_MANIFEST,
  SHIP_PHOTO,
  'ships/index.html',
  'ships/example-ship/index.html',
  'ships/example-placeholder/index.html',
];
const SHIP_PHOTO_RELEASE = [
  ...SHIP_PHOTO_OUTPUTS,
  'scripts/generateBlogs.js',
  'scripts/lib/seoShipPortPages.js',
  'memory-bank/activeContext.md',
];

function test(name, fn) {
  fn();
  console.log('PASS', name);
}

function withTempGuard(body, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-guard-'));
  const guardDir = path.join(dir, '.github');
  fs.mkdirSync(guardDir, { recursive: true });
  fs.writeFileSync(path.join(guardDir, 'ci-generation-release-guard.json'), JSON.stringify(body, null, 2));
  const prev = process.cwd();
  const prevGateRoot = process.env.PORTS_REGEN_GATE_REPO_ROOT;
  try {
    process.chdir(dir);
    process.env.PORTS_REGEN_GATE_REPO_ROOT = dir;
    fn(dir);
  } finally {
    process.chdir(prev);
    if (prevGateRoot === undefined) delete process.env.PORTS_REGEN_GATE_REPO_ROOT;
    else process.env.PORTS_REGEN_GATE_REPO_ROOT = prevGateRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function withCommittedShipPhotoRelease(fn) {
  withTempGuard({ profile: 'guest-reviews-code-only', exactPaths: GUEST_REVIEW_EXACT }, (dir) => {
    for (const relativePath of SHIP_PHOTO_OUTPUTS) {
      const file = path.join(dir, relativePath);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'fixture');
    }
    fs.writeFileSync(path.join(dir, SHIP_PHOTO_MANIFEST), JSON.stringify({
      photos: { 'example-ship': { imagePath: `/${SHIP_PHOTO}` } },
      noPhotoSlugs: ['example-placeholder'],
    }));
    fn(dir);
  });
}

test('no guard file leaves push classification unchanged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-noguard-'));
  const prevGateRoot = process.env.PORTS_REGEN_GATE_REPO_ROOT;
  try {
    process.env.PORTS_REGEN_GATE_REPO_ROOT = dir;
    assert.strictEqual(evaluatePushReleaseGuard(['scripts/generateBlogs.js'], { repoRoot: dir }), null);
    const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: ['scripts/generateBlogs.js'] });
    assert.strictEqual(plan.channel, 'full');
  } finally {
    if (prevGateRoot === undefined) delete process.env.PORTS_REGEN_GATE_REPO_ROOT;
    else process.env.PORTS_REGEN_GATE_REPO_ROOT = prevGateRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exact approved Guest Reviews file set suppresses push generation', () => {
  withTempGuard({ profile: 'guest-reviews-code-only', exactPaths: GUEST_REVIEW_EXACT }, (dir) => {
    const verdict = evaluatePushReleaseGuard(GUEST_REVIEW_EXACT, { repoRoot: dir });
    assert.strictEqual(verdict.action, 'suppress');
    const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: GUEST_REVIEW_EXACT });
    assert.strictEqual(plan.skip, true);
    assert.strictEqual(plan.channel, 'skip');
  });
});

test('approved set plus extra file does not suppress (fail open to normal classify)', () => {
  withTempGuard({ profile: 'guest-reviews-code-only', exactPaths: GUEST_REVIEW_EXACT }, (dir) => {
    const changed = [...GUEST_REVIEW_EXACT, 'blog/foo/index.html'];
    assert.strictEqual(evaluatePushReleaseGuard(changed, { repoRoot: dir }), null);
    const plan = classifyChangedFiles(changed);
    assert.strictEqual(plan.channel, 'full');
  });
});

test('partial guest-review paths without exact set does not suppress', () => {
  withTempGuard({ profile: 'guest-reviews-code-only', exactPaths: GUEST_REVIEW_EXACT }, (dir) => {
    assert.strictEqual(
      evaluatePushReleaseGuard(['scripts/generateBlogs.js', 'package.json'], { repoRoot: dir }),
      null
    );
  });
});

test('schedule and workflow_dispatch ignore release guard', () => {
  withTempGuard({ profile: 'guest-reviews-code-only', exactPaths: GUEST_REVIEW_EXACT }, () => {
    const sched = resolveGenerationPlan({ eventName: 'schedule', changedFiles: GUEST_REVIEW_EXACT });
    assert.strictEqual(sched.channel, 'blogs');
    const manual = resolveGenerationPlan({
      eventName: 'workflow_dispatch',
      dispatchChannel: 'catalogue',
      changedFiles: GUEST_REVIEW_EXACT,
    });
    assert.strictEqual(manual.channel, 'catalogue');
  });
});

test('malformed guard JSON fails closed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-badguard-'));
  fs.mkdirSync(path.join(dir, '.github'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github/ci-generation-release-guard.json'), '{not-json');
  try {
    const loaded = loadReleaseGuard(dir);
    assert.ok(loaded.error);
    const verdict = evaluatePushReleaseGuard(['scripts/generateBlogs.js'], { repoRoot: dir });
    assert.strictEqual(verdict.action, 'reject');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('guard missing exactPaths self-entry is rejected at load', () => {
  withTempGuard(
    {
      profile: 'guest-reviews-code-only',
      exactPaths: GUEST_REVIEW_EXACT.filter((p) => !p.includes('ci-generation-release-guard')),
    },
    (dir) => {
      const loaded = loadReleaseGuard(dir);
      assert.ok(loaded.error);
    }
  );
});

test('complete committed ship photography release skips push generation', () => {
  withCommittedShipPhotoRelease((dir) => {
    const verdict = evaluatePushReleaseGuard(SHIP_PHOTO_RELEASE, { repoRoot: dir });
    assert.strictEqual(verdict?.action, 'suppress');
    const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: SHIP_PHOTO_RELEASE });
    assert.strictEqual(plan.channel, 'skip');
    assert.strictEqual(plan.skip, true);
    assert.strictEqual(plan.allowOrphanCleanup, false);
  });
});

test('an unchanged JPEG can ship with the same exact photo release checks', () => {
  withCommittedShipPhotoRelease((dir) => {
    const jpeg = SHIP_PHOTO.replace(/\.webp$/, '.jpg');
    const manifest = path.join(dir, SHIP_PHOTO_MANIFEST);
    fs.renameSync(path.join(dir, SHIP_PHOTO), path.join(dir, jpeg));
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(SHIP_PHOTO, jpeg));
    const files = SHIP_PHOTO_RELEASE.map(file => file === SHIP_PHOTO ? jpeg : file);
    assert.strictEqual(evaluatePushReleaseGuard(files, { repoRoot: dir })?.action, 'suppress');
    assert.strictEqual(evaluatePushReleaseGuard(SHIP_PHOTO_RELEASE, { repoRoot: dir }), null);
  });
});

test('ship photography suppression requires all committed outputs and rejects mixed scope', () => {
  withCommittedShipPhotoRelease((dir) => {
    const check = (files) => evaluatePushReleaseGuard(files, { repoRoot: dir });
    for (const output of SHIP_PHOTO_OUTPUTS) {
      assert.strictEqual(check(SHIP_PHOTO_RELEASE.filter((file) => file !== output)), null, output);
    }
    for (const extra of [
      'ports/index.html',
      'scripts/lib/portGuideSections.js',
      'blog/example/index.html',
      'ships/unapproved/index.html',
      'sitemap.xml',
    ]) {
      assert.strictEqual(check([...SHIP_PHOTO_RELEASE, extra]), null, extra);
    }
    fs.renameSync(path.join(dir, SHIP_PHOTO), path.join(dir, 'missing-photo.webp'));
    assert.strictEqual(check(SHIP_PHOTO_RELEASE), null);
  });
});

test('invalid configured release guard still rejects an otherwise complete ship release', () => {
  withCommittedShipPhotoRelease((dir) => {
    fs.writeFileSync(path.join(dir, '.github/ci-generation-release-guard.json'), '{not-json');
    assert.strictEqual(evaluatePushReleaseGuard(SHIP_PHOTO_RELEASE, { repoRoot: dir }).action, 'reject');
  });
});

test('committed celebrity-solstice recovery guard suppresses catalogue push', () => {
  const repoRoot = path.join(__dirname, '..');
  const guard = loadReleaseGuard(repoRoot);
  if (guard.profile !== 'celebrity-solstice-recovery-20261224') return;
  const manifest = guard.exactPaths.slice();
  assert.strictEqual(evaluatePushReleaseGuard(manifest, { repoRoot })?.action, 'suppress');
  const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: manifest });
  assert.strictEqual(plan.skip, true);
});

test('reviewed port release requires all files, no extras and exact content', () => {
  const files = [
    '.github/scripts/test-blog-structured-text.js', '.github/scripts/test-port-day-planner.js',
    'data/public-port-guides.json', 'data/publish-gate-index-restore-manifest.json',
    'ports/molde-norway/index.html', 'scripts/lib/ciGenerationReleaseGuard.js',
    'scripts/test-celebrity-solstice-release-guard.js', 'scripts/test-ci-generation-release-guard.js', 'sitemap.xml',
  ];
  const sha256 = Object.fromEntries(files.map((file) => [
    file, require('node:crypto').createHash('sha256').update(file).digest('hex'),
  ]));
  const portRelease = { slug: 'molde-norway', sha256 };
  for (const invalid of [
    { ...portRelease, slug: 'haugesund-norway' },
    { ...portRelease, sha256: { ...sha256, 'sitemap.xml': 'invalid' } },
    { ...portRelease, sha256: {} },
  ]) {
    withTempGuard({ profile: 'fixture', exactPaths: GUEST_REVIEW_EXACT, portRelease: invalid }, () => {
      assert.throws(() => resolveGenerationPlan({
        eventName: 'push', changedFiles: ['data/public-port-guides.json'],
      }), /Invalid port release digest map/);
    });
  }
  withTempGuard({ profile: 'fixture', exactPaths: GUEST_REVIEW_EXACT, portRelease }, (dir) => {
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), file);
    }
    const all = ['.github/ci-generation-release-guard.json', ...files];
    const check = (changed) => evaluatePushReleaseGuard(changed, { repoRoot: dir });
    assert.strictEqual(check(all).action, 'suppress');
    assert.strictEqual(resolveGenerationPlan({ eventName: 'push', changedFiles: all }).skip, true);
    for (const file of all) assert.strictEqual(check(all.filter((p) => p !== file)), null);
    assert.strictEqual(check([...all, 'ports/unrelated/index.html']), null);
    fs.appendFileSync(path.join(dir, 'data/public-port-guides.json'), ' ');
    assert.strictEqual(check(all).action, 'reject');
    assert.throws(() => resolveGenerationPlan({ eventName: 'push', changedFiles: all }), /content mismatch/);
  });
});

test('Solstice schema requires the exact source, rendered output and tests', () => {
  const files = [
    '.github/scripts/test-directory-discovery.js',
    'scripts/lib/ciGenerationReleaseGuard.js',
    'scripts/lib/seoShipPortPages.js',
    'scripts/regenerate-ship-editorial.js',
    'scripts/test-celebrity-solstice-release-guard.js',
    'scripts/test-ci-generation-release-guard.js',
    'ships/celebrity-solstice/index.html',
  ];
  const all = ['.github/ci-generation-release-guard.json', ...files];
  assert.strictEqual(classifyChangedFiles(all).channel, 'catalogue');
  const hashes = Object.fromEntries(files.map(file => [
    file, require('node:crypto').createHash('sha256').update(file).digest('hex'),
  ]));
  const guard = { profile: 'fixture', exactPaths: GUEST_REVIEW_EXACT, solsticeSchema: hashes };
  withTempGuard({ ...guard, solsticeSchema: {} }, () => {
    assert.throws(() => resolveGenerationPlan({ eventName: 'push', changedFiles: all }), /Invalid Solstice/);
  });
  withTempGuard(guard, dir => {
    const plan = () => resolveGenerationPlan({ eventName: 'push', changedFiles: all });
    assert.throws(plan, /content mismatch/);
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), file);
    }
    assert.strictEqual(plan().skip, true);
    for (const file of all) assert.strictEqual(evaluatePushReleaseGuard(all.filter(f => f !== file)), null);
    assert.strictEqual(evaluatePushReleaseGuard([...all, 'ports/unrelated/index.html']), null);
    for (const file of files) {
      fs.appendFileSync(path.join(dir, file), ' ');
      assert.throws(plan, /content mismatch/);
      fs.writeFileSync(path.join(dir, file), file);
    }
  });
});

console.log('ci-generation-release-guard tests passed');
