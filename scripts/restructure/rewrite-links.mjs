// Rewrite internal links that point at retired /docs and /build URLs to their final URL.
// Uses the proposed redirect map (out/redirects.proposed.json + out/_redirects.proposed), so a link
// lands where its redirect would send it, without the extra hop.
//   node scripts/restructure/rewrite-links.mjs           -> dry run, prints counts
//   node scripts/restructure/rewrite-links.mjs --write   -> rewrites files
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = join(ROOT, 'scripts/restructure/out');
const write = process.argv.includes('--write');

const map = new Map(Object.entries(JSON.parse(readFileSync(join(OUT, 'redirects.proposed.json'), 'utf8'))));
for (const line of readFileSync(join(OUT, '_redirects.proposed'), 'utf8').split('\n')) {
  const [from, to] = line.trim().split(/\s+/);
  if (!from || from.startsWith('#') || !to) continue;
  if (!map.has(from)) map.set(from, to);
}

const DIRS = ['src/content', 'src/pages', 'src/components', 'src/lib', 'src/layouts', 'src/scripts'];
const EXT = new Set(['.md', '.mdx', '.ts', '.astro', '.mjs', '.js']);
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (EXT.has(extname(n))) files.push(p);
  }
};
for (const d of DIRS) walk(join(ROOT, d));

// Resolve a path (no host, no fragment) to its final URL, following the map if needed.
function resolve(path) {
  let cur = path, seen = 0;
  while (map.has(cur) && seen++ < 5) cur = map.get(cur);
  return cur === path ? null : cur;
}

// Combine the link's own fragment with the target: keep the link's fragment when the page
// was only moved (target has no anchor); a merge anchor wins otherwise.
function join2(target, frag) {
  if (!frag) return target;
  return target.includes('#') ? target : target + frag;
}

const URL_RE = /(?<![A-Za-z0-9_.-])(https:\/\/10xgraph\.com)?(\/(?:docs|build)(?:\/[A-Za-z0-9._-]+)*\/?)(#[A-Za-z0-9._-]+)?/g;
const DOC_FN_RE = /\bdoc\('([A-Za-z0-9._/-]*)'\)/g; // llms*.ts helper: doc('id')

let changed = 0, links = 0;
const unresolved = new Map();
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  let out = src.replace(URL_RE, (m, host = '', path, frag = '') => {
    const clean = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
    const t = resolve(clean);
    if (!t) return m;
    links++;
    return host + join2(t, frag);
  });
  out = out.replace(DOC_FN_RE, (m, id) => {
    const t = resolve(id ? `/docs/${id}` : '/docs');
    if (!t) return m;
    links++;
    const [p, frag] = t.split('#');
    const newId = p.replace(/^\/docs\/?/, '');
    return frag ? `doc('${newId}') + '#${frag}'` : `doc('${newId}')`;
  });
  if (out !== src) {
    changed++;
    if (write) writeFileSync(f, out);
  }
}
console.log({ files: files.length, changedFiles: changed, linksRewritten: links, write });
