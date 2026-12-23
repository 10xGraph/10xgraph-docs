// Mechanical part of the restructure: move files and set each page's section. Merges are done
// separately (merge-tasks.json); merge sources stay in place, with the section of their target,
// until their content is merged and they are deleted.
//
//   node scripts/restructure/apply-structure.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BUILD_TO_EXAMPLES, PLAN } from './page-plan.mjs';

const here = new URL('.', import.meta.url).pathname;
const root = join(here, '../..');
const inv = JSON.parse(readFileSync(join(here, 'url-inventory.json'), 'utf8'));

const SECTION_OF = {
  index: 'Start', 'get-started': 'Start', compare: 'Start',
  build: 'Build', serve: 'Serve & operate', client: 'Client', testing: 'Test & evaluate', examples: 'Examples',
  reference: 'Reference', troubleshooting: 'Reference', glossary: 'Reference', project: 'Reference',
};
const GROUP_OF = (id) => {
  const [top, sub] = id.split('/');
  if (top === 'serve') return { security: 'Security', data: 'Data and state', jobs: 'Background jobs', observability: 'Observability', deploy: 'Deploy', platform: 'Platform' }[sub] ?? 'Run and call';
  if (top === 'build' && sub === 'prebuilt') return 'Prebuilt agents';
  if (top === 'compare') return 'Compare';
  if (['troubleshooting', 'glossary', 'project'].includes(top)) return top[0].toUpperCase() + top.slice(1);
  return null; // keep the page's own group
};

const finalIds = new Set();
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  if (p.action === 'keep') finalIds.add(d.id);
  if (p.action === 'move') finalIds.add(p.to);
}
for (const [k, v] of Object.entries(BUILD_TO_EXAMPLES)) if (k !== 'index') finalIds.add(v);
const isLanding = (id) => id === 'index' || [...finalIds].some((o) => o.startsWith(id + '/'));
const finalFile = (id, ext) => `src/content/docs/${id === 'index' ? 'index' : isLanding(id) ? id + '/index' : id}.${ext}`;

const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
const gitMv = (from, to) => {
  if (from === to) return;
  mkdirSync(dirname(join(root, to)), { recursive: true });
  git('mv', from, to);
};

function setFrontmatter(file, section, group) {
  const path = join(root, file);
  let s = readFileSync(path, 'utf8');
  const m = s.match(/^---\n([\s\S]*?)\n---/);
  if (!m) throw new Error(`no frontmatter: ${file}`);
  let fm = m[1];
  fm = /^section:.*$/m.test(fm) ? fm.replace(/^section:.*$/m, `section: "${section}"`) : `${fm}\nsection: "${section}"`;
  if (group) fm = /^group:.*$/m.test(fm) ? fm.replace(/^group:.*$/m, `group: "${group}"`) : `${fm}\ngroup: "${group}"`;
  s = `---\n${fm}\n---` + s.slice(m[0].length);
  writeFileSync(path, s);
}

let moved = 0, sections = 0;
for (const d of inv.docs) {
  const p = PLAN[d.id] ?? { action: 'keep' };
  const ext = d.file.endsWith('.mdx') ? 'mdx' : 'md';
  if (p.action === 'keep' || p.action === 'move') {
    const id = p.action === 'keep' ? d.id : p.to;
    const to = finalFile(id, ext);
    if (to !== d.file) { gitMv(d.file, to); moved++; }
    setFrontmatter(to, SECTION_OF[id.split('/')[0]], GROUP_OF(id)); sections++;
  } else {
    // merge source or deleted page: give it its target's section so the site still builds meanwhile
    if (existsSync(join(root, d.file))) { setFrontmatter(d.file, SECTION_OF[p.to.split('/')[0]], null); sections++; }
  }
}
for (const b of inv.build) {
  const to = finalFile(BUILD_TO_EXAMPLES[b.id], b.file.endsWith('.mdx') ? 'mdx' : 'md');
  gitMv(b.file, to); moved++;
  setFrontmatter(to, 'Examples', 'Complete apps'); sections++;
}
console.log({ moved, sectionsSet: sections });
