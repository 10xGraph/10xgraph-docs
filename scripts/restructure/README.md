# Docs restructure: redirect map

Every URL the site serves today must keep working after the docs restructure. This folder builds
and checks the redirect map **before** any page moves. Nothing here changes the live site.

## Run

```bash
node scripts/restructure/inventory.mjs   # freeze today's URLs -> url-inventory.json
node scripts/restructure/build-map.mjs   # build the map -> out/, exits 1 on any problem
```

## Files

| File | What it is |
|---|---|
| `inventory.mjs` | Lists every live URL: docs pages and their `.md` twins, `/build` pages, blog posts, section landings, static pages, and both redirect sources (`src/redirects.json`, `public/_redirects`). |
| `url-inventory.json` | The frozen list. Re-run `inventory.mjs` if content changes before the move. |
| `page-plan.mjs` | Where every docs page goes: `keep`, `move`, `merge` (with the `#anchor` its content lands at) or `delete`. Edit this file to change a decision. |
| `build-map.mjs` | Builds the map and checks it. |
| `out/redirect-map.csv` | One row per changed URL (HTML and `.md`): old, new, action, kind, review flag, note. |
| `out/redirects.proposed.json` | `src/redirects.json` after the restructure: existing entries re-pointed to final targets, new entries added. |
| `out/_redirects.proposed` | `public/_redirects` with every target re-pointed. |
| `out/review.md` | Counts, pages marked for a human look, and any problems. |

## What the check guarantees

- Every docs page and every `/build` page has a decision.
- Every redirect target exists after the restructure.
- No chains: no redirect points at a URL that itself redirects. Old redirects are re-pointed.
- No loops.
- No redirect hides a page that is live after the restructure.

Anchors (`#...`) in merge targets are not checked yet: they exist only once the merged page is
written. Check them after each merge.

## When the pages move

1. Merge or move the pages exactly as `page-plan.mjs` says.
2. Copy `out/redirects.proposed.json` over `src/redirects.json` and `out/_redirects.proposed`
   over `public/_redirects`, in the same change as the moves.
3. Build and confirm every `old` URL in `out/redirect-map.csv` answers 301 to its `new` URL.
