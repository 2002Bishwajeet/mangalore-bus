import { BRAND } from '../../src/brand';
import { t } from '../../src/i18n/t';
import { BRAND as YELLOW, colorRoles, PLATE } from '../gen-tokens';

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Crumb {
  name: string;
  path: string;
}

export interface Page {
  path: string;
  title: string;
  description: string;
  crumbs: Crumb[];
  items?: Crumb[];
  body: string;
}

export const PLACE = 'Mangalore (Mangaluru)';
export const WARNING = 'Data may be wrong: check the board on the bus.';
export const credits = (): string[] => [t('attr.routes'), t('attr.ksrtcTimings'), t('attr.osm')];

const ROLES = ['surface', 'on-surface', 'on-surface-variant', 'surface-container', 'outline-variant', 'primary', 'primary-container', 'on-primary-container', 'filled', 'on-filled', 'plate-edge'];
const vars = (values: Record<string, string>) => ROLES.map((k) => `--${k}:${values[k]};`).join('');

const CSS = `:root{color-scheme:light dark;${vars(colorRoles(false))}--plate:${PLATE.plate};--plate-ink:${PLATE['plate-ink']};font:16px/24px system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans','Noto Sans Kannada',sans-serif}
@media (prefers-color-scheme:dark){:root{${vars(colorRoles(true))}}}
body{margin:0;background:var(--surface);color:var(--on-surface)}
a{color:var(--primary)}
a:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
header{position:relative;background:var(--primary-container);color:var(--on-primary-container);padding:4px max(16px,calc(50% - 344px))}
header::after{content:'';position:absolute;top:100%;left:0;right:0;height:8px;background:var(--primary-container);-webkit-mask:radial-gradient(circle at 50% 0,#000 7.5px,transparent 8px) 0 0/16px 8px repeat-x;mask:radial-gradient(circle at 50% 0,#000 7.5px,transparent 8px) 0 0/16px 8px repeat-x}
header ol{display:flex;flex-wrap:wrap;gap:4px 8px;margin:0;padding:0;list-style:none;font-weight:500}
header li{display:flex;align-items:center;min-height:48px}
header li+li::before{content:'›';margin-right:8px}
header a{display:flex;align-items:center;min-height:48px;color:inherit}
header a:focus-visible{outline-color:var(--on-primary-container)}
header li:first-child a{font-weight:700;text-decoration:none}
main,footer{max-width:688px;margin:0 auto;padding:24px 16px}
h1{margin:8px 0 12px;font-size:28px;line-height:36px;font-weight:500}
h2{margin:32px 0 8px;font-size:22px;line-height:28px;font-weight:500}
.plate,.lines a,.plates a{position:relative;display:inline-block;min-width:32px;padding:3px 6px;border:1px solid var(--plate-edge);border-radius:4px;background:var(--plate);color:var(--plate-ink);font-weight:700;line-height:18px;text-align:center;text-decoration:none;font-variant-numeric:tabular-nums;white-space:nowrap}
h1 .plate{padding:6px 10px;font-size:24px;line-height:24px;vertical-align:2px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.meta,.note,footer{color:var(--on-surface-variant)}
.note{padding:8px 12px;border-radius:12px;background:var(--surface-container)}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}
.btn{display:inline-flex;align-items:center;box-sizing:border-box;min-height:48px;padding:0 24px;border-radius:24px;background:var(--filled);color:var(--on-filled);font-weight:500;text-decoration:none}
.btn+.btn{background:var(--surface-container);color:var(--on-surface)}
ol,ul{padding-left:24px}
li{margin:6px 0}
.rows li{margin:0;padding:12px 0}
.rows a,.meta a{display:inline-block;padding:12px 0;margin:-12px 0}
.lines{padding:0;list-style:none}
.lines li{display:flex;gap:12px;align-items:center;min-height:48px;margin:0}
.lines a::after,.plates a::after{content:'';position:absolute;inset:-11px -4px}
.gap{color:var(--on-surface-variant);font-style:italic}
.plates{display:flex;flex-wrap:wrap;gap:22px 8px}
footer{border-top:1px solid var(--outline-variant);font-size:14px;line-height:20px}
footer a{display:inline-block;padding:14px 0;margin:-14px 0}`;

const link = (path: string, depth: number) => '../'.repeat(depth) + path;

export const jsonLd = (...graph: object[]): string =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;

const list = (type: string, crumbs: Crumb[], site: string) => ({
  '@type': type,
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: site + c.path })),
});

export function layout({ path, title, description, crumbs, items, body }: Page, site: string): string {
  const depth = path.split('/').length - 1;
  const url = site + path;
  const meta = (attr: string, name: string, content: string) => `<meta ${attr}="${name}" content="${esc(content)}">`;
  const nav = crumbs
    .map((c) => (c.path === path ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${link(c.path, depth)}">${esc(c.name)}</a></li>`))
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${meta('name', 'description', description)}
<link rel="canonical" href="${url}">
<link rel="icon" href="${link('favicon.svg', depth)}" type="image/svg+xml">
<meta name="theme-color" content="${YELLOW}">
${meta('property', 'og:type', 'website')}
${meta('property', 'og:site_name', BRAND)}
${meta('property', 'og:title', title)}
${meta('property', 'og:description', description)}
${meta('property', 'og:url', url)}
${meta('property', 'og:image', `${site}og.png`)}
${meta('name', 'twitter:card', 'summary_large_image')}
${jsonLd(list('BreadcrumbList', crumbs, site), ...(items ? [list('ItemList', items, site)] : []))}
<style>${CSS}</style>
</head>
<body>
<header><nav aria-label="Breadcrumb"><ol>${nav}</ol></nav></header>
<main>
${body}
</main>
<footer>
<p>${WARNING}</p>
<p>${credits().map((c) => `${esc(c)}.`).join(' ')}</p>
<p><a href="${link('', depth)}">${BRAND}</a> · <a href="${link('#/privacy', depth)}">Privacy</a> · <a href="${link('#/privacy', depth)}">Terms</a></p>
</footer>
</body>
</html>
`;
}
