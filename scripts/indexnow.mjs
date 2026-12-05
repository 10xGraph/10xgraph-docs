import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const origin = 'https://10xgraph.com';
// IndexNow proves ownership with this public token, served by Cloudflare Pages.
const key = '7671a3fd4b194c137e3b8e234d1cbd6f';
const keyLocation = `${origin}/${key}.txt`;

function siteUrl(value) {
  const url = new URL(value);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash) {
    throw new Error(`Unexpected IndexNow URL: ${value}`);
  }
  return url;
}

export async function snapshot(dir) {
  const sitemaps = (await readdir(dir)).filter((name) => /^sitemap-\d+\.xml$/.test(name));
  const hashes = {};
  for (const sitemap of sitemaps) {
    const xml = await readFile(join(dir, sitemap), 'utf8');
    for (const [, value] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const url = siteUrl(value);
      const page = decodeURIComponent(url.pathname).replace(/^\/|\/$/g, '');
      const html = await readFile(join(dir, `${page || 'index'}.html`));
      hashes[url.href] = createHash('sha256').update(html).digest('hex');
    }
  }
  if (!Object.keys(hashes).length) throw new Error('No canonical URLs found in the built sitemap');
  return hashes;
}

export function changedUrls(current, previous, seed = []) {
  if (previous === null) {
    return [...new Set(seed)].filter((url) => Object.hasOwn(current, url)).sort();
  }
  return [...new Set([...Object.keys(current), ...Object.keys(previous)])]
    .filter((url) => current[url] !== previous[url])
    .sort();
}

export async function submitUrls(urls, request = fetch) {
  if (!urls.length) return;
  const urlList = urls.map((url) => siteUrl(url).href);
  // Wait briefly for Cloudflare to serve the newly deployed asset at the custom domain.
  for (let attempt = 1; ; attempt++) {
    try {
      const proof = await request(keyLocation, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (proof.ok && (await proof.text()).trim() === key) break;
    } catch (error) {
      if (attempt === 5) throw new Error('Could not fetch the live IndexNow verification file', { cause: error });
    }
    if (attempt === 5) throw new Error('The deployed IndexNow verification file is not live');
    await delay(4000);
  }
  for (let i = 0; i < urlList.length; i += 10000) {
    const batch = urlList.slice(i, i + 10000);
    const response = await request('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(origin).hostname, key, keyLocation, urlList: batch }),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200 && response.status !== 202) {
      throw new Error(`IndexNow rejected the batch (HTTP ${response.status})`);
    }
    console.log(`IndexNow accepted ${batch.length} URLs (HTTP ${response.status}).`);
  }
}

async function main() {
  const [command, currentFile, previousFile] = process.argv.slice(2);
  if (command === 'snapshot' && currentFile) {
    await writeFile(currentFile, JSON.stringify(await snapshot('dist')));
  } else if (command === 'submit' && currentFile && previousFile) {
    const current = JSON.parse(await readFile(currentFile, 'utf8'));
    const previous = await readFile(previousFile, 'utf8').then(JSON.parse, (error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const seed = previous === null
      ? (await readFile(new URL('./indexnow-pr45.txt', import.meta.url), 'utf8')).trim().split(/\r?\n/)
      : [];
    const urls = changedUrls(current, previous, seed);
    if (previous === null && !urls.length) throw new Error('No PR #45 seed URLs match the deployed sitemap');
    if (!urls.length) console.log('No canonical URL changes to submit.');
    await submitUrls(urls);
  } else {
    throw new Error('Usage: indexnow.mjs snapshot <current> | submit <current> <previous>');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
