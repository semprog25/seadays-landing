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
