#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { byAppPortId } = require('../data/public-port-guides.json');
const archivedHalifax = require('../qa-evidence/stage49-33-port-release/proposed-guides/halifax-ns-canada.json');
const {
  describeEditorialGuideEdit,
  loadPublicPortGuidesFile,
  writePublicPortGuidesFile,
  writePublicPortGuidesFileAtomic,
} = require('./lib/publicPortGuideAdapter');

function verifyWriter(write) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seadays-editorial-writer-'));
  const initial = {
    byAppPortId: {
      halifax: byAppPortId.halifax,
      chennai: byAppPortId.chennai,
      held: { appPortId: 'held', researchImport: { owner_publication_authorized: false } },
      ordinary: { appPortId: 'ordinary', portName: 'Ordinary port' },
    },
  };
  try {
    const file = write(root, initial);
    const originalBytes = fs.readFileSync(file, 'utf8');
    const reject = (change, message, options) => {
      const next = structuredClone(initial);
      change(next.byAppPortId, next);
      assert.throws(() => write(root, next, options), message);
      assert.equal(fs.readFileSync(file, 'utf8'), originalBytes);
    };

    const lockFile = path.join(path.dirname(file), '.public-port-guides.json.lock');
    fs.writeFileSync(lockFile, '', { flag: 'wx' });
    assert.throws(() => write(root, initial), { code: 'EEXIST' });
    assert.equal(fs.readFileSync(file, 'utf8'), originalBytes);
    fs.unlinkSync(lockFile);

    reject((guides) => { guides.halifax = archivedHalifax; }, /Protected port guide halifax/);
    reject((guides) => { delete guides.halifax; }, /cannot be removed, moved/);
    reject((guides) => {
      guides.other = guides.halifax;
      delete guides.halifax;
    }, /cannot be removed, moved/);
    reject((guides) => {
      guides.other = {
        ...guides.halifax,
        appPortId: 'other',
        researchImport: { ...guides.halifax.researchImport, landing_slug: ' halifax-ns-canada ' },
      };
    }, /cannot claim a protected port identity/);
    reject((guides) => { guides.halifax.appPortId = 'other'; }, /outside reviewed editorial content/);
    reject((guides) => { guides.halifax.researchImport.landing_slug = 'other-canada'; }, /outside reviewed editorial content/);
    reject((guides) => { guides.halifax.researchImport.research_sha256 = 'f'.repeat(64); }, /outside reviewed editorial content/);
    reject((guides) => { guides.halifax.researchImport.owner_publication_authorized = true; }, /outside reviewed editorial content/);
    reject((guides) => { guides.halifax.researchImport.owner_indexing_authorized = true; }, /outside reviewed editorial content/);
    reject((guides) => { guides.held.researchImport.owner_publication_authorized = true; }, /outside reviewed editorial content/);
    reject((guides) => { delete guides.chennai.politics.entrySourceUrl; }, /Protected port guide chennai/);

    const next = structuredClone(initial);
    next.byAppPortId.halifax.portInfo.description = 'A reviewed replacement description for the fixture.';
    const edit = describeEditorialGuideEdit(initial.byAppPortId.halifax, next.byAppPortId.halifax);
    assert.deepEqual(edit.changedFields, ['portInfo.description']);
    assert.match(edit.beforeSha256, /^[a-f0-9]{64}$/);
    const options = { reviewedEditorialEdits: { halifax: edit } };
    reject((guides, payload) => {
      guides.halifax = next.byAppPortId.halifax;
      payload.reviewedEditorialEdits = options.reviewedEditorialEdits;
    }, /requires an exact reviewed field diff/);
    reject((guides) => { guides.halifax = next.byAppPortId.halifax; }, /exact reviewed field diff/, {
      reviewedEditorialEdits: { halifax: { ...edit, changedFields: ['portInfo.description', 'thingsToDo.intro'] } },
    });
    reject((guides) => {
      guides.halifax.portInfo.description = 'A different replacement on the same field.';
    }, /exact reviewed field diff/, options);
    const permissionEdit = structuredClone(initial.byAppPortId.halifax);
    permissionEdit.researchImport.owner_indexing_authorized = true;
    reject((guides) => { guides.halifax = permissionEdit; }, /outside reviewed editorial content/, {
      reviewedEditorialEdits: { halifax: describeEditorialGuideEdit(initial.byAppPortId.halifax, permissionEdit) },
    });

    write(root, next, options);
    assert.deepEqual(loadPublicPortGuidesFile(root), next);
    const stale = structuredClone(initial);
    stale.byAppPortId.halifax.portInfo.description = 'Another review based on the original record.';
    const staleEdit = describeEditorialGuideEdit(initial.byAppPortId.halifax, stale.byAppPortId.halifax);
    assert.throws(() => write(root, stale, { reviewedEditorialEdits: { halifax: staleEdit } }), /exact reviewed field diff/);
    assert.deepEqual(loadPublicPortGuidesFile(root), next);

    next.byAppPortId.halifax = Object.fromEntries(Object.entries(next.byAppPortId.halifax).reverse());
    next.byAppPortId.ordinary.portName = 'Updated ordinary port';
    next.byAppPortId.new = { appPortId: 'new', portName: 'New import' };
    write(root, next);
    assert.deepEqual(loadPublicPortGuidesFile(root), next);

    fs.writeFileSync(file, '{invalid JSON');
    assert.throws(() => write(root, initial), SyntaxError);
    assert.equal(fs.readFileSync(file, 'utf8'), '{invalid JSON');
    assert.equal(fs.existsSync(lockFile), false);
    console.log(`PASS ${write.name}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

verifyWriter(writePublicPortGuidesFile);
verifyWriter(writePublicPortGuidesFileAtomic);
