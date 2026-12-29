// The outside of Melee's hall (hangar.ts has its inside and its walls): piers, gutters and downpipes, lamps along the
// walls, the firm's name, and the roof. The deck seen from under is drawn from that side only, so the roof from above can
// be its own: half of it glass in a lattice (what goes on in the hall shows from the air), sheets between with vents, air
// handlers, ducts and walkways on them.
import { GLOW } from "../glow.ts";
import { as } from "./envTex.ts";
import { ground } from "./facadeTex.ts";
import { archY, HG } from "./hangar.ts";
import { Surf } from "./surfaces.ts";
import { type Builder, FONTS, type Label, type Lamp, mul, type Spark, type V3 } from "./kit.ts";

export interface Outside {
  b: Builder;
  lamps: Lamp[];
  signs: Label[];
  lights: Spark[];
}

const SHEET = as("none", [0.3, 0.345, 0.36]),
  TRIM = as("steel", [0.07, 0.095, 0.11]),
  PALE = as("steel", [0.4, 0.43, 0.44]),
  GALV = as("galv", [0.42, 0.43, 0.44]),
  STEEL = as("steel", [0.13, 0.14, 0.15]);
/** Of the roof's twenty strips, those that are glass from above. */
const GLASS = new Set([2, 3, 5, 6, 8, 11, 13, 14, 16, 17]);
const N = 20;
const zk = (k: number) => -HG.Z + (2 * HG.Z * k) / N;

/** The lamps on the walls, before anything they light is made. */
export function wallLamps({ b, lamps, lights }: Outside): void {
  const list: [V3, V3][] = [];
  for (let x = -90; x <= 90; x += 30) for (const s of [-1, 1]) list.push([[x, 11, s * (HG.Z + 1.4)], [0, 0, s]]); // prettier-ignore
  for (const z of [-55, -27.5, 27.5, 55])
    list.push([
      [-HG.X - 1.4, 11, z],
      [-1, 0, 0],
    ]);
  for (const z of [-60, -30, 30, 60])
    list.push([
      [HG.X + 5.2, 11, z],
      [1, 0, 0],
    ]);
  for (const [p, n] of list) {
    lamps.push({ p: [p[0] + n[0] * 1.5, p[1], p[2] + n[2] * 1.5], col: [7, 4.7, 2.5], r: 9, down: true });
    b.box(p[0] - n[0] * 0.7, p[1], p[2] - n[2] * 0.7, 1, 0.35, 1, 0, STEEL);
    b.box(p[0] - n[0] * 0.7, p[1] - 0.06, p[2] - n[2] * 0.7, 0.8, 0.06, 0.8, 0, mul([5, 3.3, 1.6], GLOW.lens), {
      emit: true,
      faces: "xXzZy",
    });
    lights.push({ p0: [p[0] + n[0] * 0.2, p[1] - 0.2, p[2] + n[2] * 0.2], col: [2.6, 1.7, 0.8], size: 0.9 });
  }
  // (a wash up the gables and the long walls, for the names on them)
  for (const s of [-1, 1]) for (const x of [-45, 0, 45]) lamps.push({ p: [x, 26, s * (HG.Z + 9)], col: [2.6, 2.8, 3.2], r: 11 }); // prettier-ignore
  lamps.push(
    { p: [HG.X + 14, 35, 0], col: [3.4, 3.6, 4], r: 12 },
    { p: [-HG.X - 14, 32, 0], col: [3, 3.2, 3.6], r: 14 },
  );
}

export function hangarOutside({ b, signs, lights }: Outside, lite: boolean): void {
  const { X, Z } = HG;
  const y = (z: number) => archY(z) + 0.75;
  for (const s of [-1, 1]) {
    const z = s * (Z + 0.4);
    // a block plinth, piers on the truss lines, the gutter and its pipes, the sill and head of the long window
    b.box(0, 0, z + s * 0.15, 2 * X + 1, 3, 0.4, 0, [0.88, 0.88, 0.86], { fac: [ground("service"), 5 + s], faces: s > 0 ? "xXZ" : "xXz" }); // prettier-ignore
    b.box(0, 3, z + s * 0.2, 2 * X + 1.2, 0.3, 0.6, 0, TRIM);
    for (let x = -100; x <= 100; x += 20) {
      b.box(x, 0, z + s * 0.35, 1, HG.eave, 0.8, 0, PALE, { faces: s > 0 ? "xXZ" : "xXz" });
      if ((x / 20) % 2) b.bar([x + 1.2, 0.4, z + s * 0.35], [x + 1.2, HG.eave, z + s * 0.35], 0.13, GALV);
    }
    for (const yy of [HG.sill - 0.4, HG.head]) b.box(0, yy, z + s * 0.25, 2 * X + 1, 0.4, 0.6, 0, TRIM);
    b.box(0, HG.eave - 0.1, z + s * 0.6, 2 * X + 3, 0.9, 1.2, 0, TRIM, { faces: "xXzZYy" });
    // an escape stair in two flights, its landing and door
    if (!lite)
      for (const x of [-31, 29]) {
        const zz = z + s * 1.5;
        for (const o of [-0.6, 0.6])
          for (const [a, e] of [
            [
              [x - 7, 0],
              [x, 6],
            ],
            [
              [x, 6],
              [x + 7, 12],
            ],
          ]) {
            // prettier-ignore
            b.bar([a[0], a[1], zz + o], [e[0], e[1], zz + o], 0.1, GALV);
            b.bar([a[0], a[1] + 1.1, zz + o], [e[0], e[1] + 1.1, zz + o], 0.04, as("none", [0.65, 0.42, 0.02]));
          }
        for (let k = 0; k < 24; k++) b.box(x - 7 + k * 0.6, k * 0.5, zz, 0.55, 0.05, 1.2, 0, GALV, { faces: "xY", sub: 60 }); // prettier-ignore
        b.box(x + 8.4, 11.9, z + s * 1.1, 3, 0.15, 2.2, 0, GALV);
        b.box(x + 8.4, 12, z + s * 0.1, 1.3, 2.3, 0.2, 0, TRIM);
        for (const o of [0, 8.6]) b.bar([x + o, 0, zz], [x + o, o ? 12 : 6, zz], 0.1, GALV);
      }
    b.box(0, 28.4, z + s * 0.8, 118, 6.8, 0.12, 0, as("none", [0.035, 0.06, 0.085]), {
      faces: s > 0 ? "xXYZ" : "xXYz",
    });
    signs.push(name("AEROVANCE  FLIGHT  WORKS", [0, 28.9, z + s * 0.85], s > 0 ? 0 : 180, 112, 6));
  }
  signs.push(name("HANGAR 2", [X + 0.5, 36.4, 0], 90, 36, 5), name("H2", [-X - 0.5, 24, 0], 270, 24, 11));
  // the leaves that stand outermost: the number, tall
  for (const s of [-1, 1]) signs.push(name("2", [X + 4.35, 11, s * 57.2], 90, 9, 13));

  // the barrier across the open door (the arena's wall has no light on this side), the ends of the leaves' tracks shut
  b.box(X + 0.6, 0, 0, 0.3, HG.top, 26.4, 0, SHEET, { fac: [Surf.Sheet, 12 * 16 + 3], faces: "X" });
  b.box(X + 0.8, HG.top - 0.5, 0, 0.8, 0.6, 26.4, 0, as("none", [0.65, 0.42, 0.02]));
  for (const s of [-1, 1]) b.box(X + 2.2, 0, s * 65, 4, 33.6, 0.3, 0, PALE, { faces: "xXzZ" });

  // ---- the roof
  for (let k = 0; k < N; k++) {
    const z0 = zk(k),
      z1 = zk(k + 1),
      y0 = y(z0),
      y1 = y(z1);
    const up: V3 = [0, 1, 0];
    // a kerb along every joint
    b.box(0, y0 - 0.25, z0, 2 * X + 2, 0.55, 0.45, 0, PALE, { sub: 60 });
    if (!GLASS.has(k)) {
      b.quad([-X - 1, y0, z0], [X + 1, y0, z0], [X + 1, y1, z1], [-X - 1, y1, z1], SHEET, up, { sub: 26, fac: [Surf.SheetRoof, k] }); // prettier-ignore
      continue;
    }
    // glazing bars every 4 m, a heavier one on the trusses; a pane blanked here and there, one propped open
    for (let x = -100; x <= 100; x += 4) {
      const main = x % 20 === 0;
      b.bar([x, y0 + 0.02, z0], [x, y1 + 0.02, z1], main ? 0.28 : 0.09, main ? PALE : GALV);
      const h = Math.abs(Math.sin(x * 12.9 + k * 78.2) * 43758.5) % 1;
      if (x < 100 && h < 0.07) b.quad([x, y0 + 0.04, z0], [x + 4, y0 + 0.04, z0], [x + 4, y1 + 0.04, z1], [x, y1 + 0.04, z1], PALE, up); // prettier-ignore
      else if (x < 100 && h > 0.94 && !lite) b.quad([x + 0.2, y0 + 0.1, z0], [x + 3.8, y0 + 0.1, z0], [x + 3.8, y1 + 2, z1 - 1], [x + 0.2, y1 + 2, z1 - 1], as("none", [0.2, 0.27, 0.3]), up); // prettier-ignore
    }
    const zm = (z0 + z1) / 2;
    b.bar([-X, y(zm) + 0.04, zm], [X, y(zm) + 0.04, zm], 0.09, GALV);
  }
  // the verges: a deep trim along both arches
  for (const s of [-1, 1])
    for (let k = 0; k < N; k++) {
      const z0 = zk(k),
        z1 = zk(k + 1),
        x = s * (X + 1.1);
      b.quad([x, y(z0) - 1.3, z0], [x, y(z1) - 1.3, z1], [x, y(z1) + 0.3, z1], [x, y(z0) + 0.3, z0], TRIM, [s, 0, 0], { sub: 40 }); // prettier-ignore
    }
  // what stands on the sheets: turret vents, air handlers with their ducts, walkways with a rail, hatches
  const on = (k: number) => (zk(k) + zk(k + 1)) / 2;
  for (const k of [4, 15])
    for (let x = -92; x <= 92; x += 23) {
      const z = on(k),
        f = y(z);
      b.lathe(x, z, [[1.1, f - 0.4], [1.1, f + 0.9], [1.6, f + 1], [1.6, f + 1.7], [0.1, f + 2.4]], 12, GALV); // prettier-ignore
    }
  for (const [k, xs] of [
    [7, [-74, -18, 46]],
    [12, [-46, 20, 78]],
  ] as const)
    // prettier-ignore
    for (const x of xs) {
      const z = on(k),
        f = y(z) - 0.2;
      b.box(x, f, z, 10, 0.4, 4.6, 0, STEEL);
      b.box(x, f + 0.4, z, 9.4, 2.5, 3.8, 0, PALE);
      for (const u of [-3, 0, 3]) b.box(x + u, f + 0.8, z, 2, 1.6, 3.86, 0, STEEL, { faces: "zZ" });
      for (const u of [-2.4, 2.4]) b.lathe(x + u, z, [[1.2, f + 2.9], [1.2, f + 3.5], [0.9, f + 3.5], [0.1, f + 3.2]], 14, STEEL); // prettier-ignore
      b.tube([x + 4.7, f + 1.5, z], [x + 13, f + 1.5, z], 0.7, 10, GALV);
      b.tube([x + 13, f + 1.9, z], [x + 13, f - 0.4, z], 0.7, 10, GALV);
    }
  for (const k of [1, 18]) {
    const z = on(k),
      f = y(z);
    b.box(0, f + 0.05, z, 2 * X, 0.12, 1.3, 0, GALV);
    for (const o of [-0.65, 0.65])
      b.bar([-X, f + 1.2, z + o], [X, f + 1.2, z + o], 0.04, as("none", [0.65, 0.42, 0.02]));
    if (!lite) for (let x = -X; x <= X; x += 8) for (const o of [-0.65, 0.65]) b.bar([x, f, z + o], [x, f + 1.2, z + o], 0.04, GALV); // prettier-ignore
  }
  // the name on the ridge, for whoever lands
  signs.push({
    ...name("AEROVANCE  2", [0, y(0) + 0.16, 0], 0, 118, 13),
    flat: true,
    lit: [0.62, 0.66, 0.72],
    emit: 0,
    px: 9,
  });
  for (const x of [-X, 0, X]) for (const z of x ? [-Z, Z] : [0]) lights.push({ p0: [x, y(z) + 1.6, z], col: [4.4, 0.15, 0.05], size: 1.3 }); // prettier-ignore
}

const name = (t: string, p: V3, yaw: number, w: number, h: number): Label => ({
  p,
  yaw,
  w,
  h,
  px: 14,
  lit: [0.55, 0.58, 0.62],
  emit: 0.9 * GLOW.sign,
  draw: (g, W, H) => {
    g.fillStyle = "#eef4f8";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${H * 1.05}px ${FONTS.display}`;
    g.fillText(t, W / 2, H * 0.55, W * 0.98);
  },
});
