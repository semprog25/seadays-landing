'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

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
const SHIP_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PORT_GUIDE_RELEASE_BASE = 'f051674459f2a3394d4ad59218403c19289bc932';
const PORT_GUIDE_RELEASE_MERGE = '490c19050322e3b116891433feaea53554d366dc';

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
  return { profile, exactPaths, guardRel: DEFAULT_GUARD_REL };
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
    if (!SHIP_SLUG_RE.test(slug) || typeof photo?.imagePath !== 'string') return false;
    const file = path.posix.basename(photo.imagePath);
    const imagePath = `assets/img/ships-directory/ships/${slug}/${file}`;
    if (!/^[a-z0-9-]+\.webp$/.test(file) || photo.imagePath !== `/${imagePath}`) return false;
    outputs.push(imagePath, `ships/${slug}/index.html`);
  }
  for (const slug of manifest.noPhotoSlugs) {
    if (typeof slug !== 'string' || !SHIP_SLUG_RE.test(slug) || Object.hasOwn(photos, slug)) return false;
    outputs.push(`ships/${slug}/index.html`);
  }

  const changedOutputs = changedFiles.filter((file) => !SHIP_PHOTOGRAPHY_SUPPORT_PATHS.has(file));
  return samePathSet(changedOutputs, outputs) &&
    outputs.every((file) => fs.lstatSync(path.join(repoRoot, file), { throwIfNoEntry: false })?.isFile());
}

// PR #173 shipped its verified port pages as committed output. Bind the release
// to both reviewed commits so other pushes with the same paths still hit the normal guards.
function isReviewedPortGuideRelease(changedFiles, repoRoot, beforeSha, headSha) {
  if (beforeSha !== PORT_GUIDE_RELEASE_BASE || headSha !== PORT_GUIDE_RELEASE_MERGE) return false;
  try {
    const reviewedPaths = execFileSync('git', ['diff', '--name-only', '-z', beforeSha, headSha], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).split('\0');
    return samePathSet(changedFiles, reviewedPaths);
  } catch {
    return false;
  }
}

/** Match complete committed releases before generation classification. */
function evaluatePushReleaseGuard(changedFiles, {
  repoRoot = process.cwd(),
  beforeSha = process.env.GITHUB_EVENT_BEFORE,
  headSha = process.env.GITHUB_SHA,
} = {}) {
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

  if (isCompleteShipPhotographyRelease(normalized, repoRoot)) {
    return { action: 'suppress', reason: 'ship-photography-committed-release:exact-output-match' };
  }

  if (isReviewedPortGuideRelease(normalized, repoRoot, beforeSha, headSha)) {
    return { action: 'suppress', reason: 'port-guide-committed-release:exact-reviewed-merge' };
  }

  return null;
}

module.exports = {
  DEFAULT_GUARD_REL,
  loadReleaseGuard,
  evaluatePushReleaseGuard,
  samePathSet,
};
