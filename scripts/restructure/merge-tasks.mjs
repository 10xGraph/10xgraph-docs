// One task per owner page that receives merged pages: final path, sources, anchors, and every H2
// of every source (the checklist that proves nothing was dropped).
//
//   node scripts/restructure/merge-tasks.mjs   # writes out/merge-tasks.json and out/merge-checklist.md
//
// Run it BEFORE apply-structure.mjs: it reads the source files at their old paths.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLAN } from './page-plan.mjs';

const here = new URL('.', import.meta.url).pathname;
const root = join(here, '../..');
const inv = JSON.parse(readFileSync(join(here, 'url-inventory.json'), 'utf8'));
const byId = Object.fromEntries(inv.docs.map((d) => [d.id, d]));

// Final ids, to know which ones are group landings (stored as <id>/index.*).
const finalIds = new Set();
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  if (p.action === 'keep') finalIds.add(d.id);
  if (p.action === 'move') finalIds.add(p.to);
}
const isLanding = (id) => id === 'index' || [...finalIds].some((o) => o.startsWith(id + '/'));
export const finalFile = (id, ext) => `src/content/docs/${id === 'index' ? 'index' : isLanding(id) ? id + '/index' : id}.${ext}`;

const h2s = (file) =>
  readFileSync(join(root, file), 'utf8')
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .filter((l) => /^##\s/.test(l))
    .map((l) => l.replace(/^##\s+/, '').trim());

// Owner of each final id: the page kept or moved there.
const ownerOf = {};
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  if (p.action === 'keep') ownerOf[d.id] = d;
  if (p.action === 'move') ownerOf[p.to] = d;
}

const tasks = {};
for (const d of inv.docs) {
  const p = PLAN[d.id];
  if (p?.action !== 'merge') continue;
  const owner = ownerOf[p.to];
  const ext = owner.file.endsWith('.mdx') ? 'mdx' : 'md';
  const t = (tasks[p.to] ??= {
    target: p.to,
    url: p.to === 'index' ? '/docs' : `/docs/${p.to}`,
    ownerOldFile: owner.file,
    finalFile: finalFile(p.to, ext),
    ownerTitle: owner.title,
    sources: [],
  });
  if (!existsSync(join(root, d.file))) throw new Error(`missing ${d.file}`);
  t.sources.push({ id: d.id, file: d.file, title: d.title, anchor: p.anchor, h2: h2s(d.file), note: p.note ?? '' });
}

writeFileSync(join(here, 'out', 'merge-tasks.json'), JSON.stringify(Object.values(tasks), null, 2) + '\n');
const md = ['# Merge checklist', '', 'Every H2 below must still be covered in the target page after the merge.', ''];
for (const t of Object.values(tasks)) {
  md.push(`## ${t.url}  (${t.finalFile})`, '');
  for (const s of t.sources) {
    md.push(`- [ ] \`${s.file}\` → \`#${s.anchor}\` — ${s.title}`);
    for (const h of s.h2) md.push(`  - [ ] ${h}`);
  }
  md.push('');
}
writeFileSync(join(here, 'out', 'merge-checklist.md'), md.join('\n'));
console.log('merge targets:', Object.keys(tasks).length, 'sources:', Object.values(tasks).reduce((n, t) => n + t.sources.length, 0));
