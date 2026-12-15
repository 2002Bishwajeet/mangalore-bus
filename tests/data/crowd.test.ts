import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { crowd, renderCrowd, type CrowdReport } from '../../scripts/data/crowd';
import { run } from '../../scripts/fetch-crowd';

// About 1 m of latitude.
const M = 1 / 111_195;
const stops = new Map([['kankanady', { lat: 12.87, lon: 74.85 }]]);
let id = 0;
const mark = (rider: string | null, north: number, extra: Partial<CrowdReport> = {}): CrowdReport => ({
  id: ++id,
  createdAt: '2026-11-20T08:00:00.000Z',
  kind: 'stop-mark',
  lat: 12.8701 + north * M,
  lon: 74.85,
  stopId: 'kankanady',
  route: null,
  toward: 'falnir',
  text: null,
  rider,
  status: 'new',
  ...extra,
});

describe('crowd', () => {
  test('two riders 10 m apart make one point at the median, sourced with the rider count and the latest date', () => {
    const c = crowd([mark('a', 0), mark('b', 10, { createdAt: '2026-11-28T09:00:00.000Z' })], stops, []);
    expect(c.points).toEqual([
      { stopId: 'kankanady', lat: expect.closeTo(12.870145, 4), lon: 74.85, toward: 'falnir', source: 'rider marks: 2 riders, 2026-11-28' },
    ]);
    expect(c.candidates).toEqual([]);
  });

  test('one lone rider is a candidate, not a point, however many marks they send', () => {
    const c = crowd([mark('a', 0), mark('a', 5)], stops, []);
    expect(c.points).toEqual([]);
    expect(c.candidates).toEqual([{ stopId: 'kankanady', lat: 12.87012, lon: 74.85, toward: 'falnir', riders: 1, marks: 2, map: 0 }]);
  });

  test('marks apart by more than 25 m, or for another direction or route, do not agree', () => {
    const c = crowd([mark('a', 0), mark('b', 40), mark('c', 0, { toward: 'pumpwell' }), mark('d', 0, { route: '45c' })], stops, []);
    expect(c.points).toEqual([]);
    expect(c.candidates).toHaveLength(4);
  });

  test('two riders picking the spot on the map make only a candidate; one of them at the stop makes a point (#244)', () => {
    const onMap = { source: 'map' as const };
    const mapOnly = crowd([mark('a', 0, onMap), mark('b', 5, onMap)], stops, []);
    expect(mapOnly.points).toEqual([]);
    expect(mapOnly.candidates).toEqual([expect.objectContaining({ stopId: 'kankanady', riders: 2, marks: 2, map: 2 })]);
    expect(renderCrowd(mapOnly)).toMatch(/\| kankanady \| falnir \|  \| [\d.]+ \| 74\.85 \| 2 \| 2 \| 2 \|/);

    const both = crowd([mark('a', 0, { source: 'gps' }), mark('b', 5, onMap)], stops, []);
    expect(both.points).toEqual([expect.objectContaining({ stopId: 'kankanady', source: 'rider marks: 2 riders, 2026-11-20' })]);
    expect(both.candidates).toEqual([]);
  });

  test('a route-specific cluster lists its route', () => {
    const c = crowd([mark('a', 0, { route: '45c' }), mark('b', 2, { route: '45c' })], stops, []);
    expect(c.points[0].routes).toEqual(['45c']);
  });

  test('a far mark is reported, not used', () => {
    const far = mark('c', 500);
    const c = crowd([mark('a', 0), mark('b', 1), far], stops, []);
    expect(c.points[0].source).toBe('rider marks: 2 riders, 2026-11-20');
    expect(c.far).toEqual([{ stopId: 'kankanady', lat: far.lat, lon: far.lon, metres: 511 }]);
  });

  test('two riders whose far marks agree say the stop may be in the wrong place, and make no boarding point (#319)', () => {
    const c = crowd([mark('a', 4500), mark('b', 4510, { route: '45c', toward: 'kuloor' }), mark('c', 900)], stops, []);
    expect(c.points).toEqual([]);
    expect(c.candidates).toEqual([]);
    expect(c.wrongPlace).toEqual([{ stopId: 'kankanady', lat: expect.closeTo(12.8701 + 4505 * M, 4), lon: 74.85, riders: 2, metres: 4516 }]);
    expect(c.far).toEqual([expect.objectContaining({ stopId: 'kankanady', metres: 911 })]);
    expect(renderCrowd(c)).toMatch(/### Stop may be in the wrong place: check\n[^#]*\| kankanady \| [\d.]+ \| 74\.85 \| 2 \| 4516 \|/);
  });

  test('one rider sending far marks again and again is still only far marks', () => {
    const c = crowd([mark('a', 4500), mark('a', 4505)], stops, []);
    expect(c.wrongPlace).toEqual([]);
    expect(c.far).toHaveLength(2);
  });

  test('a mark for a stop the network lacks is reported as far', () => {
    expect(crowd([mark('a', 0, { stopId: 'nowhere' })], stops, []).far).toEqual([
      { stopId: 'nowhere', lat: 12.8701, lon: 74.85, metres: null },
    ]);
  });

  test('a point already in boarding.json is not added again; rejected reports are skipped', () => {
    const existing = [{ stopId: 'kankanady', lat: 12.87011, lon: 74.85, toward: 'falnir', source: 'survey' }];
    expect(crowd([mark('a', 0), mark('b', 1)], stops, existing).points).toEqual([]);
    expect(crowd([mark('a', 0), mark('b', 1, { status: 'rejected' })], stops, []).points).toEqual([]);
  });

  test('problem reports are listed, never turned into data', () => {
    const problem = mark(null, 0, { kind: 'problem', lat: null, lon: null, text: 'Bus 45C no longer\nstops here' });
    const c = crowd([problem], stops, []);
    expect(c).toMatchObject({ points: [], candidates: [], far: [], wrongPlace: [], problems: [problem] });
    expect(renderCrowd(c)).toContain('| 2026-11-20 | kankanady |  | Bus 45C no longer stops here |');
  });

  test('the report section names every list', () => {
    const md = renderCrowd(crowd([mark('a', 0), mark('b', 1), mark('c', 100), mark('d', 900)], stops, []));
    for (const h of [
      '## Rider marks',
      '### New boarding points',
      '### Candidates (1 rider or map picks only): check',
      '### Stop may be in the wrong place: check',
      '### Far marks: check',
      '### Problem reports',
    ])
      expect(md).toContain(h);
  });
});

describe('npm run data:crowd', () => {
  test('without the secrets it stops with a clear message and writes nothing', async () => {
    await expect(run('/nonexistent', {})).rejects.toThrow(/REPORTS_URL and ADMIN_TOKEN/);
  });

  test('fetches with the admin token and adds new points to boarding.json', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'crowd-'));
    try {
      await mkdir(path.join(root, 'data/manual'), { recursive: true });
      await mkdir(path.join(root, 'public/data'), { recursive: true });
      const survey = { stopId: 'kankanady', lat: 12.8697, lon: 74.85, toward: 'pumpwell', source: 'survey' };
      await writeFile(path.join(root, 'data/manual/boarding.json'), JSON.stringify([survey]));
      await writeFile(path.join(root, 'public/data/network.json'), JSON.stringify({ stops: [{ id: 'kankanady', lat: 12.87, lon: 74.85 }], moved: { stop: {} } }));
      const calls: [string, RequestInit][] = [];
      const fetchImpl = async (url: string, init: RequestInit) => {
        calls.push([url, init]);
        return Response.json([mark('a', 0), mark('b', 1)]);
      };
      const { boarding, section } = await run(root, { REPORTS_URL: 'https://w.example/reports', ADMIN_TOKEN: 't' }, fetchImpl);
      expect(calls[0][0]).toBe('https://w.example/reports?since=1970-01-01T00%3A00%3A00.000Z');
      expect(calls[0][1].headers).toMatchObject({ Authorization: 'Bearer t' });
      expect(boarding).toHaveLength(2);
      expect(JSON.parse(await readFile(path.join(root, 'data/manual/boarding.json'), 'utf8'))).toEqual(boarding);
      expect(section).toContain('rider marks: 2 riders');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
