// Build and check the redirect map for the docs restructure. Changes no site file.
//
//   node scripts/restructure/inventory.mjs   # freeze today's URLs first
//   node scripts/restructure/build-map.mjs   # write the proposed map, exit 1 on any problem
//
// Inputs:  url-inventory.json (today's URLs), page-plan.mjs (where every page goes)
// Outputs (all in scripts/restructure/out/):
//   redirect-map.csv           one row per changed URL, HTML and .md
//   redirects.proposed.json    src/redirects.json after the restructure (old entries re-pointed + new ones)
//   _redirects.proposed        public/_redirects with every target re-pointed
//   review.md                  pages marked for a human look, and the counts
//
// Checks: every docs page has a decision; every target exists after the restructure; no redirect
// points at a URL that itself redirects (no chains); no loops; no live page is redirected away.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_TO_EXAMPLES, KEEP_FOLDERS, LANDINGS, PLAN } from './page-plan.mjs';

const here = new URL('.', import.meta.url).pathname;
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const inv = JSON.parse(readFileSync(join(here, 'url-inventory.json'), 'utf8'));

const problems = [];
const docUrl = (id) => (id === 'index' ? '/docs' : `/docs/${id}`);
const docMd = (id) => `/docs/${id}.md`;
const strip = (u) => u.replace(/[#?].*$/, '').replace(/\.html$/, '').replace(/\/$/, '') || '/';

// 1. Decide every docs page.
const decisions = new Map();
for (const d of inv.docs) {
  let dec = PLAN[d.id];
  if (!dec && KEEP_FOLDERS.some((f) => d.id === f || d.id.startsWith(`${f}/`))) dec = { action: 'keep' };
  if (!dec && d.id === 'index') dec = { action: 'keep' };
  if (!dec) { problems.push(`no decision for docs page: ${d.id}`); continue; }
  decisions.set(d.id, { ...dec, to: dec.action === 'keep' ? d.id : dec.to, title: d.title });
}
for (const id of Object.keys(PLAN)) if (!inv.docs.some((d) => d.id === id)) problems.push(`plan lists a page that does not exist: ${id}`);

// 2. The page set after the restructure (ids that are kept or moved, plus examples from /build).
const after = new Set();
for (const [, dec] of decisions) if (dec.action === 'keep' || dec.action === 'move') after.add(dec.to);
for (const [id, to] of Object.entries(BUILD_TO_EXAMPLES)) if (id !== 'index') after.add(to);
for (const [id, dec] of decisions) {
  if ((dec.action === 'merge' || dec.action === 'delete') && !after.has(dec.to)) problems.push(`${id}: target ${dec.to} does not exist after the restructure`);
}
const movedTwice = [...decisions].filter(([, d]) => d.action !== 'merge' && d.action !== 'delete').map(([, d]) => d.to);
for (const t of new Set(movedTwice)) if (movedTwice.filter((x) => x === t).length > 1) problems.push(`two pages move to the same id: ${t}`);

const afterUrls = new Set([...after].map(docUrl));
const afterMd = new Set([...after].map(docMd));
const liveElsewhere = new Set([...inv.staticPages.filter((p) => p !== '/build'), ...inv.blog.map((b) => b.url), ...inv.blog.map((b) => b.md)]);
const exists = (u) => afterUrls.has(strip(u)) || afterMd.has(u.replace(/#.*$/, '')) || liveElsewhere.has(strip(u)) || !strip(u).startsWith('/docs') && !strip(u).startsWith('/build');

// 3. New redirects from the restructure.
const rows = []; // [from, to, action, kind, review, note]
const add = (from, to, action, kind, review = false, note = '') => rows.push({ from, to, action, kind, review, note });
for (const d of inv.docs) {
  const dec = decisions.get(d.id);
  if (!dec || dec.action === 'keep') continue;
  const anchor = dec.anchor ? `#${dec.anchor}` : '';
  add(d.url, docUrl(dec.to) + anchor, dec.action, 'page', !!dec.review, dec.note ?? '');
  add(d.md, docMd(dec.to), dec.action, 'markdown', !!dec.review, '');
}
for (const [from, to] of Object.entries(LANDINGS)) {
  if (!rows.some((r) => r.from === from)) add(from, to, 'move', 'section landing');
}
for (const b of [{ id: 'index', url: '/build', md: null }, ...inv.build]) {
  const to = BUILD_TO_EXAMPLES[b.id];
  if (!to) { problems.push(`no decision for /build page: ${b.id}`); continue; }
  add(b.url, docUrl(to), 'move', b.id === 'index' ? 'section landing' : 'page');
  if (b.md) add(b.md, docMd(to), 'move', 'markdown');
}
const newMap = new Map(rows.map((r) => [r.from, r.to]));
for (const r of rows) {
  if (afterUrls.has(strip(r.from)) || afterMd.has(r.from)) problems.push(`redirect would hide a live page: ${r.from}`);
  if (!exists(r.to)) problems.push(`target missing after restructure: ${r.from} -> ${r.to}`);
}

// 4. Re-point existing redirects so nothing chains through a URL that now redirects.
const resolve = (target) => {
  const hash = target.includes('#') ? target.slice(target.indexOf('#')) : '';
  let path = target.replace(/#.*$/, '');
  const seen = new Set();
  while (newMap.has(strip(path)) || newMap.has(path)) {
    if (seen.has(path)) { problems.push(`redirect loop at ${path}`); break; }
    seen.add(path);
    const next = newMap.get(path) ?? newMap.get(strip(path));
    // Keep the old anchor only if the new target has none.
    if (next.includes('#')) return next;
    path = next;
  }
  return path + hash;
};
let repointedJson = 0;
const proposedJson = {};
for (const [from, to] of Object.entries(inv.redirectsJson)) {
  const r = resolve(to);
  if (r !== to) repointedJson++;
  proposedJson[from] = r;
}
for (const r of rows) if (!(r.from in proposedJson)) proposedJson[r.from] = r.to;

let repointedPublic = 0;
const publicLines = readFileSync(join(here, '../../public/_redirects'), 'utf8').split('\n').map((line) => {
  const t = line.trim();
  if (!t || t.startsWith('#')) return line;
  const [from, to, code] = t.split(/\s+/);
  const r = resolve(to);
  if (r !== to) repointedPublic++;
  return [from, r, code].filter(Boolean).join(' ');
});

// 5. Final checks over everything that will be live.
const allRedirects = [
  ...Object.entries(proposedJson).map(([from, to]) => ({ from, to, src: 'redirects.json' })),
  ...publicLines.filter((l) => l.trim() && !l.trim().startsWith('#')).map((l) => { const [from, to] = l.trim().split(/\s+/); return { from, to, src: '_redirects' }; }),
];
const sources = new Set(allRedirects.map((r) => strip(r.from)));
for (const r of allRedirects) {
  if (afterUrls.has(strip(r.from)) || afterMd.has(r.from)) problems.push(`old redirect would hide a new page: ${r.from} (${r.src})`);
  if (sources.has(strip(r.to)) && strip(r.to) !== strip(r.from)) problems.push(`chain: ${r.from} -> ${r.to} (${r.src})`);
  if (!exists(r.to)) problems.push(`dead target: ${r.from} -> ${r.to} (${r.src})`);
}

// 6. Write outputs.
const csvCell = (s) => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
writeFileSync(join(out, 'redirect-map.csv'), ['old,new,action,kind,review,note', ...rows.map((r) => [r.from, r.to, r.action, r.kind, r.review ? 'yes' : '', r.note].map(csvCell).join(','))].join('\n') + '\n');
writeFileSync(join(out, 'redirects.proposed.json'), JSON.stringify(proposedJson, null, 2) + '\n');
writeFileSync(join(out, '_redirects.proposed'), publicLines.join('\n'));

const count = (a) => [...decisions.values()].filter((d) => d.action === a).length;
const reviews = [...decisions].filter(([, d]) => d.review);
const summary = {
  docsPages: inv.docs.length,
  keep: count('keep'), move: count('move'), merge: count('merge'), delete: count('delete'),
  pagesAfter: after.size,
  newRedirects: rows.length,
  existingRedirectsJsonRepointed: repointedJson,
  publicRedirectsRepointed: repointedPublic,
  needsReview: reviews.length,
  problems: problems.length,
};
writeFileSync(join(out, 'review.md'), [
  '# Redirect map: summary and review list', '',
  '```json', JSON.stringify(summary, null, 2), '```', '',
  '## Pages marked for review', '',
  '| Page | Action | Goes to | Note |', '|---|---|---|---|',
  ...reviews.map(([id, d]) => `| ${id} | ${d.action} | ${d.to}${d.anchor ? '#' + d.anchor : ''} | ${d.note ?? ''} |`), '',
  '## Problems', '', ...(problems.length ? problems.map((p) => `- ${p}`) : ['None.']), '',
].join('\n'));

console.log(summary);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
