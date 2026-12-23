import type { APIRoute, GetStaticPaths } from 'astro';
import { SECTION_INFO, SITE, type DocSection } from '../../lib/site';
import { docHref, getDocs, getPosts, postHref, toMarkdown } from '../../lib/content';
import { DOC_SECTIONS, renderPart } from '../../lib/llms-parts';

// One file per docs section (/llms-full/<section-slug>.txt) plus one for the blog.
export const getStaticPaths: GetStaticPaths = () => [
  ...DOC_SECTIONS.map((section) => ({ params: { part: SECTION_INFO[section].slug }, props: { section } })),
  { params: { part: 'blog' }, props: { section: null } },
];

export const GET: APIRoute = async ({ props }) => {
  const section = props.section as DocSection | null;
  if (!section) {
    const posts = await getPosts();
    return renderPart('Blog', `Posts from the ${SITE.name} blog.`, posts.map((p) => toMarkdown(p, postHref(p.id))));
  }
  const docs = (await getDocs()).filter((d) => d.data.section === section);
  return renderPart(section, SECTION_INFO[section].blurb, docs.map((d) => toMarkdown(d, docHref(d.id))));
};
