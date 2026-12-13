import { BRAND } from '../../src/brand';
import type { Network } from '../../src/types';
import { esc, jsonLd, PLACE } from './layout';
import { busyStops, knNamed, pageNetwork, routesAt } from './pages';

const HOME_LINKS = 6;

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
