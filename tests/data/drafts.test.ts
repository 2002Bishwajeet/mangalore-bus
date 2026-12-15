import { describe, expect, test } from 'vitest';
import { sourceDrafts } from '../../scripts/data/drafts';
import { makeKey } from '../../scripts/data/match';
import type { CsvRoute, WikiRoute } from '../../scripts/data/parse';
import { ends } from '../../scripts/data/route-draft';
import type { MbusSnapshot } from '../../scripts/fetch-mangalurubus';

const key = makeKey({});
const snapshot = (routes: [string, string[]][]): MbusSnapshot => ({
  places: Array.from(new Set(routes.flatMap(([, stops]) => stops)), (name) => ({ id: name, name, slug: name })),
  routes: routes.map(([name, placeIds]) => ({ id: `r-${name}`, name, foundBy: '/all-routes', local: true, govt: false, express: false, direction: 'both', placeIds })),
});
const csvRoute = (id: string, busNumber: string, stops: string[]): CsvRoute => ({ id, busNumber, description: `${stops[0]} to ${stops[stops.length - 1]}`, stops });
const compare = (wiki: WikiRoute[], csv: CsvRoute[], routes: [string, string[]][]) => sourceDrafts(wiki, csv, snapshot(routes), key).comparison;

const talapady = ['State Bank', 'Balmatta', 'Jyothi', 'Kankanady', 'Pumpwell', 'Thokkottu', 'Kotekar', 'Beeri', 'Talapady'];
const mb42 = talapady;
const mb43 = [...talapady, 'Kinya'];
const mb1 = ['Car Street', 'Mannagudda', 'Ladyhill', 'Chilimbi', 'Urwa Store', 'Kavoor', 'MCF colony', 'Kunjathbail'];
const mb17 = ['State Bank', 'K.S. Rao Road', 'PVS', 'Lalbagh', 'KSRTC Bus Stand', 'Kuntikana', 'Konchadi', 'Kavoor', 'Maravoor', 'Kunjathbail'];
const toTalapady = { start: 'State Bank', end: 'Talapady', via: ['Kankanadi', 'Thokkottu'] };
const wiki48: WikiRoute = { number: '48', oldNumber: '42', ...toTalapady, headwayText: 'Every 10 mins', headwayMin: 10 };
const wiki49: WikiRoute = { number: '49', oldNumber: '43', ...toTalapady, headwayText: 'Every 15 mins', headwayMin: 15 };

describe('a Wikipedia or CSV route joins a MangaluruBus route only under its own number (#284)', () => {
  const mb45C = ['State Bank', 'Kottara', 'Kulur', 'Surathkal', 'Katipalla', 'Kaikamba'];
  const toKaikamba = (oldNumber: string, end: string, headwayText: string, headwayMin: number): WikiRoute => ({
    number: `W${oldNumber}`,
    oldNumber,
    start: 'State Bank',
    end,
    via: ['Kottara', 'Kulur', 'Surathkal', 'Katipalla'],
    headwayText,
    headwayMin,
  });

  test('43A, 43B, 45B and 45H stay their own routes next to MangaluruBus 42, 43 and 45C, each with its own frequency', () => {
    const wiki: WikiRoute[] = [
      { number: '43A', oldNumber: '43A', start: 'State Bank', end: 'Talapady Kinya', via: ['Kankanadi', 'Thokkottu'], headwayText: 'Every 30 mins', headwayMin: 30 },
      { number: '43B', oldNumber: '43B', start: 'State Bank', end: 'Kinya', via: ['Kankanadi', 'Thokkottu', 'Talapady'], headwayText: 'Every hour', headwayMin: 60 },
      toKaikamba('45B', 'Janatha Colony Kaikamba', 'Every 20 mins', 20),
      toKaikamba('45H', 'Kaikamba Madya', 'Every 2 hours', 120),
    ];
    const { drafts, comparison, sameCorridor, counts } = sourceDrafts(wiki, [], snapshot([['42', mb42], ['43', mb43], ['45C', mb45C]]), key);
    expect(drafts.map((d) => [d.number, d.numberConfidence, d.headwayText])).toEqual([
      ['42', 'current', 'Unknown'],
      ['43', 'current', 'Unknown'],
      ['45C', 'current', 'Unknown'],
      ['43A', 'old', 'Every 30 mins'],
      ['43B', 'old', 'Every hour'],
      ['45B', 'old', 'Every 20 mins'],
      ['45H', 'old', 'Every 2 hours'],
    ]);
    expect(comparison.differ).toEqual([]);
    expect(counts).toMatchObject({ mergedIntoMbus: 0, secondaryKept: 4 });
    expect(Object.fromEntries(sameCorridor)).toEqual({ '43A': ['42', '43'], '43B': ['43'], '45B': ['45C'], '45H': ['45C'] });
  });

  test('13S stays its own route next to MangaluruBus 17, which shares its ends', () => {
    const wiki: WikiRoute = { number: '1', oldNumber: '13S', start: 'State Bank', end: 'KUNJATHBAIL', via: ['Carstreet', 'Urwa'], headwayText: 'Every hour', headwayMin: 60 };
    const { comparison, sameCorridor } = sourceDrafts([wiki], [], snapshot([['1', mb1], ['17', mb17]]), key);
    expect(comparison.kept).toEqual(['13S (Wikipedia 1, old 13S): State Bank → KUNJATHBAIL']);
    expect(sameCorridor.get('13S')).toEqual(['17']);
  });

  test('rows MangaluruBus lacks under one old number fold into one route when they run one path at one frequency (#296)', () => {
    const toKonaje = (number: string, via: string[], headwayText = 'Every hour'): WikiRoute => ({ number, oldNumber: '51B', start: 'Kottara', end: 'Konaje', via, headwayText });
    const via = ['Urwa Store', 'Ladyhill', 'PVS', 'Jyothi', 'Kankanady', 'Pumpwell', 'Thokottu', 'Kotekar', 'Madoor', 'Deralakatte'];
    const twins = [toKonaje('51E', via), toKonaje('51F', via.filter((s) => s !== 'Madoor').map((s) => (s === 'Thokottu' ? 'Thokkottu' : s)))];
    const { drafts, comparison, counts, unusedFrequencies } = sourceDrafts(twins, [], snapshot([]), key);
    expect(drafts.map((d) => [d.number, d.headwayText, d.searchNumbers])).toEqual([['51B', 'Every hour', ['51E', '51F']]]);
    expect(comparison.kept).toHaveLength(2);
    expect(counts).toMatchObject({ mergedIntoMbus: 0, secondaryKept: 2, duplicates: 1 });
    expect(unusedFrequencies).toEqual([]);
    expect(sourceDrafts([twins[0], { ...twins[1], headwayText: 'Every 2 hours' }], [], snapshot([]), key).drafts).toHaveLength(2);
  });

  test('rows under one old number on different paths stay apart: 13S via Urwa and via Konchady, 13H to Kunjathbail and to Bondel (#296)', () => {
    const wiki: WikiRoute[] = [
      { number: '1', oldNumber: '13S', start: 'State Bank', end: 'KUNJATHBAIL', via: ['Carstreet', 'Urwa'], headwayText: 'Every hour', headwayMin: 60 },
      { number: '11M', oldNumber: '13S', start: 'State Bank', end: 'Kunjathbail', via: ['Lalbag', 'Kuntikan', 'Konchady'], headwayText: 'Every hour', headwayMin: 60 },
      { number: '7D', oldNumber: '13H', start: 'Mangaladevi', end: 'Kunjathbail', via: ['Kankanadi', 'Lalbag'], headwayText: 'Every 30 mins', headwayMin: 30 },
      { number: '8C', oldNumber: '13H', start: 'Mangaldevi', end: 'Bondel', via: ['Valencia', 'Lalbagh', 'Ladyhill', 'Kavoor'], headwayText: 'Every 30 mins', headwayMin: 30 },
    ];
    expect(sourceDrafts(wiki, [], snapshot([['1', mb1], ['17', mb17]]), key).drafts.map((d) => [d.number, ends(d)])).toEqual([
      ['1', 'Car Street → Kunjathbail'],
      ['17', 'State Bank → Kunjathbail'],
      ['13S', 'State Bank → KUNJATHBAIL'],
      ['13S', 'State Bank → Kunjathbail'],
      ['13H', 'Mangaladevi → Kunjathbail'],
      ['13H', 'Mangaldevi → Bondel'],
    ]);
  });

  test('Wikipedia 49, old 43 (State Bank → Talapady) joins bus 43, not 42, which runs its ends', () => {
    const { drafts, comparison } = sourceDrafts([wiki49], [], snapshot([['42', mb42], ['43', mb43]]), key);
    expect(comparison.differ).toEqual([{ mbus: '43: State Bank → Kinya', other: '43 (Wikipedia 49, old 43): State Bank → Talapady' }]);
    expect(drafts.map((x) => [x.number, x.headwayText, x.searchNumbers])).toEqual([
      ['42', 'Unknown', []],
      ['43', 'Every 15 mins', ['49']],
    ]);
  });

  test('Wikipedia 48, old 42, gives bus 42 its frequency and 49, old 43, gives bus 43 its own', () => {
    const { drafts } = sourceDrafts([wiki48, wiki49], [], snapshot([['42', mb42], ['43', mb43]]), key);
    expect(drafts.map((x) => [x.number, x.headwayText, x.searchNumbers])).toEqual([
      ['42', 'Every 10 mins', ['48']],
      ['43', 'Every 15 mins', ['49']],
    ]);
  });

  test('joins the route with its number however well another fits, and stays apart when none has it', () => {
    const row = csvRoute('9', '43', [...talapady, 'Kinya Cross']);
    expect(compare([], [row], [['42', mb42], ['43', mb42]]).differ).toEqual([{ mbus: '43: State Bank → Talapady', other: '43 (CSV row 9): State Bank → Kinya Cross' }]);
    expect(compare([], [row], [['42A', mb42.slice(0, 8)], ['42', mb42]]).kept).toEqual(['43 (CSV row 9): State Bank → Kinya Cross']);
  });

  test('a row with no old number never joins a route by its new number', () => {
    const wiki: WikiRoute = { number: '42', start: 'State Bank', end: 'Talapady', via: [], headwayText: 'Every hour', headwayMin: 60 };
    const { drafts, comparison } = sourceDrafts([wiki], [], snapshot([['42', mb42]]), key);
    expect(drafts.map((x) => [x.number, x.headwayText])).toEqual([['42', 'Unknown']]);
    expect(comparison.taken).toEqual([{ other: '42 (Wikipedia 42): State Bank → Talapady', mbus: '42: State Bank → Talapady' }]);
  });
});

describe('a route with 70% of its stops in a MangaluruBus route’s order is that route', () => {
  const merged = (stops: string[], mb: string[]) => sourceDrafts([], [csvRoute('9', '42', stops)], snapshot([['42', mb]]), key).counts.mergedIntoMbus === 1;

  test('9 of 10 stops in order, different ends: merged', () => {
    expect(merged([...talapady, 'Kinya Cross'], mb42)).toBe(true);
  });

  test('the same, with MangaluruBus listing the route the other way round: merged', () => {
    expect(merged([...talapady, 'Kinya Cross'], [...mb42].reverse())).toBe(true);
  });

  test('exactly 7 of 10 in order: merged', () => {
    expect(merged([...talapady.slice(0, 7), 'Ullal', 'Someshwar', 'Kinya Cross'], mb42)).toBe(true);
  });

  test('the same stops out of order: kept apart', () => {
    const scrambled = ['Kodialbail', ...talapady.slice(5), ...talapady.slice(0, 5), 'Kinya Cross'];
    expect(merged([...talapady, 'Kinya Cross'], scrambled)).toBe(false);
  });
});

describe('a Wikipedia frequency goes to the route the row is, not the route with its number (#141)', () => {
  const frequencies = (wiki: WikiRoute[], routes: [string, string[]][]) => {
    const { drafts, unusedFrequencies } = sourceDrafts(wiki, [], snapshot(routes), key);
    return { drafts: drafts.map((d) => [d.number, d.headwayText, d.byNumber?.headwayText]), unused: unusedFrequencies };
  };

  test('Wikipedia 48, old 42, and 49, old 43, both run on bus 42, but each goes to the bus with its old number', () => {
    expect(frequencies([wiki48, wiki49], [['42', mb42], ['43', mb43]])).toEqual({
      drafts: [
        ['42', 'Every 10 mins', undefined],
        ['43', 'Every 15 mins', undefined],
      ],
      unused: [],
    });
  });

  const viaKavoor = ['State Bank', 'Konchady', 'Kavoor', 'Airport', 'Bajpe'];
  const viaVamanjoor = ['State Bank', 'Kudupu', 'Vamanjoor', 'Kaikamba', 'Bajpe'];
  const toBajpe = (oldNumber: string, via: string[], headwayText: string, headwayMin?: number): WikiRoute => ({
    number: `W${oldNumber}`,
    oldNumber,
    start: 'State Bank',
    end: 'Bajpe',
    via,
    headwayText,
    ...(headwayMin ? { headwayMin } : {}),
  });

  test('a row under another number is its own route with its own frequency, and the routes on its corridor take none of it', () => {
    const wiki = [toBajpe('90', viaKavoor.slice(1, -1), 'Every 30 mins', 30), toBajpe('91', [], 'Irregular')];
    expect(frequencies(wiki, [['47', viaKavoor], ['22', viaVamanjoor]])).toEqual({
      drafts: [
        ['47', 'Unknown', undefined],
        ['22', 'Unknown', undefined],
        ['90', 'Every 30 mins', undefined],
        ['91', 'Irregular', undefined],
      ],
      unused: [],
    });
  });

  test('a row with a route’s old number and both ends on it is that bus, whatever its stops', () => {
    const wiki = [toBajpe('22', viaKavoor.slice(1, -1), 'Every 30 mins', 30), toBajpe('47', viaVamanjoor.slice(1, -1), 'Irregular')];
    expect(frequencies(wiki, [['47', viaKavoor], ['22', viaVamanjoor]]).drafts).toEqual([
      ['47', 'Irregular', undefined],
      ['22', 'Every 30 mins', undefined],
    ]);
  });

  test('a row that is no route, under the number of another, is reported', () => {
    const wiki: WikiRoute = { number: '60', oldNumber: '42', start: 'Gorigudda', end: 'Akashbhavana', via: [], headwayText: 'Every hour', headwayMin: 60 };
    expect(frequencies([wiki], [['42', mb42]]).unused).toEqual([
      { row: '42 (Wikipedia 60, old 42): Gorigudda → Akashbhavana', frequency: 'Every hour', why: 'left out: its number is MangaluruBus 42 (State Bank → Talapady)' },
    ]);
  });

  test('rows that tie for a route give it a frequency only when they agree', () => {
    const twin = (number: string, headwayText: string): WikiRoute => ({ ...toTalapady, end: 'Kinya Cross', via: [...toTalapady.via, 'Talapady'], number, oldNumber: '42', headwayText });
    expect(frequencies([twin('48', 'Every hour'), twin('48A', 'Every hour')], [['42', mb42]]).drafts).toEqual([['42', 'Every hour', undefined]]);
    expect(frequencies([twin('48', 'Every hour'), twin('48A', 'Irregular')], [['42', mb42]]).drafts).toEqual([['42', 'Unknown', 'Every hour']]);
  });

  const mb19 = ['State Bank', 'Hampankatta', 'Bejai', 'Bondel', 'Pacchanady'];
  const old19 = (number: string, start: string, end: string, headwayText: string, headwayMin?: number): WikiRoute => ({
    number,
    oldNumber: '19',
    start,
    end,
    via: [],
    headwayText,
    ...(headwayMin ? { headwayMin } : {}),
  });

  test('a shorter trip of the same bus counts, either way round, and the most frequent of its rows wins', () => {
    const wiki = [old19('12A', 'State Bank', 'Pachanady', 'Every hour', 60), old19('12', 'Bondel', 'State Bank', 'Every 10 mins', 10), old19('12B', 'Bejai', 'Bondel', 'Irregular')];
    const { drafts, unusedFrequencies } = sourceDrafts(wiki, [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.number, d.headwayText, d.headwayMin, d.frequencyFrom, d.shorterTrip])).toEqual([['19', 'Every 10 mins', 10, '19 (Wikipedia 12, old 19)', true]]);
    expect(unusedFrequencies.map((u) => u.why)).toEqual([
      '19 (State Bank → Pacchanady) takes 19 (Wikipedia 12, old 19), its most frequent row by old number',
      '19 (State Bank → Pacchanady) takes 19 (Wikipedia 12, old 19), its most frequent row by old number',
    ]);
  });

  test('a row with the route’s old number but an end off the route is not that bus', () => {
    const { drafts } = sourceDrafts([old19('12', 'State Bank', 'Kulai', 'Every 10 mins', 10)], [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.number, d.headwayText])).toEqual([['19', 'Unknown']]);
  });

  test('rows by old number that are equally frequent all count, and none is reported unused', () => {
    const wiki = [old19('12', 'State Bank', 'Bondel', 'Every 10 mins', 10), old19('12C', 'Bejai', 'Pachanady', 'Every 10 mins', 10)];
    const { drafts, unusedFrequencies } = sourceDrafts(wiki, [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.headwayText, d.frequencyFrom])).toEqual([['Every 10 mins', '19 (Wikipedia 12, old 19), 19 (Wikipedia 12C, old 19)']]);
    expect(unusedFrequencies).toEqual([]);
  });

  test('rows by old number that spell the same frequency differently all count, and none is reported unused', () => {
    const wiki = [old19('12', 'State Bank', 'Bondel', 'Every hour', 60), old19('12C', 'Bejai', 'Pachanady', 'Every 1 hour', 60)];
    const { drafts, unusedFrequencies } = sourceDrafts(wiki, [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.headwayText, d.headwayMin, d.frequencyFrom])).toEqual([['Every hour', 60, '19 (Wikipedia 12, old 19), 19 (Wikipedia 12C, old 19)']]);
    expect(unusedFrequencies).toEqual([]);
  });

  test('a row with no old number never takes a route by its new number', () => {
    const { oldNumber: _, ...noOld } = old19('19', 'State Bank', 'Bondel', 'Every 10 mins', 10);
    const { drafts } = sourceDrafts([{ ...noOld, via: ['Kulai', 'Surathkal', 'Panambur'] }], [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.number, d.headwayText])).toEqual([['19', 'Unknown']]);
  });

  test('a row with no old number that ties two routes never breaks the tie by its new number', () => {
    const { oldNumber: _, ...noOld } = toBajpe('22', [], 'Every 30 mins', 30);
    expect(frequencies([{ ...noOld, number: '22' }], [['47', viaKavoor], ['22', viaVamanjoor]]).drafts.map(([n, headway]) => [n, headway])).toEqual([
      ['47', 'Unknown'],
      ['22', 'Unknown'],
    ]);
  });

  test('a row with the route’s own ends is not a shorter trip', () => {
    const { drafts } = sourceDrafts([old19('12A', 'Pachanady', 'State Bank', 'Every hour', 60)], [], snapshot([['19', mb19]]), key);
    expect(drafts.map((d) => [d.headwayText, d.shorterTrip])).toEqual([['Every hour', undefined]]);
  });
});
