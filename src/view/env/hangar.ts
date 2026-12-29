// Melee's hangar superstructure (src/view/env/melee.ts builds the airfield round it): everything above and behind the
// play space's 12 m walls, deco only, outside the air fence or above wing reach (realistic flights top out ~18 m;
// the lowest fixture is at 24 m, the trusses' bottom chords at 28+). Eleven arched long-span trusses across the
// hangar (chords, verticals, Pratt diagonals) carry purlins and a corrugated roof deck with two skylight strips open
// to the night sky; lateral ties, X-bracing in the end bays, two catwalks and two ducts hung from the bottom chords;
// 25 linear high-bay fixtures on drop rods where data/lights.json's baked grid lights are (y 24, 2 x 18 m), each
// with a soft light cone; the long walls: columns at every truss line with crane-runway corbels under the existing
// rails, girts, a cable tray, a clerestory band you see the airfield through, three glazed workshop bays a side
// (tool chests, parts racks, benches, people); the west wall: the flight-ops control room overlooking the floor;
// the east wall: sliding hangar door leaves pulled apart onto the apron. Signage and livery are lettered from our
// fonts (kit.ts labels). Light is baked into the vertices at build (the fixtures as downlights, the floor's bounce).
import { as } from "./envTex.ts";
import { ground, wall } from "./facadeTex.ts";
import { Surf } from "./surfaces.ts";
import type { Bake, Builder, Label, Lamp, V3 } from "./kit.ts";
import { FONTS, lin, mul, rng, Steel } from "./kit.ts";
import { hangarOutside, type Outside, wallLamps } from "./hangarOut.ts";

/** The hangar's inner shell: wall planes (x = +-X, z = +-Z), the wall top, eave and ridge heights. */
export const HG = { X: 104, Z: 74, top: 12, eave: 36, ridge: 44, chord: 28, sill: 20.5, head: 27.5 };
/** Roof top chord / bottom chord heights across the span (z). */
export const archY = (z: number) => HG.eave + (HG.ridge - HG.eave) * (1 - (z / HG.Z) ** 2);
export const chordY = (z: number) => HG.chord + 1.5 * (1 - (z / HG.Z) ** 2);
/** The baked fixtures (data/lights.json melee grid): centres, 2 x 18 m strips along z at y 24. */
export const FIXTURES: V3[] = [];
for (let x = -80; x <= 80; x += 40) for (let z = -50; z <= 50; z += 25) FIXTURES.push([x, 24, z]);
/** The night shift: every other fixture is switched off (a chequer that leaves the pool to glow on its own and puts a lamp over the jet and the containers; tools/meleelights.py bakes the same ones). */
export const LIT = (p: V3) =>
  (Math.round((p[0] + 80) / 40) + Math.round((p[2] + 50) / 25)) % 2 === 1 || (p[0] === 0 && Math.abs(p[2]) === 50);
/** Show spots on the jet (data/lights.json melee spots): lamp, target. */
export const JET_SPOTS: [V3, V3][] = [
  [
    [-40, 27, 14],
    [-56, 2, -5],
  ],
  [
    [-60, 27, -28],
    [-58, 2, -5],
  ],
];
const TRUSS_X = Array.from({ length: 11 }, (_, i) => -100 + i * 20);
const PANELS = 20;
const zk = (k: number) => -HG.Z + (2 * HG.Z * k) / PANELS;
const SKY_PANELS = [5, 14];
/** Door opening on the east wall (z), and the workshop bays on the long walls (x centres). */
export const DOOR = { z0: -13, z1: 13 };
const BAYS = [-60, 0, 60];
const OPS = { z0: -22, z1: 22, y0: 13, y1: 19.5, deep: 9 };

export interface HangarOut {
  lamps: Lamp[];
  /** Glass panes: the clerestory, the skylights. */
  glass: [V3, V3, V3, V3][];
  labels: Label[];
  cones: { p: V3; w: number; d: number; h: number; spread: number; col: V3 }[];
}

/** Lamps the interior bake uses: each lit fixture as three downlights along its strip and the bounce off the pool of
 * light under it (what lights the walls and the roof steel: they fall off away from the pools and toward the roof),
 * the bays' and ops room's tungsten. */
export function hangarLamps(): Lamp[] {
  const out: Lamp[] = [];
  const tube = lin("#e4f0ff");
  for (const p of FIXTURES.filter(LIT)) {
    const [x, y, z] = p;
    for (const dz of [-6, 0, 6]) out.push({ p: [x, y - 0.3, z + dz], col: mul(tube, 30), r: 6, down: true });
    out.push({ p: [x, 0.5, z], col: mul(lin("#8fd6dc"), 2.2), r: 15 });
  }
  for (const s of [-1, 1])
    for (const x of BAYS) out.push({ p: [x, 19, s * (HG.Z + 3)], col: mul(lin("#ffc890"), 6), r: 3 });
  out.push({ p: [-HG.X - 4, 19, 0], col: mul(lin("#ffd0a0"), 8), r: 4 });
  return out;
}
/** The interior's vertex bake (the hangar here, the dressing in meleeDress.ts): a dim steel-blue sky term, a weak
 * floor bounce that dies toward the roof, the lamps above. */
export function hangarBake(): Bake {
  return {
    sky: mul(lin("#22304e"), 0.5),
    ground: mul(lin("#6fc4cc"), 1.1),
    groundFall: 13,
    lamps: hangarLamps(),
    fill: mul(lin("#5a78b8"), 0.03),
  };
}

export function buildHangar(b: Builder, lite: boolean, out: Outside): HangarOut {
  const R = rng(9);
  /** What is seen from the airfield only (outer cladding, annexes) goes with the airfield (airfield.ts `low`): its light,
   * and drawn when it is. */
  const ext = (f: (b: Builder) => void) => f(out.b);
  wallLamps(out);
  /** Inside the lit rooms behind glass (workshop bays, flight ops): their own even tungsten light (under the hall's
   * bake they were black boxes with a strip of lamps). */
  const room = (col: V3, f: () => void) => {
    const k = b.bake;
    b.bake = { sky: col, ground: mul(col, 0.7) };
    f();
    b.bake = k;
  };
  // (kit lin() returns colours twice linearised: these read lighter than they look)
  const steel = lin("#c4ced0"),
    dark = lin("#505a5c"),
    clad = lin("#a2b6b8"),
    // (one coat on all of the outside: surfaces.ts Sheet)
    cladOut = as("none", [0.2, 0.265, 0.28]),
    deck = lin("#b0bec0"),
    door = lin("#9aa0a0"),
    yellow = lin("#d8a420"),
    glassFrame = lin("#3a4446");
  const labels: Label[] = [];
  const cones: HangarOut["cones"] = [];
  const glass: HangarOut["glass"] = [];
  const L = (p: V3, n: V3) => b.light(p, n);
  const { X, Z } = HG;
  const sideZ = [-1, 1];
  // roof steel: unlit bars carrying the light at their middle (they catch the floor's bounce on every side, so they
  // read pale against the darker deck above them)
  const lit = (p: V3, q: V3, alb: V3): V3 => {
    const l = b.light([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], [0, -1, 0]);
    return [alb[0] * l[0] * 0.7, alb[1] * l[1] * 0.7, alb[2] * l[2] * 0.7];
  };
  const bar = (p: V3, q: V3, w: number, alb: V3) => b.bar(p, q, w, lit(p, q, alb), true);

  // ---- long walls (z = +-Z): cladding with openings for the workshop bays and the clerestory band
  for (const s of sideZ) {
    const z = s * Z,
      inward: V3 = [0, 0, -s];
    const span = (x0: number, x1: number, y0: number, y1: number, alb = clad) => {
      b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], alb, inward, { fac: [Steel.Clad, 3 + s], sub: 10 });
      ext((b) =>
        b.quad(
          [x0, y0 === HG.top - 0.2 ? 0 : y0, z + s * 0.4],
          [x1, y0 === HG.top - 0.2 ? 0 : y0, z + s * 0.4],
          [x1, y1, z + s * 0.4],
          [x0, y1, z + s * 0.4],
          cladOut,
          [0, 0, s],
          {
            fac: [Surf.Sheet, HG.eave * 16 + (s > 0 ? 1 : 5)],
            sub: 20,
          },
        ),
      );
    };
    // lower band 12 .. sill, cut by the bays (16 m wide, 12.2 .. 19.6)
    let x0 = -X;
    for (const bx of BAYS) {
      span(x0, bx - 8, HG.top - 0.2, HG.sill);
      span(bx - 8, bx + 8, 19.6, HG.sill);
      x0 = bx + 8;
    }
    span(x0, X, HG.top - 0.2, HG.sill);
    span(-X, X, HG.head, HG.eave + 0.2);
    // clerestory: mullions every 4 m, a transom, sill and head members
    for (let x = -X; x <= X + 0.1; x += 4)
      b.bar([x, HG.sill, z - s * 0.1], [x, HG.head, z - s * 0.1], 0.09, glassFrame, true);
    glass.push([
      [-X, HG.sill, z],
      [X, HG.sill, z],
      [X, HG.head, z],
      [-X, HG.head, z],
    ]);
    for (const y of [HG.sill, 24, HG.head])
      b.bar([-X, y, z - s * 0.12], [X, y, z - s * 0.12], y === 24 ? 0.06 : 0.14, glassFrame, true);
    // columns at every truss line (H section as a box), crane corbels under the runway rail (z +-69.2, y 16.4)
    for (const x of TRUSS_X) {
      b.box(x, HG.top - 0.2, z - s * 0.35, 0.9, chordY(z) - HG.top + 0.4, 0.7, 0, steel, { faces: "xXzZ" });
      b.box(x, 15.2, z - s * 2.0, 1.0, 0.7, 4.0 - 0.01, 0, steel, { faces: "xXzZy" });
      bar([x, 13.2, z - s * 0.7], [x, 15.2, z - s * 3.6], 0.12, steel);
    }
    // girts and the cable tray
    for (const y of [16.2, 18.4]) bar([-X, y, z - s * 0.8], [X, y, z - s * 0.8], 0.08, steel);
    b.box(0, 19.0, z - s * 0.9, 2 * X, 0.14, 0.6, 0, dark, { faces: "zZYy" });
    if (!lite)
      for (const dy of [0.2, 0.32])
        b.bar([-X, 19 + dy, z - s * (0.75 + dy)], [X, 19 + dy, z - s * (0.75 + dy)], 0.03, lin("#c88a2a"), true);
    // workshop bays: a room 6 m deep behind glass, lit, with racks, tool chests, a bench and a figure or two
    for (const bx of BAYS) {
      const zb = z + s * 6;
      // (from outside: a clad lean-to against the hall, a strip of lit window, a door with a lamp over it)
      ext((b) => {
        b.box(bx, 0, z + s * 3.4, 16.8, 20.2, 6.4, 0, cladOut, {
          faces: s > 0 ? "xXZY" : "xXzY",
          fac: [Surf.Sheet, 20 * 16 + (s > 0 ? 2 : 6)],
          top: mul(cladOut, 0.6),
          sub: 8,
        });
        // a block dado with its shutters, flashings at the corners and the eaves, a strip of glazing under them
        b.box(bx, 0, z + s * 3.5, 17.1, 4.6, 6.6, 0, [0.9, 0.9, 0.88], {
          fac: [ground("service"), Math.abs(bx) + 3],
          faces: s > 0 ? "xXZ" : "xXz",
          sub: 8,
        });
        for (const y of [4.6, 19.7])
          b.box(bx, y, z + s * 3.5, 17.4, 0.4, 7, 0, mul(cladOut, 0.45), { faces: s > 0 ? "xXZY" : "xXzY" });
        for (const e of [-1, 1])
          b.box(bx + e * 8.2, 4.6, zb + s * 0.62, 0.5, 15.2, 0.3, 0, mul(cladOut, 0.55), {
            faces: s > 0 ? "xXZ" : "xXz",
          });
        b.box(bx, 14, zb + s * 0.6, 13.6, 2.7, 0.2, 0, [0.9, 0.92, 0.92], {
          fac: [wall("curtain"), Math.abs(bx) + 9],
          faces: s > 0 ? "Z" : "z",
        });
        b.box(bx, 14.6, zb + s * 0.5, 11, 1.5, 0.1, 0, [1.5, 1.05, 0.55], { emit: true, faces: s > 0 ? "Z" : "z" });
        b.box(bx - 6.4, 0, zb + s * 0.66, 1.3, 2.3, 0.1, 0, lin("#3a4446"), { faces: s > 0 ? "Z" : "z" });
        b.box(bx - 6.4, 2.6, zb + s * 0.75, 0.6, 0.16, 0.24, 0, [3, 2.2, 1.2], { emit: true });
      });
      room([7, 5.2, 3.3], () => bayRoom(bx, zb));
    }
    function bayRoom(bx: number, zb: number): void {
      b.quad([bx - 8, 12.2, zb], [bx + 8, 12.2, zb], [bx + 8, 19.6, zb], [bx - 8, 19.6, zb], lin("#8a8e88"), inward, {
        sub: 4,
      });
      for (const sx of [-1, 1])
        b.quad(
          [bx + sx * 8, 12.2, z],
          [bx + sx * 8, 12.2, zb],
          [bx + sx * 8, 19.6, zb],
          [bx + sx * 8, 19.6, z],
          lin("#7a7e78"),
          [-sx, 0, 0],
          { sub: 4 },
        );
      b.quad([bx - 8, 12.2, z], [bx + 8, 12.2, z], [bx + 8, 12.2, zb], [bx - 8, 12.2, zb], lin("#5a5e58"), [0, 1, 0], {
        sub: 4,
      });
      b.quad([bx - 8, 19.6, z], [bx + 8, 19.6, z], [bx + 8, 19.6, zb], [bx - 8, 19.6, zb], lin("#6a6e68"), [0, -1, 0], {
        sub: 4,
      });
      b.box(bx, 19.45, z + s * 3, 12, 0.12, 0.4, 0, [2.8, 1.9, 1.0], { emit: true, faces: "y" });
      // glazing frame + a handrail in front (outside the fence: z beyond +-70)
      for (let x = bx - 8; x <= bx + 8.01; x += 2) b.bar([x, 12.2, z], [x, 19.6, z], 0.06, glassFrame, true);
      b.bar([bx - 8, 15.8, z], [bx + 8, 15.8, z], 0.05, glassFrame, true);
      if (lite) return;
      // parts racks against the back wall, red tool chests, a bench, figures
      for (const rx of [bx - 5.5, bx + 5.5]) {
        for (const dx of [-1.4, 1.4])
          b.bar([rx + dx, 12.2, zb - s * 0.6], [rx + dx, 17.4, zb - s * 0.6], 0.05, lin("#3a5a8a"), true);
        for (const y of [13.4, 14.8, 16.2, 17.4]) {
          b.box(rx, y, zb - s * 0.6, 3, 0.08, 1.0, 0, lin("#c8a040"));
          for (let k = 0; k < 3; k++)
            b.box(
              rx - 0.9 + k * 0.9 + (R() - 0.5) * 0.2,
              y + 0.08,
              zb - s * 0.6,
              0.6,
              0.3 + R() * 0.5,
              0.7,
              0,
              lin(["#6a6a6a", "#3a4a6a", "#8a5a3a"][k]),
            );
        }
      }
      for (const cx of [bx - 2.2, bx - 0.9])
        b.box(cx, 12.2, zb - s * 0.5, 1.1, 1.1 + R() * 0.3, 0.6, 0, lin("#b0201a"));
      b.box(bx + 1.6, 12.2, zb - s * 0.7, 3.2, 0.95, 1.0, 0, lin("#6a5a40"));
      for (let k = 0; k < 1 + Math.floor(R() * 2); k++)
        figure(b, bx - 4 + R() * 8, 12.2, z + s * (2 + R() * 2), R() * 6);
    }
  }

  // ---- west end wall (x = -X): the flight-ops control room overlooking the floor, cladding round it
  {
    const x = -X,
      inward: V3 = [1, 0, 0];
    const span = (z0: number, z1: number, y0: number, y1: number) => {
      b.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], clad, inward, { fac: [Steel.Clad, 21], sub: 10 });
      const yo = y0 === HG.top - 0.2 ? 0 : y0;
      ext((b) =>
        b.quad([x - 0.4, yo, z0], [x - 0.4, yo, z1], [x - 0.4, y1, z1], [x - 0.4, y1, z0], cladOut, [-1, 0, 0], {
          fac: [Surf.Sheet, HG.eave * 16 + 4],
          sub: 20,
        }),
      );
    };
    span(-Z, OPS.z0, HG.top - 0.2, HG.eave);
    span(OPS.z1, Z, HG.top - 0.2, HG.eave);
    span(OPS.z0, OPS.z1, HG.top - 0.2, OPS.y0);
    span(OPS.z0, OPS.z1, OPS.y1, HG.eave);
    gable(b, x, -1, clad, cladOut, ext);
    // (from outside: the ops block, clad, with a band of lit window at the back)
    ext((b) => {
      b.box(x - OPS.deep / 2 - 0.5, 0, 0, OPS.deep + 0.6, 20.4, OPS.z1 - OPS.z0 + 1.2, 0, cladOut, {
        faces: "xzZY",
        fac: [Surf.Sheet, 20 * 16 + 4],
        top: mul(cladOut, 0.6),
        sub: 8,
      });
      const dz = OPS.z1 - OPS.z0;
      b.box(x - OPS.deep / 2 - 0.55, 0, 0, OPS.deep + 0.9, 4.8, dz + 1.5, 0, [0.9, 0.9, 0.88], {
        fac: [ground("service"), 12],
        faces: "xzZ",
        sub: 8,
      });
      for (const y of [4.8, 20])
        b.box(x - OPS.deep / 2 - 0.6, y, 0, OPS.deep + 1.2, 0.45, dz + 1.8, 0, mul(cladOut, 0.45), { faces: "xzZY" });
      for (const y of [8, 13.6])
        b.box(x - OPS.deep - 0.86, y, 0, 0.2, 4, dz - 4, 0, [0.9, 0.92, 0.92], {
          fac: [wall("ribbon"), 12 + y],
          faces: "x",
        });
      b.box(x - OPS.deep - 0.7, 15, 0, 0.1, 1.6, 30, 0, [1.3, 1.1, 0.75], { emit: true, faces: "x" });
    });
    room([9, 8.4, 8.4], () => {
      // the room: 9 m deep, floor, ceiling with lights, a console row with monitors, people
      const xb = x - OPS.deep;
      b.quad(
        [xb, OPS.y0, OPS.z0],
        [xb, OPS.y0, OPS.z1],
        [xb, OPS.y1, OPS.z1],
        [xb, OPS.y1, OPS.z0],
        lin("#6a7480"),
        inward,
        { sub: 6 },
      );
      for (const zz of [OPS.z0, OPS.z1])
        b.quad(
          [x, OPS.y0, zz],
          [xb, OPS.y0, zz],
          [xb, OPS.y1, zz],
          [x, OPS.y1, zz],
          lin("#5a6470"),
          [0, 0, -Math.sign(zz)],
          { sub: 6 },
        );
      b.quad(
        [x, OPS.y0, OPS.z0],
        [xb, OPS.y0, OPS.z0],
        [xb, OPS.y0, OPS.z1],
        [x, OPS.y0, OPS.z1],
        lin("#2a3038"),
        [0, 1, 0],
        { sub: 6 },
      );
      b.quad(
        [x, OPS.y1, OPS.z0],
        [xb, OPS.y1, OPS.z0],
        [xb, OPS.y1, OPS.z1],
        [x, OPS.y1, OPS.z1],
        lin("#4a5058"),
        [0, -1, 0],
        { sub: 6 },
      );
      for (let z = OPS.z0 + 4; z < OPS.z1; z += 6)
        b.box(xb + 4, OPS.y1 - 0.1, z, 1.2, 0.1, 3, 0, [2.8, 2.0, 1.2], { emit: true, faces: "y" });
      // sloped glazing like a tower cab: mullions leaning out at the top, sill and head
      for (let z = OPS.z0; z <= OPS.z1 + 0.01; z += 2.75)
        b.bar([x, OPS.y0, z], [x - 1.2, OPS.y1, z], 0.07, glassFrame, true);
      b.bar([x, OPS.y0 + 0.9, OPS.z0], [x, OPS.y0 + 0.9, OPS.z1], 0.1, glassFrame, true);
      b.bar([x - 1.2, OPS.y1, OPS.z0], [x - 1.2, OPS.y1, OPS.z1], 0.12, glassFrame, true);
      if (!lite) {
        for (let z = OPS.z0 + 3; z < OPS.z1 - 2; z += 4.2) {
          b.box(x - 2.6, OPS.y0, z, 1.4, 1.0, 3.6, 0, lin("#3a4048"));
          for (const dz of [-1, 0, 1])
            b.quad(
              [x - 2.0, OPS.y0 + 1.05, z + dz - 0.45],
              [x - 2.0, OPS.y0 + 1.05, z + dz + 0.45],
              [x - 2.0, OPS.y0 + 1.7, z + dz + 0.45],
              [x - 2.0, OPS.y0 + 1.7, z + dz - 0.45],
              mul(lin(R() < 0.7 ? "#3a8cff" : "#40e0a0"), 1.6),
              inward,
              { emit: true, sub: 1e3 },
            );
          if (R() < 0.75) figure(b, x - 4.0, OPS.y0, z + (R() - 0.5) * 2, Math.PI / 2, true);
        }
        for (let k = 0; k < 3; k++) figure(b, xb + 2 + R() * 4, OPS.y0, OPS.z0 + 4 + R() * 36, R() * 6);
      }
    });
    // the situation wall at the back of the room (what you see of it from the floor: its upper half): stands, an
    // airfield plan with traffic, the clock and the weather
    labels.push({
      p: [x - OPS.deep + 0.08, 14.9, 0],
      yaw: 90,
      w: 38,
      h: 4.3,
      lit: [0, 0, 0],
      emit: 1.1,
      draw: (g, W, H) => {
        const u = H / 100;
        g.fillStyle = "#081018";
        g.fillRect(0, 0, W, H);
        g.textBaseline = "middle";
        const head = (t: string, x0: number) => {
          g.fillStyle = "#6fc8ff";
          g.font = `800 ${9 * u}px ${FONTS.display}`;
          g.textAlign = "left";
          g.fillText(t, x0, 9 * u);
          g.fillRect(x0, 15 * u, W * 0.27, 0.8 * u);
        };
        // stands
        head("HANGAR 2  ·  STAND STATUS", W * 0.02);
        const rows: [string, string, string, string][] = [
          ["STAND 1", "AV-204", "ENGINE RUN", "#ffb020"],
          ["STAND 2", "AV-117", "ON JACKS", "#ff4a3a"],
          ["STAND 3", "AV-330", "FUELLING", "#ffb020"],
          ["STAND 4", "—", "CLEAR", "#40e0a0"],
          ["APRON E", "AV-052", "TOW OUT 03:10", "#6fc8ff"],
        ];
        rows.forEach(([a, r, st, c], i) => {
          const y = (27 + i * 14.5) * u;
          g.fillStyle = "#c8d8e0";
          g.font = `800 ${9.5 * u}px ${FONTS.display}`;
          g.fillText(a, W * 0.02, y);
          g.fillText(r, W * 0.1, y);
          g.fillStyle = c;
          g.fillRect(W * 0.165, y - 4.5 * u, 2.4 * u, 9 * u);
          g.fillText(st, W * 0.165 + 5 * u, y);
        });
        // the airfield: runway, taxiways, the apron and this hangar, traffic
        const mx = W * 0.34,
          mw = W * 0.36;
        g.strokeStyle = "#1c4a5c";
        g.lineWidth = 0.6 * u;
        for (let k = 0; k <= 12; k++) {
          g.beginPath();
          g.moveTo(mx + (mw * k) / 12, 6 * u);
          g.lineTo(mx + (mw * k) / 12, 94 * u);
          g.stroke();
        }
        for (let k = 0; k <= 4; k++) {
          g.beginPath();
          g.moveTo(mx, (6 + 22 * k) * u);
          g.lineTo(mx + mw, (6 + 22 * k) * u);
          g.stroke();
        }
        g.fillStyle = "#3a8cff";
        g.fillRect(mx + mw * 0.04, 22 * u, mw * 0.92, 5 * u);
        g.fillStyle = "#1f6fa0";
        g.fillRect(mx + mw * 0.04, 40 * u, mw * 0.92, 2.2 * u);
        for (const fx of [0.2, 0.5, 0.82]) g.fillRect(mx + mw * fx, 27 * u, 2.2 * u, 13 * u);
        g.fillRect(mx + mw * 0.3, 42 * u, 2.2 * u, 22 * u);
        g.strokeStyle = "#40e0a0";
        g.lineWidth = 1.2 * u;
        g.strokeRect(mx + mw * 0.24, 64 * u, mw * 0.2, 22 * u);
        g.fillStyle = "#40e0a0";
        g.font = `800 ${8 * u}px ${FONTS.display}`;
        g.textAlign = "center";
        g.fillText("H2", mx + mw * 0.34, 75.5 * u);
        g.fillStyle = "#6fc8ff";
        g.fillText("RWY 09 / 27", mx + mw * 0.5, 14 * u);
        for (const [fx, fy, c] of [
          [0.62, 24.5, "#ffffff"],
          [0.3, 41, "#ffb020"],
          [0.55, 55, "#ffb020"],
          [0.78, 70, "#ff4a3a"],
          [0.12, 80, "#ffffff"],
        ] as const) {
          g.fillStyle = c;
          g.beginPath();
          g.arc(mx + mw * fx, fy * u, 2.4 * u, 0, 6.3);
          g.fill();
        }
        // clock, weather
        head("LOCAL", W * 0.73);
        g.fillStyle = "#f4f6f8";
        g.font = `900 ${34 * u}px ${FONTS.display}`;
        g.textAlign = "left";
        g.fillText("02:49", W * 0.73, 38 * u);
        g.font = `800 ${9.5 * u}px ${FONTS.display}`;
        g.fillStyle = "#c8d8e0";
        ["WIND 240 / 08 KT", "VIS 10 KM  ·  FEW 040", "QNH 1013  ·  TEMP 11"].forEach((t, i) =>
          g.fillText(t, W * 0.73, (62 + i * 13) * u),
        );
        g.fillStyle = "#ff4a3a";
        g.fillRect(W * 0.9, 24 * u, W * 0.08, 14 * u);
        g.fillStyle = "#081018";
        g.textAlign = "center";
        g.font = `900 ${9.5 * u}px ${FONTS.display}`;
        g.fillText("NIGHT OPS", W * 0.94, 31.5 * u);
      },
    });
    labels.push({
      p: [x + 0.05, OPS.y1 + 0.6, 0],
      yaw: 90,
      w: 22,
      h: 2.2,
      lit: [0, 0, 0],
      emit: 1.4,
      draw: (g, w, h) => {
        g.fillStyle = "#0c1418";
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#e8f4ff";
        g.font = `800 ${h * 0.72}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("FLIGHT OPS  ·  HANGAR 2 CONTROL", w / 2, h * 0.54);
      },
    });
  }

  // ---- east end wall (x = +X): sliding door leaves, stacked north and south of the opening, on a top track
  {
    const x = X;
    gable(b, x, 1, clad, cladOut, ext);
    b.quad([x, 34, -Z], [x, 34, Z], [x, HG.eave, Z], [x, HG.eave, -Z], clad, [-1, 0, 0], {
      fac: [Steel.Clad, 31],
      sub: 10,
    });
    // (the same from the apron: the band over the door track, the jambs down to the ground)
    ext((b) => {
      b.quad([x + 3.6, 34, -Z], [x + 3.6, 34, Z], [x + 3.6, HG.eave, Z], [x + 3.6, HG.eave, -Z], cladOut, [1, 0, 0], {
        fac: [Surf.Sheet, 44 * 16 + 3],
        sub: 20,
      });
      for (const s of sideZ)
        b.quad(
          [x + 0.4, 0, s * 64.5],
          [x + 0.4, 0, s * Z],
          [x + 0.4, 34, s * Z],
          [x + 0.4, 34, s * 64.5],
          cladOut,
          [1, 0, 0],
          {
            fac: [Surf.Sheet, 44 * 16 + 3],
            sub: 20,
          },
        );
    });
    b.box(x + 1.5, 33.6, 0, 4, 1.4, 2 * Z, 0, dark);
    // fixed jambs beyond the stacked leaves (|z| 64.5 .. 74)
    for (const s of sideZ)
      b.quad(
        [x, HG.top - 0.2, s * 64.5],
        [x, HG.top - 0.2, s * Z],
        [x, 34, s * Z],
        [x, 34, s * 64.5],
        clad,
        [-1, 0, 0],
        {
          fac: [Steel.Clad, 33 + s],
          sub: 10,
        },
      );
    const leaf = 15.25;
    for (const s of sideZ) {
      for (let k = 0; k < 4; k++) {
        const zc = s * (DOOR.z1 + leaf / 2 + k * leaf * (1 - 0.06 * k) - k * 0.3),
          xd = x + 0.4 + k * 1.1;
        // leaves stack outward as they slide: inner faces and outer faces, an edge
        for (const [xf, n] of [
          [xd, -1],
          [xd + 0.5, 1],
        ] as const) {
          const face = (q: Builder) =>
            q.quad(
              [xf, n > 0 ? 0 : HG.top - 0.2, zc - leaf / 2],
              [xf, n > 0 ? 0 : HG.top - 0.2, zc + leaf / 2],
              [xf, 33.6, zc + leaf / 2],
              [xf, 33.6, zc - leaf / 2],
              n > 0 ? as("none", [0.3, 0.35, 0.36]) : door,
              [n, 0, 0],
              {
                fac: n > 0 ? [Surf.Sheet, 34 * 16 + 3] : [Steel.Door, 40 + k + s],
                sub: 10,
              },
            );
          if (n > 0) ext(face);
          else face(b);
        }
        b.quad(
          [xd, HG.top - 0.2, zc - (s * leaf) / 2],
          [xd + 0.5, HG.top - 0.2, zc - (s * leaf) / 2],
          [xd + 0.5, 33.6, zc - (s * leaf) / 2],
          [xd, 33.6, zc - (s * leaf) / 2],
          mul(door, 0.8),
          [0, 0, -s],
          { sub: 1e3 },
        );
      }
      // the livery stripe and lettering on the innermost leaves
      labels.push({
        p: [x + 0.35, 20, s * (DOOR.z1 + leaf / 2)],
        yaw: -90,
        w: leaf - 1,
        h: 9,
        lit: L([x, 22, s * (DOOR.z1 + 7)], [-1, 0, 0]),
        draw: (g, w, h) => {
          g.fillStyle = "#1f6fd0";
          g.fillRect(0, h * 0.62, w, h * 0.1);
          g.fillStyle = "#6fc8ff";
          g.fillRect(0, h * 0.75, w, h * 0.04);
          g.fillStyle = "#f4f6f8";
          g.font = `900 ${h * 0.56}px ${FONTS.display}`;
          g.textAlign = "center";
          g.textBaseline = "alphabetic";
          g.fillText(s < 0 ? "HANGAR" : "2", w / 2, h * 0.56);
        },
      });
    }
  }

  // ---- roof: trusses, purlins, deck with skylights, bracing, catwalks, ducts
  const P = (x: number, k: number, top: boolean): V3 => [x, top ? archY(zk(k)) : chordY(zk(k)), zk(k)];
  for (const [ti, x] of TRUSS_X.entries()) {
    for (let k = 0; k < PANELS; k++) {
      bar(P(x, k, true), P(x, k + 1, true), 0.28, steel);
      bar(P(x, k, false), P(x, k + 1, false), 0.24, steel);
      if (lite && k % 2) continue;
      bar(P(x, k, false), P(x, k, true), 0.1, steel);
      // Pratt: diagonals lean toward the middle
      if (k < PANELS / 2) bar(P(x, k + 1, false), P(x, k, true), 0.09, steel);
      else bar(P(x, k, false), P(x, k + 1, true), 0.09, steel);
    }
    bar(P(x, PANELS, false), P(x, PANELS, true), 0.1, steel);
    void ti;
  }
  for (let k = 0; k <= PANELS; k++) {
    const y = archY(zk(k)) + 0.35;
    for (let x = -100; x < 100; x += 20) bar([x, y, zk(k)], [x + 20, y, zk(k)], 0.1, steel);
  }
  // roof deck (underside, corrugated) and the skylights open to the sky with glazing bars
  for (let k = 0; k < PANELS; k++) {
    const z0 = zk(k),
      z1 = zk(k + 1),
      y0 = archY(z0) + 0.5,
      y1 = archY(z1) + 0.5;
    if (SKY_PANELS.includes(k)) {
      glass.push([
        [-X, y0 - 0.05, z0],
        [X, y0 - 0.05, z0],
        [X, y1 - 0.05, z1],
        [-X, y1 - 0.05, z1],
      ]);
      for (let x = -X; x <= X; x += 2.5) b.bar([x, y0, z0], [x, y1, z1], 0.05, glassFrame, true);
      for (const zz of [z0, z1]) b.box(0, archY(zz) + 0.45, zz, 2 * X, 0.5, 0.3, 0, steel);
      continue;
    }
    b.quad([-X, y0, z0], [X, y0, z0], [X, y1, z1], [-X, y1, z1], deck, [0, -1, 0], {
      fac: [Steel.Deck, 50 + k],
      sub: 26,
    });
  }
  // lateral ties at the bottom chords, X bracing in the end bays' roof planes
  for (const z of [-HG.Z / 2, 0, HG.Z / 2])
    for (let x = -100; x < 100; x += 20) bar([x, chordY(z), z], [x + 20, chordY(z), z], 0.08, steel);
  for (const [xa, xb] of [
    [-100, -80],
    [80, 100],
  ])
    for (let k = 0; k < PANELS; k += 2) {
      bar(P(xa, k, true), P(xb, k + 1, true), 0.05, steel);
      bar(P(xb, k, true), P(xa, k + 1, true), 0.05, steel);
    }
  // catwalks along x at z +-25 under the bottom chords: grating, toe boards, handrails, hangers
  for (const s of sideZ) {
    const z = s * 25,
      y = chordY(z) - 1.6;
    b.quad([-100, y, z - 0.6], [100, y, z - 0.6], [100, y, z + 0.6], [-100, y, z + 0.6], lin("#6a7476"), [0, 1, 0], {
      fac: [Steel.Grate, 60],
      sub: 20,
    });
    b.quad(
      [-100, y - 0.01, z - 0.6],
      [100, y - 0.01, z - 0.6],
      [100, y - 0.01, z + 0.6],
      [-100, y - 0.01, z + 0.6],
      lin("#4a5254"),
      [0, -1, 0],
      { fac: [Steel.Grate, 61], sub: 20 },
    );
    for (const dz of [-0.6, 0.6]) {
      bar([-100, y + 1.1, z + dz], [100, y + 1.1, z + dz], 0.035, yellow);
      if (!lite) bar([-100, y + 0.55, z + dz], [100, y + 0.55, z + dz], 0.025, yellow);
      b.box(0, y, z + dz, 200, 0.15, 0.03, 0, yellow, { faces: "zZ" });
    }
    for (let x = -100; x <= 100; x += 5)
      for (const dz of [-0.6, 0.6]) bar([x, y, z + dz], [x, y + 1.1, z + dz], 0.025, yellow);
    for (const x of TRUSS_X) for (const dz of [-0.6, 0.6]) bar([x, y, z + dz], [x, chordY(z), z + dz], 0.03, steel);
  }
  // ducts along x at z +-50: galvanised tubes on hangers, a diffuser every truss bay
  if (!lite)
    for (const s of sideZ) {
      const z = s * 50,
        y = chordY(z) - 2.2;
      b.tube([-100, y, z], [100, y, z], 0.9, 10, lin("#a0a8aa"));
      for (const x of TRUSS_X) {
        bar([x, y + 0.9, z], [x, chordY(z), z], 0.04, steel);
        b.lathe(
          x + 10,
          z,
          [
            [0.9, y - 0.95],
            [1.4, y - 1.3],
          ],
          8,
          lin("#8a9294"),
        );
      }
    }

  // ---- fixtures: housings on drop rods, emissive lenses, light cones
  for (const p of FIXTURES) {
    const [x, y, z] = p,
      on = LIT(p);
    b.box(x, y, z, 1.4, 0.45, 18.2, 0, lin("#c8ccd0"), { faces: "xXzZY" });
    b.box(x, y - 0.06, z, 1.1, 0.06, 17.8, 0, on ? [2.5, 2.7, 2.9] : [0.035, 0.05, 0.06], { emit: true, faces: "y" });
    for (const dz of [-7, 7]) b.bar([x, y + 0.45, z + dz], [x, chordY(z + dz), z + dz], 0.025, dark, true);
    // (the cone in the haze reaches the floor: phones keep it, it is what says "pool of light")
    if (on) cones.push({ p: [x, y - 0.08, z], w: 1.1, d: 17.8, h: 23.6, spread: 9, col: [0.04, 0.052, 0.06] });
  }
  // the jet's show spots: a can on a yoke under the bottom chord, aimed at the aircraft
  for (const [p, at] of JET_SPOTS) {
    const d: V3 = [at[0] - p[0], at[1] - p[1], at[2] - p[2]];
    const l = Math.hypot(...d);
    const q: V3 = [p[0] + (d[0] / l) * 0.9, p[1] + (d[1] / l) * 0.9, p[2] + (d[2] / l) * 0.9];
    b.bar([p[0], chordY(p[2]), p[2]], p, 0.05, dark, true);
    b.tube(p, q, 0.42, 8, lin("#30363a"));
    b.tube(q, [q[0] + d[0] / l / 20, q[1] + d[1] / l / 20, q[2] + d[2] / l / 20], 0.36, 8, [3.2, 2.9, 2.4], {
      emit: true,
      caps: true,
    });
  }

  // ---- safety signage and livery, lettered (long walls above the band boards, west wall)
  const sign = (
    p: V3,
    yaw: number,
    w: number,
    h: number,
    top: string,
    sub: string,
    kind: "danger" | "caution" | "info",
  ) =>
    labels.push({
      p,
      yaw,
      w,
      h,
      lit: L([p[0], p[1] + h / 2, p[2]], [Math.sin((yaw * Math.PI) / 180), 0, Math.cos((yaw * Math.PI) / 180)]),
      draw: (g, W, H) => {
        const head = kind === "danger" ? "#c81e1e" : kind === "caution" ? "#f0c020" : "#1a5fb4";
        g.fillStyle = "#f2f2ee";
        g.fillRect(0, 0, W, H);
        g.fillStyle = head;
        g.fillRect(0, 0, W, H * 0.42);
        if (kind === "caution") {
          g.fillStyle = "#111";
          for (let i = -H; i < W; i += H * 0.5) {
            g.beginPath();
            g.moveTo(i, H * 0.42);
            g.lineTo(i + H * 0.25, H * 0.42);
            g.lineTo(i + H * 0.25 + H * 0.12, H * 0.34);
            g.lineTo(i + H * 0.12, H * 0.34);
            g.fill();
          }
        }
        g.fillStyle = kind === "caution" ? "#111" : "#fff";
        g.font = `900 ${H * 0.3}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(top, W / 2, H * 0.21);
        g.fillStyle = "#111";
        g.font = `700 ${H * 0.2}px ${FONTS.body}`;
        g.fillText(sub, W / 2, H * 0.7);
        g.strokeStyle = "#111";
        g.lineWidth = H * 0.03;
        g.strokeRect(H * 0.02, H * 0.02, W - H * 0.04, H * 0.96);
      },
    });
  for (const s of sideZ) {
    const z = s * (Z - 0.05),
      yaw = s > 0 ? 180 : 0;
    sign([-82 * s, 18.6, z], yaw, 5, 2.4, "DANGER", "OVERHEAD CRANE", "danger");
    sign([-30 * s, 18.6, z], yaw, 5, 2.4, "CAUTION", "WING TIP CLEARANCE", "caution");
    sign([30 * s, 18.6, z], yaw, 5, 2.4, "NOTICE", "EAR PROTECTION", "info");
    sign([82 * s, 18.6, z], yaw, 5, 2.4, "DANGER", "JET BLAST AREA", "danger");
    for (const bx of BAYS)
      labels.push({
        p: [bx, 19.75, z],
        yaw,
        w: 9,
        h: 0.75,
        lit: [0, 0, 0],
        emit: 0.9,
        draw: (g, W, H) => {
          g.fillStyle = "#101418";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#ffd25a";
          g.font = `800 ${H * 0.7}px ${FONTS.display}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(
            ["AVIONICS", "ENGINE SHOP", "STORES"][BAYS.indexOf(bx)] +
              `  ·  BAY ${s > 0 ? "N" : "S"}${BAYS.indexOf(bx) + 1}`,
            W / 2,
            H * 0.55,
          );
        },
      });
    // the big wall livery over the clerestory: AEROVANCE FLIGHT WORKS with its sky-blue swoosh
    labels.push({
      p: [0, 29.2, z],
      yaw,
      w: 92,
      h: 6,
      lit: mul(L([0, 32, z], [0, 0, -s]), 1.6),
      draw: (g, W, H) => {
        g.fillStyle = "#f4f6f8";
        g.font = `900 ${H * 0.72}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("AEROVANCE  FLIGHT  WORKS", W / 2, H * 0.48);
        g.fillStyle = "#3aa8ff";
        g.fillRect(W * 0.04, H * 0.86, W * 0.92, H * 0.08);
      },
    });
  }
  labels.push({
    p: [-X + 0.05, 23, 46],
    yaw: 90,
    w: 26,
    h: 9,
    lit: mul(L([-X, 27, 46], [1, 0, 0]), 1.6),
    draw: (g, W, H) => {
      g.fillStyle = "#f4f6f8";
      g.font = `900 ${H * 0.95}px ${FONTS.display}`;
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      g.fillText("H2", W * 0.5, H * 0.9);
    },
  });
  hangarOutside(out, lite);
  return { lamps: hangarLamps(), labels, cones, glass };
}

/** A gable end wall from the eave up to the roof arch at x, facing in (dir -s). */
function gable(b: Builder, x: number, s: number, clad: V3, out: V3, ext: (f: (b: Builder) => void) => void): void {
  for (let k = 0; k < PANELS; k++) {
    const z0 = zk(k),
      z1 = zk(k + 1);
    b.quad([x, HG.eave, z0], [x, HG.eave, z1], [x, archY(z1) + 0.6, z1], [x, archY(z0) + 0.6, z0], clad, [-s, 0, 0], {
      fac: [Steel.Clad, 70 + s],
      sub: 10,
    });
    ext((b) =>
      b.quad(
        [x + s * 0.4, HG.eave, z0],
        [x + s * 0.4, HG.eave, z1],
        [x + s * 0.4, archY(z1) + 0.6, z1],
        [x + s * 0.4, archY(z0) + 0.6, z0],
        out,
        [s, 0, 0],
        {
          fac: [Surf.Sheet, 44 * 16 + (s > 0 ? 3 : 4)],
          sub: 20,
        },
      ),
    );
  }
}

/** A standing / seated figure (dark work clothes, a hi-vis vest now and then) facing yaw. */
export function figure(b: Builder, x: number, y: number, z: number, yaw: number, seated = false): void {
  const h = seated ? 1.25 : 1.75;
  const vest = (x * 7 + z * 13) % 3 < 1;
  b.box(x, y, z, 0.42, h * 0.5, 0.28, yaw, lin("#202630"));
  b.box(x, y + h * 0.5, z, 0.48, h * 0.32, 0.3, yaw, vest ? lin("#e8d020") : lin("#3a4a5a"));
  b.box(x, y + h * 0.82, z, 0.22, h * 0.17, 0.24, yaw, lin("#c89070"));
}
