# Merge brief (for every merge agent)

Repo: /Users/shudipto/Projects/agentflow/agentflow-docs (Astro docs site for 10xGraph, branch docs/restructure-redirect-map).
We are cutting the docs from 285 pages to 114: **one task = one page**. Small pages become sections of a bigger "owner" page.
Files have already been moved to their final folders. Your job: merge the listed source pages into their owner pages.

## Your input
`scripts/restructure/out/merge-tasks.json` — an array of tasks. Each task:
- `finalFile`: the owner page you edit (already at its final path).
- `sources[]`: pages to merge in, each with `file`, `title`, `anchor`, `h2` (every H2 heading in that source), `note`.
Only do the tasks whose `target` your assignment lists. Never edit any other file.

## Rules
1. **Nothing is dropped.** Every piece of information in a source must survive: every H2 listed in its `h2` array (as an H2 or H3), every code block, table, command, number, warning, limit, link and FAQ item. You may remove a passage only when the owner page already says the same thing; keep the more complete version.
2. **Anchors.** Each source lands in a section that starts with a line `<a id="ANCHOR"></a>` (exact `anchor` from the task) directly above its H2. Old URLs redirect to `owner#ANCHOR`, so the anchor must exist exactly once.
3. **One page that reads as one page.** Short intro saying what the page covers and when to use it, then sections in a sensible order (concept → how-to → example). Add a "## On this page"-style list only if the page has more than 6 H2s. Fold the source's intro paragraph into its section; do not repeat the H1 of each source.
4. **Frontmatter (enforced at build time).** Keep the owner's frontmatter. You may update `title` to cover the merged scope, and update `description` — it MUST be 120–160 characters. `seoTitle`, if present, max 49 characters. Keep `section` and `group` as they are. Merge sources' `faq` entries into the owner's `faq` (drop exact duplicates). Keep `updated` (set it to "2026-12-23").
5. **MDX vs MD.** Components `<Callout>`, `<Tabs>/<TabItem>`, `<Steps>`, `<CardGrid>`, `<LinkCard>`, `<FileTree>` work only in `.mdx`. If the owner is `.md` and a source uses them, convert to plain markdown: Callout → `> **Note:** ...` blockquote (keep the type word: Note/Tip/Warning), Tabs → one `###` subsection per tab, Steps → numbered list, CardGrid/LinkCard → bullet list of links, FileTree → a ```text code block. Do not rename files' extensions. In `.mdx` owners, literal `{`, `}` and `<` in prose must be escaped or in code; keep code fences intact.
6. **Links.** Leave links to other pages exactly as they are (`/docs/...`). A later pass rewrites old URLs everywhere. Links that point at a source you are merging into the same page may become `#ANCHOR`.
7. **Delete each source after merging it:** `git rm -q <source file>` (run from the repo root).
8. Plain, concise technical English. No marketing language. Do not invent facts, numbers or APIs.
9. Do not run the site build or `npm` (other agents are editing at the same time).

## Report (your final message)
For each target: sources merged, the anchors added, and any H2 you could not carry over (should be none) or any doubt about a fact. Keep it short.
