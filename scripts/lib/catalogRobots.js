'use strict';

const fs = require('fs');
const path = require('path');

const ALLOWLIST_REL = '../../data/catalog-index-allowlist.json';

let cachedAllowlist = null;

function readAllowlistFile() {
  const file = path.join(__dirname, ALLOWLIST_REL);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * @returns {{ ships: Set<string>, ports: Set<string> }}
 */
function loadCatalogIndexAllowlist() {
  if (cachedAllowlist) return cachedAllowlist;
  const raw = readAllowlistFile();
  cachedAllowlist = {
    ships: new Set((raw.ships || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean)),
    ports: new Set((raw.ports || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean)),
  };
  return cachedAllowlist;
}

/** @param {string} slug */
function resolveShipRobotsMeta(slug) {
  const key = String(slug || '').trim().toLowerCase();
  if (!key) return 'noindex, follow';
  const { ships } = loadCatalogIndexAllowlist();
  return ships.has(key) ? 'index, follow' : 'noindex, follow';
}

/** @param {string} slug */
function resolvePortRobotsMeta(slug) {
  const key = String(slug || '').trim().toLowerCase();
  if (!key) return 'noindex, follow';
  const { ports } = loadCatalogIndexAllowlist();
  return ports.has(key) ? 'index, follow' : 'noindex, follow';
}

function clearCatalogRobotsCache() {
  cachedAllowlist = null;
}

module.exports = {
  loadCatalogIndexAllowlist,
  resolveShipRobotsMeta,
  resolvePortRobotsMeta,
  clearCatalogRobotsCache,
  readAllowlistFile,
};