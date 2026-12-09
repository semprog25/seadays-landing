#!/usr/bin/env node
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_GUARD_REL, loadReleaseGuard, evaluatePushReleaseGuard } = require('./lib/ciGenerationReleaseGuard');
const { resolveGenerationPlan } = require('./lib/ciClassifyGeneration');

const REPO = path.join(__dirname, '..');
const SHIP_RELEASE = '72eecee8a4f9fc690e9f110e4ac3ae77cc68e7e9';

function verifyRelease(fixture) {
  const guard = loadReleaseGuard(fixture);
  assert.strictEqual(guard.profile, 'ship-detail-verified-hero-20261125');
  const manifest = guard.exactPaths.slice().sort();
  const verdict = evaluatePushReleaseGuard(manifest, { repoRoot: fixture });
  assert.strictEqual(verdict.action, 'suppress');
  const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: manifest });
  assert.strictEqual(plan.skip, true);
  assert.strictEqual(plan.channel, 'skip');
  assert.ok(manifest.includes('scripts/test-ship-detail-verified-hero-bindings.js'));
  const aidaManifest = JSON.parse(
    fs.readFileSync(path.join(REPO, 'data/aida-ship-directory-thumbnails-20261113.json'), 'utf8')
  );
  for (const row of aidaManifest.ships) {
    assert.ok(manifest.includes(`ships/${row.slug}/index.html`), `guard lists ${row.slug}`);
  }
  console.log('test-ship-detail-verified-hero-release PASS', { exactPaths: manifest.length });
}

function main() {
  const archivedGuard = execFileSync('git', ['show', `${SHIP_RELEASE}:${DEFAULT_GUARD_REL}`], {
    cwd: REPO,
  });
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-ship-release-'));
  const originalDir = process.cwd();
  try {
    const guardPath = path.join(fixture, DEFAULT_GUARD_REL);
    fs.mkdirSync(path.dirname(guardPath), { recursive: true });
    fs.writeFileSync(guardPath, archivedGuard);
    process.chdir(fixture);
    verifyRelease(fixture);
  } finally {
    process.chdir(originalDir);
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

main();