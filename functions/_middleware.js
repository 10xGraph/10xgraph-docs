// Markdown content negotiation for Cloudflare Pages.
// A GET for a docs or blog page with `Accept: text/markdown` (preferred over text/html) gets the
// page's markdown twin (/docs/x -> /docs/x.md) at the same URL. Everything else passes through
// untouched, so redirects and headers from _redirects and _headers still apply.
// HTML responses on these paths carry `Vary: Accept` so caches keep the two forms apart.

const FILE_EXT = /\.(md|html|txt|xml|json|js|css|png|jpe?g|svg|webp|ico|woff2?)$/i;

function quality(accept, type) {
  let best = 0;
  for (const part of accept.split(',')) {
    const [name, ...params] = part.trim().split(';');
    if (name.trim().toLowerCase() !== type) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    best = Math.max(best, q ? Number.parseFloat(q.slice(2)) || 0 : 1);
  }
  return best;
}

function wantsMarkdown(accept) {
  if (!accept) return false;
  const md = quality(accept, 'text/markdown');
  return md > 0 && md >= quality(accept, 'text/html');
}

function isPage(path) {
  const inScope = path === '/docs' || path.startsWith('/docs/') || path === '/blog' || path.startsWith('/blog/');
  return inScope && !FILE_EXT.test(path);
}

function withVary(response) {
  const out = new Response(response.body, response);
  out.headers.append('Vary', 'Accept');
  return out;
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
  if ((request.method !== 'GET' && request.method !== 'HEAD') || !isPage(path)) return next();

  if (wantsMarkdown(request.headers.get('Accept'))) {
    const mdPath = path === '/docs' ? '/docs/index.md' : `${path}.md`;
    const md = await env.ASSETS.fetch(new URL(mdPath, url.origin), { method: 'GET', redirect: 'manual' });
    if (md.ok) {
      const headers = new Headers(md.headers);
      headers.set('Content-Type', 'text/markdown; charset=utf-8');
      headers.append('Vary', 'Accept');
      return new Response(request.method === 'HEAD' ? null : md.body, { status: 200, headers });
    }
  }
  const response = await next();
  return response.status === 200 ? withVary(response) : response;
}
