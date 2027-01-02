'use strict';

const fs = require('fs');
const path = require('path');
const {
  buildPortsIndexHtml,
  loadRegionImageManifest,
} = require('./portsDirectoryIndex');
const {
  enrichSeoPortsForDirectoryIndex,
  loadVerifiedPortDestinationUrlBySlug,
} = require('./portsDirectoryImageResolve');

/**
 * Shared ports/index.html write path for regenerate-ports-index.js and
 * generateBlogs.js --ports-only (CI Generate port catalogue channel).
 */
function enrichSeoPortsForDirectoryIndexWrite({
  repoRoot,
  seoPorts,
  slugToAppPortId = {},
  publicGuidesByAppPortId = {},
}) {
  enrichSeoPortsForDirectoryIndex(seoPorts, {
    repoRoot,
    slugToAppPortId,
    publicGuidesByAppPortId,
  });
}

function buildPreparedPortsIndexHtmlOptions({
  repoRoot,
  seoPorts,
  slugToAppPortId = {},
  publicGuidesByAppPortId = {},
  featuredGuideCardsHtml = '',
  indexStyles = '',
  analyticsHeadHtml = '',
  runtimeGuardScript = '',
  baseUrl = 'https://seadays.app',
  defaultFavicon = '',
}) {
  enrichSeoPortsForDirectoryIndexWrite({
    repoRoot,
    seoPorts,
    slugToAppPortId,
    publicGuidesByAppPortId,
  });
  return {
    ports: seoPorts,
    featuredGuideCardsHtml,
    regionImages: loadRegionImageManifest(repoRoot),
    verifiedPortImagesBySlug: loadVerifiedPortDestinationUrlBySlug(repoRoot),
    repoRoot,
    indexStyles,
    analyticsHeadHtml,
    runtimeGuardScript,
    baseUrl,
    defaultFavicon,
  };
}

function buildPreparedPortsIndexHtml(opts) {
  return buildPortsIndexHtml(buildPreparedPortsIndexHtmlOptions(opts));
}

function preserveCountryImageOrder(previous, generated) {
  const pattern = /<script type="application\/json" id="portsDirectoryCountryImages">([^<]+)<\/script>/;
  const before = previous.match(pattern);
  const after = generated.match(pattern);
  if (!before || !after || !require('node:util').isDeepStrictEqual(JSON.parse(before[1]), JSON.parse(after[1]))) {
    return generated;
  }
  return generated.replace(pattern, () => before[0]);
}

function writePortsDirectoryIndexFromCatalogue({
  repoRoot,
  seoPorts,
  slugToAppPortId = {},
  publicGuidesByAppPortId = {},
  featuredGuideCardsHtml = '',
  indexStyles = '',
  analyticsHeadHtml = '',
  runtimeGuardScript = '',
  baseUrl = 'https://seadays.app',
  defaultFavicon = '',
  transformHtml = (html) => html,
}) {
  const indexPath = path.join(repoRoot, 'ports', 'index.html');
  const html = buildPreparedPortsIndexHtml({
    repoRoot,
    seoPorts,
    slugToAppPortId,
    publicGuidesByAppPortId,
    featuredGuideCardsHtml,
    indexStyles,
    analyticsHeadHtml,
    runtimeGuardScript,
    baseUrl,
    defaultFavicon,
  });
  const previous = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
  fs.writeFileSync(indexPath, preserveCountryImageOrder(previous, transformHtml(html)), 'utf8');
  return indexPath;
}

module.exports = {
  enrichSeoPortsForDirectoryIndexWrite,
  buildPreparedPortsIndexHtmlOptions,
  buildPreparedPortsIndexHtml,
  writePortsDirectoryIndexFromCatalogue,
};
