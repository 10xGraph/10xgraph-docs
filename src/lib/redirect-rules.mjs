import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Cloudflare Pages allows 2000 static and 100 dynamic (splat) rules in _redirects. Static rules
// win over dynamic ones, so a prefix whose old URLs mostly share one target is written as a single
// `prefix/* target` rule and the static rules it covers are dropped.

const MIN_COVERED = 6; // static lines a splat must replace
const MAX_SPLATS = 60; // stay well under the 100 dynamic-rule limit

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
  );
}

/**
 * Build the final _redirects text.
 * @param {string} existingRaw contents of public/_redirects (copied to dist)
 * @param {Record<string, string | {destination: string}>} redirects src/redirects.json
 * @param {string} out dist directory, used to avoid shadowing real pages with a splat
 * @returns {{text: string, stats: {static: number, dynamic: number}}}
 */
export function buildRedirects(existingRaw, redirects, out) {
  const lines = existingRaw.split(/\r?\n/);
  const sources = new Set();
  for (const l of lines) {
    const t = l.trim();
    if (t && !t.startsWith('#')) sources.add(t.split(/\s+/)[0]);
  }
  // `.md` twins need no `.html` variant: nothing requests `/x.md.html`.
  const generated = [];
  for (const [from, to] of Object.entries(redirects)) {
    const target = typeof to === 'string' ? to : to.destination;
    const variants = from.endsWith('.md') ? [from] : [from, `${from}.html`];
    for (const source of variants) {
      if (!sources.has(source)) {
        generated.push(`${source} ${target} 301`);
        sources.add(source);
      }
    }
  }

  // Real pages: built files whose URL is not itself a redirect source (Astro also writes
  // meta-refresh stubs for every redirect, which are not real).
  const real = walk(out)
    .map((f) => f.slice(out.replace(/[\\/]$/, '').length).replaceAll('\\', '/'))
    .filter((u) => !sources.has(u.replace(/\.html$/, '')) && !sources.has(u));

  const parse = (l) => {
    const t = l.trim();
    if (!t || t.startsWith('#')) return null;
    const [source, target, code] = t.split(/\s+/);
    return { source, target, code };
  };
  const all = [...lines, ...generated].map((line) => ({ line, rule: parse(line) }));
  const rules = all.filter(
    ({ rule }) => rule?.code === '301' && !rule.source.includes('.md') && !/[*:]/.test(rule.source),
  );

  // Candidate prefixes, deepest first: the first matching dynamic rule wins, so specific splats
  // must come before the broader ones that follow them.
  const prefixes = new Set();
  for (const { rule } of rules) {
    const parts = rule.source.split('/');
    for (let i = 2; i < parts.length; i++) prefixes.add(parts.slice(0, i).join('/'));
  }
  const dropped = new Set();
  const splats = [];
  for (const prefix of [...prefixes].sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b))) {
    if (splats.length >= MAX_SPLATS) break;
    if (real.some((u) => u.startsWith(`${prefix}/`))) continue;
    // Rules under a deeper splat that goes elsewhere stay static: that splat would shadow them.
    const under = rules.filter(
      (x) =>
        !dropped.has(x) &&
        x.rule.source.startsWith(`${prefix}/`) &&
        !splats.some((sp) => sp.target !== x.rule.target && x.rule.source.startsWith(`${sp.prefix}/`)),
    );
    const byTarget = new Map();
    for (const x of under) byTarget.set(x.rule.target, [...(byTarget.get(x.rule.target) ?? []), x]);
    const [target, covered] = [...byTarget].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
    if (!covered || covered.length < MIN_COVERED || covered.length * 2 < under.length) continue;
    covered.forEach((x) => dropped.add(x));
    splats.push({ prefix, target });
  }

  const keep = (list) => list.filter((x) => !dropped.has(x)).map((x) => x.line);
  const nExisting = lines.length;
  const kept = [
    ...keep(all.slice(0, nExisting)),
    '',
    '# Generated from src/redirects.json (HTTP 301 on Cloudflare Pages)',
    ...keep(all.slice(nExisting)),
  ];
  const text =
    [...kept, '', '# Splat rules (dynamic, evaluated after the static rules above)', ...splats.map((x) => `${x.prefix}/* ${x.target} 301`)]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n') + '\n';
  return { text, stats: { static: kept.filter((l) => parse(l)).length, dynamic: splats.length } };
}
