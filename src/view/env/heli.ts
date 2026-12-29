// The show's helicopter on Melee's pad (airfield.ts): a rounded cabin on skids, a boom with its fin, rotors at rest.
import { as } from "./envTex.ts";
import { type Builder, type V3 } from "./kit.ts";

export function heli(b: Builder, x: number, z: number, yaw: number): void {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  /** u to its left, v toward its nose. */
  const P = (u: number, y: number, v: number): V3 => [x + u * c + v * s, y, z - u * s + v * c];
  const D = (u: number, y: number, v: number): V3 => [u * c + v * s, y, -u * s + v * c];
  const NAVY = as("none", [0.02, 0.045, 0.16]),
    ORANGE = as("none", [0.85, 0.2, 0.02]),
    GLASS = as("none", [0.03, 0.045, 0.06]),
    GREY = as("steel", [0.2, 0.21, 0.22]),
    DARK = as("none", [0.03, 0.03, 0.033]);
  const st: [number, number, number, number][] = [
    [3.5, 1.45, 0.05, 0.05],
    [3.2, 1.5, 0.6, 0.5],
    [2.4, 1.68, 1, 0.9],
    [1.2, 1.85, 1.15, 1.12],
    [-0.4, 1.9, 1.15, 1.14],
    [-1.8, 2, 0.9, 0.95],
    [-3, 2.25, 0.42, 0.45],
    [-7.4, 2.6, 0.16, 0.18],
  ];
  const N = 14;
  for (let i = 0; i < st.length - 1; i++)
    for (let k = 0; k < N; k++) {
      const q = (j: number, kk: number): V3 => {
        const [v, y, rx, ry] = st[j],
          a = (kk / N) * Math.PI * 2;
        return P(Math.cos(a) * rx, y + Math.sin(a) * ry, v);
      };
      const a = ((k + 0.5) / N) * Math.PI * 2,
        up = Math.sin(a);
      const col = i > 0 && i < 4 && up > 0.05 && up < 0.95 && !(i === 3 && up > 0.8) ? GLASS : i > 4 ? ORANGE : up < -0.35 ? ORANGE : NAVY; // prettier-ignore
      b.quad(
        q(i, k),
        q(i, k + 1),
        q(i + 1, k + 1),
        q(i + 1, k),
        col,
        D(Math.cos(a), up, i < 2 ? 0.6 : i > 3 ? -0.2 : 0),
        {
          sub: 60,
        },
      );
    }
  // the engine's housing, the mast, four blades that droop a little
  b.box(...P(0, 2.85, -0.7), 1.1, 0.6, 2.6, yaw, NAVY);
  b.bar(P(0, 3.4, -0.3), P(0, 4, -0.3), 0.09, GREY);
  for (let k = 0; k < 4; k++) {
    const a = 0.5 + (k * Math.PI) / 2,
      e = (r: number, w: number, y: number): V3 =>
        P(Math.cos(a) * r - Math.sin(a) * w, y, -0.3 + Math.sin(a) * r + Math.cos(a) * w);
    for (const [y, up] of [[0, 1], [-0.05, -1]]) b.quad(e(0.3, -0.17, 4 + y), e(6.4, -0.17, 3.72 + y), e(6.4, 0.17, 3.72 + y), e(0.3, 0.17, 4 + y), k === 0 ? ORANGE : DARK, [0, up, 0], { sub: 60 }); // prettier-ignore
  }
  // fin, tailplane, tail rotor, skids
  for (const o of [-0.05, 0.05]) b.quad(P(o, 2.5, -6.5), P(o, 2.5, -7.5), P(o, 4.1, -8.1), P(o, 4.1, -7.4), NAVY, D(o, 0, 0), { sub: 60 }); // prettier-ignore
  b.box(...P(0, 2.6, -5.6), 2.2, 0.07, 0.6, yaw, NAVY);
  b.bar(P(0.2, 3, -8.3), P(0.2, 4.3, -7.1), 0.06, DARK);
  b.bar(P(0.2, 4.2, -8.3), P(0.2, 3.1, -7.1), 0.06, DARK);
  for (const e of [-1.15, 1.15]) {
    b.bar(P(e, 0.12, -1.8), P(e, 0.12, 2.3), 0.06, GREY);
    b.bar(P(e, 0.12, 2.3), P(e, 0.4, 2.8), 0.06, GREY);
    for (const v of [-1, 1.4]) b.bar(P(e, 0.12, v), P(e * 0.6, 1, v), 0.05, GREY);
  }
}
