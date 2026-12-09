#!/usr/bin/env node
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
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

const PR173_BEFORE = 'f051674459f2a3394d4ad59218403c19289bc932';
const PR173_HEAD = '490c19050322e3b116891433feaea53554d366dc';
const PR173_COMMITTED_PORT_GUIDES = [
  'data/landing-cruise-content-overrides.json',
  'data/public-port-guides.json',
  'ports/alexandria-egypt/index.html',
  'ports/antwerp-belgium/index.html',
  'ports/belfast-united-kingdom/index.html',
  'ports/bremen-germany/index.html',
  'ports/brindisi-italy/index.html',
  'ports/calvi-corsica-france/index.html',
  'ports/cannes-france/index.html',
  'ports/chennai-india/index.html',
  'ports/cork-cobh-ireland/index.html',
  'ports/costa-maya-mexico/index.html',
  'ports/curacao-willemstad-curacao/index.html',
  'ports/cuxhaven-germany/index.html',
  'ports/douglas-isle-of-man/index.html',
  'ports/dover-united-kingdom/index.html',
  'ports/dublin-ireland/index.html',
  'ports/emden-germany/index.html',
  'ports/ensenada-mexico/index.html',
  'ports/esbjerg-denmark/index.html',
  'ports/falmouth-united-kingdom/index.html',
  'ports/flensburg-germany/index.html',
  'ports/florence-pisa-livorno-italy/index.html',
  'ports/galway-ireland/index.html',
  'ports/hammerfest-norway/index.html',
  'ports/heraklion-crete-greece/index.html',
  'ports/ho-chi-minh-city-phu-my-vietnam/index.html',
  'ports/hurghada-egypt/index.html',
  'ports/kiel-germany/index.html',
  'ports/kochi-india/index.html',
  'ports/kuala-lumpur-port-klang-malaysia/index.html',
  'ports/la-romana-dominican-republic/index.html',
  'ports/montego-bay-jamaica/index.html',
  'ports/mormugao-port-goa-india/index.html',
  'ports/mumbai-india/index.html',
  'ports/ocho-rios-jamaica/index.html',
  'ports/olbia-italy/index.html',
  'ports/progreso-mexico/index.html',
  'ports/roatan-honduras/index.html',
  'ports/shanghai-china/index.html',
  'ports/st-croix-frederiksted-us-virgin-islands/index.html',
  'ports/st-thomas-charlotte-amalie-us-virgin-islands/index.html',
  'ports/stralsund-germany/index.html',
  'scripts/lib/portGuideSections.js',
  'scripts/test-mumbai-content-pilot.js',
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

test('the exact PR #173 push skips generation of its already committed port guides', () => {
  const paths = execFileSync('git', ['diff', '--name-only', PR173_BEFORE, PR173_HEAD], {
    encoding: 'utf8',
  }).trim().split('\n');
  assert.deepStrictEqual(paths, PR173_COMMITTED_PORT_GUIDES);
  const output = execFileSync(process.execPath, ['scripts/ci-classify-generation.js'], {
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: 'push',
      GITHUB_EVENT_BEFORE: PR173_BEFORE,
      GITHUB_SHA: PR173_HEAD,
      GITHUB_OUTPUT: '',
    },
    encoding: 'utf8',
  });
  assert.match(output, /^skip=true$/m);
  assert.match(output, /^channel=skip$/m);
  assert.match(output, /^generate_args=$/m);
});

test('PR #173 suppression requires both approved refs and the entire exact path cohort', () => {
  const refs = { beforeSha: PR173_BEFORE, headSha: PR173_HEAD };
  assert.strictEqual(evaluatePushReleaseGuard(PR173_COMMITTED_PORT_GUIDES, {
    ...refs,
    headSha: '23507be184ca8a954ed42ba48473053c59515500',
  }), null);
  assert.strictEqual(evaluatePushReleaseGuard(PR173_COMMITTED_PORT_GUIDES, {
    ...refs,
    beforeSha: '46154ddc8',
  }), null);
  assert.strictEqual(evaluatePushReleaseGuard(PR173_COMMITTED_PORT_GUIDES.slice(1), refs), null);
  assert.strictEqual(evaluatePushReleaseGuard([...PR173_COMMITTED_PORT_GUIDES, 'sitemap.xml'], refs), null);

  for (const files of [
    [...PR173_COMMITTED_PORT_GUIDES, 'sitemap.xml'],
    PR173_COMMITTED_PORT_GUIDES.filter((file) => file !== 'ports/mumbai-india/index.html'),
  ]) {
    assert.throws(() => resolveGenerationPlan({ eventName: 'push', changedFiles: files }), /fail closed/);
  }
});

console.log('ci-generation-release-guard tests passed');
