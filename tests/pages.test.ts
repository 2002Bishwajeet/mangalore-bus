import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseRoute } from '../src/router';
import type { Network, Route } from '../src/types';
import { manifest, workbox } from '../vite.config';
import { withHome } from '../scripts/pages/home';
import { buildPages, busyStops, PAGE_DIRS } from '../scripts/pages/pages';
import { credits, esc } from '../scripts/pages/layout';

const SITE = 'https://mangalorebus.in/';
const full: Network = JSON.parse(readFileSync('public/data/network.json', 'utf8'));
const net: Network = { ...full, routes: full.routes.filter((r) => r.source !== 'blog') };
const files = buildPages(full, SITE);
const isStub = (src: string) => src.includes('http-equiv="refresh"');
const html = [...files].filter(([path, src]) => path.endsWith('.html') && !isStub(src));
const stubs = [...files].filter(([, src]) => isStub(src)).map(([path]) => path);
const page = (path: string) => files.get(`${path}index.html`)!;
const urlOf = (path: string) => SITE + path.replace(/index\.html$/, '');

const first = (src: string, re: RegExp) => re.exec(src)?.[1];
const all = (src: string, re: RegExp) => [...src.matchAll(re)].map((m) => m[1]);
const text = (src: string) => src.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const title = (src: string) => first(src, /<title>([^<]*)<\/title>/);
const description = (src: string) => first(src, /<meta name="description" content="([^"]+)"/);
const ld = (src: string) => JSON.parse(first(src, /<script type="application\/ld\+json">([^<]+)<\/script>/)!);
const h1 = (src: string) => text(first(src, /<h1[^>]*>([\s\S]*?)<\/h1>/) ?? '');
const routesThrough = (id: string) => net.routes.filter((r) => r.stopIds.includes(id)).length;
const rangePaths = all(page('routes/'), /<li><a href="([^"]+)">Routes /g).map((p) => `routes/${p}`);

describe('generated search pages (#241)', () => {
  test('one page per route, per stop on 5 or more routes, the routes index, its number ranges, a sitemap and llms.txt', () => {
    const busy = net.stops.filter((s) => routesThrough(s.id) >= 5);
    expect(busyStops(net).map((s) => s.id)).toEqual(busy.map((s) => s.id));
    expect([...files.keys()].sort()).toEqual(
      [
        ...net.routes.map((r) => `route/${r.id}/index.html`),
        ...busy.map((s) => `stop/${s.id}/index.html`),
        'routes/index.html',
        ...rangePaths.map((p) => `${p}index.html`),
        ...stubs,
        'sitemap.xml',
        'llms.txt',
      ].sort(),
    );
  });

  test('routes only the Mangalore India blog lists get no page, and stop pages leave them out of their route list and count (#283)', () => {
    const [stop] = busyStops(net);
    const blogRoute: Route = { ...net.routes.find((r) => r.stopIds.includes(stop.id))!, id: 'blog-only', number: 'B1', source: 'blog' };
    expect(buildPages({ ...full, routes: [...full.routes, blogRoute] }, SITE)).toEqual(files);
    expect(buildPages(net, SITE)).toEqual(files);
    const body = page(`stop/${stop.id}/`);
    expect(body).toContain(`<h2>${routesThrough(stop.id)} bus routes</h2>`);
    expect(all(body, /<li><a href="\.\.\/\.\.\/route\/([^/]+)\/">/g)).toEqual(net.routes.filter((r) => r.stopIds.includes(stop.id)).map((r) => r.id));
  });

  test('the sitemap lists the home page and every page by absolute, lower-case URL with a lastmod', () => {
    const sitemap = files.get('sitemap.xml')!;
    expect(all(sitemap, /<loc>([^<]+)<\/loc>/g)).toEqual([SITE, ...html.map(([path]) => urlOf(path))]);
    for (const loc of all(sitemap, /<loc>([^<]+)<\/loc>/g)) expect(loc).toMatch(/^https:\/\/mangalorebus\.in\/([a-z0-9-]+\/)*$/);
    expect(all(sitemap, /<lastmod>([^<]+)<\/lastmod>/g)).toEqual(Array(html.length + 1).fill(net.version));
  });

  test('every page sits under a directory the service worker neither precaches nor answers with the app shell', () => {
    for (const [path] of html) expect(PAGE_DIRS.some((d) => path.startsWith(`${d}/`))).toBe(true);
    for (const d of PAGE_DIRS) expect(workbox?.globIgnores).toContain(`${d}/**`);
    const denied = (path: string) => workbox?.navigateFallbackDenylist?.some((re) => re.test(path));
    for (const path of ['/route/45c/', '/stop/x/', '/routes/', '/sitemap.xml', '/robots.txt', '/og.png', '/manifest.webmanifest', '/sitemap.xml?x=1'])
      expect(denied(path), path).toBe(true);
    for (const path of ['/', '/index.html', '/#/routes', '/?utm_source=google.com', '/?q=1.5', '/index.html?a=b.c']) expect(denied(path), path).toBe(false);
  });

  const css = first(page('routes/'), /<style>([\s\S]*?)<\/style>/)!;
  const rule = (selector: string) => first(css, new RegExp(`(?:^|\\n)${selector.replace(/[.*]/g, '\\$&')}\\{([^}]*)\\}`));

  test('buttons, plate links, breadcrumb, stop, Walk there and footer links are 48 px touch targets', () => {
    expect(rule('.btn')).toContain('min-height:48px');
    expect(rule('header a')).toContain('min-height:48px');
    expect(rule('.lines li')).toContain('min-height:48px');
    expect(rule('.lines a::after,.plates a::after')).toContain('inset:-11px -4px');
    expect(rule('.rows li')).toContain('padding:12px 0');
    expect(rule('.rows a,.meta a')).toContain('display:inline-block;padding:12px 0;margin:-12px 0');
    expect(rule('footer a')).toContain('display:inline-block;padding:14px 0;margin:-14px 0');
    expect(css).toMatch(/footer\{[^}]*line-height:20px/);
    expect(page('route/45c/')).toContain('<ol class="stops rows">');
    expect(page('stop/kankanady/')).toMatch(/<p class="meta">[^\n]*<a href="https:\/\/www\.google\.com\/maps\/dir\//);
  });

  test('colours come from the generated design tokens, light and dark', () => {
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    const theme = (src: string, selector: string) => {
      const start = src.indexOf(selector);
      return Object.fromEntries([...src.slice(start, src.indexOf('}', start)).matchAll(/--([a-z-]+):\s*([^;}]+)/g)].map(([, k, v]) => [k, v.trim()]));
    };
    const light = { ...theme(tokens, ':root,\n[data-theme="light"] {'), ...theme(tokens, '\n:root {') };
    const dark = theme(tokens, ':root:not([data-theme="light"]) {');
    const used = [...css.matchAll(/var\(--([a-z-]+)\)/g)].map(([, k]) => k);
    expect(Object.keys(theme(css, ':root{')).sort()).toEqual([...new Set(used)].sort());
    expect(light).toMatchObject(theme(css, ':root{'));
    expect(dark).toMatchObject(theme(css, '@media (prefers-color-scheme:dark){:root{'));
    expect(css.replace(/--[a-z-]+:[^;}]+|radial-gradient\([^)]*\)/g, '')).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  test('each page has a unique title, a description, a canonical link, one h1, lang="en" and stays under 15 KB', () => {
    expect(new Set(html.map(([, src]) => title(src))).size).toBe(html.length);
    for (const [path, src] of html) {
      expect(src).toMatch(/^<!doctype html>\n<html lang="en">/);
      expect(first(src, /<meta name="description" content="([^"]+)">/)).toBeTruthy();
      expect(first(src, /<link rel="canonical" href="([^"]+)">/)).toBe(urlOf(path));
      expect(first(src, /<meta property="og:image" content="([^"]+)">/)).toBe(`${SITE}og.png`);
      expect(all(src, /<h1/g)).toHaveLength(1);
      expect(Buffer.byteLength(src), path).toBeLessThan(15 * 1024);
    }
  });

  test('pages run no script and load nothing from elsewhere', () => {
    for (const [, src] of html) {
      expect(all(src, /<script([^>]*)>/g)).toEqual([' type="application/ld+json"']);
      expect(all(src, /\ssrc="([^"]+)"/g)).toEqual([]);
      const loaded = all(src, /<link [^>]*href="([^"]+)"/g).filter((h) => !h.startsWith(SITE));
      expect(loaded.every((h) => !/^[a-z]+:/.test(h))).toBe(true);
    }
  });

  test('every internal link opens a generated page or an app route', () => {
    for (const [path, src] of html) {
      for (const link of all(src, /<a [^>]*href="([^"]+)"/g)) {
        const url = new URL(link.replace(/&amp;/g, '&'), urlOf(path));
        if (url.origin !== new URL(SITE).origin) continue;
        const rel = url.pathname.slice(1);
        if (url.hash) {
          expect(rel, link).toBe('');
          const route = parseRoute(url.hash);
          expect(route.name, link).toBe(url.hash.slice(2).split(/[/?]/)[0]);
          if (route.name === 'route') expect(net.routes.some((r) => r.id === route.params.id), link).toBe(true);
          if (route.name === 'plan' && route.params.from) expect(net.stops.some((s) => s.id === route.params.from!.id), link).toBe(true);
          if (route.name === 'nearby' && route.params.stop) expect(net.stops.some((s) => s.id === route.params.stop), link).toBe(true);
          continue;
        }
        expect(rel === '' || files.has(`${rel}index.html`), link).toBe(true);
      }
    }
  });

  test('every page offers Open in app', () => {
    for (const [path, src] of html) expect(all(src, /<a class="btn" href="[^"]+">(Open in app)<\/a>/g), path).toEqual(['Open in app']);
    expect(page('routes/')).toContain('<a class="btn" href="../#/routes">Open in app</a>');
  });

  test('a route page carries BreadcrumbList JSON-LD only', () => {
    const [crumbs, ...rest] = ld(page('route/45c/'))['@graph'];
    expect(rest).toEqual([]);
    expect(crumbs['@type']).toBe('BreadcrumbList');
    expect(crumbs.itemListElement.map((i: { item: string }) => i.item)).toEqual([SITE, `${SITE}routes/`, `${SITE}route/45c/`]);
  });

  test('the routes index also lists its range pages as an ItemList (#310)', () => {
    const [crumbs, items] = ld(page('routes/'))['@graph'];
    expect(crumbs['@type']).toBe('BreadcrumbList');
    expect(items['@type']).toBe('ItemList');
    expect(items.itemListElement.map((i: { item: string }) => i.item)).toEqual(rangePaths.map((p) => SITE + p));
  });

  test('route and stop pages say Mangalore (Mangaluru) in their description and intro line, and Mangalore first in the title (#310)', () => {
    for (const path of ['route/45c/', 'stop/kankanady/']) {
      const src = page(path);
      expect(description(src), path).toContain('Mangalore (Mangaluru)');
      expect(text(first(src, /<p class="meta">(.*)<\/p>/)!), path).toContain('in Mangalore (Mangaluru)');
      expect(title(src), path).toMatch(/^[^|]*Mangalore[^|]*\| Mangalore Bus$/);
      expect(title(src), path).not.toContain('Mangaluru');
    }
  });
});

describe('routes index', () => {
  test('splits every route by number into ranges of ten, routes named for a place last, each route on one range page with its ends', () => {
    expect(rangePaths.slice(0, 3)).toEqual(['routes/1-9/', 'routes/10-19/', 'routes/20-29/']);
    expect(rangePaths.at(-1)).toBe('routes/named/');
    const listed = rangePaths.flatMap((p) => all(page(p), /<li><a href="\.\.\/\.\.\/route\/([^/]+)\/">/g));
    expect(listed.sort()).toEqual(net.routes.map((r) => r.id).sort());
    const src = page('routes/40-49/');
    expect(h1(src)).toBe('Bus routes 40–49 in Mangalore');
    expect(text(src)).toContain('45C State Bank → Katipalla Kaikamba');
    expect(all(src, /<li><a href="\.\.\/\.\.\/route\/[^/]+\/">([^<]+)<\/a>/g).every((n) => parseInt(n, 10) >= 40 && parseInt(n, 10) <= 49)).toBe(true);
    expect(page('routes/named/')).toContain('>Bokkapatna</a>');
  });
});

describe('route page', () => {
  const src = page('route/45c/');

  test('names the route, its ends, and offers the app', () => {
    expect(title(src)).toBe('45C bus route in Mangalore: State Bank to Katipalla Kaikamba | Mangalore Bus');
    expect(h1(src)).toBe('45C: State Bank → Katipalla Kaikamba');
    const description = first(src, /<meta name="description" content="([^"]+)">/)!;
    for (const part of ['State Bank', 'Katipalla Kaikamba', '18 stops', 'about every 10 min']) expect(description).toContain(part);
    expect(src).toContain('href="../../#/route/45c"');
    expect(src).toContain('href="../../#/plan"');
    expect(text(src)).toContain('Private');
    expect(text(src)).toContain('from ₹13');
  });

  test('lists the stops in order, linking busy ones to their stop page', () => {
    const list = first(src, /<ol class="stops rows">([\s\S]*?)<\/ol>/)!;
    const route = net.routes.find((r) => r.id === '45c')!;
    expect(all(list, /<li>([\s\S]*?)<\/li>/g)).toHaveLength(route.stopIds.length);
    expect(list).toContain('<a href="../../stop/state-bank/">State Bank</a>');
    const quiet = route.stopIds.find((id) => routesThrough(id) < 5)!;
    expect(list).not.toContain(`stop/${quiet}/`);
  });

  test('links routes sharing 3 or more stops', () => {
    const route = net.routes.find((r) => r.id === '45c')!;
    const shared = net.routes.filter(
      (r) => r.id !== route.id && new Set(r.stopIds.filter((id) => route.stopIds.includes(id))).size >= 3,
    );
    const linked = all(first(src, /<section class="related"[^>]*>([\s\S]*?)<\/section>/)!, /href="\.\.\/([^/]+)\/"/g);
    expect(linked.sort()).toEqual(shared.map((r) => r.id).sort());
  });

  test('says when stops may be incomplete', () => {
    const gap = net.routes.find((r) => r.missing?.length)!;
    expect(text(page(`route/${gap.id}/`))).toContain('Stops may be incomplete');
    expect(text(src)).not.toContain('Stops may be incomplete');
  });

  test('lists KSRTC departure times where known', () => {
    const timed = net.routes.find((r) => r.departures?.length)!;
    for (const time of timed.departures![0].times) expect(page(`route/${timed.id}/`)).toContain(time);
  });
});

describe('stop page', () => {
  const src = page('stop/kankanady/');

  test('names the stop and lists every route through it', () => {
    expect(title(src)).toBe('Buses from Kankanady, Mangalore: routes and stops | Mangalore Bus');
    expect(h1(src)).toBe('Kankanady');
    const through = net.routes.filter((r) => r.stopIds.includes('kankanady'));
    expect(all(src, /href="\.\.\/\.\.\/route\/([^/]+)\/"/g).sort()).toEqual(through.map((r) => r.id).sort());
    expect(src).toContain('<a class="btn" href="../../#/nearby?stop=kankanady">Open in app</a>');
    expect(src).toContain('<a class="btn" href="../../#/plan?from=stop:kankanady">Plan a trip from here</a>');
  });

  test('gives its position and the Walk there link', () => {
    const stop = net.stops.find((s) => s.id === 'kankanady')!;
    expect(text(src)).toContain(`${stop.lat.toFixed(5)}, ${stop.lon.toFixed(5)}`);
    expect(src).toContain('https://www.google.com/maps/dir/?api=1&amp;destination=');
  });

  test('names boarding point routes by their plate number, linked to the route page', () => {
    const [a, b] = net.routes.filter((r) => r.stopIds.includes('kankanady'));
    const stop = net.stops.find((s) => s.id === 'kankanady')!;
    const withPoint: Network = {
      ...net,
      stops: net.stops.map((s) => (s === stop ? { ...s, points: [{ lat: s.lat, lon: s.lon, routes: [a.id, b.id], source: 'test' }] } : s)),
    };
    const out = buildPages(withPoint, SITE).get('stop/kankanady/index.html')!;
    expect(text(out)).toContain(`for ${a.number} ${b.number}`);
    expect(out).toContain(`<a href="../../route/${a.id}/">${a.number}</a>`);
  });

  test('says when its position is approximate', () => {
    const approx = busyStops(net).find((s) => s.approx);
    const exact = busyStops(net).find((s) => !s.approx)!;
    if (approx) expect(text(page(`stop/${approx.id}/`))).toContain('Approximate spot');
    expect(text(page(`stop/${exact.id}/`))).not.toContain('Approximate spot');
  });
});

describe('names', () => {
  const kn = busyStops(net).find((s) => s.name.kn)!;

  test('shows the Kannada name from the data next to the English, and none where the data has none', () => {
    expect(page(`stop/${kn.id}/`)).toContain(`<span lang="kn">${kn.name.kn}</span>`);
    expect(page('stop/kankanady/')).not.toContain('lang="kn"');
  });

  test('escapes names', () => {
    const odd: Network = {
      ...net,
      stops: net.stops.map((s) => (s.id === 'state-bank' ? { ...s, name: { en: 'State <Bank> & "Co"' } } : s)),
    };
    const out = buildPages(odd, SITE).get('stop/state-bank/index.html')!;
    expect(out).toContain('<h1>State &lt;Bank&gt; &amp; &quot;Co&quot;</h1>');
    expect(out).not.toContain('<Bank>');
  });
});

describe('renamed route and stop URLs (#314)', () => {
  const target = (src: string) => first(src, /<meta http-equiv="refresh" content="0; url=([^"]+)">/);

  test('route/3f/ redirects to route/3f-kottara-nanthoor/ with noindex, a canonical and a plain link, and stays out of the sitemap and llms.txt', () => {
    const src = page('route/3f/');
    expect(target(src)).toBe('../3f-kottara-nanthoor/');
    expect(src).toContain(`<link rel="canonical" href="${SITE}route/3f-kottara-nanthoor/">`);
    expect(src).toContain('<meta name="robots" content="noindex">');
    expect(src).toContain('<a href="../3f-kottara-nanthoor/">');
    expect(files.get('sitemap.xml')).not.toContain('route/3f/');
    expect(files.get('llms.txt')).not.toContain('route/3f/');
  });

  test('every moved id whose current id has a page gets a stub pointing at that page, and no other', () => {
    const expected = (['route', 'stop'] as const).flatMap((dir) =>
      Object.entries(full.moved[dir])
        .filter(([, id]) => files.has(`${dir}/${id}/index.html`))
        .map(([old]) => `${dir}/${old}/index.html`),
    );
    expect(stubs.length).toBeGreaterThan(0);
    expect([...stubs].sort()).toEqual(expected.sort());
    for (const path of stubs) {
      const src = files.get(path)!;
      const to = new URL(target(src)!, urlOf(path)).href;
      expect(isStub(files.get(`${to.slice(SITE.length)}index.html`)!), path).toBe(false);
      expect(first(src, /<link rel="canonical" href="([^"]+)">/)).toBe(to);
    }
  });

  test('a stub never replaces a real page, and a target without a page gets no stub', () => {
    const [a, b] = net.routes;
    const out = buildPages({ ...full, moved: { ...full.moved, route: { [a.id]: b.id, gone: 'no-such-route' } } }, SITE);
    expect(out.get(`route/${a.id}/index.html`)).toBe(files.get(`route/${a.id}/index.html`));
    expect(out.has('route/gone/index.html')).toBe(false);
  });
});

test('a site under a sub-path gets canonical URLs under it and the same relative links', () => {
  const sub = buildPages(net, 'https://example.org/mangalore-bus/');
  const src = sub.get('route/45c/index.html')!;
  expect(src).toContain('<link rel="canonical" href="https://example.org/mangalore-bus/route/45c/">');
  expect(src).toContain('href="../../#/route/45c"');
  expect(sub.get('sitemap.xml')).toContain('<loc>https://example.org/mangalore-bus/</loc>');
});

describe('homepage (#310)', () => {
  const src = withHome(readFileSync('index.html', 'utf8'), full, SITE);
  const block = first(src, /<div id="app">([\s\S]*?)<\/div>/)!;

  test('the element the app replaces holds one h1 and two sentences on what the app does, naming Mangalore (Mangaluru)', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('<div id="app"><!--home--></div>');
    expect(all(src, /<h1/g)).toHaveLength(1);
    expect(h1(block)).toBe('Mangalore Bus');
    expect(text(block)).toContain('Mangalore (Mangaluru) city bus routes and stops');
    expect(description(src)).toMatch(/^Mangalore \(Mangaluru\) city bus routes/);
    expect(title(src)).toMatch(/^Mangalore Bus/);
  });

  test('links the routes index and the busiest route and stop pages, each a generated page', () => {
    const links = all(block, /<a href="([^"]+)"/g);
    expect(links[0]).toBe('routes/');
    expect(links.filter((l) => l.startsWith('route/'))).toHaveLength(6);
    expect(links.filter((l) => l.startsWith('stop/'))).toHaveLength(6);
    for (const link of links) expect(files.has(`${link}index.html`), link).toBe(true);
    const busiest = [...busyStops(net)].sort((a, b) => routesThrough(b.id) - routesThrough(a.id))[0];
    const frequent = net.routes.filter((r) => r.headwayMin).sort((a, b) => a.headwayMin! - b.headwayMin!)[0];
    expect(links).toContain(`stop/${busiest.id}/`);
    expect(links).toContain(`route/${frequent.id}/`);
  });

  test('describes the site as a WebSite and a free WebApplication in JSON-LD, with no ratings', () => {
    const graph = ld(src)['@graph'];
    expect(graph).toEqual([
      { '@type': 'WebSite', name: 'Mangalore Bus', url: SITE },
      {
        '@type': 'WebApplication',
        name: 'Mangalore Bus',
        url: SITE,
        applicationCategory: 'TravelApplication',
        operatingSystem: 'Any',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
        inLanguage: ['en', 'kn', 'hi'],
      },
    ]);
  });
});

describe('llms.txt (#310)', () => {
  const llms = files.get('llms.txt')!;

  test('says what the site is, credits the data as the footer does, warns to check the board and links the routes index and sitemap', () => {
    expect(llms).toMatch(/^# Mangalore Bus\n/);
    expect(llms).toContain('Mangalore (Mangaluru)');
    expect(llms).toContain('Data may be wrong: check the board on the bus.');
    for (const credit of credits()) {
      expect(llms).toContain(`- ${credit}`);
      expect(page('routes/')).toContain(esc(credit));
    }
    expect(llms).not.toMatch(/permission/i);
    expect(llms).toContain(`(${SITE}routes/)`);
    expect(llms).toContain(`(${SITE}sitemap.xml)`);
  });

  test('robots.txt lets every crawler in, AI search included', () => {
    expect(readFileSync('public/robots.txt', 'utf8')).toMatch(/^User-agent: \*\nAllow: \/\n/);
  });
});

test('the manifest has an id, travel categories, and Plan and Nearby shortcuts with the 192 icon (#310)', () => {
  expect(manifest).toMatchObject({ id: '/', categories: ['travel', 'navigation'] });
  const shortcuts = manifest ? manifest.shortcuts! : [];
  expect(shortcuts.map((s) => [s.name, parseRoute(s.url.slice(1)).name])).toEqual([
    ['Plan a trip', 'plan'],
    ['Nearby stops', 'nearby'],
  ]);
  for (const s of shortcuts) expect(s.icons).toEqual([{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }]);
});

test('every manifest screenshot exists at its stated size, with a phone set and a wide one', () => {
  const shots = manifest ? manifest.screenshots! : [];
  expect(shots.filter((s) => s.form_factor === 'narrow').length).toBeGreaterThanOrEqual(2);
  expect(shots.some((s) => s.form_factor === 'wide')).toBe(true);
  for (const s of shots) {
    const webp = readFileSync(`public/${s.src}`);
    const [w, h] = s.sizes!.split('x').map(Number);
    expect([webp.readUIntLE(26, 2) & 0x3fff, webp.readUIntLE(28, 2) & 0x3fff], s.src).toEqual([w, h]);
    expect(s.label).toBeTruthy();
  }
});
