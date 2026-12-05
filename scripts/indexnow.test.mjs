import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedUrls, snapshot, submitUrls } from './indexnow.mjs';

const site = 'https://10xgraph.com';

test('snapshot tracks only sitemap HTML and finds additions, changes and removals', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'indexnow-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = `${site}/`;
  const doc = `${site}/docs/example`;
  const removed = `${site}/removed`;
  await mkdir(join(dir, 'docs'));
  await writeFile(join(dir, 'sitemap-0.xml'), `<urlset><loc>${root}</loc></urlset>`);
  await writeFile(join(dir, 'sitemap-1.xml'), `<urlset><loc>${doc}</loc></urlset>`);
  await writeFile(join(dir, 'index.html'), '<h1>Home</h1>');
  await writeFile(join(dir, 'docs', 'example.html'), '<h1>Example</h1>');
  await writeFile(join(dir, 'search.html'), '<meta name="robots" content="noindex">');
  const first = await snapshot(dir);
  assert.deepEqual(Object.keys(first).sort(), [root, doc]);
  assert.deepEqual(changedUrls(first, null, [doc, doc, removed]), [doc]);
  assert.deepEqual(changedUrls(first, first), []);
  await writeFile(join(dir, 'docs', 'example.html'), '<h1>Updated</h1>');
  const second = await snapshot(dir);
  assert.deepEqual(changedUrls(second, { [doc]: first[doc], [removed]: 'old' }), [
    root, doc, removed,
  ]);
});

test('verifies the public key, submits URLs and accepts HTTP 202', async () => {
  const calls = [];
  await submitUrls([`${site}/docs`], async (url, options) => {
    calls.push({ url, options });
    if (calls.length === 1) return new Response(new URL(url).pathname.slice(1, -4));
    return new Response(null, { status: 202 });
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://api.indexnow.org/indexnow');
  assert.equal(calls[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    host: '10xgraph.com',
    key: new URL(calls[0].url).pathname.slice(1, -4),
    keyLocation: calls[0].url,
    urlList: [`${site}/docs`],
  });
});

test('rejects foreign URLs and surfaces a submission failure', async () => {
  const request = async (url) => url.startsWith(site)
    ? new Response(new URL(url).pathname.slice(1, -4))
    : new Response(null, { status: 429 });
  await assert.rejects(submitUrls(['https://example.com/docs'], request), /Unexpected IndexNow URL/);
  await assert.rejects(submitUrls([`${site}/docs`], request), /HTTP 429/);
});
