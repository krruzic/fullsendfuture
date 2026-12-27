// Melee's dressing inside the play space (deco, nothing collides; flush with the walls, under the decks' slabs or
// above what a car reaches; the lit kerb line hugs the deck edges): what carries the baked lights (batten fittings on a conduit under both mezzanines where
// data/lights.json's lamps are, blue inspection tubes under the gantry, hooded wall lamps on the end walls' ribs with
// their conduit drops), service pipe runs round the walls on brackets at the ribs, the offices along the mezzanines'
// back walls (a steel door, a lit window with its blinds down, a bulkhead lamp over each door), roller shutters on
// the two store rooms, fuel placards on the tanks, wall signs. Lettering from our fonts (kit.ts labels). Light is
// baked into the vertices like the hangar's (src/view/env/hangar.ts).
import * as THREE from "three";
import type { Theme } from "../themes.ts";
import {
  Builder,
  envGroup,
  envMaterial,
  FONTS,
  labels,
  lin,
  mul,
  type Bake,
  type Label,
  type Lamp,
  type V3,
} from "./kit.ts";
import { hangarBake } from "./hangar.ts";
import { MELEE_PALLET } from "../../sim/arenas/battle.ts";
import { AMBER_LAMPS, meleeAir } from "./meleeAir.ts";

/** Under the mezzanines (data/lights.json: x every 17 m, y 4.4, z +-60). */
export const BATTENS: V3[] = [];
for (const z of [-60, 60]) for (let x = -85; x <= 85; x += 17) BATTENS.push([x, 4.4, z]);
/** Blue tubes under the gantry. */
export const BLUES: V3[] = [
  [0, 4.5, -45],
  [0, 4.5, 45],
];
/** Hooded lamps on every other rib of the end walls. */
export const WALL_LAMPS: V3[] = [];
for (let j = 0; j < 8; j++) WALL_LAMPS.push([99.2, 9, -58 + 16 * j], [-99.2, 9, 58 - 16 * j]);
/** Offices on the mezzanines' back walls: x centres (between ribs), each side. */
export const OFFICES = [-76, -52, -28, 28, 52, 76];
export const DOOR_LAMPS: V3[] = [];
for (const s of [-1, 1]) for (const x of OFFICES) DOOR_LAMPS.push([x - 1.6, 8.75, s * 69.6]);

/** Site floods on short masts at the container stack's top corners (tools/meleelights.py). */
export const WORK_LIGHTS: V3[] = [
  [64.7, 6.5, 10.9],
  [51.3, 6.5, 10.9],
  [64.7, 6.5, 2.1],
  [51.3, 6.5, 2.1],
];

const SODIUM: V3 = [3.4, 1.5, 0.35];
const KERB: V3 = [2.8, 1.05, 0.1];

/** The lit kerb line's runs: dashes along every edge you can drive off (battle.ts melee(): decks at 6 m). */
function kerbs(): [V3, V3][] {
  const out: [V3, V3][] = [];
  const run = (p: V3, q: V3) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]),
      n = Math.max(1, Math.round(L / 6));
    const on = (t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    for (let i = 0; i < n; i++) out.push([on((i + 0.08) / n), on((i + 0.92) / n)]);
  };
  const y = 6.02,
    d = 0.17;
  for (const s of [1, -1]) {
    const z = s * (52 - d);
    run([-100 * s, y, z], [-17 * s, y, z]);
    run([17 * s, y, z], [81 * s, y, z]);
    for (const e of [1, -1]) {
      run([e * (6 + d), y, s * 15], [e * (6 + d), y, s * 43]);
      run([e * (6 + d), y, s * 43], [e * 17, y, z]);
    }
    // the wall ramp's open side (the kit's "ease" profile) and the plate in its corner
    const h = (u: number) => 6 * u * u * (3 - 2 * u) + 0.02;
    for (let k = 1; k < 8; k++)
      out.push([
        [s * (90 - d), h(k / 10), s * (22 + 3 * k)],
        [s * (90 - d), h((k + 0.85) / 10), s * (22 + 3 * (k + 0.85))],
      ]);
    run([s * (90 - d), 5.4, s * 46], [s * 81, y, z]);
  }
  return out;
}

export function makeMeleeDress(th: Theme, lite: boolean): { root: THREE.Group; update(t: number): void } {
  const root = envGroup();
  root.userData.env = false;
  const tube = lin("#b8ecff"),
    sodium = lin("#ff8420");
  const bake: Bake = hangarBake();
  bake.lamps = [
    ...bake.lamps!,
    ...BATTENS.map((p): Lamp => ({ p, col: mul(sodium, 7), r: 2.5, down: true })),
    ...WALL_LAMPS.map((p): Lamp => ({ p, col: mul(tube, 5), r: 2.5, down: true })),
    ...DOOR_LAMPS.map((p): Lamp => ({ p, col: mul(lin("#ffa050"), 6), r: 2.5, down: true })),
    ...BLUES.map((p): Lamp => ({ p, col: mul(lin("#3a8cff"), 8), r: 3 })),
    ...WORK_LIGHTS.map((p): Lamp => ({ p, col: mul(lin("#ffe2bc"), 5), r: 2 })),
  ];
  const b = new Builder(bake);
  // (labels carry their light as a multiplier: brought down to the arena's own level beside them)
  const L = (p: V3, n: V3) => mul(b.light(p, n), 0.55);
  const list: Label[] = [];
  const galv = lin("#a8b2b4"),
    dark = lin("#3c4648"),
    red = lin("#c03a2c"),
    blue = lin("#6aa0c8"),
    yellow = lin("#d8a420"),
    housing = lin("#c8ccd0");

  // ---- under the mezzanines: batten fittings on a conduit, hung just under the slab (4.8)
  for (const z of [-60, 60]) {
    b.bar([-98, 4.74, z], [98, 4.74, z], 0.03, mul(galv, 0.3), true);
    for (const [x, , zz] of BATTENS) {
      if (zz !== z) continue;
      b.box(x, 4.5, z, 2.6, 0.3, 0.34, 0, housing, { faces: "xXzZ" });
      b.box(x, 4.49, z, 2.4, 0.02, 0.26, 0, SODIUM, { emit: true, faces: "xXzZ" });
      b.quad(
        [x - 1.2, 4.49, z - 0.13],
        [x + 1.2, 4.49, z - 0.13],
        [x + 1.2, 4.49, z + 0.13],
        [x - 1.2, 4.49, z + 0.13],
        SODIUM,
        [0, -1, 0],
        { emit: true },
      );
    }
  }
  // ---- under the gantry (slab bottom 5): a pair of blue tubes in a cradle at each lamp
  for (const [x, y, z] of BLUES) {
    b.box(x, y + 0.2, z, 3.6, 0.3, 1.5, 0, dark, { faces: "xXzZ" });
    for (const dz of [-0.4, 0.4]) {
      b.tube([x - 1.6, y + 0.12, z + dz], [x + 1.6, y + 0.12, z + dz], 0.09, 8, [0.5, 1.5, 4.2], {
        emit: true,
        caps: true,
      });
      for (const dx of [-1.7, 1.7]) b.box(x + dx, y, z + dz, 0.14, 0.3, 0.26, 0, housing);
    }
  }

  // ---- the walls: two service pipes and a conduit round the hall on brackets at the ribs; lamps on the end walls
  const wallRun = (x0: number, z0: number, x1: number, z1: number, n: V3) => {
    const off = (d: number): [V3, V3] => [
      [x0 + n[0] * d, 0, z0 + n[2] * d],
      [x1 + n[0] * d, 0, z1 + n[2] * d],
    ];
    for (const [y, d, r, col] of [
      [10.7, 0.62, 0.13, red],
      [10.25, 0.6, 0.1, galv],
      [9.9, 0.55, 0.05, blue],
    ] as const) {
      const [p, q] = off(d);
      b.tube([p[0], y, p[2]], [q[0], y, q[2]], r, lite ? 5 : 7, col);
    }
  };
  wallRun(-100, -70, 100, -70, [0, 0, 1]);
  wallRun(-100, 70, 100, 70, [0, 0, -1]);
  wallRun(-100, -70, -100, 70, [1, 0, 0]);
  wallRun(100, -70, 100, 70, [-1, 0, 0]);
  // brackets: a plate and an arm at every rib
  for (let x = -96; x <= 96; x += 8)
    for (const s of [-1, 1]) b.box(x, 9.7, s * 69.45, 0.5, 1.25, 0.5, 0, dark, { faces: "xXzZYy" });
  for (let k = 0; k < 17; k++)
    for (const s of [-1, 1]) b.box(s * 99.45, 9.7, s * (-66 + 8 * k), 0.5, 1.25, 0.5, 0, dark, { faces: "xXzZYy" });
  // red hand-wheel valves on the fire main now and then
  if (!lite)
    for (const [x, z, n] of [
      [-44, -69.38, [0, 0, 1]],
      [36, -69.38, [0, 0, 1]],
      [44, 69.38, [0, 0, -1]],
      [-36, 69.38, [0, 0, -1]],
      [-99.38, 30, [1, 0, 0]],
      [99.38, -30, [-1, 0, 0]],
    ] as [number, number, V3][]) {
      b.box(x, 10.5, z, 0.42, 0.42, 0.42, 0, red);
      b.tube([x, 10.7, z], [x + n[0] * 0.5, 10.7, z + n[2] * 0.5], 0.04, 5, dark);
      b.tube([x + n[0] * 0.5, 10.7, z + n[2] * 0.5], [x + n[0] * 0.56, 10.7, z + n[2] * 0.56], 0.3, 10, red, {
        caps: true,
      });
    }
  // end-wall lamps: a hood on the rib, a lens, a conduit drop from the run above
  for (const [x, y, z] of WALL_LAMPS) {
    const s = Math.sign(x);
    b.box(x - s * 0.15, y, z, 0.7, 0.22, 0.9, 0, dark);
    b.box(x - s * 0.15, y - 0.03, z, 0.5, 0.03, 0.7, 0, [2.2, 2.7, 2.9], { emit: true, faces: "xXzZ" });
    b.quad(
      [x - s * 0.15 - 0.25, y - 0.03, z - 0.35],
      [x - s * 0.15 + 0.25, y - 0.03, z - 0.35],
      [x - s * 0.15 + 0.25, y - 0.03, z + 0.35],
      [x - s * 0.15 - 0.25, y - 0.03, z + 0.35],
      [2.2, 2.7, 2.9],
      [0, -1, 0],
      { emit: true },
    );
    b.bar([x + s * 0.4, y + 0.2, z], [x + s * 0.4, 9.9, z], 0.03, galv, true);
  }

  // ---- site floods on the container stack: a clamp on the top corner casting, a short mast, a head tipped outward
  for (const [x, y, z] of WORK_LIGHTS) {
    const sx = Math.sign(x - 58),
      sz = Math.sign(z - 6.5);
    const mx = x - sx * 0.55,
      mz = z - sz * 0.55;
    b.box(mx, 5.24, mz, 0.3, 0.14, 0.3, 0, dark);
    b.bar([mx, 5.3, mz], [mx, y + 0.1, mz], 0.05, galv, true);
    b.bar([mx, y + 0.1, mz], [x, y + 0.1, z], 0.04, galv, true);
    b.box(x, y - 0.12, z, 0.5, 0.26, 0.5, 45, dark);
    b.box(x, y - 0.16, z, 0.4, 0.04, 0.4, 45, [3.2, 2.7, 2.0], { emit: true, faces: "xXzZy" });
  }
  // ---- the open edges: a lit kerb line along every drop off the mezzanines, the gantry and the wall ramps
  for (const [p, q] of kerbs()) b.bar(p, q, 0.055, KERB, true);
  // ---- the crane's load: lamps under the spreader, the pallet's lit rim, POWER UP on both faces of the hoist
  {
    const { y, hx, hz } = MELEE_PALLET;
    b.box(0, 12.53, 0, 5, 0.07, 0.4, 0, [2.6, 3.4, 2.9], { emit: true, faces: "xXzZy" });
    for (const s of [-1, 1]) {
      b.bar([-hx, y + 0.03, s * (hz + 0.04)], [hx, y + 0.03, s * (hz + 0.04)], 0.055, KERB, true);
      list.push({
        p: [0, 13.35, s * 1.53],
        yaw: s > 0 ? 0 : 180,
        w: 3.8,
        h: 1.75,
        lit: [0, 0, 0],
        emit: 1.5,
        draw: (g, W, H) => {
          g.fillStyle = "#0a1210";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#7dffc0";
          g.font = `900 ${H * 0.42}px ${FONTS.display}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("POWER UP", W / 2, H * 0.32, W * 0.9);
          for (const u of [0.26, 0.42, 0.58, 0.74]) {
            g.beginPath();
            g.moveTo(W * (u - 0.055), H * 0.62);
            g.lineTo(W * (u + 0.055), H * 0.62);
            g.lineTo(W * u, H * 0.88);
            g.fill();
          }
        },
      });
    }
  }
  // ---- beacons: amber flashers on the tanks and the crane's spreader
  for (const [x, y, z] of AMBER_LAMPS) {
    b.bar([x, y - 1.3, z], [x, y - 0.2, z], 0.07, dark, true);
    b.box(x, y - 0.2, z, 0.34, 0.36, 0.34, 0, [2.8, 1.3, 0.1], { emit: true });
  }

  // ---- offices along the mezzanines' back walls (deck 6 m): door, window with the blinds down, lamp over the door
  const doorCol = ["#4a6a78", "#5a6670", "#7a5a3a"];
  for (const s of [-1, 1]) {
    const z = s * 69.94,
      yaw = s > 0 ? 180 : 0,
      n: V3 = [0, 0, -s];
    OFFICES.forEach((x, i) => {
      const dx = x - 1.6,
        wx = x + 1.3;
      // door frame and leaf
      b.box(dx, 6, z, 1.5, 2.45, 0.14, 0, dark, { faces: "xXzZY" });
      const no = `${s > 0 ? "N" : "S"}-${i + 1}`;
      list.push({
        p: [dx, 6.04, z - s * 0.08],
        yaw,
        w: 1.26,
        h: 2.3,
        lit: L([dx, 7.2, z - s * 0.3], n),
        draw: (g, W, H) => {
          g.fillStyle = doorCol[i % 3];
          g.fillRect(0, 0, W, H);
          g.fillStyle = "rgba(0,0,0,0.25)";
          g.fillRect(0, H * 0.88, W, H * 0.12);
          g.strokeStyle = "rgba(0,0,0,0.35)";
          g.lineWidth = W * 0.02;
          g.strokeRect(W * 0.08, H * 0.05, W * 0.84, H * 0.38);
          g.strokeRect(W * 0.08, H * 0.48, W * 0.84, H * 0.36);
          // wired glass slit, lit from inside
          g.fillStyle = i % 2 ? "#ffd088" : "#ffe4b0";
          g.fillRect(W * 0.62, H * 0.12, W * 0.2, H * 0.24);
          g.fillStyle = "#c8ccd0";
          g.fillRect(W * 0.1, H * 0.5, W * 0.06, H * 0.08);
          g.fillStyle = "#f0f0e8";
          g.font = `800 ${H * 0.07}px ${FONTS.display}`;
          g.textAlign = "left";
          g.textBaseline = "middle";
          g.fillText(no, W * 0.14, H * 0.2);
        },
      });
      // bulkhead lamp over the door
      b.box(dx, 8.72, z - s * 0.12, 0.5, 0.16, 0.24, 0, dark);
      b.box(dx, 8.6, z - s * 0.12, 0.42, 0.12, 0.2, 0, [3.0, 1.7, 0.7], { emit: true, faces: "xXzZ" });
      // window: frame, sill, blinds (lit, dim or dark)
      b.box(wx, 6.95, z, 3.5, 1.6, 0.12, 0, dark, { faces: "xXzZYy" });
      b.box(wx, 6.88, z - s * 0.06, 3.7, 0.08, 0.26, 0, galv);
      const mood = (i * 5 + (s > 0 ? 0 : 2)) % 4;
      list.push({
        p: [wx, 7.03, z - s * 0.07],
        yaw,
        w: 3.3,
        h: 1.44,
        lit: mul(L([wx, 7.7, z - s * 0.3], n), 0.6),
        emit: mood === 3 ? 0.08 : mood === 2 ? 0.7 : 1.5,
        draw: (g, W, H) => {
          const warm = mood % 2 === 0;
          g.fillStyle = warm ? "#f0b060" : "#e8cc98";
          g.fillRect(0, 0, W, H);
          const slat = H / 26;
          for (let k = 0; k < 26; k++) {
            g.fillStyle = `rgba(40,30,20,${0.28 + 0.1 * ((k * 7) % 3)})`;
            g.fillRect(0, k * slat + slat * 0.62, W, slat * 0.38);
          }
          // a mullion, the cords, a slat or two knocked askew
          g.fillStyle = "#20282a";
          g.fillRect(W * 0.495, 0, W * 0.012, H);
          g.fillStyle = "rgba(30,25,20,0.5)";
          for (const u of [0.12, 0.38, 0.62, 0.88]) g.fillRect(W * u, 0, W * 0.004, H);
          g.save();
          g.translate(W * (0.2 + 0.1 * i), H * 0.55);
          g.rotate(0.02);
          g.fillStyle = "rgba(40,30,20,0.5)";
          g.fillRect(0, 0, W * 0.3, slat * 0.5);
          g.restore();
          const gr = g.createLinearGradient(0, 0, 0, H);
          gr.addColorStop(0, "rgba(255,255,255,0.12)");
          gr.addColorStop(1, "rgba(0,0,0,0.3)");
          g.fillStyle = gr;
          g.fillRect(0, 0, W, H);
        },
      });
    });
    // wall signs between the offices
    const sign = (x: number, top: string, sub: string, head: string) =>
      list.push({
        p: [x, 7.6, z - s * 0.03],
        yaw,
        w: 2.4,
        h: 1.2,
        lit: L([x, 8.2, z - s * 0.3], n),
        draw: (g, W, H) => plate(g, W, H, top, sub, head),
      });
    sign(-64 * s, "NOTICE", "AUTHORISED STAFF ONLY", "#1a5fb4");
    sign(-40 * s, "DANGER", "KEEP CLEAR OF EDGE", "#c81e1e");
    sign(40 * s, "FIRE POINT", "EXTINGUISHER  ·  ALARM", "#c81e1e");
    sign(64 * s, "CAUTION", "VEHICLES ON DECK", "#f0c020");
  }

  // ---- end walls: big bay stencils between the lamps, signs at eye height above the kerb
  for (const s of [-1, 1]) {
    const x = s * 99.95,
      yaw = s > 0 ? 270 : 90,
      n: V3 = [-s, 0, 0];
    for (const [z, t] of [
      [-44, s > 0 ? "E1" : "W4"],
      [-12, s > 0 ? "E2" : "W3"],
      [12, s > 0 ? "E3" : "W2"],
      [44, s > 0 ? "E4" : "W1"],
    ] as [number, string][])
      list.push({
        p: [x, 6.4, z + (s > 0 ? -2 : 2)],
        yaw,
        w: 5,
        h: 2.6,
        lit: L([x - s * 0.3, 7.6, z], n),
        draw: (g, W, H) => {
          g.fillStyle = "rgba(190,208,204,0.82)";
          g.font = `900 ${H * 1.05}px ${FONTS.display}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(t, W / 2, H * 0.54);
          g.globalCompositeOperation = "destination-out";
          for (let u = 0.08; u < 1; u += 0.115) g.fillRect(W * u, 0, W * 0.012, H);
          // scuffs
          for (let k = 0; k < 40; k++) {
            g.fillStyle = `rgba(0,0,0,${0.2 + ((k * 37) % 10) / 20})`;
            g.fillRect(((k * 97) % 100) * 0.01 * W, ((k * 53) % 100) * 0.01 * H, W * 0.05, H * 0.012);
          }
        },
      });
    for (const [z, top, sub, head] of [
      [-28, "DANGER", "JET BLAST AREA", "#c81e1e"],
      [28, "CAUTION", "FOD: CHECK YOUR TYRES", "#f0c020"],
    ] as [number, string, string, string][])
      list.push({
        p: [x, 4.4, z * s + 2],
        yaw,
        w: 2.6,
        h: 1.3,
        lit: L([x - s * 0.3, 5, z * s], n),
        draw: (g, W, H) => plate(g, W, H, top, sub, head),
      });
  }

  // ---- store rooms under the mezzanines' ramp ends: a roller shutter on the face toward the floor
  for (const s of [-1, 1]) {
    const x = s * 84.52,
      z = s * 61,
      n: V3 = [-s, 0, 0];
    b.box(x, 0, z, 0.16, 4.1, 7.2, 0, dark, { faces: s > 0 ? "xzZY" : "XzZY" });
    list.push({
      p: [x - s * 0.1, 0.02, z],
      yaw: s > 0 ? 270 : 90,
      w: 6.6,
      h: 3.7,
      lit: L([x - s * 0.4, 2, z], n),
      draw: (g, W, H) => {
        g.fillStyle = "#8a979a";
        g.fillRect(0, 0, W, H);
        const sl = H / 30;
        for (let k = 0; k < 30; k++) {
          g.fillStyle = "rgba(255,255,255,0.16)";
          g.fillRect(0, k * sl, W, sl * 0.25);
          g.fillStyle = "rgba(0,0,0,0.3)";
          g.fillRect(0, k * sl + sl * 0.75, W, sl * 0.25);
        }
        // a livery band, the bay's name, the hazard bottom rail, grime rising from the floor
        g.fillStyle = "#1f6fd0";
        g.fillRect(0, H * 0.3, W, H * 0.07);
        g.fillStyle = "#eef2f2";
        g.font = `900 ${H * 0.17}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(s > 0 ? "STORES 1" : "STORES 2", W / 2, H * 0.17);
        const hz = H * 0.08;
        for (let u = -hz; u < W; u += hz * 2) {
          g.fillStyle = "#e0b21c";
          g.fillRect(u, H - hz, hz * 2, hz);
          g.fillStyle = "#161a1a";
          g.beginPath();
          g.moveTo(u, H);
          g.lineTo(u + hz, H);
          g.lineTo(u + hz * 2, H - hz);
          g.lineTo(u + hz, H - hz);
          g.fill();
        }
        const gr = g.createLinearGradient(0, H, 0, H * 0.5);
        gr.addColorStop(0, "rgba(10,16,16,0.55)");
        gr.addColorStop(1, "rgba(10,16,16,0)");
        g.fillStyle = gr;
        g.fillRect(0, 0, W, H);
      },
    });
  }

  // ---- fuel placards on the tanks (on a bracket just proud of the shell, facing the floor)
  for (const [x, z, r, s] of [
    [-90, -8, 3.2, 1],
    [-91, -13.6, 2.4, 1],
    [90, 8, 3.2, -1],
    [91, 13.6, 2.4, -1],
  ]) {
    // (turned off the tank's ladder, toward the open floor)
    const a = 0.75 * s,
      n: V3 = [s * Math.cos(a), 0, Math.sin(a)];
    const px = x + n[0] * (r + 0.17),
      pz = z + n[2] * (r + 0.17);
    list.push({
      p: [px, 1.9, pz],
      yaw: (Math.atan2(n[0], n[2]) * 180) / Math.PI,
      w: 1.5,
      h: 1.5,
      lit: L([px + n[0] * 0.3, 2.6, pz + n[2] * 0.3], n),
      draw: (g, W, H) => {
        g.fillStyle = "#e8e8e2";
        g.fillRect(0, 0, W, H);
        g.fillStyle = "#c81e1e";
        g.beginPath();
        g.moveTo(W / 2, H * 0.06);
        g.lineTo(W * 0.94, H * 0.5);
        g.lineTo(W / 2, H * 0.94);
        g.lineTo(W * 0.06, H * 0.5);
        g.fill();
        g.fillStyle = "#fff";
        g.font = `900 ${H * 0.2}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("JET A-1", W / 2, H * 0.44);
        g.font = `800 ${H * 0.085}px ${FONTS.body}`;
        g.fillText("FLAMMABLE", W / 2, H * 0.62);
        g.strokeStyle = "#111";
        g.lineWidth = H * 0.02;
        g.strokeRect(H * 0.01, H * 0.01, W - H * 0.02, H * 0.98);
      },
    });
  }
  void yellow;

  const air = { fog: lin(th.fog), haze: lin(th.fog), density: th.fogDensity * 0.5 };
  const mat = envMaterial(air, { value: 0 });
  // (the hall's lamps burn all day)
  mat.uniforms.bkLamp.value = 1;
  root.add(...b.meshes(mat));
  root.add(labels(list, air));
  const lit = meleeAir(air, lite);
  root.add(lit.root);
  return { root, update: lit.update };
}

/** A safety sign plate: coloured header, black text on white. */
function plate(g: CanvasRenderingContext2D, W: number, H: number, top: string, sub: string, head: string): void {
  g.fillStyle = "#e8e8e2";
  g.fillRect(0, 0, W, H);
  g.fillStyle = head;
  g.fillRect(0, 0, W, H * 0.44);
  g.fillStyle = head === "#f0c020" ? "#111" : "#fff";
  g.font = `900 ${H * 0.34}px ${FONTS.display}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(top, W / 2, H * 0.23);
  g.fillStyle = "#111";
  g.font = `800 ${H * 0.15}px ${FONTS.body}`;
  g.fillText(sub, W / 2, H * 0.72, W * 0.92);
  g.strokeStyle = "#111";
  g.lineWidth = H * 0.03;
  g.strokeRect(H * 0.02, H * 0.02, W - H * 0.04, H * 0.96);
}
