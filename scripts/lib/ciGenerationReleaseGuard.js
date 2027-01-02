'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_GUARD_REL = '.github/ci-generation-release-guard.json';
const SHIP_PHOTOGRAPHY_MANIFEST = 'data/owner-reviewed-ship-photography.json';
const SHIP_PHOTOGRAPHY_SUPPORT_PATHS = new Set([
  'memory-bank/activeContext.md',
  'scripts/apply-ship-detail-verified-hero-publication.js',
  'scripts/generateBlogs.js',
  'scripts/lib/portsDirectoryImageResolve.js',
  'scripts/lib/seoShipPortPages.js',
  'scripts/lib/shipsDirectoryClient.js',
  'scripts/regenerate-ships-index.js',
]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function normalizePath(file) {
  return String(file || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .trim();
}

function loadReleaseGuard(repoRoot = process.cwd()) {
  const guardPath = path.join(repoRoot, DEFAULT_GUARD_REL);
  if (!fs.existsSync(guardPath)) return null;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(guardPath, 'utf8'));
  } catch (err) {
    return { error: `Invalid ${DEFAULT_GUARD_REL}: ${err?.message || err}` };
  }
  if (!raw || typeof raw !== 'object') {
    return { error: `${DEFAULT_GUARD_REL} must be a JSON object` };
  }
  const profile = String(raw.profile || '').trim();
  const exactPaths = Array.isArray(raw.exactPaths)
    ? raw.exactPaths.map(normalizePath).filter(Boolean)
    : [];
  if (!profile) return { error: `${DEFAULT_GUARD_REL} missing profile` };
  if (!exactPaths.length) return { error: `${DEFAULT_GUARD_REL} missing exactPaths` };
  if (!exactPaths.includes(normalizePath(DEFAULT_GUARD_REL))) {
    return { error: `${DEFAULT_GUARD_REL} exactPaths must include the guard file itself` };
  }
  return { profile, exactPaths, guardRel: DEFAULT_GUARD_REL, portRelease: raw.portRelease, solsticeSchema: raw.solsticeSchema };
}

function samePathSet(a, b) {
  const left = new Set((Array.isArray(a) ? a : []).map(normalizePath).filter(Boolean));
  const right = new Set((Array.isArray(b) ? b : []).map(normalizePath).filter(Boolean));
  if (left.size !== right.size) return false;
  for (const p of left) {
    if (!right.has(p)) return false;
  }
  return true;
}

// A committed ship photography release already contains the complete website output.
function isCompleteShipPhotographyRelease(changedFiles, repoRoot) {
  const outputs = [SHIP_PHOTOGRAPHY_MANIFEST, 'ships/index.html'];
  if (!outputs.every((file) => changedFiles.includes(file))) return false;

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, SHIP_PHOTOGRAPHY_MANIFEST), 'utf8'));
  } catch {
    return false;
  }
  const photos = manifest?.photos;
  if (!photos || typeof photos !== 'object' || Array.isArray(photos) || !Array.isArray(manifest.noPhotoSlugs)) {
    return false;
  }
  const entries = Object.entries(photos);
  if (!entries.length) return false;
  for (const [slug, photo] of entries) {
    if (!SLUG_RE.test(slug) || typeof photo?.imagePath !== 'string') return false;
    const file = path.posix.basename(photo.imagePath);
    const imagePath = `assets/img/ships-directory/ships/${slug}/${file}`;
    if (!/^[a-z0-9-]+\.(?:webp|jpg)$/.test(file) || photo.imagePath !== `/${imagePath}`) return false;
    outputs.push(imagePath, `ships/${slug}/index.html`);
  }
  for (const slug of manifest.noPhotoSlugs) {
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || Object.hasOwn(photos, slug)) return false;
    outputs.push(`ships/${slug}/index.html`);
  }

  const changedOutputs = changedFiles.filter((file) => !SHIP_PHOTOGRAPHY_SUPPORT_PATHS.has(file));
  return samePathSet(changedOutputs, outputs) &&
    outputs.every((file) => fs.lstatSync(path.join(repoRoot, file), { throwIfNoEntry: false })?.isFile());
}

// #294 is a single, fully generated publication. Only this push from the
// reviewed main may use it. The daily CMS build still runs independently.
const RECOVERY_BASE = '1730f70a91e82e7b5490265978720605def46c92';
const RECOVERY_MANIFEST_SHA256 = 'd662ca33fba62660bd9cdcde1258799cbb9dd6a1be59367aa2cb2b409befa564';
const RECOVERY_TEST = 'scripts/test-organic-recovery-review.js';
const GUARD_SOURCE = 'scripts/lib/ciGenerationReleaseGuard.js';

function coordinatedRelease(files, repoRoot) {
  const { execFileSync } = require('node:child_process');
  const { createHash } = require('node:crypto');
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const reject = why => ({ action: 'reject', reason: 'Coordinated recovery: ' + why });
  const git = (...args) => execFileSync('git', args, {
    cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
  });
  const exact = (a, b) =>
    a.length === b.length && new Set(a).size === a.length && a.every(f => b.includes(f));
  const before = process.env.GITHUB_EVENT_BEFORE;
  const head = process.env.GITHUB_SHA;
  if (before !== RECOVERY_BASE || !/^[0-9a-f]{40}$/.test(head || '')) return reject('wrong base or head');

  try {
    const read = file => fs.readFileSync(path.join(repoRoot, file));
    const manifest = read(DEFAULT_GUARD_REL);
    // Pin the entire document, including the original profiles, the seven
    // source decisions and every reviewed path. Editing both a file and
    // its manifest entry must still fail.
    if (digest(manifest) !== RECOVERY_MANIFEST_SHA256) return reject('manifest changed');
    const release = JSON.parse(manifest).organicRecoveryRelease;
    if (release.base !== before) return reject('stale base');
    const expected = [DEFAULT_GUARD_REL, GUARD_SOURCE, ...Object.keys(release.sha256)];
    if (!exact(files, expected)) return reject('unexpected or missing paths');
    if (git('rev-parse', 'HEAD').toString().trim() !== head) return reject('checkout is not the event head');
    git('merge-base', '--is-ancestor', before, head);
    const changed = git('diff', '--name-only', '--no-renames', '-z', before, head, '--')
      .toString().split('\0').slice(0, -1);
    if (!exact(changed, expected)) return reject('committed paths differ');
    if (git('status', '--porcelain', '--untracked-files=normal').length) return reject('unclean checkout');

    const entries = git('ls-tree', '-z', head, '--', ...expected).toString().split('\0').slice(0, -1);
    if (entries.length !== expected.length || entries.some(e => !e.startsWith('100644 blob '))) {
      return reject('unexpected file type or mode');
    }
    const { stripBookableSection, assertViatorParamsUnchanged } = require('../assert-ports-regen-banner-only-diff');
    for (const file of expected) {
      if (!fs.lstatSync(path.join(repoRoot, file)).isFile()) return reject('not a regular file: ' + file);
      const content = read(file);
      if (!content.equals(git('show', head + ':' + file))) return reject('checkout differs: ' + file);
      if (file === DEFAULT_GUARD_REL) continue;
      if (file === GUARD_SOURCE) {
        // Break the hash cycle by normalizing only the manifest pin, which
        // was checked above. Every other byte of this file is covered.
        const offset = content.indexOf(RECOVERY_MANIFEST_SHA256);
        if (offset < 0 || offset !== content.lastIndexOf(RECOVERY_MANIFEST_SHA256)) {
          return reject('missing or duplicated manifest pin');
        }
        const template = Buffer.from(content);
        template.fill('0', offset, offset + RECOVERY_MANIFEST_SHA256.length);
        if (digest(template) !== release.guardTemplateSha256) {
          return reject('guard source changed');
        }
        continue;
      }
      if (digest(content) !== release.sha256[file]) return reject('content changed: ' + file);
      if (file.startsWith('ports/')) {
        const previous = git('show', before + ':' + file).toString();
        const current = content.toString();
        const a = stripBookableSection(previous);
        const b = stripBookableSection(current);
        if (!a.ok || !b.ok || !a.hadSection || !b.hadSection || a.section !== b.section) {
          return reject('bookable section changed: ' + file);
        }
        assertViatorParamsUnchanged(previous, current, file);
      }
    }
    return { action: 'suppress', reason: 'release-guard:organic-recovery-294:exact-content-match' };
  } catch (err) {
    return reject('verification failed: ' + err.message);
  }
}

/**
 * Push-only release guard. Matches configured exact releases and complete
 * committed ship photography output before ordinary generation classification.
 */
function evaluatePushReleaseGuard(changedFiles, { repoRoot = process.cwd() } = {}) {
  const loaded = loadReleaseGuard(repoRoot);
  if (loaded?.error) {
    return { action: 'reject', reason: loaded.error };
  }

  const normalized = (Array.isArray(changedFiles) ? changedFiles : []).map(normalizePath).filter(Boolean);
  // Check a partial or tampered coordinated release before any legacy
  // path-only profile can match. Unrelated changes use the existing gates.
  const touchesManifest = normalized.includes(DEFAULT_GUARD_REL);
  const touchesGenerator = normalized.includes('scripts/generateBlogs.js');
  if ((normalized.includes(RECOVERY_TEST) && (touchesManifest || touchesGenerator)) ||
      (touchesManifest && touchesGenerator && normalized.includes('data/audit-holdback.json'))) {
    return coordinatedRelease(changedFiles, repoRoot);
  }
  // The CLI reports an empty list for a missing or unreadable push range.
  // Never treat that fallback as proof of this release. Limit the check to
  // a commit installing this manifest, leaving ordinary empty pushes alone.
  if (!normalized.length && process.env.GITHUB_EVENT_NAME === 'push' &&
      loaded && fs.existsSync(path.join(repoRoot, RECOVERY_TEST))) {
    const { execFileSync } = require('node:child_process');
    const paths = execFileSync('git', ['diff', '--name-only', 'HEAD^1', 'HEAD', '--', DEFAULT_GUARD_REL, RECOVERY_TEST], {
      cwd: repoRoot, encoding: 'utf8',
    });
    if (paths.trim().split('\n').length === 2) {
      return { action: 'reject', reason: 'Coordinated recovery: missing push range' };
    }
  }
  if (!normalized.length) return null;

  if (loaded && samePathSet(normalized, loaded.exactPaths)) {
    return {
      action: 'suppress',
      reason: `release-guard:${loaded.profile}:exact-path-match`,
    };
  }

  // The committed port release includes both source and output. A path match
  // alone cannot establish that the shared catalogue contains the reviewed edit.
  if (loaded?.portRelease) {
    const { slug, sha256 } = loaded.portRelease;
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || !sha256 || typeof sha256 !== 'object') {
      return { action: 'reject', reason: 'Invalid port release' };
    }
    const files = [
      '.github/scripts/test-blog-structured-text.js',
      '.github/scripts/test-port-day-planner.js',
      'data/public-port-guides.json',
      'data/publish-gate-index-restore-manifest.json',
      `ports/${slug}/index.html`,
      'scripts/lib/ciGenerationReleaseGuard.js',
      'scripts/test-celebrity-solstice-release-guard.js',
      'scripts/test-ci-generation-release-guard.js',
      'sitemap.xml',
    ];
    // A stale slug or incomplete digest map must not fall through to a full port rebuild.
    if (!samePathSet(Object.keys(sha256), files) ||
        !files.every((file) => typeof sha256[file] === 'string' && /^[a-f0-9]{64}$/.test(sha256[file]))) {
      return { action: 'reject', reason: 'Invalid port release digest map' };
    }
    if (samePathSet(normalized, [DEFAULT_GUARD_REL, ...files])) {
      const { createHash } = require('node:crypto');
      const matches = files.every((file) => {
        const full = path.join(repoRoot, file);
        return fs.lstatSync(full, { throwIfNoEntry: false })?.isFile() &&
          createHash('sha256').update(fs.readFileSync(full)).digest('hex') === sha256[file];
      });
      return matches
        ? { action: 'suppress', reason: `release-guard:${slug}:exact-content-match` }
        : { action: 'reject', reason: 'Port release content mismatch' };
    }
  }

  // The shared renderer normally schedules the entire catalogue. Match only
  // this fully generated single-page change, with its tests and manifest.
  if (loaded?.solsticeSchema !== undefined) {
    const files = [
      '.github/scripts/test-directory-discovery.js',
      'scripts/lib/ciGenerationReleaseGuard.js',
      'scripts/lib/seoShipPortPages.js',
      'scripts/regenerate-ship-editorial.js',
      'scripts/test-celebrity-solstice-release-guard.js',
      'scripts/test-ci-generation-release-guard.js',
      'ships/celebrity-solstice/index.html',
    ];
    const hashes = loaded.solsticeSchema;
    if (!hashes || !samePathSet(Object.keys(hashes), files) ||
        !files.every(file => typeof hashes[file] === 'string' && /^[a-f0-9]{64}$/.test(hashes[file]))) {
      return { action: 'reject', reason: 'Invalid Solstice schema digest map' };
    }
    if (samePathSet(normalized, [DEFAULT_GUARD_REL, ...files])) {
      const { createHash } = require('node:crypto');
      const matches = files.every(file => {
        const full = path.join(repoRoot, file);
        return fs.lstatSync(full, { throwIfNoEntry: false })?.isFile() &&
          createHash('sha256').update(fs.readFileSync(full)).digest('hex') === hashes[file];
      });
      return matches
        ? { action: 'suppress', reason: 'release-guard:solstice-schema:exact-content-match' }
        : { action: 'reject', reason: 'Solstice schema content mismatch' };
    }
  }

  if (isCompleteShipPhotographyRelease(normalized, repoRoot)) {
    return { action: 'suppress', reason: 'ship-photography-committed-release:exact-output-match' };
  }

  return null;
}

module.exports = {
  DEFAULT_GUARD_REL,
  loadReleaseGuard,
  evaluatePushReleaseGuard,
  samePathSet,
};
