// The venue map's places and its camera, as plain numbers (no DOM; test/venuemap.ts): where each arena stands in the
// city (assets/map/calgary.json, tools/venuemap/mapdata.py), how close the map comes to it, and the flight from one view
// to another: the smooth zoom-and-pan of van Wijk and Nuij, which backs off by as much as the way is long.
import meta from "../../assets/map/calgary.json" with { type: "json" };

/** km east and north of downtown. */
export type Point = [x: number, y: number];
/** What the map's middle shows, and at how many design px a km. */
export interface Cam {
  x: number;
  y: number;
  z: number;
}

export const LAYERS: readonly string[] = meta.layers;
export const UNIT = meta.unit;
const [LAT, LON] = meta.origin;
const [KY, KX] = meta.metresPerDegree;

export const PLACES: Record<string, Point> = Object.fromEntries(
  Object.entries(meta.venues).map(([id, [lat, lon]]) => [id, [((lon - LON) * KX) / 1000, ((lat - LAT) * KY) / 1000]]),
);

/** px a km, and where the arena stands from the middle of the map (px right, down) so what is round it shows too. */
const VIEWS: Record<string, [km: number, right: number, down: number]> = {
  stadium: [165, 0, 34],
  melee: [92, 0, 30],
  tundra: [82, -130, 70],
  atomic: [92, 30, 30],
  downtown: [165, 0, 30],
  plaza: [165, 0, 34],
  roadkill: [130, 10, 6],
  dungeon: [130, 0, 24],
  hirise: [165, -20, 34],
  station: [130, -30, -16],
};
/** RANDOM drifts at the city sheet's own scale. */
export const DRIFT_Z = 92;

export function viewOf(id: string): Cam {
  const [z, right, down] = VIEWS[id];
  const [x, y] = PLACES[id];
  return { x: x - right / z, y: y + down / z, z };
}

/** How readily the camera backs off on the way. */
const RHO = 1.3;

export interface Flight {
  secs: number;
  /** t: 0 .. 1 of the way. */
  at(t: number): Cam;
}

/** From one view to another on a map `width` px wide. */
export function flight(a: Cam, b: Cam, width: number): Flight {
  const w0 = width / a.z,
    w1 = width / b.z;
  const u = Math.hypot(b.x - a.x, b.y - a.y);
  let S: number;
  let on: (s: number) => [way: number, w: number];
  if (u < 1e-4) {
    S = Math.abs(Math.log(w1 / w0)) / RHO;
    on = (s) => [S ? s / S : 1, w0 * Math.exp((w1 < w0 ? -1 : 1) * RHO * s)];
  } else {
    const r2 = RHO * RHO;
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u * u) / (2 * w0 * r2 * u),
      b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u * u) / (2 * w1 * r2 * u);
    const r0 = Math.log(Math.hypot(b0, 1) - b0),
      r1 = Math.log(Math.hypot(b1, 1) - b1);
    S = (r1 - r0) / RHO;
    on = (s) => {
      const q = RHO * s + r0;
      return [(w0 * (Math.cosh(r0) * Math.tanh(q) - Math.sinh(r0))) / (r2 * u), (w0 * Math.cosh(r0)) / Math.cosh(q)];
    };
  }
  return {
    secs: Math.min(0.7, 0.4 + S * 0.06),
    at(t) {
      if (t <= 0) return { ...a };
      if (t >= 1) return { ...b };
      const [way, w] = on(S * t);
      return { x: a.x + (b.x - a.x) * way, y: a.y + (b.y - a.y) * way, z: width / w };
    },
  };
}

/** RANDOM's round of the city, closed: past every venue but Tundra. */
const ROUND = ["downtown", "station", "roadkill", "dungeon", "atomic", "melee", "stadium", "hirise", "plaza"].map(
  (id) => PLACES[id],
);
const LEGS = ROUND.map((p, i) => Math.hypot(...([0, 1].map((k) => ROUND[(i + 1) % ROUND.length][k] - p[k]) as Point)));

/** Where the drift is after `km` of it. */
export function drift(km: number): Cam {
  let d = km % LEGS.reduce((s, l) => s + l, 0);
  let i = 0;
  while (d > LEGS[i]) d -= LEGS[i++];
  const n = ROUND.length,
    t = d / LEGS[i];
  const [a, b, c, e] = [i + n - 1, i, i + 1, i + 2].map((k) => ROUND[k % n]);
  // (a cardinal spline, a little tight: it rounds the corners and does not swing wide)
  const on = (k: 0 | 1) => {
    const m0 = (c[k] - a[k]) * 0.3,
      m1 = (e[k] - b[k]) * 0.3;
    return (
      (2 * t ** 3 - 3 * t * t + 1) * b[k] +
      (t ** 3 - 2 * t * t + t) * m0 +
      (3 * t * t - 2 * t ** 3) * c[k] +
      (t ** 3 - t * t) * m1
    );
  };
  return { x: on(0), y: on(1), z: DRIFT_Z };
}
