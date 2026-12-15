import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION as version } from '../src/version';
import { NO_LONGER_RUNS } from '../src/no-longer-runs';
import { indexNetwork } from '../src/data';
import { farFrom, feedback, isRough, mapMark, noLongerRuns, problem, stopMark, type StopMark } from '../src/report';
import { FAR_M } from '../src/routing/geo';
import { toyNetwork } from './fixtures/toy-network';
import { files, srcDir } from './helpers/files';

describe('rider reports', () => {
  it('never send riders to GitHub issues or email: every report goes to the report worker', () => {
    for (const file of files(srcDir, /\.tsx?$|\.json$/)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/mailto:|\/issues\b/);
  });
});

describe('isRough', () => {
  it('flags a fix worse than 50 m', () => {
    expect(isRough(50)).toBe(false);
    expect(isRough(51)).toBe(true);
  });
});

const trip = { route: 'r41', routes: ['41', '15'], trip: { from: 'Kinya', to: 'Valencia' }, version: '2026-12-08' };

const fix = { lat: 12.8912345, lon: 74.8567891, accuracy: 12.4 };

describe('stopMark', () => {
  it('is the documented stop-mark body: location, stop, bus and the stop it heads for', () => {
    expect(stopMark({ stopId: 'balebail', stop: 'Balebail', route: '9', toward: 'kankanady', ...fix }, 'c-1')).toEqual({
      kind: 'stop-mark',
      appVersion: version,
      clientId: 'c-1',
      lat: 12.89123,
      lon: 74.85679,
      accuracy: 12,
      stopId: 'balebail',
      route: '9',
      toward: 'kankanady',
    });
  });

  it('names a stop the data does not locate in the text, since it has no id', () => {
    const report = JSON.parse(JSON.stringify(stopMark({ stop: 'Kodical Cross', ...fix }, 'c-1')));
    expect(report).toEqual({ kind: 'stop-mark', appVersion: version, clientId: 'c-1', lat: 12.89123, lon: 74.85679, accuracy: 12, text: 'Kodical Cross' });
  });

  it('caps a fix with no accuracy at the 10 km the worker takes', () => {
    expect(stopMark({ stopId: 'balebail', stop: 'Balebail', ...fix, accuracy: Infinity }, 'c-1').accuracy).toBe(10_000);
  });
});

describe('problem', () => {
  it("is the documented problem body: the route, then the rider's words and what the app showed, without a location", () => {
    const report = problem(trip, 'The 15 does not go to Valencia any more.', 'c-1');
    expect(report).toEqual({
      kind: 'problem',
      appVersion: version,
      clientId: 'c-1',
      route: 'r41',
      text: 'The 15 does not go to Valencia any more.\n\nWrong bus: 41 + 15 from Kinya to Valencia\nData version: 2026-12-08',
    });
  });

  it('leaves out the trip on a route page', () => {
    expect(problem({ route: '37a', routes: ['37A'], version: 'v' }, 'Gone', 'c-1').text).toBe('Gone\n\nWrong bus: 37A\nData version: v');
  });

  it("keeps the text within the 1000 characters the worker takes by cutting the rider's words, not what the app showed", () => {
    const { text } = problem(trip, 'x'.repeat(2000), 'c-1');
    expect(text).toHaveLength(1000);
    expect(text).toMatch(/x\n\nWrong bus: 41 \+ 15 from Kinya to Valencia\nData version: 2026-12-08$/);
  });
});

describe('feedback', () => {
  it('is a problem report about no route, in the rider\'s words, cut to the 1000 characters the worker takes (#234)', () => {
    expect(feedback('The app shows the wrong fare.', 'c-1')).toEqual({ kind: 'problem', appVersion: version, clientId: 'c-1', text: 'The app shows the wrong fare.' });
    expect(feedback('x'.repeat(2000), 'c-1').text).toHaveLength(1000);
  });

  it('names the stop and bus it is about, when the rider chose them (#244)', () => {
    expect(feedback('Stop closed', 'c-1', { stopId: 'balebail', route: '9' })).toEqual({
      kind: 'problem',
      appVersion: version,
      clientId: 'c-1',
      stopId: 'balebail',
      route: '9',
      text: 'Stop closed',
    });
  });
});

describe('noLongerRuns', () => {
  it('is a problem report about the route, opening on the marker the worker files as a discontinue correction, without a location (#304)', () => {
    expect(noLongerRuns('r9', '', 'c-1')).toEqual({ kind: 'problem', appVersion: version, clientId: 'c-1', route: 'r9', text: NO_LONGER_RUNS });
  });

  it("adds the rider's note after the marker, trimmed and cut to the 1000 characters the worker takes", () => {
    expect(noLongerRuns('r9', '  Stopped in March.\n', 'c-1').text).toBe(`${NO_LONGER_RUNS}\n\nStopped in March.`);
    const { text } = noLongerRuns('r9', 'x'.repeat(2000), 'c-1');
    expect(text).toHaveLength(1000);
    expect(text!.startsWith(NO_LONGER_RUNS)).toBe(true);
  });
});

describe('mapMark', () => {
  it('is a stop mark from the map: the picked point, rounded, with no accuracy and source map (#244)', () => {
    expect(JSON.parse(JSON.stringify(mapMark('balebail', undefined, { lat: 12.8912345, lon: 74.8567891 }, 'c-1')))).toEqual({
      kind: 'stop-mark',
      appVersion: version,
      clientId: 'c-1',
      lat: 12.89123,
      lon: 74.85679,
      stopId: 'balebail',
      source: 'map',
    });
  });

  it('keeps the bus when the pick comes from its route page', () => {
    expect(mapMark('balebail', '9', fix, 'c-1').route).toBe('9');
  });
});

describe('farFrom (#319)', () => {
  const data = indexNetwork(toyNetwork);
  const M = 1 / 111_195;
  const at = (id: string, north = 0) => {
    const s = data.stopById.get(id)!;
    return { lat: s.lat + north * M, lon: s.lon, accuracy: 4 };
  };
  const markA = (where: { lat: number; lon: number; accuracy: number }, extra: Partial<StopMark> = {}): StopMark => ({
    stopId: 'a',
    stop: 'Stop A',
    ...where,
    ...extra,
  });

  it('lets a mark within 400 m of its stop, or with no stop id, go as it is', () => {
    expect(FAR_M).toBe(400);
    expect(farFrom(data, markA(at('a', FAR_M - 1)))).toBeUndefined();
    expect(farFrom(data, { stop: 'Kodical Cross', ...at('m') })).toBeUndefined();
  });

  it('says how far a mark is from its stop, with nothing to offer instead when no stop is within 400 m', () => {
    const far = farFrom(data, markA({ lat: 12.855, lon: 74.835, accuracy: 4 }));
    expect(far?.metres).toBeCloseTo(775, -1);
    expect(far?.instead).toBeUndefined();
  });

  it("offers the nearby stop on the picked route, keeping the bus and the direction when the bus heads that way from there", () => {
    expect(farFrom(data, markA(at('c', 50), { route: 'r1', toward: 'b' }))?.instead).toEqual({
      stopId: 'c',
      stop: 'Stop C',
      route: 'r1',
      toward: 'b',
      ...at('c', 50),
    });
  });

  it('drops the direction when the bus does not head that way from the nearby stop', () => {
    expect(farFrom(data, markA(at('d', 50), { route: 'r1', toward: 'b' }))?.instead).toMatchObject({ stopId: 'd', route: 'r1', toward: undefined });
  });

  it('offers only a stop the picked bus serves, and any stop when no bus is picked', () => {
    expect(farFrom(data, markA(at('e', 50), { route: 'r1' }))?.instead).toBeUndefined();
    expect(farFrom(data, markA(at('e', 50)))?.instead).toMatchObject({ stopId: 'e', stop: 'Stop E' });
  });
});
