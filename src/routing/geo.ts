import type { Network, Stop } from '../types';

export interface LatLon {
  lat: number;
  lon: number;
}

/** A stop mark further than this from its stop: the app asks the rider which stop they mean, and the import never uses it (issue 319). */
export const FAR_M = 400;

const R = 6371008.8; // mean Earth radius, metres
const rad = Math.PI / 180;

/** Great-circle distance in metres. */
export function haversine(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

/** The median latitude and longitude of `points`, to 5 decimal places (about 1 m). */
export const medianPoint = (points: LatLon[]): LatLon => ({
  lat: round5(median(points.map((p) => p.lat))),
  lon: round5(median(points.map((p) => p.lon))),
});

/** Walking estimate: straight line × 1.3 (spec → Routing). */
export const walkMetres = (a: LatLon, b: LatLon): number => haversine(a, b) * 1.3;

/** Stops within `radius` walking metres of `point`, nearest first. */
export function stopsWithin(network: Network, point: LatLon, radius: number): { stop: Stop; metres: number }[] {
  const out: { stop: Stop; metres: number }[] = [];
  for (const stop of network.stops) {
    const metres = walkMetres(point, stop);
    if (metres <= radius) out.push({ stop, metres });
  }
  return out.sort((a, b) => a.metres - b.metres);
}
