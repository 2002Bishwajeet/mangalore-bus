import { FAR_M, haversine, type LatLon, medianPoint } from '../../src/routing/geo';
import type { ManualBoarding } from './merge';
import { table } from './report';
import { MAX_POINT_M } from './validate';

const CLUSTER_M = 25;
const MIN_RIDERS = 2;

/** One row of the worker's `GET /reports` export. */
export interface CrowdReport {
  id: number;
  createdAt: string;
  kind: 'stop-mark' | 'problem';
  lat: number | null;
  lon: number | null;
  stopId: string | null;
  route: string | null;
  toward: string | null;
  text: string | null;
  rider: string | null;
  /** Missing from exports made before #244, whose marks were all on site. */
  source?: 'gps' | 'map';
  status: string;
}
type Mark = CrowdReport & LatLon;
export interface Candidate extends LatLon {
  stopId: string;
  toward?: string;
  routes?: string[];
  riders: number;
  marks: number;
  /** Marks picked on the map rather than sent from the stop. */
  map: number;
}
export interface FarMark extends LatLon {
  stopId: string | null;
  /** Null when the network has no such stop. */
  metres: number | null;
}
/** Far marks from 2+ riders that agree: the stop itself may be in the wrong place (#319). */
export interface WrongPlace extends LatLon {
  stopId: string;
  riders: number;
  metres: number;
}
export interface Crowd {
  points: ManualBoarding[];
  candidates: Candidate[];
  far: FarMark[];
  wrongPlace: WrongPlace[];
  problems: CrowdReport[];
}

const sameKey = (a: { stopId: string; toward?: string; routes?: string[] }, b: typeof a) =>
  a.stopId === b.stopId && a.toward === b.toward && String(a.routes) === String(b.routes);

const sameStop = (a: Mark, b: Mark) => a.stopId === b.stopId;
const sameWay = (a: Mark, b: Mark) => sameStop(a, b) && a.route === b.route && a.toward === b.toward;

function clusters(marks: Mark[], same: (a: Mark, b: Mark) => boolean): Mark[][] {
  const found: Mark[][] = [];
  for (const m of marks) {
    const near = found.find(([seed]) => same(seed, m) && haversine(seed, m) <= CLUSTER_M);
    if (near) near.push(m);
    else found.push([m]);
  }
  return found;
}

const riderCount = (c: Mark[]) => new Set(c.map((m) => m.rider).filter(Boolean)).size;

/**
 * Stop marks with 2+ riders within 25 m, one of them at the stop rather than picking on the map, become points not
 * already in `existing`; the rest are listed for the owner, far marks that 2+ riders agree on as a stop in the wrong place.
 */
export function crowd(reports: CrowdReport[], stops: Map<string, LatLon>, existing: ManualBoarding[]): Crowd {
  const live = reports.filter((r) => r.status !== 'rejected');
  const out: Crowd = { points: [], candidates: [], far: [], wrongPlace: [], problems: live.filter((r) => r.kind === 'problem') };
  const near: Mark[] = [];
  const far: Mark[] = [];
  const fromStop = (p: LatLon & { stopId: string | null }) => Math.round(haversine(stops.get(p.stopId!)!, p));
  for (const r of live) {
    if (r.kind !== 'stop-mark' || r.lat == null || r.lon == null) continue;
    const m = r as Mark;
    if (!m.stopId || !stops.has(m.stopId)) out.far.push({ stopId: m.stopId, lat: m.lat, lon: m.lon, metres: null });
    else (fromStop(m) > FAR_M ? far : near).push(m);
  }
  for (const c of clusters(far, sameStop)) {
    const riders = riderCount(c);
    if (riders < MIN_RIDERS) out.far.push(...c.map((m) => ({ stopId: m.stopId, lat: m.lat, lon: m.lon, metres: fromStop(m) })));
    else {
      const at = { stopId: c[0].stopId!, ...medianPoint(c) };
      out.wrongPlace.push({ ...at, riders, metres: fromStop(at) });
    }
  }
  for (const c of clusters(near, sameWay)) {
    const [{ stopId, route, toward }] = c;
    const riders = riderCount(c);
    const map = c.filter((m) => m.source === 'map').length;
    const at = medianPoint(c);
    const key = { stopId: stopId!, ...at, ...(toward && { toward }), ...(route && { routes: [route] }) };
    const metres = fromStop({ stopId, ...at });
    if (riders < MIN_RIDERS || map === c.length) out.candidates.push({ ...key, riders, marks: c.length, map });
    else if (metres > MAX_POINT_M) out.far.push({ stopId, ...at, metres });
    else if (!existing.some((e) => sameKey(e, key) && haversine(e, at) <= CLUSTER_M)) {
      const latest = c.map((m) => m.createdAt).sort().at(-1)!.slice(0, 10);
      out.points.push({ ...key, source: `rider marks: ${riders} riders, ${latest}` });
    }
  }
  return out;
}

const where = (p: { stopId: string | null; toward?: string; routes?: string[] }) => [p.stopId ?? '', p.toward ?? '', p.routes?.join(', ') ?? ''];

/** The "Rider marks" section of data/report.md. */
export function renderCrowd(c: Crowd): string {
  return [
    '## Rider marks',
    '',
    `Stop marks from the report worker. ${MIN_RIDERS} or more riders within ${CLUSTER_M} m of each other, for the same stop, ` +
      'direction and route, make a boarding point in `data/manual/boarding.json` at the median of their marks. Check each new ' +
      'point before merging. A spot with 1 rider is only a candidate: paste it into `boarding.json` by hand once you have checked it.',
    '',
    '### New boarding points',
    '',
    table(['Stop', 'Toward', 'Route', 'Lat', 'Lon', 'Source'], c.points.map((p) => [...where(p), p.lat, p.lon, p.source]), 'none'),
    '### Candidates (1 rider or map picks only): check',
    '',
    table(['Stop', 'Toward', 'Route', 'Lat', 'Lon', 'Riders', 'Marks', 'Map picks'], c.candidates.map((p) => [...where(p), p.lat, p.lon, p.riders, p.marks, p.map]), 'none'),
    '### Stop may be in the wrong place: check',
    '',
    `${MIN_RIDERS} or more riders marked the stop within ${CLUSTER_M} m of each other but more than ${FAR_M} m from where the data has it. ` +
      'None is used: check the spot and move the stop if they are right.',
    '',
    table(['Stop', 'Lat', 'Lon', 'Riders', 'Metres from the stop'], c.wrongPlace.map((w) => [w.stopId, w.lat, w.lon, w.riders, w.metres]), 'none'),
    '### Far marks: check',
    '',
    `Marks more than ${FAR_M} m from their stop, or for a stop the network lacks, and agreed spots more than ${MAX_POINT_M} m away. None is used.`,
    '',
    table(['Stop', 'Lat', 'Lon', 'Metres from the stop'], c.far.map((f) => [f.stopId ?? '', f.lat, f.lon, f.metres ?? 'no such stop']), 'none'),
    '### Problem reports',
    '',
    table(
      ['Date', 'Stop', 'Route', 'Text'],
      c.problems.map((p) => [p.createdAt.slice(0, 10), p.stopId ?? '', p.route ?? '', (p.text ?? '').replace(/\s+/g, ' ')]),
      'none',
    ),
  ].join('\n');
}
