'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const {
  approvalHash, approvedFields, isCanonicalArticle, recommendationTargets,
} = require('../../scripts/lib/blogRecommendations');

const root = path.join(__dirname, '../..');
const commit = process.argv[2];
assert.match(commit || '', /^[0-9a-f]{40}$/, 'Supply the full independently approved publication commit');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const atCommit = (file) => git('show', commit + ':' + file);
const tree = git('rev-parse', commit + '^{tree}').trim();
const corrections = JSON.parse(atCommit('data/blog-article-corrections.json'));
const meta = JSON.parse(atCommit('data/blog-body-overrides/meta.json'));
const redirects = JSON.parse(atCommit('data/blog-canonical-clusters.json'));
const pages = new Map(git('ls-tree', '-r', '--name-only', commit, '--', 'blog').trim().split('\n')
  .flatMap((file) => {
    const slug = file.match(/^blog\/([a-z0-9-]+)\/index\.html$/)?.[1];
    return slug ? [[slug, atCommit(file)]] : [];
  }));
const slugs = [...pages.keys()].filter((slug) => isCanonicalArticle(slug, pages.get(slug))).sort();
const ids = new Map(slugs.map((slug, index) => [slug, index]));

function targetId(slug) {
  if (ids.has(slug)) return ids.get(slug);
  const stub = pages.get(slug) || '';
  const dest = stub.match(/<link rel="canonical" href="https:\/\/seadays\.app\/blog\/([a-z0-9-]+)\/"/)?.[1];
  assert.ok(ids.has(dest) && stub.includes('<meta http-equiv="refresh" content="0;url=/blog/' + dest + '/">'),
    'Unresolved reviewed target ' + slug);
  if (redirects[slug]) assert.equal(redirects[slug], dest, 'Conflicting redirect for ' + slug);
  return ids.get(dest);
}

const articles = slugs.map((slug) => recommendationTargets(pages.get(slug)).map((group) => group.map(targetId)));
const approvals = Object.fromEntries(slugs.flatMap((slug) => {
  const fields = approvedFields(slug, corrections, meta);
  return fields.title ? [[slug, approvalHash(fields)]] : [];
}));
const snapshot = JSON.stringify({ version: 1, publication: { commit, tree }, slugs, articles, approvals }, null, 2);
// Keep each page's three ordered lists on one line.
process.stdout.write(snapshot.replace(/"articles": \[[\s\S]*?\n  \],/,
  () => '"articles": [\n' + articles.map((row) => '    ' + JSON.stringify(row)).join(',\n') + '\n  ],') + '\n');
