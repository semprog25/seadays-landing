#!/usr/bin/env node
/**
 * Targeted check: 38 port slugs from OWNER_DOWNLOADS_53_APPLY_REPORT (excluding goa-india)
 * must use humanApproved.url for hero src, og:image, twitter:image, and JSON-LD image.
 * Goa redirect stub unchanged. Hamburg is not in the 38-slug regen list — spot-check not required here.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { createHash } = require('node:crypto')
const { isExcludedFromPublicDirectoryRender } = require('./lib/destinationPhotoBatch02GeoPolicy')
const { buildHumanApprovedHeroCaption } = require('./lib/seoShipPortPages')

const repoRoot = path.join(__dirname, '..')
const BASE_URL = 'https://seadays.app'

const report = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, 'qa-evidence', 'owner-downloads-reconcile-20261106', 'OWNER_DOWNLOADS_53_APPLY_REPORT.json'),
    'utf8'
  )
)
const review = JSON.parse(fs.readFileSync(path.join(repoRoot, 'data', 'ports-directory-image-review-state.json'), 'utf8'))
const humanApproved = review.humanApproved && typeof review.humanApproved === 'object' ? review.humanApproved : {}

const EXPECTED_OWNER_DOWNLOAD_PORT_GUIDES = 38

const applySlugs = report.rows.filter((r) => r.type === 'port').map((r) => r.slug)
const regenSlugs = applySlugs.filter((s) => s !== 'goa-india')
const ownerReviewId = 'port-photography-20261201-21cacc97d7e4'
const reviewed = Object.entries(humanApproved).filter(([, photo]) => photo.ownerReview?.reviewId === ownerReviewId)
const fav = 'seadaysfav.png'

function absFromHuman(url) {
  const u = String(url || '').trim()
  if (!u.startsWith('/')) return u
  return `${BASE_URL}${u}`
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

assert(
  regenSlugs.length === EXPECTED_OWNER_DOWNLOAD_PORT_GUIDES,
  `expected ${EXPECTED_OWNER_DOWNLOAD_PORT_GUIDES} port guides in apply report (excluding goa-india), got ${regenSlugs.length}`
)

function checkPort(slug) {
  const htmlPath = path.join(repoRoot, 'ports', slug, 'index.html')
  assert(fs.existsSync(htmlPath), `missing ${htmlPath}`)
  const html = fs.readFileSync(htmlPath, 'utf8')
  const human = humanApproved[slug]
  assert(human && human.url, `no humanApproved for ${slug}`)
  const expectedAbs = absFromHuman(human.url)
  const expectedRel = String(human.url).trim()

  const ogm = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i)
  const og = ogm ? ogm[1].trim() : ''
  assert(og === expectedAbs, `${slug} og:image expected ${expectedAbs}, got ${og}`)

  const twm = html.match(/<meta\s+property=["']twitter:image["']\s+content=["']([^"']+)["']/i)
  const tw = twm ? twm[1].trim() : ''
  assert(tw === expectedAbs, `${slug} twitter:image expected ${expectedAbs}, got ${tw}`)

  const heroMatches = [...html.matchAll(/class=["'][^"']*seo-hero-img[^"']*["'][^>]*\bsrc=["']([^"']+)["']/gi)]
  assert(heroMatches.length === 1, `${slug} expected exactly one seo-hero-img, got ${heroMatches.length}`)
  const heroSrc = heroMatches[0][1]
  assert(heroSrc === expectedRel, `${slug} hero src expected ${expectedRel}, got ${heroSrc}`)

  assert(!og.includes(fav), `${slug} og must not use favicon placeholder`)

  const jm = html.match(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?"@type"\s*:\s*"TouristDestination"[\s\S]*?)<\/script>/i)
  assert(jm, `${slug} missing TouristDestination JSON-LD`)
  const j = JSON.parse(jm[1])
  assert(j.image === expectedAbs, `${slug} JSON-LD image expected ${expectedAbs}, got ${j.image}`)

  const assetPath = path.join(repoRoot, expectedRel.replace(/^\//, ''))
  assert(fs.existsSync(assetPath), `${slug} asset missing on disk: ${assetPath}`)
}

function checkOwnerReview() {
  const index = fs.readFileSync(path.join(repoRoot, 'ports/index.html'), 'utf8')
  const archive = path.join(repoRoot, 'qa-evidence/port-photography-owner-decisions-20261201')
  const csv = fs.readFileSync(path.join(archive, 'seadays-port-photography-decisions-20261201.csv'))
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
  assert(sha256(csv) === fs.readFileSync(path.join(archive, 'SHA256SUMS'), 'utf8').trim().split(/\s+/)[0], 'owner CSV checksum')
  assert(reviewed.length === 16, '16 CSV selections after the Bremerhaven override')
  assert(reviewed.filter(([, photo]) => photo.ownerDecision === 'APPROVE_A').length === 10, '10 applicable A selections')
  assert(reviewed.filter(([, photo]) => photo.ownerDecision === 'APPROVE_B').length === 6, '6 B selections')
  assert(reviewed.filter(([, photo]) => /^CC BY-SA/.test(photo.licenseTerms)).length === 11, '11 ShareAlike photographs')
  for (const [slug, photo] of reviewed) {
    assert(photo.url === `/assets/img/ports-directory/ports/${slug}/destination-owner-approved-20261201.jpg`, `${slug} local owner asset`)
    const bytes = fs.readFileSync(path.join(repoRoot, photo.url.slice(1)))
    assert(sha256(bytes) === photo.ownerReview.previewSha256, `${slug} exact reviewed bytes`)
    const card = index.match(new RegExp(`<a href="/ports/${slug}/" class="seo-grid-card directory-card[^>]*>.*?</a>`, 's'))?.[0]
    assert(card?.includes('data-verified-photo="1"') && card.includes(`src="${photo.url}"`), `${slug} directory photo equals detail`)
    const detail = fs.readFileSync(path.join(repoRoot, 'ports', slug, 'index.html'), 'utf8')
    const figure = detail.match(/<figure class="seo-hero seo-hero--destination"[^>]*>.*?<\/figure>/s)?.[0]
    const caption = buildHumanApprovedHeroCaption(photo)
    assert(caption && figure?.includes(`<figcaption>${caption}</figcaption>`), `${slug} public photo credit`)
    assert(figure.includes('max-height: none;'), `${slug} desktop caption space`)
    assert(!/^CC BY-SA/.test(photo.licenseTerms) || /same licence/i.test(caption), `${slug} ShareAlike disclosure`)
  }
  for (const slug of ['bremen-germany', 'bremerhaven-germany']) {
    const photo = humanApproved[slug]
    assert(photo.productionGeoVerified === true && photo.geographyVerification?.authority === 'owner', `${slug} owner geography confirmation`)
    assert(photo.url === `/assets/img/ports-directory/ports/${slug}/destination-owner-downloads-53-${slug}.webp`, `${slug} original photo path`)
    const bytes = fs.readFileSync(path.join(repoRoot, photo.url.slice(1)))
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
    assert(blob === photo.geographyVerification.assetBlob, `${slug} exact original file`)
    const card = index.match(new RegExp(`<a href="/ports/${slug}/" class="seo-grid-card directory-card[^>]*>.*?</a>`, 's'))?.[0]
    const detail = fs.readFileSync(path.join(repoRoot, 'ports', slug, 'index.html'), 'utf8')
    const figure = detail.match(/<figure class="seo-hero seo-hero--destination"[^>]*>.*?<\/figure>/s)?.[0]
    assert(card?.includes(`src="${photo.url}"`) && card.includes('object-fit:contain;'), `${slug} full composition on the card`)
    assert(figure?.includes(`src="${photo.url}"`) && figure.includes('object-fit:contain;'), `${slug} full composition on the detail`)
    assert(figure.includes(`<figcaption>${buildHumanApprovedHeroCaption(photo)}</figcaption>`), `${slug} verified photo credit`)
  }
  const costa = humanApproved['costa-maya-mexico']
  assert(!isExcludedFromPublicDirectoryRender('costa-maya-mexico', costa), 'the exact Costa Maya replacement is approved')
  for (const incomplete of [undefined, {...costa, url: costa.ownerReview.supersededAsset},
    {...costa, productionLicenseVerified: false}, {...costa, productionGeoVerified: false},
    {...costa, ownerReview: undefined}, {...costa, sourcePageUrl: 'https://www.pexels.com/photo/photo-of-ocean-1450352/'}]) {
    assert(isExcludedFromPublicDirectoryRender('costa-maya-mexico', incomplete), 'Costa Maya fails closed without the exact approved replacement')
  }
  const adabya = index.match(/<a href="\/ports\/adabya-egypt\/" class="seo-grid-card directory-card[^>]*>.*?<\/a>/s)?.[0]
  assert(adabya?.includes('data-verified-photo="0"') && !humanApproved['adabya-egypt'], 'Adabya sourcing hold')
}

function main() {
  for (const slug of new Set([...regenSlugs, ...reviewed.map(([slug]) => slug)])) checkPort(slug)
  checkOwnerReview()

  const goa = fs.readFileSync(path.join(repoRoot, 'ports', 'goa-india', 'index.html'), 'utf8')
  assert(/http-equiv=["']refresh["']/i.test(goa) && /mormugao-port-goa-india/.test(goa), 'goa-india must remain redirect stub')

  console.log(`OK test-port-guide-human-approved-hero (${regenSlugs.length} historical checks, 16 CSV selections, two owner overrides + Goa redirect)`)
}

main()
