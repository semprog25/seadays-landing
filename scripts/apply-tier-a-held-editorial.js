#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ships: shipContent, osloPortGuide } = require('./lib/tierAHeldEditorialContent');

const ROOT = path.join(__dirname, '..');

function applyShip(slug) {
  const patch = shipContent[slug];
  if (!patch) throw new Error(`No tier A held editorial for ship: ${slug}`);
  const overridesPath = path.join(ROOT, 'data/landing-cruise-content-overrides.json');
  const data = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
  if (!data.ships[slug]) throw new Error(`Missing overrides entry for ${slug}`);
  const { yearBuilt, ...patchRest } = patch;
  data.ships[slug] = {
    ...data.ships[slug],
    ...patchRest,
    ...(Number.isFinite(Number(yearBuilt)) ? { yearBuilt: Number(yearBuilt) } : {}),
    rewrittenAt: new Date().toISOString(),
    model: 'tier-a-held-enrichment-20261225',
  };
  fs.writeFileSync(overridesPath, `${JSON.stringify(data, null, 2)}\n`);
  execFileSync('node', ['scripts/generateBlogs.js', '--ships-only', `--only=${slug}`], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  execFileSync('node', ['scripts/regenerate-ship-editorial.js', slug], { cwd: ROOT, stdio: 'inherit' });
}

function applyOslo() {
  const guidesPath = path.join(ROOT, 'data/public-port-guides.json');
  const guides = JSON.parse(fs.readFileSync(guidesPath, 'utf8'));
  if (!guides.byAppPortId?.oslo) throw new Error('Missing public-port-guides byAppPortId.oslo');
  guides.byAppPortId.oslo = { ...guides.byAppPortId.oslo, ...osloPortGuide };
  fs.writeFileSync(guidesPath, `${JSON.stringify(guides, null, 2)}\n`);
  const overridesPath = path.join(ROOT, 'data/landing-cruise-content-overrides.json');
  const data = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
  if (!data.ports['oslo-norway']) data.ports['oslo-norway'] = {};
  data.ports['oslo-norway'] = {
    ...data.ports['oslo-norway'],
    ...osloPortGuide.landingOverrides,
    rewrittenAt: new Date().toISOString(),
    model: 'tier-a-held-enrichment-20261225',
  };
  fs.writeFileSync(overridesPath, `${JSON.stringify(data, null, 2)}\n`);
  const osloHtml = path.join(ROOT, 'ports/oslo-norway/index.html');
  if (fs.existsSync(osloHtml)) fs.unlinkSync(osloHtml);
  const regenEnv = {
    ...process.env,
    SEADAYS_REGEN_PORT_SLUGS: 'oslo-norway',
    VIATOR_AFFILIATE_PID: process.env.VIATOR_AFFILIATE_PID || 'P00314321',
    VIATOR_AFFILIATE_MCID: process.env.VIATOR_AFFILIATE_MCID || '42383',
    VIATOR_AFFILIATE_MEDIUM: process.env.VIATOR_AFFILIATE_MEDIUM || 'link',
  };
  execFileSync('node', ['scripts/regenerate-port-pages.js'], { cwd: ROOT, stdio: 'inherit', env: regenEnv });
}

const target = process.argv[2];
if (target === 'oslo-norway') applyOslo();
else if (target) applyShip(target);
else throw new Error('Usage: apply-tier-a-held-editorial.js <ship-slug|oslo-norway>');