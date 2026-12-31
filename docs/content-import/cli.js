'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { inventory, git, sha } = require('./inventory');
const { prepare, external, writePreview, rehearse } = require('./preview');

function run([mode, master, decisions, out, ...extra]) {
  const write = mode === 'preview' || mode === 'rehearse';
  assert(write || ['inventory', 'validate'].includes(mode), 'Unknown mode. Production application is disabled.');
  assert(master && decisions && !extra.length && Boolean(out) === write,
    'Usage: node cli.js inventory|validate|preview|rehearse MASTER PLAN [EXTERNAL_DIRECTORY]');
  const raw = fs.readFileSync(external(master), 'utf8');
  const plan = JSON.parse(fs.readFileSync(external(decisions), 'utf8'));
  assert(/^[a-f0-9]{40}$/.test(plan.baseline));
  function checkTree() {
    // Includes tracked generated pages, workflow and website source drift.
    assert.equal(git('diff', '--name-only', plan.baseline, '--', '.', ':(exclude)docs/content-import/**'), '',
      'Baseline changed outside importer');
    assert.equal(git('ls-files', '--others', '--exclude-standard', '--', '.', ':(exclude)docs/content-import/**'), '',
      'Unexpected files outside importer');
  }
  checkTree();
  const data = inventory(raw, plan);
  if (mode === 'inventory') return data.manifest;
  const pages = prepare(data, plan);
  if (mode === 'validate') return data.manifest;
  const result = mode === 'preview' ? writePreview(out, pages) : rehearse(out, pages);
  checkTree();
  return { mode, pages: pages.size, manifestSHA256: sha(JSON.stringify(data.manifest)), rollback: result };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(run(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message.slice(0, 400));
    process.exitCode = 1;
  }
}
module.exports = { run };
