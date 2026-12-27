// Atomic's turbine hall, the big building behind the bowl: a 190 m steel shed on a concrete dado. Profiled cladding in
// sheeting rails' lengths with flashings, downpipes and what the rain has washed down it; a strip of patent glazing;
// four numbered roller doors under hoods; the operator's name stencilled across the front (made-up, our font); a
// pitched roof with a ridge vent and cowls; steam mains along the front into the pipe rack, a flue to the stack, a main
// to the reactor; the control block at its west end.
import { mul, type Builder, type Label, type Lamp, type Spark, type V3 } from "./kit.ts";
import { FONTS } from "./kit.ts";
import { as } from "./envTex.ts";
import { crown, wall } from "./facadeTex.ts";
import { Surf } from "./surfaces.ts";
import { raise } from "./towers.ts";

interface Site {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  stack: { x: number; z: number };
  dome: { x: number; z: number; r: number };
}

export function turbineHall(
  b: Builder,
  H: Site,
  o: { lights: Spark[]; lamps: Lamp[]; signs: Label[]; lite: boolean },
): void {
  const zf = H.z + H.d / 2,
    zb = H.z - H.d / 2,
    x0 = H.x - H.w / 2,
    x1 = H.x + H.w / 2;
  const clad = as("clad", [0.15, 0.205, 0.19]),
    band = as("clad", [0.05, 0.095, 0.095]),
    trim = as("steel", [0.1, 0.13, 0.13]),
    conc = as("concrete", [0.2, 0.195, 0.18]),
    galv = as("galv", [0.32, 0.33, 0.33]),
    roofC = as("clad", [0.11, 0.118, 0.12]);
  const sodium: V3 = [1, 0.6, 0.26];
  const BAYS = 16,
    bw = H.w / BAYS,
    DADO = 5,
    G0 = 20,
    G1 = 27.8;
  // ── walls ──
  b.box(H.x, -0.5, H.z, H.w + 0.9, DADO + 0.5, H.d + 0.9, 0, conc, { faces: "xXzZY", fac: [Surf.Precast, 3], sub: 14 });
  b.box(H.x, DADO, H.z, H.w, H.h - 5 - DADO, H.d, 0, clad, { faces: "xXzZ", sub: 14 });
  b.box(H.x, H.h - 5, H.z, H.w + 0.1, 5, H.d + 0.1, 0, band, { faces: "xXzZ", sub: 20 });
  b.box(H.x, DADO - 0.05, H.z, H.w + 1.2, 0.3, H.d + 1.2, 0, trim, { sub: 60 });
  b.box(H.x, H.h - 5.2, H.z, H.w + 0.6, 0.35, H.d + 0.6, 0, trim, { sub: 60 });
  // the glazing: two lights high, in a frame proud of the sheets, a sill flashing under it
  for (const e of [-1, 1]) {
    const z = H.z + e * (H.d / 2 + 0.12);
    b.box(H.x, G0, z, H.w - bw, G1 - G0, 0.3, 0, [0.9, 0.95, 0.95], {
      fac: [wall("curtain"), 71],
      faces: e > 0 ? "Z" : "z",
      sub: 30,
    });
    for (const y of [G0 - 0.4, G1]) b.box(H.x, y, z, H.w - bw + 0.8, 0.4, 0.9, 0, trim, { sub: 60 });
    for (let i = 1; i < BAYS; i++) b.box(x0 + i * bw, G0, z, 0.7, G1 - G0, 0.75, 0, trim, { faces: "xXzZ", sub: 60 });
  }
  // the frame's lines: a flashing and a downpipe at every other stanchion, sheeting laps
  for (let i = 0; i <= BAYS; i++) {
    const x = x0 + i * bw;
    for (const [z, s] of [
      [zf, 1],
      [zb, -1],
    ]) {
      b.box(x, DADO, z + s * 0.1, 0.5, H.h - DADO, 0.35, 0, band, { faces: "xXzZ", sub: 60 });
      if (i % 2 === 0) {
        b.tube([x + 0.7, 0, z + s * 0.4], [x + 0.7, H.h - 0.6, z + s * 0.4], 0.17, 6, trim);
        b.box(x + 0.7, H.h - 1.2, z + s * 0.45, 0.8, 0.8, 0.7, 0, trim, { sub: 60 });
      }
    }
  }
  // ── the roof: pitched sheets, gables, a gutter, the ridge vent, cowls ──
  const rise = 5,
    e = 1.1;
  for (const s of [-1, 1])
    b.quad(
      [x0 - e, H.h, H.z + s * (H.d / 2 + e)],
      [x1 + e, H.h, H.z + s * (H.d / 2 + e)],
      [x1 + e, H.h + rise, H.z],
      [x0 - e, H.h + rise, H.z],
      roofC,
      [0, 1, 0],
      { sub: 20 },
    );
  for (const [x, s] of [
    [x0, -1],
    [x1, 1],
  ])
    b.quad([x, H.h, zb], [x, H.h, zf], [x, H.h + rise, H.z], [x, H.h + rise, H.z], band, [s, 0, 0], { sub: 40 });
  for (const s of [-1, 1]) b.box(H.x, H.h - 0.55, H.z + s * (H.d / 2 + e), H.w + 2 * e, 0.6, 0.5, 0, trim, { sub: 60 });
  b.box(H.x, H.h + rise - 1, H.z, H.w - 22, 4.4, 9, 0, [0.9, 0.93, 0.95], {
    fac: [crown("louvre"), 5],
    faces: "xXzZ",
    sub: 40,
  });
  b.box(H.x, H.h + rise + 3.4, H.z, H.w - 21, 0.4, 10.4, 0, roofC, { sub: 60 });
  for (let i = 0; i < 9; i++) {
    const x = x0 + 18 + i * ((H.w - 36) / 8),
      y = H.h + 2.2;
    b.lathe(
      x,
      H.z + 16,
      [
        [1.5, y - 1],
        [1.5, y + 2.2],
        [2.3, y + 2.5],
        [2.3, y + 3.5],
        [0.2, y + 4.3],
      ],
      12,
      galv,
    );
  }
  // ── the doors: four, numbered, each in a steel frame under a hood with its lamp, bollards at the jambs ──
  const DOORS = [2, 6, 10, 14];
  DOORS.forEach((k, n) => {
    const x = x0 + (k - 0.5) * bw,
      w = 8.4,
      h = 10.5,
      z = zf + 0.5;
    b.box(x, 0, z, w + 1.6, h + 0.9, 0.3, 0, trim, { faces: "xXZY", sub: 60 });
    b.box(x, 0, z + 0.12, w, h, 0.16, 0, n === 1 ? [0.36, 0.23, 0.05] : [0.24, 0.255, 0.26], {
      fac: [Surf.Louvre, 60 + n],
      faces: "Z",
      sub: 5,
    });
    b.box(x, h + 0.9, z + 0.9, w + 2.2, 0.3, 2.2, 0, band, { sub: 60 });
    for (const s of [-1, 1]) {
      b.bar([x + s * (w / 2 + 0.9), h + 0.9, z + 1.8], [x + s * (w / 2 + 0.9), h + 3, z], 0.07, trim);
      for (let q = 0; q < 3; q++)
        b.lathe(
          x + s * (w / 2 + 1.4),
          z + 1.6,
          [
            [0.24, q * 0.4],
            [0.24, q * 0.4 + 0.4],
          ],
          8,
          as("none", q % 2 ? [0.02, 0.02, 0.02] : [0.6, 0.4, 0.03]),
        );
    }
    o.lamps.push({ p: [x, h + 0.6, z + 1.6], col: mul(sodium, 9), r: 6, down: true });
    o.lights.push({ p0: [x, h + 0.7, z + 1.6], col: mul(sodium, 2.2), size: 0.9 });
    o.signs.push({
      p: [x + w / 2 + 2.9, 4.9 + 1.2, zf + 0.2],
      yaw: 0,
      w: 2.6,
      h: 3.4,
      lit: [0.5, 0.5, 0.46],
      px: 24,
      draw: (g, W, HH) => {
        g.clearRect(0, 0, W, HH);
        g.fillStyle = "#d8d2bc";
        g.font = `800 ${HH * 0.98}px ${FONTS.display}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(n + 1), W / 2, HH * 0.55);
      },
    });
  });
  // wall louvres and a personnel door between them
  for (const k of [4, 8, 12]) {
    const x = x0 + (k + 0.5) * bw;
    b.box(x, 8, zf + 0.1, 7, 4.4, 0.5, 0, [0.22, 0.24, 0.25], { fac: [Surf.Louvre, k], faces: "xXZY", sub: 60 });
    b.box(x, 12.4, zf + 0.2, 7.6, 0.25, 0.9, 0, trim, { sub: 60 });
    b.box(x - 5, 0, zf + 0.5, 1.5, 2.5, 0.2, 0, as("steel", [0.4, 0.13, 0.05]), { sub: 60 });
    b.box(x - 5, 2.9, zf + 0.7, 0.5, 0.2, 0.4, 0, mul(sodium, 2.4), { emit: true, sub: 60 });
    o.lights.push({ p0: [x - 5, 2.9, zf + 1.1], col: mul(sodium, 1.3), size: 0.5 });
  }
  // ── what the weather did: rust from the flashings and the sills, dirt off the dado; then the name ──
  let q = 77;
  const Q = () => (q = (q * 16807) % 2147483647) / 2147483647;
  o.signs.push({
    p: [H.x, DADO + 0.2, zf + 0.04],
    yaw: 0,
    w: H.w - 1,
    h: G0 - DADO - 0.7,
    lit: [0.4, 0.4, 0.38],
    px: 10,
    draw: (g, W, HH) => {
      g.clearRect(0, 0, W, HH);
      const m = W / (H.w - 1);
      const run = (x: number, y: number, w: number, h: number, c: string, a: number) => {
        const gr = g.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, c);
        gr.addColorStop(1, "rgba(40,30,20,0)");
        g.globalAlpha = a;
        g.fillStyle = gr;
        g.fillRect(x, y, w, h);
      };
      q = 77;
      for (let i = 0; i < 420; i++)
        run(
          Q() * W,
          0,
          m * (0.12 + Q() * 0.5),
          HH * (0.15 + 0.85 * Q() * Q()),
          Q() < 0.55 ? "#6a3418" : "#141512",
          0.1 + Q() * 0.4,
        );
      // the damp line off the dado
      const gr = g.createLinearGradient(0, HH, 0, HH * 0.72);
      gr.addColorStop(0, "#1a1a14");
      gr.addColorStop(1, "rgba(26,26,20,0)");
      g.globalAlpha = 0.45;
      g.fillStyle = gr;
      g.fillRect(0, HH * 0.72, W, HH * 0.28);
      g.globalAlpha = 1;
    },
  });
  o.signs.push({
    p: [H.x + 1, 13.2, zf + 0.32],
    yaw: 0,
    w: 92,
    h: 6,
    lit: [0.62, 0.62, 0.58],
    px: 16,
    draw: (g, W, HH) => {
      g.clearRect(0, 0, W, HH);
      g.fillStyle = "#e2dcc6";
      g.textBaseline = "middle";
      g.textAlign = "center";
      g.font = `800 ${HH * 0.98}px ${FONTS.display}`;
      const t = "HELIONEX  POWER  ·  TURBINE  HALL  2";
      const tw = g.measureText(t).width;
      g.save();
      g.translate(W / 2, HH * 0.56);
      g.scale(Math.min(1.25, (W * 0.98) / tw), 1);
      g.fillText(t, 0, 0);
      g.restore();
      // a stencil's bridges, and the paint worn off along the ribs
      g.globalCompositeOperation = "destination-out";
      q = 131;
      for (let i = 0; i < 700; i++) {
        g.globalAlpha = 0.25 + Q() * 0.6;
        g.fillRect(Q() * W, Q() * HH, 1 + Q() * 3, HH * (0.04 + 0.3 * Q() * Q()));
      }
      g.globalAlpha = 0.35;
      for (let x = 0; x < W; x += 16 * 0.5) g.fillRect(x, 0, 1, HH);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    },
  });
  // ── pipework ──
  const lag = as("galv", [0.24, 0.24, 0.23]),
    ochre = as("tank", [0.42, 0.27, 0.05]),
    blue = as("tank", [0.08, 0.16, 0.3]);
  // two mains along the front on brackets, dropping to the rack that ends at x 0, z -210
  for (const [y, r, col, off] of [
    [15.2 + 1.2, 0.75, lag, 2.0],
    [6.6, 0.45, ochre, 1.7],
  ] as [number, number, V3, number][]) {
    const z = zf + off,
      xa = x0 + 6,
      xb = y > 10 ? x0 + 34 : x1 - 6;
    // (the low one passes over nothing: it breaks at the doors with a loop up and over their hoods)
    if (y > 10) {
      b.tube([xa, y, z], [xb, y, z], r, 10, col);
      b.tube([xb, y, z], [xb, 9.9, z], r, 10, col);
      b.tube([xb, 9.9, z], [xb, 9.9, -210.4], r, 10, col);
      b.tube([xa, y, z], [xa, y, zf - 0.5], r, 10, col);
    } else {
      let x = xa;
      for (const k of DOORS) {
        const dx = x0 + (k - 0.5) * bw;
        const [l, rr] = [dx - 7.4, dx + 7.4];
        b.tube([x, y, z], [l, y, z], r, 8, col);
        b.tube([l, y, z], [l, 13.2, z], r, 8, col);
        b.tube([l, 13.2, z], [rr, 13.2, z], r, 8, col);
        b.tube([rr, 13.2, z], [rr, y, z], r, 8, col);
        x = rr;
      }
      b.tube([x, y, z], [xb, y, z], r, 8, col);
    }
    for (let x = xa + 3; x < xb; x += bw) b.bar([x, y - r - 0.1, zf], [x, y - r - 0.1, z + 0.6], 0.12, trim);
  }
  // the flue: out of the east gable on trestles to the stack
  const fl = as("clad", [0.24, 0.25, 0.25]);
  const fp: V3[] = [
    [x1 - 1, 24, H.z - 12],
    [H.stack.x, 24, H.z - 12],
    [H.stack.x, 24, H.stack.z],
  ];
  for (let i = 0; i < 2; i++) b.tube(fp[i], fp[i + 1], 3.2, 14, fl);
  for (let i = 0; i < 2; i++)
    for (let t = 0.12; t < 1; t += 0.22) {
      const x = fp[i][0] + (fp[i + 1][0] - fp[i][0]) * t,
        z = fp[i][2] + (fp[i + 1][2] - fp[i][2]) * t;
      const ax = i === 0;
      b.tube([x - (ax ? 0.3 : 0), 24, z - (ax ? 0 : 0.3)], [x + (ax ? 0.3 : 0), 24, z + (ax ? 0 : 0.3)], 3.4, 14, trim);
      if (i === 0 && t < 0.3) continue;
      for (const s of [-1, 1]) {
        b.bar(
          [x + (ax ? 0 : s * 4.4), 0, z + (ax ? s * 4.4 : 0)],
          [x + (ax ? 0 : s * 2.6), 22, z + (ax ? s * 2.6 : 0)],
          0.3,
          trim,
        );
        b.bar(
          [x + (ax ? 0 : s * 4.4), 0, z + (ax ? s * 4.4 : 0)],
          [x - (ax ? 0 : s * 3.4), 13, z - (ax ? s * 3.4 : 0)],
          0.13,
          trim,
        );
      }
    }
  // the main from the reactor: along the back, on low trestles
  const ang = Math.atan2(zb + 14 - H.dome.z, x0 - 34 - H.dome.x);
  const from: V3 = [H.dome.x + Math.cos(ang) * H.dome.r, 16, H.dome.z + Math.sin(ang) * H.dome.r],
    to: V3 = [x0 - 40, 16, zb + 14];
  for (const [dy, col, r] of [
    [0, lag, 1.3],
    [2.7, blue, 0.7],
  ] as [number, V3, number][]) {
    b.tube([from[0], from[1] + dy, from[2]], [to[0], to[1] + dy, to[2]], r, 12, col);
    b.tube([to[0], to[1] + dy, to[2]], [x0 - 31, to[1] + dy, zb + 14], r, 12, col);
  }
  for (let t = 0.1; t < 1; t += 0.15) {
    const x = from[0] + (to[0] - from[0]) * t,
      z = from[2] + (to[2] - from[2]) * t;
    for (const s of [-1, 1])
      b.bar(
        [x - Math.sin(ang) * s * 2.4, 0, z + Math.cos(ang) * s * 2.4],
        [x - Math.sin(ang) * s * 1.6, 14.6, z + Math.cos(ang) * s * 1.6],
        0.25,
        trim,
      );
    b.bar(
      [x - Math.sin(ang) * 2.2, 14.5, z + Math.cos(ang) * 2.2],
      [x + Math.sin(ang) * 2.2, 14.5, z - Math.cos(ang) * 2.2],
      0.25,
      trim,
    );
  }
  // ── the control block at the west end ──
  raise(
    b,
    {
      x: x0 - 16,
      z: H.z + 8,
      w: 32,
      d: 38,
      y0: 0,
      top: 21,
      seed: 12,
      wall: "council",
      ground: true,
      detail: o.lite ? 1 : 2,
      flat: true,
    },
    Q,
  );
  // yard: transformers' blast walls would be too much; skips and a stair to the roof on the east gable
  for (let i = 0; i < 9; i++) {
    const y = i * 4,
      z = H.z + 6 + (i % 2 ? 5 : 0);
    b.bar([x1 + 1.6, y, z], [x1 + 1.6, y + 4, z + (i % 2 ? -5 : 5)], 0.2, galv);
    b.box(x1 + 1.5, y + 3.9, z + (i % 2 ? -5 : 5), 2.4, 0.12, 1.6, 0, galv, { sub: 60 });
  }
}
