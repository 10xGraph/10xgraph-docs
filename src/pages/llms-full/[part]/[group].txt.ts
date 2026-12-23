import type { APIRoute, GetStaticPaths } from 'astro';
import { SECTION_INFO, type DocSection } from '../../../lib/site';
import { docHref, getDocs, toMarkdown } from '../../../lib/content';
import { DOC_SECTIONS, groupSlug, renderPart, sectionGroups } from '../../../lib/llms-parts';

// One file per sidebar group (/llms-full/<section-slug>/<group-slug>.txt), for sections too large to load whole.
export const getStaticPaths: GetStaticPaths = async () => {
  const docs = await getDocs();
  return DOC_SECTIONS.flatMap((section) =>
    sectionGroups(docs, section).map((group) => ({
      params: { part: SECTION_INFO[section].slug, group: groupSlug(group) },
      props: { section, group },
    })),
  );
};

export const GET: APIRoute = async ({ props }) => {
  const section = props.section as DocSection;
  const group = props.group as string;
  const docs = (await getDocs()).filter((d) => d.data.section === section && d.data.group === group);
  return renderPart(`${section}: ${group}`, `The "${group}" pages of ${section}. ${SECTION_INFO[section].blurb}`, docs.map((d) => toMarkdown(d, docHref(d.id))));
};
