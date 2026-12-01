#!/usr/bin/env node
/**
 * Targeted check: 38 port slugs from OWNER_DOWNLOADS_53_APPLY_REPORT (excluding goa-india)
 * must use humanApproved.url for hero src, og:image, twitter:image, and JSON-LD image.
 * Goa redirect stub unchanged. Hamburg is not in the 38-slug regen list — spot-check not required here.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { isExcludedFromPublicDirectoryRender } = require('./lib/destinationPhotoBatch02GeoPolicy')
const { buildHumanApprovedHeroCaption, buildPortDetailHtml } = require('./lib/seoShipPortPages')
const { buildPortsIndexHtml } = require('./lib/portsDirectoryIndex')
const { resetDirectoryThumbnailQualityCachesForTests } = require('./lib/directoryThumbnailQuality')
const { resolveDirectoryImageUrl, resolveApprovedPortDestinationDisplayUrl, resetPortsDirectoryImageCachesForTests } = require('./lib/portsDirectoryImageResolve')
const { buildDestinationImageCatalog, VERIFICATION } = require('./lib/destinationImageCatalog')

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
const confirmed = Object.entries(humanApproved).filter(([, photo]) =>
  photo.geographyVerification?.evidence === 'qa-evidence/port-photography-owner-decisions-20261201/OWNER_GEOGRAPHY_OVERRIDE.md')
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
  assert(reviewed.map(([slug]) => slug).sort().join(',') === 'costa-maya-mexico,nice-france', 'applicable CSV selections')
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
  assert(confirmed.length === 16, '16 existing photographs under owner authority')
  for (const [slug, photo] of confirmed) {
    assert(photo.geographyVerification?.authority === 'owner', `${slug} owner geography confirmation`)
    assert(!Object.hasOwn(photo, 'productionGeoVerified'), `${slug} needs no separate geography flag`)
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
  const { productionGeoVerified, locationCaption, depictedDestination, ...costaWithoutGeography } = costa
  assert(!isExcludedFromPublicDirectoryRender('costa-maya-mexico', costaWithoutGeography), 'exact owner approval needs no geography fields')
  for (const incomplete of [undefined, {...costa, url: costa.ownerReview.supersededAsset},
    {...costa, productionLicenseVerified: false},
    {...costa, ownerReview: undefined}, {...costa, sourcePageUrl: 'https://www.pexels.com/photo/photo-of-ocean-1450352/'}]) {
    assert(isExcludedFromPublicDirectoryRender('costa-maya-mexico', incomplete), 'Costa Maya fails closed without the exact approved replacement')
  }
  const adabya = index.match(/<a href="\/ports\/adabya-egypt\/" class="seo-grid-card directory-card[^>]*>.*?<\/a>/s)?.[0]
  assert(adabya?.includes('data-verified-photo="0"') && !humanApproved['adabya-egypt'], 'Adabya sourcing hold')
}

function checkOwnerAuthorityDuringGeneration() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-photo-authority-'))
  const slug = 'owner-fixture-germany'
  const approvedUrl = `/assets/img/ports-directory/ports/${slug}/owner.webp`
  const automatedUrl = 'https://images.pexels.com/photos/999999999/pexels-photo-999999999.jpeg'
  const approvedPath = path.join(root, approvedUrl.slice(1))
  const statePath = path.join(root, 'data/ports-directory-image-review-state.json')
  const port = { slug, name: 'Owner fixture', country: 'Germany', region: 'Northern Europe', image_url: automatedUrl }
  const hero = { url: automatedUrl, author: 'Automatic candidate', license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/' }
  const bytes = fs.readFileSync(path.join(repoRoot, humanApproved['bremen-germany'].url.slice(1)))
  const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
  const state = JSON.stringify({ humanApproved: { [slug]: {
    url: approvedUrl, geographyVerification: { authority: 'owner', assetBlob: blob },
  } } })
  resetDirectoryThumbnailQualityCachesForTests()
  try {
    fs.mkdirSync(path.dirname(approvedPath), { recursive: true })
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(approvedPath, bytes)
    fs.writeFileSync(statePath, state)
    const renderIndex = () => buildPortsIndexHtml({ repoRoot: root, ports: [port] })
    const renderGuide = () => buildPortDetailHtml(port, [], [], [], {
      baseUrl: BASE_URL, repoRoot: root, portGuide: { hero }, affiliate: {}, defaultImage: '/fallback.webp',
    })
    assert(resolveDirectoryImageUrl(port, { hero }, root, { [slug]: automatedUrl }) === approvedUrl, 'owner photo beats catalogue sources')
    for (const html of [renderIndex(), renderGuide()]) {
      assert(html.includes(`src="${approvedUrl}"`) && !html.includes(automatedUrl), 'regeneration keeps the owner photo')
    }
    assert(fs.readFileSync(approvedPath).equals(bytes) && fs.readFileSync(statePath, 'utf8') === state, 'regeneration preserves the asset and approval')
    fs.writeFileSync(approvedPath, Buffer.concat([bytes, Buffer.from('different bytes')]))
    assert(!renderGuide().includes(approvedUrl), 'different bytes at an approved URL cannot inherit approval')
    fs.unlinkSync(approvedPath)
    assert(resolveApprovedPortDestinationDisplayUrl({ slug, repoRoot: root, portGuide: { hero }, portImageUrl: automatedUrl }) === '', 'missing owner file cannot authorize an automated candidate')
    const index = renderIndex()
    const guide = renderGuide()
    assert(!index.includes(automatedUrl) && index.includes('data-verified-photo="0"'), 'missing owner photo uses the directory fallback')
    assert(!guide.includes(automatedUrl) && guide.includes('property="og:image" content="/fallback.webp"'), 'missing owner photo preserves the default guide preview')
    assert(fs.readFileSync(statePath, 'utf8') === state, 'a missing file leaves the approval in place')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    resetDirectoryThumbnailQualityCachesForTests()
  }
}

function checkFrozenOwnerApprovalWithoutGeography() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-frozen-owner-'))
  const automatedUrl = 'https://images.pexels.com/photos/999999999/pexels-photo-999999999.jpeg'
  const makePort = slug => ({ slug, name: slug, country: 'Germany', region: 'Northern Europe', image_url: automatedUrl })
  const frozenPort = makePort('owner-frozen-germany')
  const delegatedPort = makePort('delegated-germany')
  const makePhoto = (port, authority) => {
    const url = `/assets/img/ports-directory/ports/${port.slug}/reviewed-destination.webp`
    const asset = path.join(root, url.slice(1))
    fs.mkdirSync(path.dirname(asset), { recursive: true })
    fs.copyFileSync(path.join(repoRoot, humanApproved['bremen-germany'].url.slice(1)), asset)
    return {
      visualApproval: { authority },
      verificationStatus: authority === 'FROZEN_OWNER' ? 'NEEDS_REVIEW' : 'VERIFIED_PORT_PHOTO',
      directoryImageUrl: url,
      heroImageUrl: url,
      productionLicenseVerified: true,
      sourcePageUrl: 'https://www.pexels.com/photo/bremen-market-square-7018479/',
      photographer: 'Nikolai Kolosov',
      licenseTerms: 'Pexels License',
      licenseUrl: 'https://www.pexels.com/license/',
    }
  }
  resetPortsDirectoryImageCachesForTests()
  resetDirectoryThumbnailQualityCachesForTests()
  try {
    const frozen = makePhoto(frozenPort, 'FROZEN_OWNER')
    const delegated = makePhoto(delegatedPort, 'DELEGATED_CODEX')
    fs.mkdirSync(path.join(root, 'data'))
    fs.writeFileSync(path.join(root, 'data/ports-directory-destination-owner-candidates.json'), JSON.stringify({
      ports: { [frozenPort.slug]: frozen, [delegatedPort.slug]: delegated },
    }))
    const renderGuide = () => buildPortDetailHtml(frozenPort, [], [], [], {
      baseUrl: BASE_URL, repoRoot: root, affiliate: {}, defaultImage: '/fallback.webp',
    })
    for (const html of [buildPortsIndexHtml({ repoRoot: root, ports: [frozenPort] }), renderGuide()]) {
      assert(html.includes(`src="${frozen.directoryImageUrl}"`) && !html.includes(automatedUrl), 'frozen owner selection wins without location metadata')
    }
    assert(renderGuide().includes(frozen.licenseUrl), 'frozen owner selection keeps its licence')
    const { records } = buildDestinationImageCatalog(root)
    assert(records.some(row => row.displayUrl === frozen.directoryImageUrl && row.verificationStatus === VERIFICATION.VERIFIED),
      'catalogue accepts the frozen owner selection without location metadata')
    assert(!records.some(row => row.displayUrl === delegated.directoryImageUrl),
      'delegated photography still requires separate geographic verification')
    fs.unlinkSync(path.join(root, frozen.directoryImageUrl.slice(1)))
    assert(!renderGuide().includes(automatedUrl), 'missing frozen owner photo retains its binding and uses fallback')
    assert(resolveDirectoryImageUrl(frozenPort, null, root, {}) === '', 'missing frozen owner photo cannot be replaced by an automated result')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    resetPortsDirectoryImageCachesForTests()
    resetDirectoryThumbnailQualityCachesForTests()
  }
}

function main() {
  for (const slug of new Set([...regenSlugs, ...reviewed.map(([slug]) => slug)])) checkPort(slug)
  checkOwnerReview()
  checkOwnerAuthorityDuringGeneration()
  checkFrozenOwnerApprovalWithoutGeography()

  const goa = fs.readFileSync(path.join(repoRoot, 'ports', 'goa-india', 'index.html'), 'utf8')
  assert(/http-equiv=["']refresh["']/i.test(goa) && /mormugao-port-goa-india/.test(goa), 'goa-india must remain redirect stub')

  console.log(`OK test-port-guide-human-approved-hero (${regenSlugs.length} historical checks, owner authority and fallback during generation, Goa redirect)`)
}

main()
