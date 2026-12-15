import { PATHS, type MbusSnapshot } from '../fetch-mangalurubus';
import { assignFrequencies, type UnusedFrequency } from './frequencies';
import { jaroWinkler } from './jaro-winkler';
import { FUZZY_MIN } from './match';
import { cleanNumber, type CsvRoute, type WikiRoute } from './parse';
import { best, ends, equal, last, sameEnds, UNKNOWN_HEADWAY, type Draft, type Fit, type Same } from './route-draft';

/** A route with this share of its stops in another's order is that route: a Wikipedia or CSV route merges into MangaluruBus's under its number (#83, #284), and a monthly refresh reports a renumbering. */
export const SAME_ROUTE_SHARE = 0.7;

export interface Comparison {
  /** MangaluruBus routes no Wikipedia or CSV route matched. */
  mbusOnly: string[];
  /** Wikipedia and CSV routes MangaluruBus lacks under their number: kept, with numberConfidence "old" (#284); rows under one number on one route at one frequency are one route (#296). */
  kept: string[];
  /** The same route in both under one number, between different ends; MangaluruBus's is kept. */
  differ: { mbus: string; other: string }[];
  /** Wikipedia and CSV routes left out: their number is a different MangaluruBus route. */
  taken: { other: string; mbus: string }[];
}

export interface Sources {
  drafts: Draft[];
  counts: Record<string, number>;
  unconfirmed: { wiki: string; csv: string }[];
  comparison: Comparison;
  unusedFrequencies: UnusedFrequency[];
  sameCorridor: Map<string, string[]>;
}

function longestCommonRun<T>(a: T[], b: T[], same: Same<T>): number {
  let prev: number[] = new Array(b.length + 1).fill(0);
  for (const x of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) row[j] = same(x, b[j - 1]) ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  return prev[b.length];
}

/** The share of `a`'s stops that `b` visits in the same order, either way round. */
export const shareInOrder = <T>(a: T[], b: T[], same: Same<T> = equal) =>
  Math.max(longestCommonRun(a, b, same), longestCommonRun(a, [...b].reverse(), same)) / a.length;

/** Stop sequences of one route, whatever its number: the same ends and SAME_ROUTE_SHARE of `a` in order. */
export const sameRoute = <T>(a: T[], b: T[], same: Same<T> = equal) => sameEnds(a, b, same) && shareInOrder(a, b, same) >= SAME_ROUTE_SHARE;

const addSearchNumbers = (to: Draft, from: Draft) => to.searchNumbers.push(...from.searchNumbers.filter((n) => !to.searchNumbers.includes(n)));

/**
 * Merge rule 3: names "roughly match" when the shorter is a run of words in the longer ("Mukka" in "NITK Mukka",
 * "J.M. Road" in "Bajal J M Road"), or when they are close ignoring spaces ("Eliyar Padavu").
 */
function roughlySame(a: string, b: string): boolean {
  const [x, y] = [a, b].sort((p, q) => p.length - q.length);
  const n = x.split(' ').length;
  const yw = y.split(' ');
  let same = jaroWinkler(x.replace(/ /g, ''), y.replace(/ /g, '')) >= FUZZY_MIN;
  for (let i = 0; !same && i + n <= yw.length; i++) same = jaroWinkler(x, yw.slice(i, i + n).join(' ')) >= FUZZY_MIN;
  return same;
}

export function sourceDrafts(wiki: WikiRoute[], csv: CsvRoute[], mbus: MbusSnapshot, key: (name: string) => string): Sources {
  const memo = new Map<string, Map<string, boolean>>();
  const sameKey = (a: string, b: string) => {
    let known = memo.get(a);
    if (!known) memo.set(a, (known = new Map()));
    let same = known.get(b);
    if (same === undefined) known.set(b, (same = roughlySame(a, b)));
    return same;
  };
  const sameName = (a: string, b: string) => sameKey(key(a), key(b));

  const place = new Map(mbus.places.map((p) => [p.id, p.name]));
  const primary = mbus.routes.map(
    (r): Draft => ({
      label: `${cleanNumber(r.name)} (MangaluruBus)`,
      number: cleanNumber(r.name),
      numberConfidence: 'current',
      operator: r.govt ? 'ksrtc' : 'private',
      names: r.placeIds.map((id) => place.get(id)!),
      headwayText: UNKNOWN_HEADWAY,
      oneWay: r.direction !== 'both',
      searchNumbers: [],
    }),
  );

  /** The CSV stops in Wikipedia's start → end direction, or undefined when the endpoints do not match. */
  const orient = (c: CsvRoute, w: WikiRoute) => {
    const [first, end] = [c.stops[0], last(c.stops)];
    if (sameName(first, w.start) && sameName(end, w.end)) return c.stops;
    if (sameName(first, w.end) && sameName(end, w.start)) return [...c.stops].reverse();
    return undefined;
  };
  const sameNumber = (w: WikiRoute) => csv.filter((c) => c.busNumber === w.oldNumber);

  const joined = new Map<WikiRoute, CsvRoute>();
  const secondary: Draft[] = [];
  const hasOldNumber = new Set<Draft>();
  for (const w of wiki) {
    const c = sameNumber(w).find((x) => orient(x, w));
    if (c) joined.set(w, c);
    const number = w.oldNumber ?? w.number;
    const draft: Draft = {
      label: `${number} (Wikipedia ${w.number}${w.oldNumber ? `, old ${w.oldNumber}` : ''}${c ? ` + CSV row ${c.id}` : ''})`,
      number,
      numberConfidence: 'old',
      operator: 'private',
      names: c ? orient(c, w)! : [w.start, ...w.via, w.end],
      headwayText: w.headwayText,
      ...(w.headwayMin ? { headwayMin: w.headwayMin } : {}),
      oneWay: false,
      searchNumbers: w.number === number ? [] : [w.number],
    };
    secondary.push(draft);
    if (w.oldNumber) hasOldNumber.add(draft);
  }
  const usedCsv = new Set(joined.values());
  const oldNumbers = new Set(wiki.map((w) => w.oldNumber));
  const unconfirmed = wiki.flatMap((w) =>
    sameNumber(w)
      .filter((c) => !orient(c, w) && (!joined.has(w) || !usedCsv.has(c)))
      .map((c) => ({
        wiki: `${w.number} (old ${w.oldNumber}): ${w.start} → ${w.end}`,
        csv: `row ${c.id} (${c.busNumber}): ${c.stops[0]} → ${last(c.stops)}`,
      })),
  );
  const confirmsSome = (c: CsvRoute) => wiki.some((w) => w.oldNumber === c.busNumber && orient(c, w));
  const csvOnly = csv.filter((c) => !oldNumbers.has(c.busNumber));
  for (const c of csvOnly) {
    const draft: Draft = { label: `${c.busNumber} (CSV row ${c.id})`, number: c.busNumber, numberConfidence: 'old', operator: 'private', names: c.stops, headwayText: UNKNOWN_HEADWAY, oneWay: false, searchNumbers: [] };
    secondary.push(draft);
    hasOldNumber.add(draft);
  }

  const keys = (d: Draft) => d.names.map(key);
  const primaryKeys = primary.map(keys);
  const comparison: Comparison = { mbusOnly: [], kept: [], differ: [], taken: [] };
  const matched = new Set<Draft>();
  const kept: Draft[] = [];
  const folded: Draft[] = [];
  const fits: Fit[] = [];
  const byNumber = new Map<Draft, Draft>();
  const takenBy = new Map<Draft, Draft>();
  const sameCorridor = new Map<string, string[]>();
  for (const d of secondary) {
    const k = keys(d);
    const same = primary.flatMap((p, i): Fit[] => {
      const fit = [Number(sameEnds(k, primaryKeys[i], sameKey)), shareInOrder(k, primaryKeys[i], sameKey)];
      return fit[0] || fit[1] >= SAME_ROUTE_SHARE ? [{ d, p, fit }] : [];
    });
    const namesakes = same.filter(({ p }) => hasOldNumber.has(d) && p.number === d.number);
    const into = best(namesakes)[0]?.p;
    if (into) {
      for (const { p } of namesakes) matched.add(p);
      addSearchNumbers(into, d);
      if (d.headwayText !== UNKNOWN_HEADWAY) {
        fits.push(...namesakes);
        if (!byNumber.has(into)) byNumber.set(into, d);
      }
      if (!sameEnds(k, keys(into), sameKey)) comparison.differ.push({ mbus: `${into.number}: ${ends(into)}`, other: `${d.label}: ${ends(d)}` });
      continue;
    }
    const clash = primary.find((p) => p.number === d.number);
    if (clash) {
      comparison.taken.push({ other: `${d.label}: ${ends(d)}`, mbus: `${clash.number}: ${ends(clash)}` });
      takenBy.set(d, clash);
    } else {
      comparison.kept.push(`${d.label}: ${ends(d)}`);
      const runAs = [...(sameCorridor.get(d.number) ?? []), ...best(same).map(({ p }) => p.number)];
      if (runAs.length) sameCorridor.set(d.number, Array.from(new Set(runAs)));
      const twin = kept.find((x) => x.number === d.number && x.headwayText === d.headwayText && sameRoute(k, keys(x), sameKey));
      if (twin) {
        addSearchNumbers(twin, d);
        folded.push(d);
      } else kept.push(d);
    }
  }

  const unusedFrequencies = assignFrequencies({ primary, primaryKeys, secondary, hasOldNumber, kept: [...kept, ...folded], fits, byNumber, takenBy, key, sameKey });
  comparison.mbusOnly = primary.filter((p) => !matched.has(p)).map((p) => `${p.number}: ${ends(p)}`);

  const csvUnused = csv.filter((c) => oldNumbers.has(c.busNumber) && !usedCsv.has(c));
  return {
    drafts: [...primary, ...kept],
    counts: {
      mbusRoutes: mbus.routes.length,
      mbusFromSearch: mbus.routes.filter((r) => r.foundBy !== PATHS[0]).length,
      mbusPlaces: mbus.places.length,
      mbusBusStops: mbus.places.filter((p) => p.busStop).length,
      wikipediaRows: wiki.length,
      csvRows: csv.length,
      joined: joined.size,
      csvOnly: csvOnly.length,
      csvUnconfirmed: csvUnused.filter((c) => !confirmsSome(c)).length,
      csvSpare: csvUnused.filter(confirmsSome).length,
      mergedIntoMbus: secondary.length - comparison.kept.length - comparison.taken.length,
      numberTaken: comparison.taken.length,
      secondaryKept: comparison.kept.length,
      duplicates: folded.length,
    },
    unconfirmed,
    comparison,
    unusedFrequencies,
    sameCorridor,
  };
}
