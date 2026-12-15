// Merge data/raw/ and data/manual/ into network.json plus the facts for report.md (docs/SPEC.md → Data pipeline).
import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import { buildSearchIndex, type SearchEntry } from '../../src/routing/search';
import type { BoardingPoint, Departures, Fare, Network, Operator, Place, Route, Stop } from '../../src/types';
import type { BlogRoute } from '../fetch-mangaloreindia';
import type { MbusSnapshot } from '../fetch-mangalurubus';
import type { SlimElement } from '../fetch-raw';
import { blogDisagreements, blogDrafts, corridorPairs, type BlogDisagreement } from './blog';
import { sourceDrafts, type Comparison, type Sources } from './drafts';
import { keptIds, keptRouteIds, movedIds, record, routeSuccessors, successors, type IdChange } from './ids';
import { matchTimetable, newerTimings, parseTimetable, type TimetableReport } from './ksrtc-timetable';
import { createMatcher, isLandmark, SAME_STOP_M, TIERS, type Aliases, type ManualStop, type Match, type Tier } from './match';
import { parseCsv, parseWikipedia } from './parse';
import { last, UNKNOWN_HEADWAY, type Draft } from './route-draft';
import { snapStops } from './snap';

/** Consecutive stops farther apart than this are a likely wrong match (spec → Testing → Data validation). */
export const MAX_HOP_M = 5000;
export const NEAR_STOP_M = 800;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface ManualRoute {
  /** The route number, or KSRTC's destination name when it has none; kept as written. */
  number: string;
  stops: string[];
  source: string;
  headwayText?: string;
  headwayMin?: number;
  oneWay?: boolean;
}
export type Timing = Departures & { routeId: string };
/** A stops.json entry without coordinates: a stop name no OSM feature carries, waiting for a hand-collected location. */
export interface UnlocatedStop {
  name: string;
  comment?: string;
}
/** A rider's or a board's word on a route; see data/manual/README.md. */
export type Correction = { source: string; date: string } & (
  | { type: 'addRoute'; number: string; stopIds: string[]; operator?: Operator }
  | { type: 'replaceStops'; routeId: string; stopIds: string[] }
  | { type: 'renumber'; routeId: string; number: string }
  | { type: 'discontinue'; routeId: string }
);
/** Stops a source leaves out between two stops it lists one after the other, more than MAX_HOP_M apart. */
export interface Gap {
  between: [string, string];
  via: string[];
  source: string;
}
export type ManualBoarding = BoardingPoint & { stopId: string };
export interface ManualData {
  aliases: Aliases;
  stops: (ManualStop | UnlocatedStop)[];
  ksrtc: ManualRoute[];
  gaps: Gap[];
  corrections: Correction[];
  timings: Timing[];
  fares: Fare[];
  boarding: ManualBoarding[];
  /** data/manual/id-history.json: never shrinks. */
  idHistory: IdChange[];
}
/** The ids the committed network.json gave out. */
export type Previous = Pick<Network, 'stops' | 'routes' | 'places'>;
export interface RawData {
  wikipedia: string;
  csv: string;
  overpass: { elements: SlimElement[] };
  mangalurubus: MbusSnapshot;
  blog: BlogRoute[];
  manifest: { sources: Network['sources'] };
  ksrtcTimetable?: string;
}

export interface Report {
  version: string;
  counts: Record<string, number>;
  /** Located stop names and the route-stop references they cover, per matching tier. */
  tiers: { tier: Tier; names: number; routes: number }[];
  /** Names with no coordinates (ambiguous ones included), most routes first, minus those in handCollect. */
  unmatched: { name: string; spellings: string[]; routes: number; ambiguous: boolean }[];
  /** Unmatched names that stops.json lists without coordinates. */
  handCollect: { name: string; routes: number }[];
  ambiguous: { name: string; routes: number; candidates: string[] }[];
  fuzzy: { name: string; routes: number; osm: string[] }[];
  unconfirmed: { wiki: string; csv: string }[];
  comparison: Comparison;
  /** Frequencies no route took, routes whose frequency differs from the rule before #141, and routes timed by a shorter trip of the same bus. */
  frequencies: {
    unused: Sources['unusedFrequencies'];
    byNumber: { route: string; byNumber: string; byRoute: string }[];
    shorterTrip: { route: string; row: string; frequency: string }[];
  };
  wrongMatches: { route: string; stop: string; km: number }[];
  /** Stops moved onto a real bus stop, platform or bus station (#76). */
  snaps: { name: string; routes: number; from: string; to: string; metres: number; reason: string }[];
  approx: { name: string; routes: number; from: string }[];
  dropped: { route: string; matched: number; total: number }[];
  partial: { route: string; missing: string[] }[];
  timetable?: TimetableReport;
  blog: { added: string[]; disagree: BlogDisagreement[] };
  /** A Wikipedia, CSV or blog route next to one of ours under another number on its corridor (#284). */
  corridors: { route: string; ours: string }[];
}

export const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const nearStopIds = (p: LatLon, stops: Stop[]): string[] =>
  stops
    .map((s) => ({ id: s.id, d: haversine(p, s) }))
    .filter((x) => x.d <= NEAR_STOP_M)
    .sort((a, b) => a.d - b.d || byText(a.id, b.id))
    .map((x) => x.id);
export const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
function claim(taken: Set<string>, base: string): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}
const osmLabel = (e: SlimElement) => {
  const name = e.tags.name ?? e.tags['name:en'];
  return `${e.type} ${e.id}${name ? ` "${name}"` : ''} (${e.lat?.toFixed(4)}, ${e.lon?.toFixed(4)})`;
};

/** Indexes of the longest in-order run of points whose consecutive hops are all ≤ MAX_HOP_M. */
export function longestChain(pts: LatLon[]): number[] {
  const len = pts.map(() => 1);
  const prev = pts.map(() => -1);
  for (let i = 0; i < pts.length; i++)
    for (let j = 0; j < i; j++)
      if (len[j] + 1 > len[i] && haversine(pts[j], pts[i]) <= MAX_HOP_M) [len[i], prev[i]] = [len[j] + 1, j];
  let end = 0;
  for (let i = 1; i < len.length; i++) if (len[i] > len[end]) end = i;
  const out: number[] = [];
  for (let i = pts.length ? end : -1; i >= 0; i = prev[i]) out.unshift(i);
  return out;
}

export function buildNetwork(
  raw: RawData,
  manual: ManualData,
  previous: Previous = { stops: [], routes: [], places: [] },
): { network: Network; report: Report; idHistory: IdChange[] } {
  const mbusStops = raw.mangalurubus.places.flatMap((p): ManualStop[] =>
    p.busStop ? [{ name: p.name, lat: p.busStop.lat, lon: p.busStop.lon, source: `mangaluru-bus.in/location/${p.slug}`, exact: true }] : [],
  );
  const matcher = createMatcher(raw.overpass.elements, manual.aliases, manual.stops.filter((s): s is ManualStop => 'lat' in s), mbusStops);
  const { key } = matcher;
  const unlocated = new Set(manual.stops.filter((s) => !('lat' in s)).map((s) => key(s.name)));
  const busStopDescriptionByKey = new Map(raw.mangalurubus.places.flatMap((p) => (p.busStop?.description ? [[key(p.name), p.busStop.description] as const] : [])));

  const sources = sourceDrafts(parseWikipedia(raw.wikipedia), parseCsv(raw.csv), raw.mangalurubus, key);
  const bridge = (names: string[]) =>
    names.flatMap((n, i) => {
      const [a, b] = [key(names[i - 1] ?? ''), key(n)];
      for (const g of manual.gaps) {
        const [x, y] = g.between.map(key);
        if (a === x && b === y) return [...g.via, n];
        if (a === y && b === x) return [...g.via].reverse().concat(n);
      }
      return [n];
    });
  const higher: Draft[] = [
    ...sources.drafts,
    ...manual.ksrtc.map(
      (k): Draft => ({
        label: `${k.number} (ksrtc.json)`,
        number: k.number,
        numberConfidence: 'current',
        operator: 'ksrtc',
        names: k.stops,
        headwayText: k.headwayText ?? UNKNOWN_HEADWAY,
        ...(k.headwayMin ? { headwayMin: k.headwayMin } : {}),
        oneWay: !!k.oneWay,
        searchNumbers: [],
      }),
    ),
  ];
  const blog = blogDrafts(raw.blog, new Set([...higher.map((d) => d.number), ...manual.corrections.flatMap((c) => ('number' in c ? [c.number] : []))]));
  const drafts = [...higher, ...blog.drafts].map((d) => ({ ...d, names: bridge(d.names) }));
  // Identical drafts (two Wikipedia rows joined to one CSV row, repeated CSV rows) become one route.
  const signature = (d: Draft) => [d.number, d.operator, d.numberConfidence, ...d.names].join('|');
  const signatures = new Set<string>();
  const unique = drafts.filter((d) => !signatures.has(signature(d)) && !!signatures.add(signature(d)));

  // Stop matching: one lookup per normalised name; names that land on the same OSM feature(s) become one stop.
  const spellings = new Map<string, Map<string, number>>(); // key → raw spelling → routes using it
  const routesUsing = new Map<string, number>();
  const sourced = new Set(unique.filter((d) => !d.blog).flatMap((d) => d.names));
  const sourcedKeys = new Set(Array.from(sourced, key));
  for (const d of unique) {
    for (const rawName of new Set(d.names)) {
      const s = spellings.get(key(rawName)) ?? new Map<string, number>();
      spellings.set(key(rawName), s.set(rawName, (s.get(rawName) ?? 0) + 1));
    }
    for (const k of new Set(d.names.map(key))) routesUsing.set(k, (routesUsing.get(k) ?? 0) + 1);
  }
  const keys = Array.from(spellings.keys()).sort(byText);
  const matches = new Map(keys.map((k) => [k, matcher.match(k, Array.from(spellings.get(k)!.keys()))]));
  const mbusNames = new Set(raw.mangalurubus.places.map((p) => p.name));
  const rank = (name: string) => Number(mbusNames.has(name)) * 2 + Number(sourced.has(name));
  const commonest = (ks: string[]) =>
    ks
      .flatMap((k) => Array.from(spellings.get(k)!))
      .sort((a, b) => rank(b[0]) - rank(a[0]) || b[1] - a[1] || byText(a[0], b[0]))
      .map(([n]) => n);

  type Matched = Extract<Match, { kind: 'matched' }>;
  const identity = (m: Matched) => (m.manual ? `manual ${m.manual.name}` : m.elements.map((e) => `${e.type}/${e.id}`).join(','));
  const groups = new Map<string, { m: Matched; keys: string[] }>();
  for (const [k, m] of matches) {
    if (m.kind !== 'matched') continue;
    const g = groups.get(identity(m)) ?? { m, keys: [] };
    g.keys.push(k);
    groups.set(identity(m), g);
  }
  type Group = { m: Matched; keys: string[]; names: string[]; en: string; lat: number; lon: number };
  const stopGroups: Group[] = Array.from(groups.values()).map((g) => {
    const names = commonest(g.keys);
    return { ...g, names, en: g.m.manual?.name ?? names[0], lat: round5(g.m.lat), lon: round5(g.m.lon) };
  });
  const groupByKey = new Map(stopGroups.flatMap((g) => g.keys.map((k) => [k, g] as const)));

  // Routes: matched stops in order; drop the stops a > 5 km hop marks as wrong; a route needs ≥ 2 stops.
  const wrongMatches: Report['wrongMatches'] = [];
  const dropped: Report['dropped'] = [];
  const partial: Report['partial'] = [];
  const dedupe = <T>(xs: T[]) => xs.filter((x, i) => x !== xs[i - 1]);
  const chains: { d: Draft; stops: Group[] }[] = [];
  const unusedFrequencies = [...sources.unusedFrequencies];
  for (const d of unique) {
    const matched = dedupe(d.names.flatMap((n) => groupByKey.get(key(n)) ?? []));
    const chain = longestChain(matched);
    matched.forEach((p, i) => {
      if (chain.includes(i)) return;
      const hops = [matched[i - 1], matched[i + 1]].filter(Boolean).map((q) => haversine(p, q));
      wrongMatches.push({ route: d.label, stop: p.en, km: Math.round(Math.min(...hops) / 100) / 10 });
    });
    const stops = dedupe(chain.map((i) => matched[i]));
    if (stops.length < 2 || (d.blog && chain.length < matched.length)) {
      dropped.push({ route: d.label, matched: stops.length, total: d.names.length });
      if (d.headwayText !== UNKNOWN_HEADWAY) unusedFrequencies.push({ row: d.frequencyFrom ?? d.label, frequency: d.headwayText, why: `${d.label} dropped: fewer than 2 located stops` });
      continue;
    }
    const missing = Array.from(new Set(d.names.filter((n) => !groupByKey.has(key(n)))));
    if (missing.length) partial.push({ route: d.label, missing });
    chains.push({ d, stops });
  }

  const previousBase = (s: Stop) => slug(s.name.en);
  const groupBase = (g: Group) => slug(g.en);
  const previousNow = movedIds(manual.idHistory, 'stop', new Set(previous.stops.map((s) => s.id)));
  const corrected = new Set(manual.corrections.flatMap((c) => ('stopIds' in c ? c.stopIds.map((id) => previousNow[id] ?? id) : [])));
  const correctedGroups = keptIds(previous.stops.filter((s) => corrected.has(s.id)), previousBase, stopGroups, groupBase).keys();
  const onRoute = new Set([...chains.flatMap((c) => c.stops), ...correctedGroups]);
  const keptStops = keptIds(previous.stops, previousBase, stopGroups, groupBase, (g) => onRoute.has(g));
  const takenStops = new Set(keptStops.values());
  const stopIdByKey = new Map<string, string>();
  const groupOf = new Map<string, Group>();
  const allStops: Stop[] = stopGroups
    .sort((a, b) => Number(onRoute.has(b)) - Number(onRoute.has(a)) || byText(a.en, b.en) || byText(a.keys[0], b.keys[0]))
    .map((g) => {
      const { m, keys: ks, names, en } = g;
      const id = keptStops.get(g) ?? claim(takenStops, slug(en));
      for (const k of ks) stopIdByKey.set(k, id);
      groupOf.set(id, g);
      const tag = (t: string) => m.elements.find((e) => e.tags[t])?.tags[t];
      const [kn, hi] = [tag('name:kn'), tag('name:hi')];
      // OSM spellings first, so "Someshwara" wins over the source's "SOMESHWARA".
      const seen = new Set([normalise(en)]);
      const aliases = [...m.elements.map((e) => e.tags.name ?? ''), ...names, ...ks.map((k) => busStopDescriptionByKey.get(k) ?? '')]
        .filter((n) => n && !seen.has(normalise(n)) && seen.add(normalise(n)))
        .sort(byText);
      return { id, name: { en, ...(kn ? { kn } : {}), ...(hi ? { hi } : {}) }, lat: g.lat, lon: g.lon, aliases };
    });
  const unlocatedRuns = (names: string[], stopIds: string[]) => {
    const runs: NonNullable<Route['missing']> = [];
    let at = -1;
    for (const n of names) {
      const id = stopIdByKey.get(key(n));
      if (id) {
        const j = stopIds.indexOf(id, at + 1);
        if (j >= 0) at = j;
        continue;
      }
      const name = commonest([key(n)])[0];
      const run = last(runs);
      if (run?.after !== at) runs.push({ after: at, names: [name] });
      else if (!run.names.includes(name)) run.names.push(name);
    }
    return runs;
  };

  const draftOf = new Map<Route, Draft>();
  let routes = chains.map(({ d, stops }) => {
    const stopIds = stops.map((g) => stopIdByKey.get(g.keys[0])!);
    const route: Route = {
      id: '',
      number: d.number,
      numberConfidence: d.numberConfidence,
      ...(d.blog && { source: 'blog' as const }),
      operator: d.operator,
      from: stopIds[0],
      to: last(stopIds),
      stopIds,
      ...(d.headwayMin ? { headwayMin: d.headwayMin } : {}),
      headwayText: d.headwayText,
      oneWay: d.oneWay,
    };
    draftOf.set(route, d);
    return route;
  });

  const nameRoutes = () => {
    const shared = new Set(routes.map((r) => slug(r.number)).filter((n, i, all) => all.indexOf(n) !== i));
    const idBase = (r: Route) => slug(shared.has(slug(r.number)) ? `${r.number} ${r.from} ${r.to}` : r.number);
    const byIdBase = (a: Route, b: Route) =>
      byText(idBase(a), idBase(b)) || byText(a.stopIds.join(' '), b.stopIds.join(' ')) || byText(signature(draftOf.get(a)!), signature(draftOf.get(b)!));
    const sorted = [...routes].sort(byIdBase);
    const kept = keptRouteIds(previous.routes, sorted, idBase, stopNow);
    const taken = new Set(kept.values());
    for (const r of sorted) r.id = kept.get(r) ?? claim(taken, idBase(r));
  };

  const idsOf = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const stopNames = (s: Stop) => [s.name.en, ...s.aliases];
  const stopMoved = movedIds(record(manual.idHistory, successors('stop', previous.stops, allStops, stopNames)), 'stop', idsOf(allStops));
  const stopNow = (id: string) => stopMoved[id] ?? id;
  const routeById = (id: string) => {
    const moved = movedIds(record(manual.idHistory, routeSuccessors(previous.routes, routes, stopNow)), 'route', idsOf(routes));
    return routes.find((x) => x.id === (moved[id] ?? id));
  };
  const correct = (c: Correction) => {
    const what = `corrections.json: ${c.type} ${c.type === 'addRoute' ? c.number : c.routeId}`;
    if (!c.source?.trim() || !ISO_DATE.test(c.date ?? '')) throw new Error(`${what} needs a source and a date (YYYY-MM-DD)`);
    if (c.type === 'addRoute') {
      const { number, operator = 'private' } = c;
      const stopIds = c.stopIds.map(stopNow);
      const route: Route = { id: '', number, numberConfidence: 'current', operator, from: stopIds[0], to: last(stopIds), stopIds, headwayText: UNKNOWN_HEADWAY, oneWay: false };
      routes.push(route);
      draftOf.set(route, { label: `${number} (corrections.json)`, number, numberConfidence: 'current', operator, names: [], headwayText: UNKNOWN_HEADWAY, oneWay: false, searchNumbers: [] });
      return;
    }
    const r = routeById(c.routeId);
    if (!r) throw new Error(`${what}: no such route`);
    if (c.type === 'discontinue') routes = routes.filter((x) => x !== r);
    else if (c.type === 'renumber') Object.assign(r, { number: c.number, numberConfidence: 'current' });
    else if (c.type === 'replaceStops') {
      const stopIds = c.stopIds.map(stopNow);
      Object.assign(r, { stopIds, from: stopIds[0], to: last(stopIds), numberConfidence: 'current' });
    } else throw new Error(`${what}: unknown type`);
  };

  nameRoutes();
  // Merge rule 6: corrections.json last.
  for (const c of manual.corrections) {
    correct(c);
    nameRoutes();
  }
  const handTimed = manual.timings.map(({ routeId, ...dep }) => {
    const route = routeById(routeId);
    if (!route) throw new Error(`timings.json: no route "${routeId}"`);
    return { route, departures: { ...dep, fromStopId: stopNow(dep.fromStopId), times: [...dep.times].sort() } };
  });
  const timetable = raw.ksrtcTimetable === undefined ? undefined : matchTimetable(parseTimetable(raw.ksrtcTimetable), routes, (n) => stopIdByKey.get(key(n)), key);
  const timings = newerTimings(handTimed, timetable?.timed ?? []);
  for (const { route, departures } of timings.kept) (route.departures ??= []).push(departures);
  for (const r of routes) {
    const gaps = unlocatedRuns(draftOf.get(r)!.names, r.stopIds);
    if (gaps.length) r.missing = gaps;
  }

  const placeOfName = (n: string) => {
    const m = matches.get(key(n)) ?? matcher.match(key(n), [n]);
    return m.kind === 'matched' ? identity(m) : undefined;
  };
  const routeLabel = (r: Route) => `${r.number} (${r.id}): ${groupOf.get(r.from)!.en} → ${groupOf.get(r.to)!.en}`;
  const shown = (rs: Route[]) => rs.map((r) => ({ number: r.number, label: routeLabel(r), places: r.stopIds.map((id) => identity(groupOf.get(id)!.m)) }));
  const ours = shown(routes.filter((r) => r.source !== 'blog'));
  const blogOut = routes.filter((r) => r.source === 'blog');
  const byRoute = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
  const disagree = blogDisagreements(blog.known, ours, placeOfName).sort((a, b) => byRoute(a.route, b.route));
  const keptOut = routes.filter((r) => !r.source && r.numberConfidence === 'old');
  const current = routes.filter((r) => r.numberConfidence === 'current');
  const corridors = [...corridorPairs(shown(keptOut), shown(current), sources.sameCorridor), ...corridorPairs(shown(blogOut), ours, sources.sameCorridor)].sort(
    (a, b) => byRoute(a.route, b.route) || byRoute(a.ours, b.ours),
  );

  const used = new Set(routes.flatMap((r) => r.stopIds));
  const stops = allStops.filter((s) => used.has(s.id));

  const onStop = (id: string) => {
    const { m } = groupOf.get(id)!;
    return !m.approx && (!m.manual || !!m.manual.exact);
  };
  const snapStopInput = stops.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, keys: groupOf.get(s.id)!.keys, exact: onStop(s.id) }));
  const snapOf = new Map(snapStops(snapStopInput, routes, raw.overpass.elements, key, MAX_HOP_M).map((x) => [x.stopId, x]));
  for (const s of stops) {
    const snap = snapOf.get(s.id);
    if (snap) Object.assign(s, { lat: round5(snap.el.lat), lon: round5(snap.el.lon) });
    else if (!onStop(s.id)) s.approx = true;
  }

  for (const { stopId, lat, lon, routes: on, toward, source } of manual.boarding) {
    const stop = stops.find((s) => s.id === stopNow(stopId));
    if (!stop) throw new Error(`boarding.json: no stop "${stopId}"`);
    const point: BoardingPoint = {
      lat: round5(lat),
      lon: round5(lon),
      ...(on && { routes: on.map((id) => routeById(id)?.id ?? id) }),
      ...(toward && { toward: stopNow(toward) }),
      source,
    };
    (stop.points ??= []).push(point);
  }

  // Places: named landmarks and place names within 800 m of a stop, minus the features already used as stops unless
  // the previous build had the place, so a saved place keeps resolving (#284).
  const usedElements = new Set(Array.from(groups.values()).flatMap((g) => (g.keys.some((k) => sourcedKeys.has(k)) ? g.m.elements : [])));
  const placeBase = (p: { name: string }) => slug(p.name);
  const placeBefore = (e: SlimElement) => previous.places.some((q) => placeBase(q) === slug(e.tags.name) && haversine(q, { lat: e.lat!, lon: e.lon! }) <= SAME_STOP_M);
  const placeTags: Record<string, string>[] = [];
  const places: Place[] = [];
  const candidates = raw.overpass.elements
    .filter((e) => e.lat !== undefined && e.lon !== undefined && e.tags.name && (e.tags.place || isLandmark(e.tags)) && (!usedElements.has(e) || placeBefore(e)))
    .sort((a, b) => byText(a.tags.name, b.tags.name) || a.lat! - b.lat! || a.lon! - b.lon!);
  for (const e of candidates) {
    const p = { lat: e.lat!, lon: e.lon! };
    const near = nearStopIds(p, stops);
    if (!near.length || places.some((q) => normalise(q.name) === normalise(e.tags.name) && haversine(p, q) <= SAME_STOP_M)) continue;
    places.push({ id: '', name: e.tags.name, lat: round5(p.lat), lon: round5(p.lon), nearStopIds: near });
    placeTags.push(e.tags);
  }
  const keptPlaces = keptIds(previous.places, placeBase, places, placeBase);
  const takenPlaces = new Set(keptPlaces.values());
  for (const p of [...places].sort((a, b) => byText(placeBase(a), placeBase(b)) || a.lat - b.lat || a.lon - b.lon)) p.id = keptPlaces.get(p) ?? claim(takenPlaces, placeBase(p));

  const stopMoves = successors('stop', previous.stops, stops, stopNames);
  const stopMovedTo = new Map(stopMoves.map((c) => [c.from, c.to]));
  const history = record(manual.idHistory, [
    ...stopMoves,
    ...routeSuccessors(previous.routes, routes, (id) => stopMovedTo.get(id) ?? id),
    ...successors('place', previous.places, places, (p) => [p.name]),
  ]);

  const numbers = new Set(ours.map((r) => r.number));
  const entries: SearchEntry[] = [
    ...stops.map((s): SearchEntry => ({ kind: 'stop', id: s.id, names: [s.name.en, s.name.kn ?? '', s.name.hi ?? '', ...s.aliases] })),
    ...places.map((p, i): SearchEntry => ({ kind: 'place', id: p.id, names: [p.name, placeTags[i]['name:kn'] ?? '', placeTags[i]['name:hi'] ?? ''] })),
    ...routes.map((r): SearchEntry => ({ kind: 'route', id: r.id, names: [r.number, ...draftOf.get(r)!.searchNumbers.filter((n) => !numbers.has(n))] })),
  ];

  const version = raw.manifest.sources
    .map((s) => s.fetched)
    .sort(byText)
    .pop()!;
  const network: Network = {
    version,
    sources: raw.manifest.sources.map(({ name, url, licence, fetched }) => ({ name, url, licence, fetched })),
    stops,
    routes,
    fares: manual.fares,
    places,
    moved: { stop: movedIds(history, 'stop', idsOf(stops)), place: movedIds(history, 'place', idsOf(places)), route: movedIds(history, 'route', idsOf(routes)) },
    searchIndex: buildSearchIndex(entries),
  };

  const byImpact = <T extends { routes: number; name: string }>(xs: T[]) => xs.sort((a, b) => b.routes - a.routes || byText(a.name, b.name));
  const named = (k: string) => ({ name: commonest([k])[0], routes: routesUsing.get(k)! });
  const refs = (ks: string[]) => ks.reduce((n, k) => n + routesUsing.get(k)!, 0);
  const located = keys.filter((k) => matches.get(k)!.kind === 'matched');
  const matchedBy = (k: string) => matches.get(k) as Matched;
  const unmatchedKeys = keys.filter((k) => matches.get(k)!.kind !== 'matched');
  const unmatched = byImpact(
    unmatchedKeys.filter((k) => !unlocated.has(k)).map((k) => ({ ...named(k), spellings: commonest([k]), ambiguous: matches.get(k)!.kind === 'ambiguous' })),
  );
  const locatedRefs = routes.flatMap((r) =>
    Array.from(new Set(draftOf.get(r)!.names.map(key)))
      .map((k) => stopIdByKey.get(k) ?? '')
      .filter((id) => r.stopIds.includes(id)),
  );
  const tierOf = (id: string) => groupOf.get(id)!.m.tier;
  const routesAt = (id: string) => routes.filter((r) => r.stopIds.includes(id)).length;
  const origin = (id: string) => {
    const { m } = groupOf.get(id)!;
    return `${m.tier}: ${m.manual ? m.manual.source : m.elements.map(osmLabel).join('; ')}`;
  };
  const report: Report = {
    version,
    counts: {
      ...sources.counts,
      ksrtcRoutes: manual.ksrtc.length,
      blogRows: raw.blog.length,
      blogNew: blog.drafts.length,
      blogRoutesOut: blogOut.length,
      duplicates: sources.counts.duplicates + drafts.length - unique.length,
      routesOut: routes.length,
      ksrtcRoutesOut: routes.filter((r) => r.operator === 'ksrtc').length,
      routesDropped: dropped.length,
      routesPartial: partial.length,
      stopNames: keys.length,
      stopNamesMatched: located.length,
      stopNamesAmbiguous: keys.filter((k) => matches.get(k)!.kind === 'ambiguous').length,
      stopNamesApprox: located.filter((k) => matchedBy(k).approx).length,
      stopRefs: refs(keys),
      stopRefsMatched: refs(located),
      stopRefsLocated: locatedRefs.length,
      stopRefsOnStopByName: locatedRefs.filter((id) => onStop(id) && !groupOf.get(id)!.m.manual).length,
      stopRefsOnStopBefore: locatedRefs.filter((id) => onStop(id) && tierOf(id) !== 'MangaluruBus').length,
      stopRefsOnStopMbus: locatedRefs.filter(onStop).length,
      stopRefsOnStop: locatedRefs.filter((id) => onStop(id) || snapOf.has(id)).length,
      routesFiveStops: routes.filter((r) => r.stopIds.length >= 5).length,
      stopsOut: stops.length,
      stopsOnStop: stops.filter((s) => !s.approx).length,
      stopsOnMbus: stops.filter((s) => tierOf(s.id) === 'MangaluruBus').length,
      placesOut: places.length,
      routesWithFrequency: routes.filter((r) => r.headwayMin).length,
      routesWithFrequencyByNumber: routes.filter((r) => (draftOf.get(r)!.byNumber ?? r).headwayMin).length,
    },
    tiers: TIERS.map((tier) => {
      const ks = located.filter((k) => matchedBy(k).tier === tier);
      return { tier, names: ks.length, routes: refs(ks) };
    }),
    unmatched,
    handCollect: byImpact(unmatchedKeys.filter((k) => unlocated.has(k)).map(named)),
    ambiguous: byImpact(
      keys.flatMap((k) => {
        const m = matches.get(k)!;
        return m.kind === 'ambiguous' ? [{ ...named(k), candidates: m.elements.map(osmLabel) }] : [];
      }),
    ),
    fuzzy: byImpact(
      keys.flatMap((k) => {
        const m = matches.get(k)!;
        return m.kind === 'matched' && m.tier.startsWith('fuzzy') ? [{ ...named(k), osm: m.elements.map(osmLabel) }] : [];
      }),
    ),
    unconfirmed: sources.unconfirmed,
    comparison: sources.comparison,
    frequencies: {
      unused: unusedFrequencies,
      byNumber: routes.flatMap((r) => {
        const d = draftOf.get(r)!;
        const from = (f: Pick<Draft, 'headwayText' | 'frequencyFrom'>) => (f.frequencyFrom ? `${f.headwayText} (${f.frequencyFrom})` : f.headwayText);
        return d.byNumber ? [{ route: `${r.number} (${r.id})`, byNumber: from(d.byNumber), byRoute: from({ headwayText: r.headwayText, frequencyFrom: d.frequencyFrom }) }] : [];
      }),
      shorterTrip: routes.flatMap((r) => {
        const d = draftOf.get(r)!;
        return d.shorterTrip ? [{ route: `${r.number} (${r.id})`, row: d.frequencyFrom!, frequency: r.headwayText }] : [];
      }),
    },
    wrongMatches,
    dropped,
    partial,
    snaps: byImpact(
      stops.flatMap((s) => {
        const snap = snapOf.get(s.id);
        if (!snap) return [];
        const reason = snap.reason === 'name' ? 'same name' : `nearest on its routes, ${Math.round(snap.corridorM)} m off the line`;
        return [{ name: s.name.en, routes: routesAt(s.id), from: origin(s.id), to: osmLabel(snap.el), metres: Math.round(snap.metres), reason }];
      }),
    ),
    approx: byImpact(stops.filter((s) => s.approx).map((s) => ({ name: s.name.en, routes: routesAt(s.id), from: origin(s.id) }))),
    blog: { added: blogOut.map(routeLabel), disagree },
    corridors,
    ...(timetable && { timetable: { rows: timetable.rows, matched: timetable.matched, unmatched: timetable.unmatched, conflicts: timings.conflicts } }),
  };
  return { network, report, idHistory: history };
}
