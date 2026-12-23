// Freeze every URL the site serves today, so the restructure can prove none of them breaks.
// Reads content files and redirect sources directly (no build needed).
// Output: scripts/restructure/url-inventory.json
//
//   node scripts/restructure/inventory.mjs
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const at = (p) => join(root, p);

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function frontmatter(file) {
  const m = readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return out;
}

// Astro's glob loader drops a trailing /index from ids (get-started/index.md -> get-started).
const idOf = (base, file) => relative(base, file).replace(/\.mdx?$/, '').replace(/\/index$/, '');

function collection(name, hrefOf) {
  const base = at(`src/content/${name}`);
  return walk(base)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const id = idOf(base, f);
      const fm = frontmatter(f);
      return {
        id,
        file: relative(root, f),
        url: hrefOf(id),
        md: `/${name}/${id}.md`,
        title: fm.title ?? '',
        section: fm.section ?? null,
        group: fm.group ?? null,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

const docs = collection('docs', (id) => (id === 'index' ? '/docs' : `/docs/${id}`));
const build = collection('build', (id) => `/build/${id}`);
const blog = collection('blog', (id) => `/blog/${id}`);

// Section landing pages (/docs/<slug>), from SECTION_INFO in src/lib/site.ts.
const site = readFileSync(at('src/lib/site.ts'), 'utf8');
const sectionLandings = [...site.matchAll(/^\s*'?([A-Za-z ]+?)'?: \{ slug: '([a-z-]+)'/gm)].map(([, section, slug]) => ({
  section,
  url: `/docs/${slug}`,
}));

// Redirect sources already live: src/redirects.json and public/_redirects.
const redirectsJson = JSON.parse(readFileSync(at('src/redirects.json'), 'utf8'));
const publicRedirects = readFileSync(at('public/_redirects'), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [from, to, code] = l.split(/\s+/);
    return { from, to, code: Number(code) || 301 };
  });

const staticPages = [
  '/', '/build', '/blog', '/blog/archive', '/changelog', '/maintainers', '/search', '/docs/map',
  '/llms.txt', '/llms-full.txt', '/prompt.md', '/skill.md', '/rss.xml', '/changelog.xml', '/robots.txt',
  '/.well-known/ai-catalog.json', '/.well-known/ard.json',
];

const inventory = {
  generated: new Date().toISOString().slice(0, 10),
  counts: {
    docs: docs.length,
    build: build.length,
    blog: blog.length,
    sectionLandings: sectionLandings.length,
    redirectsJson: Object.keys(redirectsJson).length,
    publicRedirects: publicRedirects.length,
  },
  docs,
  build,
  blog,
  sectionLandings,
  staticPages,
  redirectsJson,
  publicRedirects,
};

writeFileSync(at('scripts/restructure/url-inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
console.log('url-inventory.json', inventory.counts);
