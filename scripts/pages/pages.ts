import { BRAND } from '../../src/brand';
import { frequency } from '../../src/departures';
import { fareText } from '../../src/fares';
import { pointText } from '../../src/geocode';
import { setLang, t } from '../../src/i18n/t';
import { mapsLink } from '../../src/maps-link';
import { href } from '../../src/router';
import type { Departures, Network, Route, Stop } from '../../src/types';
import { credits, esc, jsonLd, layout, PLACE, WARNING, type Crumb, type Page } from './layout';

export const PAGE_DIRS = ['route', 'stop', 'routes'] as const;

const BUSY_ROUTES = 5;
const HOME_LINKS = 6;
const RELATED_STOPS = 3;
const HOME: Crumb = { name: BRAND, path: '' };
const DAYS: Record<Departures['days'], string> = { daily: 'daily', weekdays: 'Monday to Saturday', sundays: 'Sundays' };

const routesAt = (net: Network, id: string) => net.routes.filter((r) => r.stopIds.includes(id)).length;

export const busyStops = (net: Network): Stop[] => net.stops.filter((s) => routesAt(net, s.id) >= BUSY_ROUTES);

const knNamed = (s: Stop) => esc(s.name.en) + (s.name.kn ? ` <span lang="kn">${esc(s.name.kn)}</span>` : '');

const pageNetwork = (net: Network): Network => ({ ...net, routes: net.routes.filter((r) => r.source !== 'blog') });

function site(net: Network) {
  const allRoutes: Crumb = { name: t('route.all'), path: 'routes/' };
  const stops = new Map(net.stops.map((s) => [s.id, s]));
  const routes = new Map(net.routes.map((r) => [r.id, r]));
  const busy = new Set(busyStops(net).map((s) => s.id));
  const en = (id: string) => stops.get(id)?.name.en ?? id;
  const named = (id: string) => knNamed(stops.get(id)!);
  const stopLink = (id: string) => (busy.has(id) ? `<a href="../../stop/${id}/">${named(id)}</a>` : named(id));
  const plate = (r: Route, to: string) => `<a href="${to}">${esc(r.number)}</a>`;
  const app = (route: Parameters<typeof href>[0]) => `../../${href(route)}`;
  const operator = (r: Route) => `${t(`operator.${r.operator}`)} bus`;
  const line = (...parts: string[]) => parts.filter(Boolean).join(' · ');

  function fare(r: Route): string {
    const f = fareText(net.fares, r.operator);
    if (!f) return '';
    return `Fare ${f.fare}${f.student ? ` (${f.student})` : ''}`;
  }

  function stopItems(r: Route): string {
    const gaps = (after: number) =>
      (r.missing ?? []).filter((m) => m.after === after).flatMap((m) => m.names.map((n) => `<li class="gap">${esc(n)}: ${t('route.unlocated').toLowerCase()}</li>`));
    return [...gaps(-1), ...r.stopIds.flatMap((id, i) => [`<li>${stopLink(id)}</li>`, ...gaps(i)])].join('\n');
  }

  function departures(r: Route): string {
    if (!r.departures?.length) return '';
    const items = r.departures.map((d) => `<li>From ${esc(en(d.fromStopId))} (${DAYS[d.days]}): ${d.times.join(', ')}. Checked ${d.checked}.</li>`);
    return `<h2>Departure times</h2>\n<ul>\n${items.join('\n')}\n</ul>`;
  }

  function related(r: Route): string {
    const own = new Set(r.stopIds);
    const shared = net.routes
      .map((o) => ({ o, n: new Set(o.stopIds.filter((id) => own.has(id))).size }))
      .filter(({ o, n }) => o !== r && n >= RELATED_STOPS)
      .sort((a, b) => b.n - a.n);
    if (!shared.length) return '';
    return `<section class="related" aria-labelledby="related">\n<h2 id="related">Routes sharing ${RELATED_STOPS} or more stops</h2>\n<p class="plates">${shared.map(({ o }) => plate(o, `../${o.id}/`)).join(' ')}</p>\n</section>`;
  }

  function routePage(r: Route): Page {
    const [from, to] = [en(r.from), en(r.to)];
    const freq = frequency(r);
    const incomplete = r.numberConfidence !== 'current' || !!r.missing?.length;
    return {
      path: `route/${r.id}/`,
      title: `${r.number} bus route in Mangalore: ${from} to ${to} | ${BRAND}`,
      description: `${operator(r)} ${r.number} runs from ${from} to ${to} in ${PLACE}: ${r.stopIds.length} stops${freq && `, ${freq}`}.`,
      crumbs: [HOME, allRoutes, { name: r.number, path: `route/${r.id}/` }],
      body: [
        `<h1><span class="plate">${esc(r.number)}</span><span class="vh">:</span> ${esc(from)} → ${esc(to)}</h1>`,
        `<p class="meta">${line(`${operator(r)} in ${PLACE}`, freq, fare(r))}</p>`,
        incomplete ? '<p class="note">Stops may be incomplete.</p>' : '',
        `<p class="actions"><a class="btn" href="${app({ name: 'route', params: { id: r.id } })}">Open in app</a><a class="btn" href="${app({ name: 'plan', params: {} })}">Plan a trip</a></p>`,
        departures(r),
        `<h2>${t('route.stops')}</h2>\n<ol class="stops rows">\n${stopItems(r)}\n</ol>`,
        related(r),
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  function stopPage(s: Stop): Page {
    const through = net.routes.filter((r) => r.stopIds.includes(s.id));
    const walk = mapsLink(s, 'directions')!;
    const routeItems = through.map((r) => {
      const toward = r.to === s.id && !r.oneWay ? r.from : r.to;
      return `<li>${plate(r, `../../route/${r.id}/`)} ${line(`to ${esc(en(toward))}`, frequency(r))}</li>`;
    });
    const points = (s.points ?? []).map((p) => {
      const plates = p.routes?.map((id) => plate(routes.get(id)!, `../../route/${id}/`)).join(' ');
      const at = line(p.toward ? `toward ${esc(en(p.toward))}` : '', plates ? `for ${plates}` : '', pointText(p));
      return `<li>${at} · <a href="${esc(mapsLink(p, 'directions')!)}">${t('maps.walk')}</a></li>`;
    });
    return {
      path: `stop/${s.id}/`,
      title: `Buses from ${s.name.en}, Mangalore: routes and stops | ${BRAND}`,
      description: `${through.length} bus routes stop at ${s.name.en}, ${PLACE}: ${through.map((r) => r.number).join(', ')}.`,
      crumbs: [HOME, { name: s.name.en, path: `stop/${s.id}/` }],
      body: [
        `<h1>${named(s.id)}</h1>`,
        `<p class="meta">Bus stop in ${PLACE} · ${pointText(s)} · <a href="${esc(walk)}">${t('maps.walk')}</a> (Google Maps)</p>`,
        s.approx ? `<p class="note">${t('approx.note')}.</p>` : '',
        `<p class="actions"><a class="btn" href="${app({ name: 'nearby', params: { stop: s.id } })}">Open in app</a><a class="btn" href="${app({ name: 'plan', params: { from: { kind: 'stop', id: s.id } } })}">Plan a trip from here</a></p>`,
        points.length ? `<h2>Boarding points</h2>\n<ul class="rows">\n${points.join('\n')}\n</ul>` : '',
        `<h2>${through.length} bus routes</h2>\n<ul class="lines">\n${routeItems.join('\n')}\n</ul>`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  const ranges = new Map<string, Route[]>();
  for (const r of [...net.routes].sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }))) {
    const tens = Math.floor(parseInt(r.number, 10) / 10) * 10;
    const range = Number.isNaN(tens) ? 'named' : `${tens || 1}-${tens + 9}`;
    ranges.set(range, [...(ranges.get(range) ?? []), r]);
  }
  const rangeName = (range: string) => (range === 'named' ? 'by name' : range.replace('-', '–'));
  const rangeCrumb = (range: string): Crumb => ({ name: `Routes ${rangeName(range)}`, path: `routes/${range}/` });

  function rangePage([range, rs]: [string, Route[]]): Page {
    const name = rangeName(range);
    return {
      path: `routes/${range}/`,
      title: `Bus routes ${name} in Mangalore | ${BRAND}`,
      description: `${rs.length} city bus routes in Mangalore, numbered ${name}: ${rs.map((r) => r.number).join(', ')}.`,
      crumbs: [HOME, allRoutes, rangeCrumb(range)],
      body: `<h1>Bus routes ${esc(name)} in Mangalore</h1>\n<p class="actions"><a class="btn" href="${app({ name: 'routes', params: {} })}">Open in app</a></p>\n<ul class="lines">\n${rs
        .map((r) => `<li>${plate(r, `../../route/${r.id}/`)} ${esc(en(r.from))} → ${esc(en(r.to))}`)
        .join('\n')}\n</ul>`,
    };
  }

  const index: Page = {
    path: allRoutes.path,
    title: `All bus routes in Mangalore | ${BRAND}`,
    description: `Every city bus route in ${PLACE}, private and KSRTC: ${net.routes.length} routes with their stops, how often they run and fares.`,
    crumbs: [HOME, allRoutes],
    items: [...ranges.keys()].map(rangeCrumb),
    body: `<h1>Bus routes in Mangalore</h1>\n<p class="actions"><a class="btn" href="../${href({ name: 'routes', params: {} })}">Open in app</a></p>\n<ul class="rows">\n${[...ranges]
      .map(([range, rs]) => `<li><a href="${range}/">Routes ${rangeName(range)}</a>: ${rs.length} routes</li>`)
      .join('\n')}\n</ul>`,
  };

  return [...net.routes.map(routePage), ...[...busy].map((id) => stopPage(stops.get(id)!)), index, ...[...ranges].map(rangePage)];
}

const sitemap = (urls: string[], lastmod: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${u}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;

const llms = (net: Network, siteUrl: string) => `# ${BRAND}

> ${PLACE} city bus routes and stops, private and KSRTC: which bus to take, where to catch it and when to get off. A free web app that works offline, in English, Kannada and Hindi.

${WARNING}

## Data

${credits()
  .map((c) => `- ${c}`)
  .join('\n')}

## Pages

- [All bus routes](${siteUrl}routes/): ${net.routes.length} routes with their stops, how often they run and fares
- [Sitemap](${siteUrl}sitemap.xml): every route page and every stop on ${BUSY_ROUTES} or more routes
`;

export function buildPages(net: Network, siteUrl: string): Map<string, string> {
  setLang('en');
  const shown = pageNetwork(net);
  const pages = site(shown);
  const files = new Map(pages.map((p) => [`${p.path}index.html`, layout(p, siteUrl)]));
  files.set('sitemap.xml', sitemap([siteUrl, ...pages.map((p) => siteUrl + p.path)], net.version));
  files.set('llms.txt', llms(shown, siteUrl));
  return files;
}

function homeBlock(net: Network): string {
  const stops = new Map(net.stops.map((s) => [s.id, s]));
  const routes = net.routes
    .filter((r) => r.headwayMin)
    .sort((a, b) => a.headwayMin! - b.headwayMin!)
    .slice(0, HOME_LINKS)
    .map((r) => `<li><a href="route/${r.id}/">${esc(r.number)}: ${esc(stops.get(r.from)!.name.en)} → ${esc(stops.get(r.to)!.name.en)}</a></li>`);
  const busy = busyStops(net)
    .sort((a, b) => routesAt(net, b.id) - routesAt(net, a.id))
    .slice(0, HOME_LINKS)
    .map((s) => `<li><a href="stop/${s.id}/">${knNamed(s)}</a></li>`);
  return `<header class="top-area top-area-edge"><h1 class="top-title">${BRAND}</h1></header>
<section class="home">
<p>${PLACE} city bus routes and stops, private and KSRTC, with how often each bus runs and the fare. Find your bus, the stop to catch it and when to get off, in English, <span lang="kn">ಕನ್ನಡ</span> or <span lang="hi">हिन्दी</span>; it works offline and is free.</p>
<p><a href="routes/">All ${net.routes.length} bus routes in Mangalore</a></p>
<h2>Busy routes</h2>
<ul>${routes.join('')}</ul>
<h2>Busy stops</h2>
<ul>${busy.join('')}</ul>
</section>`;
}

/** Fills index.html's `<!--home-->` with crawlable links the app replaces on mount, and adds the homepage JSON-LD (#310). */
export function withHome(indexHtml: string, net: Network, siteUrl: string): string {
  const app = { name: BRAND, url: siteUrl };
  const ld = jsonLd(
    { '@type': 'WebSite', ...app },
    {
      '@type': 'WebApplication',
      ...app,
      applicationCategory: 'TravelApplication',
      operatingSystem: 'Any',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
      inLanguage: ['en', 'kn', 'hi'],
    },
  );
  return indexHtml.replace('</head>', `${ld}\n</head>`).replace('<!--home-->', homeBlock(pageNetwork(net)));
}
