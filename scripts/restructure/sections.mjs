// Page count and page list for each of the 6 sections + Reference after the restructure.
// Generated from page-plan.mjs, so it always matches the redirect map.
//
//   node scripts/restructure/sections.mjs   # writes out/sections.md
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_TO_EXAMPLES, PLAN } from './page-plan.mjs';

const here = new URL('.', import.meta.url).pathname;
const inv = JSON.parse(readFileSync(join(here, 'url-inventory.json'), 'utf8'));
mkdirSync(join(here, 'out'), { recursive: true });

// Top folder after the restructure -> one of the 7 sidebar parts. Nothing else exists.
const SECTION_OF = {
  index: 'Start', 'get-started': 'Start', compare: 'Start',
  build: 'Build',
  serve: 'Serve & operate',
  client: 'Client (TypeScript)',
  testing: 'Test & evaluate',
  examples: 'Examples',
  reference: 'Reference', troubleshooting: 'Reference', glossary: 'Reference', project: 'Reference',
};
const ORDER = ['Start', 'Build', 'Serve & operate', 'Client (TypeScript)', 'Test & evaluate', 'Examples', 'Reference'];

// Pages after the restructure, each with the old pages folded into it.
const pages = new Map(); // newId -> { title, from: oldId, merged: [oldId#anchor] }
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  if (p.action === 'keep' || p.action === 'move') pages.set(p.action === 'keep' ? d.id : p.to, { title: d.title, from: d.id, merged: [] });
}
for (const b of inv.build) pages.set(BUILD_TO_EXAMPLES[b.id], { title: b.title, from: `/build/${b.id}`, merged: [] });
for (const d of inv.docs) {
  const p = PLAN[d.id];
  if (p?.action === 'merge') pages.get(p.to)?.merged.push(`${d.id}${p.anchor ? ' → #' + p.anchor : ''}`);
}

const bySection = Object.fromEntries(ORDER.map((s) => [s, []]));
for (const [id, page] of pages) {
  const top = id.split('/')[0];
  const section = SECTION_OF[top];
  if (!section) throw new Error(`no section for ${id}`);
  bySection[section].push({ id, ...page });
}

const allIds = [...pages.keys()];
const groupOf = (id) => {
  if (id === 'index') return '';
  if (allIds.some((o) => o.startsWith(id + '/')) && id.includes('/')) return id; // a group's own landing page
  const parts = id.split('/');
  if (['troubleshooting', 'glossary', 'project', 'compare'].includes(parts[0])) return parts[0];
  return parts.length > 2 ? parts.slice(0, -1).join('/') : parts[0];
};

const lines = [];
const total = [...pages.keys()].length;
lines.push('# 6টা section + Reference: কোনটায় কয়টা পাতা', '');
lines.push('> `page-plan.mjs` থেকে তৈরি (`node scripts/restructure/sections.mjs`)। Plan বদলালে আবার চালান।', '');
// Today's pages per new section: every old page counts where its content ends up.
const sectionOfId = (id) => SECTION_OF[id.split('/')[0]];
const today = Object.fromEntries(ORDER.map((s) => [s, 0]));
const deleted = Object.fromEntries(ORDER.map((s) => [s, 0]));
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  const dest = p.action === 'keep' ? d.id : p.to;
  today[sectionOfId(dest)]++;
  if (p.action === 'delete') deleted[sectionOfId(dest)]++;
}
today.Examples += inv.build.length; // the /build pages
lines.push('| # | Section | আজ | merge হয়ে মিশছে | মোছা | শেষে থাকবে |', '|---|---|---|---|---|---|');
let tT = 0, tM = 0, tD = 0;
ORDER.forEach((s, i) => {
  const ps = bySection[s];
  const merged = ps.reduce((n, p) => n + p.merged.length, 0);
  tT += today[s]; tM += merged; tD += deleted[s];
  lines.push(`| ${i < 6 ? i + 1 : '—'} | **${s}** | ${today[s]} | −${merged} | ${deleted[s] ? '−' + deleted[s] : '0'} | **${ps.length}** |`);
});
lines.push(`| | **মোট** | ${tT} | −${tM} | −${tD} | **${total}** |`, '');
lines.push(`আজ docs-এ ${inv.docs.length}টা পাতা + /build-এ ${inv.build.length}টা = ${inv.docs.length + inv.build.length}।`, '');
lines.push(
  '**খোলা সিদ্ধান্ত:** Compare (Start-এ) আর Glossary, Project, Troubleshooting (Reference-এ) এখনো পুরনো URL-এ আছে: `/docs/compare`, `/docs/glossary`, `/docs/project`, `/docs/troubleshooting`। "Folder = section = URL" নিয়ম পুরো মানতে হলে এগুলো `/docs/get-started/compare/...` আর `/docs/reference/glossary/...` ইত্যাদিতে সরবে, তাতে আরও ৩৬টা পাতার redirect লাগবে। না সরালে sidebar-এ ঠিক জায়গায় দেখাবে, শুধু URL আলাদা থাকবে।',
  '',
);

for (const s of ORDER) {
  const ps = bySection[s].sort((a, b) => a.id.localeCompare(b.id));
  lines.push(`## ${s} (${ps.length})`, '');
  const groups = {};
  for (const p of ps) (groups[groupOf(p.id)] ??= []).push(p);
  for (const [g, list] of Object.entries(groups)) {
    lines.push(`**/docs${g ? '/' + g : ''}** (${list.length})`, '');
    for (const p of list) {
      const moved = p.from !== p.id ? ` · আগে: \`${p.from}\`` : '';
      lines.push(`- \`${p.id === 'index' ? '/docs' : p.id}\` — ${p.title}${moved}`);
      for (const m of p.merged) lines.push(`  - ⤷ merge: \`${m}\``);
    }
    lines.push('');
  }
}

writeFileSync(join(here, 'out', 'sections.md'), lines.join('\n'));
console.log(Object.fromEntries(ORDER.map((s) => [s, bySection[s].length])), 'total', total);
