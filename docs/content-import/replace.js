'use strict';

// Independent offline path. Reuse the accepted manifest without scanning unrelated pages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('node-html-parser');
const { root, git, sha, read } = require('./inventory');
const { pilot, external, writePreview } = require('./preview');

const checks = require('./review');
const batch = require('./batch');
const ports = require('./port-review');
const { checkGuide } = require('./practical');
const { checkCoverage } = require('./coverage');
// Exact replay of the immutable pre-correction input, never a new batch.
const original003A = '06a3b1fd8dbc2eead4790599010f4641ea5d31626783954b8ba2f2334d9a75bf';
// The immutable pre-correction bundle remains replayable for before/after comparisons.
const original003B = '682c46eda69d4091db15670b9c4174dc61683729b25f00d82a9877721b10bf84';
const batchAccess = Symbol('pinned inventory approval');

const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const words = s => (s.match(/[\p{L}\p{N}]+(?:[’'.,–-][\p{L}\p{N}]+)*/gu) || []).length;
const text = el => el.textContent.trim().replace(/\s+/g, ' ');
const dispositions = ['retained', 'replaced', 'consolidated', 'withheld'];
function fields(obj, names) {
  assert.deepEqual(Object.keys(obj).sort(), names.split(' ').sort(), 'Unsupported or missing fields');
}

function approved(s) {
  assert(typeof s === 'string' && s.trim() && !/[<>\[\]{}\x00-\x1f]|https?:|\b(?:TODO|TBD|NaN|undefined|verify|placeholder|301|noindex|redirect|publish|implement|Codex)\b/i.test(s),
    'Unsupported instructions or markup');
  return escape(s);
}

function exact(el, raw) {
  const part = raw.slice(...el.range);
  assert(part.startsWith('<' + el.rawTagName) && part.endsWith('</' + el.rawTagName + '>'), 'Invalid source range');
  return part;
}

// Keep live inline elements (links and emphasis) byte-for-byte, in their original order.
function replaceText(el, value, raw) {
  const part = exact(el, raw);
  const inline = el.childNodes.filter(n => n.tagName);
  let i = 0;
  const content = approved(value).replace(/@(\d+)/g, (_, n) => {
    assert.equal(+n, i, 'Inline order changed');
    const child = inline[i++];
    assert(child && ['A', 'STRONG', 'EM'].includes(child.tagName), 'Unsupported inline element');
    return exact(child, raw);
  });
  assert.equal(i, inline.length, 'Lost inline content');
  return part.slice(0, part.indexOf('>') + 1) + content + part.slice(part.lastIndexOf('</'));
}

function groups(main, kind) {
  const select = q => main.querySelectorAll(q);
  if (kind === 'blog') {
    const body = main.querySelector('.article-body');
    const list = {};
    let heading;
    for (const el of body.querySelectorAll('h2,p,li')) {
      if (el.closest('aside') || el.closest('figure') || el.classList.contains('related-inline')) continue;
      if (el.tagName === 'H2') {
        heading = text(el);
        assert(!Object.hasOwn(list, heading), 'Duplicate heading');
        list[heading] = [];
      } else list[heading].push(el);
    }
    return list;
  }
  if (kind === 'ships') return { lead: select('p.lead'), overview: select('article.seo-body') };
  assert.equal(kind, 'ports');
  const port = {
    lead: select('.pg-lead-guide'),
    plans: select('.pg-things-intro, .pg-call-plan-body'),
    destinations: select('#things-to-do li'),
    tip: select('.pg-cruise-tip-body'),
    arrival: select('#getting-there .pg-prose'),
    terminals: select('#getting-there .pg-terminal-card-desc'),
    weather: select('#weather-best-time .pg-prose'),
    documents: select('#entry-requirements .pg-prose'),
    questions: select('.pg-qa-card p'),
  };
  if (!port.arrival.length && !port.terminals.length) {
    port.transport = select('#getting-there dl.pg-facts dd');
    assert.equal(port.transport.length, 3, 'Unexpected compact transport template');
  }
  for (const key of ['lead', 'plans', 'destinations', 'tip', 'questions']) {
    assert(port[key].length, 'Missing core group ' + key);
  }
  return Object.fromEntries(Object.entries(port).filter(([, nodes]) => nodes.length));
}

function applyEdits(original, edits) {
  let prev = 0, out = '';
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    assert(edit.start >= prev && edit.end >= edit.start && edit.end <= original.length, 'Overlapping edit');
    edit.original = original.slice(edit.start, edit.end);
    out += original.slice(prev, edit.start);
    edit.position = out.length;
    out += edit.value;
    prev = edit.end;
  }
  return out + original.slice(prev);
}

function restore(candidate, edits, baseline) {
  for (const { position, value, original } of [...edits].reverse()) {
    assert.equal(candidate.slice(position, position + value.length), value, 'Changed replacement');
    candidate = candidate.slice(0, position) + original + candidate.slice(position + value.length);
  }
  assert.equal(sha(candidate), baseline, 'Unexpected change outside replacement');
  return candidate;
}

function checkSource(row, source, decisions) {
  const lines = source.slice(row.source.first - 1, row.source.last);
  assert.equal(sha(lines.join('')), row.source.sha256, 'Source revision drift');
  const required = lines.flatMap((l, i) => l.trim() && !/^---\s*$/.test(l) ? [i + row.source.first] : []);
  const covered = [];
  for (const { from, to, status, reason, section } of decisions) {
    assert(dispositions.includes(status) && reason?.trim() && section?.trim(), 'Incomplete disposition');
    assert(Number.isInteger(from) && Number.isInteger(to) && from <= to &&
      from >= row.source.first && to <= row.source.last, 'Bad source span');
    covered.push(...required.filter(n => n >= from && n <= to));
  }
  assert.deepEqual(covered, required, 'Missing or repeated source lines');
}

function renderReplacement(row, plan, source, evidence, review) {
  assert(row.publicationAllowed === false);
  if (review?.approval) assert(review[batchAccess] && review.approval.row === row && row.kind === 'ports');
  else assert(pilot.includes(row.route) && row.status === 'preview-only');
  fields(plan, 'before sections proposed preserved missing');
  assert(plan.preserved.length && plan.preserved.every(r => r.status === 'retained' && r.section && r.reason));
  assert(Array.isArray(plan.missing));
  assert.equal(row.baseline.sha256, plan.before);
  checkSource(row, source, plan.proposed);
  const original = read(row.route.slice(1) + 'index.html');
  assert.equal(sha(original), plan.before, 'Baseline drift');
  const dom = parse(original), main = dom.querySelector('main');
  const split = row.route === ports.splitRoute;
  const input = split ? ports.splitBody(dom) : groups(main, row.kind);
  assert.deepEqual(Object.keys(plan.sections).sort(), Object.keys(input).sort(), 'Section mismatch');
  const edits = [], comparison = [], seen = new Set();
  const patch = (el, value) => edits.push({ start: el.range[0], end: el.range[1], value });
  for (const [section, nodes] of Object.entries(input)) {
    fields(plan.sections[section], 'copy reason status sources');
    const { copy, reason, status, sources } = plan.sections[section];
    assert(reason.trim() && ['replaced', 'retained', 'consolidated'].includes(status));
    assert(sources.length && sources.every(id => id === 'baseline' || Object.hasOwn(evidence, id)), 'Missing source');
    const before = nodes.map(text);
    const after = [];
    if (section === 'overview') {
      assert(nodes.length <= 1 && copy.length >= 2 && status !== 'retained');
      const blocks = copy.map(block => {
        fields(block, 'title paragraphs');
        const { title, paragraphs } = block;
        assert(paragraphs.length);
        after.push(...paragraphs);
        return '<h3>' + approved(title) + '</h3>' + paragraphs.map(p => '<p>' + approved(p) + '</p>').join('');
      });
      const value = '<article class="seo-body">' + blocks.join('') + '</article>';
      if (nodes.length) patch(nodes[0], value);
      else {
        // This profile had a lead and a fact table, but no previous overview.
        const anchors = main.querySelectorAll('h2').filter(n => text(n) === 'Key facts');
        assert.equal(anchors.length, 1);
        const start = anchors[0].range[0];
        edits.push({ start, end: start, value: '<h2>Overview</h2>' + value });
      }
    } else {
      assert(nodes.length && nodes.length === copy.length, 'Incomplete section ' + section);
      nodes.forEach((node, i) => {
        const value = replaceText(node, copy[i], original);
        patch(node, value);
        after.push(text(parse(value)));
      });
    }
    for (const paragraph of after) {
      const key = paragraph.toLowerCase().replace(/\s+/g, ' ');
      assert(!seen.has(key), 'Duplicate paragraph');
      seen.add(key);
    }
    assert.equal(JSON.stringify(before) === JSON.stringify(after), status === 'retained', 'Incorrect disposition ' + section);
    comparison.push({ section, status, reason, sources, before, after });
  }
  const overlay = review?.approval?.overlay;
  const catalogue = [];
  if (overlay) {
    ports.applyOverlay(dom, overlay, review.approval.inventory, edits, (el, value) => {
      catalogue.push({ before: text(el), after: value });
      patch(el, replaceText(el, value, original));
    });
  }
  const visible = parse(applyEdits(original, edits));
  assert(comparison.some(c => c.status !== 'retained'), 'No editorial changes');
  const rendered = split ? ports.splitBody(visible) : groups(visible.querySelector('main'), row.kind);
  for (const item of comparison) {
    const nodes = rendered[item.section];
    const actual = item.section === 'overview' ? nodes[0].querySelectorAll('p') : nodes;
    assert.deepEqual(actual.map(text), item.after, 'Rendered content loss');
  }

  // Sync only visible body mirrors, preserving identities, metadata and dates.
  const schemaChanges = [];
  let reading = null;
  for (const node of dom.querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(node.innerHTML);
    if (row.kind === 'blog' && data['@type'] === 'Article') {
      data.articleBody = visible.querySelectorAll('.article-body h2,.article-body p,.article-body li')
        .filter(n => !n.closest('aside') && !n.classList.contains('related-inline')).map(text).join('\n');
      schemaChanges.push('Article.articleBody');
      if (review) reading = checks.readingTime(data.articleBody);
    } else if (row.kind === 'ports' && data['@type'] === 'FAQPage') {
      const cards = visible.querySelectorAll('.pg-qa-card');
      assert.equal(data.mainEntity.length, cards.length);
      cards.forEach((card, i) => {
        assert.equal(data.mainEntity[i].name, text(card.querySelector('h3')));
        data.mainEntity[i].acceptedAnswer.text = text(card.querySelector('p'));
      });
      schemaChanges.push('FAQPage.acceptedAnswer.text');
    } else if (!review || data['@type'] !== checks.schemaType[row.kind]) continue;
    if (review && data['@type'] === checks.schemaType[row.kind]) {
      data.description = comparison[0].after[0];
      schemaChanges.push(data['@type'] + '.description');
    }
    const value = JSON.stringify(data).replaceAll('<', '\\u003c');
    patch(node, exact(node, original).replace(node.innerHTML, () => value));
  }
  assert.equal(schemaChanges.length, split ? 0 : (row.kind === 'ships' ? 0 : 1) + Number(Boolean(review)));
  const citations = review && checks.planReview(dom, original, edits, row, review.options, comparison, evidence, reading, review.approval?.hosts);
  if (review?.approval?.evidence) {
    assert.equal(sha(JSON.stringify(citations)), review.approval.evidence, 'Unreviewed source revision');
  }
  const html = applyEdits(original, edits);
  restore(html, edits, plan.before);
  const assessment = review && checks.verifyReview({ ...review, row, original, html, comparison, citations, reading });
  const count = key => comparison.reduce((n, c) => n + words(c[key].join(' ')), 0);
  return { original, edits, html, report: { route: row.route, baseline: plan.before, preview: sha(html),
    ...(overlay ? { catalogue, overlay } : {}),
    beforeWords: count('before'), afterWords: count('after'), comparison, schemaChanges,
    ...(review ? { review: assessment } : {}),
    preserved: plan.preserved, proposed: plan.proposed, missing: plan.missing, status: 'private review only' } };
}

function run([prior, master, decisions, dest, ...extra]) {
  assert(dest && !extra.length, 'Expected prior manifest, master, replacement plan and new external output');
  const manifestBytes = fs.readFileSync(external(prior));
  const manifest = JSON.parse(manifestBytes);
  const decisionBytes = fs.readFileSync(external(decisions));
  const plan = JSON.parse(decisionBytes);
  const digest = sha(decisionBytes);
  const replay = plan.scope === 'CONTENT-003A' && digest === original003A;
  const beforeCorrections = plan.scope === 'CONTENT-003B' && digest === original003B;
  assert.equal(sha(manifestBytes), plan.manifestSHA256);
  const scope = Object.hasOwn(plan, 'scope')
    ? batch.selectBatch(manifest.records, plan.scope, plan.manifestSHA256) : null;
  const routes = scope ? scope.map(item => item.row.route) : pilot;
  const overlays = scope?.filter(item => item.digest);
  if (overlays?.length) {
    assert.deepEqual(Object.keys(plan.overlays).sort(), overlays.map(item => item.row.route).sort());
    for (const approval of overlays) {
      const route = approval.row.route;
      approval.overlay = plan.overlays[route];
      approval.inventory = ports.approvedOverlay(approval, route, approval.overlay, plan.evidence);
    }
  }
  fields(plan, scope ? 'manifestSHA256 pages evidence review scope findings' + (overlays.length ? ' overlays' : '') :
    plan.review ? 'manifestSHA256 pages evidence review' : 'manifestSHA256 pages evidence');
  if (scope) assert.deepEqual(Object.keys(plan.findings).sort(), [...routes].sort());
  if (plan.review) {
    assert.deepEqual(Object.keys(plan.review).sort(), [...routes].sort());
    for (const options of Object.values(plan.review)) fields(options, 'anchors holds links note');
  }
  for (const record of Object.values(plan.evidence)) {
    assert(/^[a-f0-9]{64}$/.test(record.sha256) && record.findings.trim() &&
      /^\d{4}-\d\d-\d\d$/.test(record.checked) && new URL(record.url).protocol === 'https:', 'Invalid evidence');
  }
  const raw = fs.readFileSync(external(master), 'utf8');
  assert.equal(sha(raw), manifest.masterSHA256);
  const source = raw.match(/[^\n]*\n|[^\n]+$/g);
  assert.deepEqual(Object.keys(plan.pages).sort(), [...routes].sort());
  assert(/^[a-f0-9]{40}$/.test(manifest.baseline));
  function check() {
    assert.equal(sha(read('sitemap.xml')), manifest.sitemapSHA256);
    assert.equal(git('diff', '--name-only', manifest.baseline, '--', '.', ':(exclude)docs/content-import/**'), '');
    assert.equal(git('ls-files', '--others', '--exclude-standard', '--', '.', ':(exclude)docs/content-import/**'), '');
  }
  check();
  const pages = new Map(), rollback = [];
  for (const route of routes) {
    const matches = manifest.records.filter(r => r.route === route);
    assert.equal(matches.length, 1);
    const approval = scope?.find(item => item.row.route === route);
    if (scope) assert(approval && plan.review[route], 'Missing approved review');
    const build = () => renderReplacement(matches[0], plan.pages[route], source, plan.evidence,
      plan.review && { options: plan.review[route], records: manifest.records, approval, [batchAccess]: Boolean(scope) });
    const page = build();
    assert.deepEqual(page, build(), 'Nondeterministic output');
    if (approval) {
      if (!replay) checkCoverage(parse(page.html), approval.inventory);
      if (beforeCorrections) {
        assert.equal(page.report.preview, approval.historicalPreview, 'Historical candidate drift');
      } else {
        checkGuide(parse(page.original), parse(page.html), route);
      }
      if (approval.expected) assert.equal(page.report.preview, approval.expected, 'Accepted preview drift');
      const lookup = (pathname, fragment) => {
        const file = path.resolve(root, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
        assert(file.startsWith(root + path.sep));
        return fs.existsSync(file) && fs.statSync(file).isFile() &&
          (fragment ? parse(fs.readFileSync(file, 'utf8')) : true);
      };
      const links = html => batch.checkLinks(parse(html), route, lookup);
      const internal = links(page.html);
      assert.deepEqual(internal, links(page.original), 'Internal link drift');
      const sourceIds = page.report.comparison.flatMap(c => c.sources).filter(id => id !== 'baseline');
      if (approval.overlay) assert(sourceIds.includes(approval.overlay.citation), 'Missing port citation');
      batch.checkFindings(approval.row, plan.findings[route], sourceIds);
      page.report.findings = plan.findings[route];
      page.report.internalLinksChecked = internal.length;
      page.report.priority = approval.row.priority;
      page.report.inventoryStatus = approval.row.status;
    }
    pages.set(route, page);
  }
  if (plan.review) checks.checkRepetition([...pages.values()].flatMap(p => p.report.comparison.flatMap(c => c.after)));
  const parent = external(path.dirname(path.resolve(dest)));
  const temp = fs.mkdtempSync(path.join(parent, 'rehearsal-'));
  try {
    for (const [route, page] of pages) {
      const file = path.join(temp, route.slice(1), 'index.html');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, page.original, { flag: 'wx' });
      const before = sha(fs.readFileSync(file));
      fs.writeFileSync(file, page.html);
      const candidate = fs.readFileSync(file, 'utf8');
      assert.equal(sha(candidate), page.report.preview);
      assert.notEqual(before, page.report.preview);
      fs.writeFileSync(file, restore(candidate, page.edits, before));
      const restored = sha(fs.readFileSync(file));
      assert.equal(before, restored);
      rollback.push({ route, before, preview: page.report.preview, restored });
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  writePreview(dest, pages);
  check();
  return { baseline: manifest.baseline, sitemapSHA256: manifest.sitemapSHA256, rollback,
    pages: [...pages.values()].map(p => p.report) };
}
if (require.main === module) console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
module.exports = { applyEdits, restore, replaceText, checkSource, groups, renderReplacement, run };
