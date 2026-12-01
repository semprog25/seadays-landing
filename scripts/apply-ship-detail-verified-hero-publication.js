#!/usr/bin/env node
'use strict';

/**
 * Update image fields in existing ship guides.
 * Pass --owner-reviewed to apply the approved photographs and neutral placeholder only.
 */

const fs = require('fs');
const path = require('path');
const {
  loadOwnerReviewedShipPhotography,
  loadVerifiedShipHeroBySlug,
  shipImageUrlLooksGeneric,
} = require('./lib/portsDirectoryImageResolve');
const { buildLicensedHero, buildShipNoPhotoHero } = require('./lib/seoShipPortPages');

const REPO = path.join(__dirname, '..');

function patchShipGuideHtml(html, hero) {
  let next = html;
  next = next.replace(
    /<meta property="og:image" content="[^"]*">/,
    () => `<meta property="og:image" content="${hero.url}">`
  );
  next = next.replace(
    /<meta property="twitter:image" content="[^"]*">/,
    () => `<meta property="twitter:image" content="${hero.url}">`
  );

  if (next.includes('<figure class="seo-hero">')) {
    next = next.replace(/<figure class="seo-hero">[\s\S]*?<\/figure>/, () => hero.html);
  } else if (/<img class="seo-hero-img"/.test(next)) {
    next = next.replace(/<img class="seo-hero-img"[^>]*>/, () => hero.html);
  } else {
    next = next.replace(
      /<nav class="seo-breadcrumbs"[\s\S]*?<\/nav>/,
      (nav) => `${nav}\n      ${hero.html}`
    );
  }

  next = next.replace(
    /<img class="seo-visual-img"[\s\S]*?onerror="[^"]*">/,
    '<div class="seo-visual-art"><span></span><span></span><span></span></div>'
  );

  return next;
}

function main() {
  const verified = loadVerifiedShipHeroBySlug(REPO);
  const ownerReviewedOnly = process.argv.includes('--owner-reviewed');
  const { photos, noPhotoSlugs } = loadOwnerReviewedShipPhotography(REPO);
  const slugs = (ownerReviewedOnly ? [...Object.keys(photos), ...noPhotoSlugs] : Object.keys(verified)).sort();
  let changed = 0;
  let skipped = 0;
  const changedSlugs = [];

  for (const slug of slugs) {
    const guide = verified[slug]?.guide;
    const hero = noPhotoSlugs.includes(slug)
      ? buildShipNoPhotoHero('https://seadays.app')
      : buildLicensedHero({ hero: guide }, `${slug} cruise ship`);
    if (!hero.html) {
      if (ownerReviewedOnly) throw new Error(`Missing hero data for ${slug}`);
      continue;
    }
    const filePath = path.join(REPO, 'ships', slug, 'index.html');
    if (!fs.existsSync(filePath)) {
      if (ownerReviewedOnly) throw new Error(`Missing ship guide for ${slug}`);
      continue;
    }
    const before = fs.readFileSync(filePath, 'utf8');
    const existingFigure = before.match(/<figure class="seo-hero">[\s\S]*?<\/figure>/)?.[0] || '';
    if (!ownerReviewedOnly && !guide?.approvedShipPhotoPath && !shipImageUrlLooksGeneric(existingFigure) && before.includes(hero.url)) {
      skipped += 1;
      continue;
    }
    const after = patchShipGuideHtml(before, hero);
    if (ownerReviewedOnly && (!after.includes(hero.html) ||
      !after.includes(`<meta property="og:image" content="${hero.url}">`) ||
      !after.includes(`<meta property="twitter:image" content="${hero.url}">`))) {
      throw new Error(`Could not bind hero and social image for ${slug}`);
    }
    if (after !== before) {
      fs.writeFileSync(filePath, after, 'utf8');
      changed += 1;
      changedSlugs.push(slug);
    } else {
      skipped += 1;
    }
  }

  if (ownerReviewedOnly) {
    console.log('OK apply-ship-detail-verified-hero-publication', { scope: 'owner reviewed', corrected: changed, skipped });
    return;
  }

  const manifestPath = path.join(REPO, 'qa-evidence/ship-detail-hero-20261125/changed-slugs.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ correctedSlugs: changedSlugs, correctedCount: changed, skipped, verifiedHarvest: slugs.length }, null, 2) + '\n',
    'utf8'
  );
  console.log('OK apply-ship-detail-verified-hero-publication', { corrected: changed, skipped, verified: slugs.length });
}

main();
