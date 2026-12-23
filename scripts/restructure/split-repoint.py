"""After splitting a page: drop redirects whose source is live again, repoint redirects and
internal links that used an anchor which now has its own page. Edit MOVE / LIVE and rerun."""
import json, re, glob, csv, io
MOVE = {  # old target (page#anchor) -> new page
  '/docs/testing/evaluation#eval-sets': '/docs/testing/eval-sets',
  '/docs/testing/evaluation#criteria': '/docs/testing/criteria',
  '/docs/testing/evaluation#example': '/docs/testing/evaluation-example',
  '/docs/project/upgrade#to-1-1': '/docs/project/upgrade-to-1.1',
  '/docs/project/upgrade#from-0-x-to-1-0': '/docs/project/upgrade-to-1.0',
  '/docs/project/upgrade#to-0-9': '/docs/project/upgrade-to-0.9',
}
LIVE = ['/docs/testing/eval-sets', '/docs/testing/criteria', '/docs/project/upgrade-to-1.1',
        '/docs/project/upgrade-to-1.0', '/docs/project/upgrade-to-0.9']
live = {v for p in LIVE for v in (p, p + '.md', p + '.html')}
def new_target(src, dst):
    if dst in MOVE: return MOVE[dst]
    if src.endswith('.md') and dst.endswith('.md'):
        return None  # fixed in a second pass from the html rule
    return dst
# src/redirects.json
r = json.load(open('src/redirects.json'))
out = {}
for s, d in r.items():
    if s in live: continue
    out[s] = new_target(s, d) or d
for s in list(out):  # .md twins follow their html rule
    if s.endswith('.md') and s[:-3] in out and '#' not in out[s]:
        out[s] = out[s[:-3]].split('#')[0] + ('.md' if out[s[:-3]].split('#')[0] != '/docs' else '/index.md')
json.dump(out, open('src/redirects.json', 'w'), indent=2); open('src/redirects.json', 'a').write('\n')
# public/_redirects
lines = open('public/_redirects').read().split('\n'); res = []; html_t = {}
for l in lines:
    p = l.split()
    if len(p) >= 2 and not l.startswith('#'):
        if p[0] in live: continue
        p[1] = MOVE.get(p[1], p[1]); html_t[p[0]] = p[1]; l = ' '.join(p)
    res.append(l)
res2 = []
for l in res:
    p = l.split()
    if len(p) >= 2 and not l.startswith('#') and p[0].endswith('.md') and p[0][:-3] in html_t:
        p[1] = html_t[p[0][:-3]].split('#')[0] + '.md'; l = ' '.join(p)
    res2.append(l)
open('public/_redirects', 'w').write('\n'.join(res2))
# internal links
n = 0
for f in glob.glob('src/**/*.*', recursive=True):
    if not f.endswith(('.md', '.mdx', '.ts', '.astro')): continue
    s = open(f).read(); t = s
    for a, b in MOVE.items():
        t = re.sub(re.escape(a) + r'(?![\w-])', b, t)
    if t != s: open(f, 'w').write(t); n += 1
print('files with links updated', n, 'redirects.json', len(out))
