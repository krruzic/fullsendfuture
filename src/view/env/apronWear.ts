// What use leaves on Melee's apron (airfield.ts), drawn once for the whole of it: one picture 698 x 518 m, every mark in it
// put where something makes it. Rubber along the lines nose wheels follow and round their turns, soot behind the stands,
// oil under engines, bowsers' and tugs' tracks, damp down to the drains, bays cast anew, cracks sealed. No repeats: there is
// no tile. The ground's shader multiplies by it (1 = BASE of 255) and has the grain that is finer than its third of a metre.
import * as THREE from "three";
import { rng } from "./kit.ts";

export interface Rect4 {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
/** The picture's grey that leaves the concrete as it is: over it lighter (up to 1.5), under it darker. */
export const BASE = 170;

export interface WearPlan {
  area: Rect4;
  /** Lines (x0, z0, x1, z1) and the quarter turns between them (centre x, z, radius, quadrant). */
  lines: [number, number, number, number][];
  turns: [number, number, number, number][];
  /** Aircraft: where, nose toward (sin, cos), its engines (across, along), how far behind it the soot goes, how old the stand. */
  craft: { x: number; z: number; yaw: number; engines: [number, number][]; soot: number; use: number }[];
  /** Service roads' middles. */
  roads: [number, number, number, number][];
  drains: [number, number, number, number][];
}

export function apronWear(P: WearPlan, lite: boolean): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const W = lite ? 1024 : 2048,
    H = lite ? 768 : 1536;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  const R = rng(5077);
  const { x0, x1, z0, z1 } = P.area;
  g.fillStyle = `rgb(${BASE},${BASE},${BASE})`;
  g.fillRect(0, 0, W, H);
  // (from here on in metres)
  g.setTransform(W / (x1 - x0), 0, 0, H / (z1 - z0), (-x0 * W) / (x1 - x0), (-z0 * H) / (z1 - z0));
  const near = (s: number) => (R() + R() + R() - 1.5) * s;
  const blot = (x: number, z: number, a: number, b: number, turn: number, c: string, k: number) => {
    g.save();
    g.translate(x, z);
    g.rotate(turn);
    g.scale(a, b);
    const q = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    q.addColorStop(0, `rgba(${c},${k})`);
    q.addColorStop(0.55, `rgba(${c},${k * 0.55})`);
    q.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = q;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  const DIRT = "62,54,44",
    OIL = "24,21,19",
    RUBBER = "20,20,21",
    PALE = "232,228,218";

  // weather: big slow shapes, longer the way the rain runs (north), no two alike
  for (let i = 0; i < 150; i++) {
    const pale = R() < 0.42,
      s = 22 + R() * R() * 95;
    blot(x0 + R() * (x1 - x0), z0 + R() * (z1 - z0), s * (0.35 + R() * 0.5), s, near(0.7), pale ? PALE : DIRT, pale ? 0.17 : 0.24); // prettier-ignore
  }
  // bays broken out and cast anew: whole runs of slabs, paler, their edge sealed
  for (const [bx, bz, w, d, k] of [
    [-232, -112, 30, 22.5, 0.32],
    [-120, 202.5, 45, 15, 0.26],
    [22.5, 180, 22.5, 30, 0.3],
    [135, -217.5, 60, 22.5, 0.24],
    [307.5, 30, 22.5, 52.5, 0.3],
    [337.5, -210, 37.5, 30, 0.2],
    [-187.5, -30, 15, 52.5, 0.24],
    [165, 135, 30, 15, 0.2],
  ]) {
    g.fillStyle = `rgba(${PALE},${k})`;
    g.fillRect(bx, bz, w, d);
    g.strokeStyle = `rgba(${OIL},0.5)`;
    g.lineWidth = 0.4;
    g.strokeRect(bx, bz, w, d);
  }

  // damp and dirt that the water carried to the drains
  for (const [ax, az, bx, bz] of P.drains) {
    const L = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t < L; t += 5 + R() * 9) {
      const x = ax + ((bx - ax) * t) / L,
        z = az + ((bz - az) * t) / L;
      const along = Math.abs(bx - ax) > Math.abs(bz - az);
      const l = 4 + R() * 11,
        side = R() < 0.5 ? -1 : 1;
      blot(x + (along ? 0 : side * l * 0.6), z + (along ? side * l * 0.6 : 0), along ? 0.6 + R() * 2.2 : l, along ? l : 0.6 + R() * 2.2, 0, DIRT, 0.2 + R() * 0.22); // prettier-ignore
    }
  }

  // tyres: pairs of tracks along the lines, begun and ended anywhere, thick where they brake
  g.lineCap = "butt";
  const stroke = (path: () => void, w: number, k: number, c = RUBBER) => {
    g.beginPath();
    path();
    g.strokeStyle = `rgba(${c},${k})`;
    g.lineWidth = w;
    g.stroke();
  };
  for (const [ax, az, bx, bz] of P.lines) {
    const L = Math.hypot(bx - ax, bz - az),
      nx = -(bz - az) / L,
      nz = (bx - ax) / L;
    const at = (t: number, o: number): [number, number] => [ax + ((bx - ax) * t) / L + nx * o, az + ((bz - az) * t) / L + nz * o]; // prettier-ignore
    // (a dark road of it first, soft at its sides)
    for (const w of [9, 5.5, 2.4]) stroke(() => (g.moveTo(...at(0, 0)), g.lineTo(...at(L, 0))), w, 0.075, DIRT);
    for (let i = 0; i < 6 + L / 7; i++) {
      const s = R() * L * 0.9,
        l = 14 + R() * 60,
        o = near(1.3),
        e = o + near(0.8),
        gear = [0, 2.6, 2.6, 3.9][Math.floor(R() * 4)],
        k = 0.06 + R() * 0.13;
      for (const q of gear ? [-gear, gear] : [0])
        stroke(() => (g.moveTo(...at(s, o + q)), g.lineTo(...at(Math.min(L, s + l), e + q))), 0.45 + R() * 0.4, k);
    }
  }
  for (const [cx, cz, r, quad] of P.turns)
    for (let i = 0; i < 13; i++) {
      const a0 = (quad * Math.PI) / 2,
        o = near(1.6),
        s = R() * 0.5,
        l = 0.6 + R() * 1.1,
        gear = [0, 2.6, 3.9][i % 3];
      for (const q of gear ? [-gear, gear] : [0])
        stroke(() => g.arc(cx, cz, Math.max(2, r + o + q), a0 + s - 0.12, a0 + Math.min(1.7, s + l)), 0.5, 0.09 + R() * 0.14); // prettier-ignore
    }
  // the service roads' own film, and carts cutting across from them
  for (const [ax, az, bx, bz] of P.roads) {
    const L = Math.hypot(bx - ax, bz - az),
      nx = -(bz - az) / L,
      nz = (bx - ax) / L;
    for (const o of [-1.9, 1.9]) stroke(() => (g.moveTo(ax + nx * o, az + nz * o), g.lineTo(bx + nx * o, bz + nz * o)), 1.9, 0.16, DIRT); // prettier-ignore
  }

  // the stands: what drips under the engines and gear, soot blown back from them, vehicles' arcs up to them
  for (const c of P.craft) {
    g.save();
    g.translate(c.x, c.z);
    // (x across, y toward the nose)
    g.rotate(-c.yaw);
    const u = c.use;
    blot(0, 0, 9, 24, 0, DIRT, 0.2 * u);
    for (const [ex, ey] of c.engines) {
      const q = g.createLinearGradient(0, ey, 0, ey - c.soot);
      q.addColorStop(0, `rgba(${OIL},${0.4 * u})`);
      q.addColorStop(0.3, `rgba(${OIL},${0.2 * u})`);
      q.addColorStop(1, `rgba(${OIL},0)`);
      for (let i = 0; i < 9; i++) {
        const w = 0.5 + R() * 1.5,
          s = near(0.9),
          e = near(4.6);
        g.beginPath();
        g.moveTo(ex + s - w * 0.4, ey);
        g.lineTo(ex + s + w * 0.4, ey);
        g.lineTo(ex + s + e + w * 1.4, ey - c.soot * (0.5 + R() * 0.5));
        g.lineTo(ex + s + e - w * 1.4, ey - c.soot * (0.5 + R() * 0.5));
        g.fillStyle = q;
        g.globalAlpha = 0.3;
        g.fill();
        g.globalAlpha = 1;
      }
      blot(ex + near(0.6), ey - 1, 1.6 + R(), 2.4 + R() * 1.6, near(0.6), OIL, 0.55 * u);
      for (let i = 0; i < 14; i++)
        blot(ex + near(2.2), ey - 1 + near(3.4), 0.25 + R() * 0.6, 0.25 + R() * 0.7, 0, OIL, 0.6 * u);
      if (R() < 0.6) blot(ex + near(1.5), ey - 5 - R() * 4, 0.7 + R(), 4 + R() * 5, near(0.12), OIL, 0.4 * u);
    }
    for (const gx of [-2.8, 0, 2.8]) blot(gx, gx ? -1.5 : 13, 1.1, 1.8, near(0.4), OIL, 0.45 * u);
    for (let i = 0; i < 9 * u; i++) {
      const s = R() < 0.5 ? -1 : 1,
        sx = s * (17 + R() * 9),
        sy = -20 + R() * 34,
        ex = s * (3 + R() * 6),
        ey = -8 + R() * 18;
      for (const o of [-0.85, 0.85])
        stroke(() => (g.moveTo(sx + o, sy), g.bezierCurveTo(sx + o * 0.7 - s * 3, ey, ex + s * 7, ey + o, ex, ey + o)), 0.34, 0.12 + R() * 0.2); // prettier-ignore
    }
    g.restore();
  }
  // tugs in and out of the hall's doors
  for (let i = 0; i < 34; i++) {
    const s = near(9),
      e = near(26),
      l = 22 + R() * 34;
    for (const o of [-1, 1])
      stroke(() => (g.moveTo(106, s + o), g.bezierCurveTo(106 + l * 0.5, s + o, 106 + l * 0.6, e + o, 106 + l, e + o)), 0.4, 0.07 + R() * 0.15); // prettier-ignore
  }
  // cracks, sealed: thin black lines that wander across a few slabs
  g.lineJoin = "round";
  for (let i = 0; i < 16; i++) {
    let x = x0 + R() * (x1 - x0),
      z = z0 + R() * (z1 - z0),
      a = R() * 6.28;
    g.beginPath();
    g.moveTo(x, z);
    for (let k = 0; k < 5 + R() * 9; k++) {
      a += near(0.34);
      x += Math.cos(a) * 2.6;
      z += Math.sin(a) * 2.6;
      g.lineTo(x, z);
    }
    g.strokeStyle = `rgba(${OIL},${0.16 + R() * 0.16})`;
    g.lineWidth = 0.34;
    g.stroke();
  }
  // carts and vans that took the short way over the open concrete, in long bends
  for (let i = 0; i < 60; i++) {
    const x = x0 + 40 + R() * (x1 - x0 - 80),
      z = z0 + 30 + R() * (z1 - z0 - 60),
      a = R() * 6.28,
      l = 24 + R() * 46,
      bend = near(24);
    const c = Math.cos(a),
      s = Math.sin(a);
    for (const o of [-0.85, 0.85])
      stroke(() => (g.moveTo(x - s * o, z + c * o), g.quadraticCurveTo(x + (c * l) / 2 - s * (bend + o), z + (s * l) / 2 + c * (bend + o), x + c * l - s * o, z + s * l + c * o)), 0.36, 0.06 + R() * 0.12); // prettier-ignore
  }
  // odd spills between, few and all different
  for (let i = 0; i < 46; i++) {
    const s = 0.6 + R() * R() * 4;
    blot(x0 + R() * (x1 - x0), z0 + R() * (z1 - z0), s, s * (0.6 + R()), R() * 3, OIL, 0.18 + R() * 0.3);
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 8;
  // (row 0 is z0)
  t.flipY = false;
  return t;
}
