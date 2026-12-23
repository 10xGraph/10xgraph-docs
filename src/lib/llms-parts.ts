import { DOC_SECTIONS, SECTION_INFO, SITE, type DocSection } from './site';
import { DEFINITION, FEEDBACK_TEXT } from './ai-facts';
import { absolute, type Doc } from './content';

// Split of /llms-full.txt: one file per docs section, one per sidebar group, and one for the blog.

export const groupSlug = (group: string) => group.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const sectionPartPath = (section: DocSection) => `/llms-full/${SECTION_INFO[section].slug}.txt`;
export const groupPartPath = (section: DocSection, group: string) => `/llms-full/${SECTION_INFO[section].slug}/${groupSlug(group)}.txt`;

// Sidebar groups of a section, in sidebar order (docs come sorted).
export function sectionGroups(docs: Doc[], section: DocSection): string[] {
  const groups: string[] = [];
  for (const d of docs) if (d.data.section === section && d.data.group && !groups.includes(d.data.group)) groups.push(d.data.group);
  return groups;
}

export function renderPart(label: string, blurb: string, entries: string[]): Response {
  const header = [
    `# ${SITE.name} docs: ${label}`,
    '',
    `> ${DEFINITION}`,
    '',
    blurb,
    '',
    `This file is one part of the full content. The index of all parts and pages is ${absolute('/llms.txt')}. Every page is also available on its own as markdown: add .md to its URL.`,
    '',
  ].join('\n');
  const body = [header, ...entries, `## Feedback\n\n${FEEDBACK_TEXT}\n`].join('\n---\n\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

export { DOC_SECTIONS };
