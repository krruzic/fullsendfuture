// The low roof beside HIRISE's decks, looked down on from 20 m: a white membrane roof with paver walkways, drains and a
// metal coping; a helipad (a concrete deck on steel legs, its markings painted, a net round its edge, a windsock); a
// rooftop bar on a timber deck: pergola and back bar, tables with chairs under canvas parasols, lounge corners, planters
// with hedges and small trees, string lights, guests (cards: ranges.ts); plant with fans and ductwork.
import { FONTS, lin, mul, type Builder, type Label, type Lamp, type Spark, type V3 } from "./kit.ts";
import { as } from "./envTex.ts";
import { crown } from "./facadeTex.ts";
import { guest, treeCard } from "./ranges.ts";
import { Surf } from "./surfaces.ts";

export function barRoof(
  b: Builder,
  P: { x: number; z: number; w: number; d: number; y: number },
  o: { lights: Spark[]; lamps: Lamp[]; signs: Label[]; R: () => number; lite: boolean },
): void {
  const { y } = P,
    { lights, lamps, signs, R } = o;
  const steel = as("steel", [0.16, 0.17, 0.18]),
    galv = as("galv", [0.27, 0.28, 0.29]),
    conc = as("concrete", [0.42, 0.41, 0.39]),
    teak = as("decking", [0.25, 0.155, 0.09]),
    wood = as("timber", [0.23, 0.14, 0.08]),
    paver = as("paving", [0.36, 0.35, 0.33]);
  const warm: V3 = [1, 0.7, 0.4];
  const box = (x: number, h0: number, z: number, w: number, h: number, d: number, c: V3, yaw = 0, faces?: string) =>
    b.box(P.x + x, y + h0, P.z + z, w, h, d, yaw, c, { faces, sub: 1e3 });
  const hw = P.w / 2,
    hd = P.d / 2;
  // ── the roof: membrane, a coping on the parapet, cants, drains, walkways ──
  b.quad(
    [P.x - hw, y + 0.02, P.z - hd],
    [P.x + hw, y + 0.02, P.z - hd],
    [P.x + hw, y + 0.02, P.z + hd],
    [P.x - hw, y + 0.02, P.z + hd],
    as("membrane", [0.215, 0.22, 0.222]),
    [0, 1, 0],
    { sub: 8 },
  );
  for (const s of [-1, 1]) {
    box(0, 0, s * (hd - 0.25), P.w, 1, 0.5, as("membrane", [0.19, 0.195, 0.197]));
    box(s * (hw - 0.25), 0, 0, 0.5, 1, P.d - 1, as("membrane", [0.19, 0.195, 0.197]));
    box(0, 1, s * (hd - 0.22), P.w + 0.3, 0.14, 0.75, galv);
    box(s * (hw - 0.22), 1, 0, 0.75, 0.14, P.d - 1.2, galv);
    // coping joints
    for (let x = -hw + 6; x < hw; x += 6) box(x, 1.13, s * (hd - 0.22), 0.12, 0.03, 0.78, steel);
  }
  for (const x of [-36, -6, 4.5])
    for (const z of [-11, 24]) {
      box(x, 0.02, z, 1.5, 0.03, 1.5, as("membrane", [0.12, 0.122, 0.124]));
      b.lathe(P.x + x, P.z + z, [[0.34, y + 0.04], [0.3, y + 0.22], [0.06, y + 0.3]], 10, steel); // prettier-ignore
    }
  const walk = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.25);
    for (let i = 0; i < n; i++)
      box(
        x0 + ((x1 - x0) * (i + 0.5)) / n,
        0.02,
        z0 + ((z1 - z0) * (i + 0.5)) / n,
        1.12,
        0.07,
        1.12,
        paver,
        0,
        "xXzZY",
      );
  };
  walk(32, -22, 5, -22);
  walk(5, -22, 5, 12);
  walk(5, -13.5, -18, -13.5);
  walk(-18, -13.5, -18, -7);
  // ── the helipad ──
  const hx = -18,
    hz = 6,
    top = 1.3,
    r = 11.5;
  const at = (a: number, rr: number, h: number): V3 => [
    P.x + hx + Math.cos(a) * rr,
    y + h,
    P.z + hz + Math.sin(a) * rr,
  ];
  b.lathe(P.x + hx, P.z + hz, [[r - 0.3, y + top - 0.5], [r, y + top - 0.42], [r, y + top]], 40, conc); // prettier-ignore
  b.disc(P.x + hx, P.z + hz, r, r, y + top, () => as("concrete", [0.36, 0.365, 0.36]), 48);
  b.lathe(P.x + hx, P.z + hz, [[r - 1.6, y], [r - 1.6, y + top - 0.4]], 32, as("concrete", [0.12, 0.12, 0.12])); // prettier-ignore
  const N = 32;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2,
      a1 = ((i + 1) / N) * Math.PI * 2;
    // the legs, the net's arms and its strands
    if (i % 2 === 0) b.bar(at(a, r - 0.5, 0), at(a, r - 0.5, top - 0.4), 0.11, steel);
    b.bar(at(a, r - 0.1, top - 0.2), at(a, r + 1.5, top + 0.12), 0.045, galv);
    for (const [q, h] of [
      [0.5, 0],
      [1, 0.05],
      [1.5, 0.12],
    ])
      // prettier-ignore
      b.bar(at(a, r + q, top - 0.12 + h), at(a1, r + q, top - 0.12 + h), q > 1.2 ? 0.045 : 0.02, galv);
    if (i % 2) continue;
    const l = at(a, r - 0.45, top);
    b.box(l[0], l[1], l[2], 0.26, 0.14, 0.26, a, as("tank", [0.6, 0.42, 0.05]), { sub: 1e3 });
    lights.push({ p0: [l[0], l[1] + 0.2, l[2]], col: [0.3, 3, 0.8], size: 0.45 });
  }
  signs.push({
    p: [P.x + hx, y + top + 0.02, P.z + hz],
    yaw: 0,
    w: 2 * r - 0.5,
    h: 2 * r - 0.5,
    flat: true,
    lit: [0.72, 0.72, 0.7],
    px: 40,
    draw: (g, W) => {
      const m = W / (2 * r - 0.5),
        c = W / 2;
      g.clearRect(0, 0, W, W);
      const disc = (rr: number, col: string) => {
        g.fillStyle = col;
        g.beginPath();
        g.arc(c, c, rr * m, 0, 7);
        g.fill();
      };
      const ring = (rr: number, w: number, col: string) => {
        g.strokeStyle = col;
        g.lineWidth = w * m;
        g.beginPath();
        g.arc(c, c, rr * m, 0, 7);
        g.stroke();
      };
      g.globalAlpha = 0.86;
      disc(10.9, "#3c6a52");
      disc(6.6, "#8c3428");
      g.globalAlpha = 1;
      ring(10.65, 0.45, "#f0efe6");
      ring(6.6, 0.4, "#f2c21c");
      g.fillStyle = "#f4f3ec";
      for (const s of [-1, 1]) g.fillRect(c + (s * 1.95 - 0.5) * m, c - 3.6 * m, m, 7.2 * m);
      g.fillRect(c - 1.6 * m, c - 0.5 * m, 3.2 * m, m);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `800 ${1.7 * m}px ${FONTS.display}`;
      g.fillText("HIRISE SOUTH", c, c + 8.6 * m);
      g.font = `800 ${1.5 * m}px ${FONTS.display}`;
      g.fillText("3.5 t", c, c - 8.6 * m);
      // approach marks at the edge
      for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
        g.save();
        g.translate(c, c);
        g.rotate(a);
        g.beginPath();
        g.moveTo(7.4 * m, 0);
        g.lineTo(9.4 * m, -0.8 * m);
        g.lineTo(9.4 * m, 0.8 * m);
        g.fill();
        g.restore();
      }
      // worn: skid scrapes, hairline cracks along the slab joints, scuffed paint
      let q = 41;
      const Q = () => (q = (q * 16807) % 2147483647) / 2147483647;
      g.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 900; i++) {
        g.globalAlpha = 0.15 + 0.5 * Q();
        g.fillRect(Q() * W, Q() * W, (0.02 + 0.12 * Q()) * m, (0.02 + 0.1 * Q()) * m);
      }
      g.globalAlpha = 0.5;
      for (const u of [-5.5, 0, 5.5]) {
        g.fillRect(c + u * m, 0, 0.05 * m, W);
        g.fillRect(0, c + u * m, W, 0.05 * m);
      }
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 0.16;
      g.strokeStyle = "#141414";
      for (let i = 0; i < 16; i++) {
        g.lineWidth = (0.06 + 0.1 * Q()) * m;
        const x = c + (Q() - 0.5) * 6 * m,
          z = c + (Q() - 0.5) * 6 * m;
        g.beginPath();
        g.moveTo(x, z);
        g.lineTo(x + (Q() - 0.5) * 2 * m, z + (1 + 2 * Q()) * m);
        g.stroke();
      }
      g.globalAlpha = 1;
    },
  });
  // steps up to it, with rails; a foam monitor; the windsock
  for (let i = 0; i < 5; i++) box(hx, 0, hz - r - 0.4 - (4 - i) * 0.32, 1.6, (top * (i + 1)) / 5, 0.32, galv);
  for (const s of [-1, 1]) {
    b.bar(
      [P.x + hx + s * 0.8, y + 1, P.z + hz - r - 1.9],
      [P.x + hx + s * 0.8, y + top + 1, P.z + hz - r - 0.2],
      0.03,
      galv,
    );
    b.bar([P.x + hx + s * 0.8, y, P.z + hz - r - 1.9], [P.x + hx + s * 0.8, y + 1, P.z + hz - r - 1.9], 0.03, galv);
  }
  const wx = P.x - 37,
    wz = P.z + 22;
  b.bar([wx, y, wz], [wx, y + 6.4, wz], 0.07, as("none", [0.7, 0.7, 0.68]));
  for (let k = 0; k < 5; k++)
    b.tube(
      [wx + 0.15 + k * 0.62, y + 6.2 - k * k * 0.035, wz + k * 0.12],
      [wx + 0.77 + k * 0.62, y + 6.2 - (k + 1) ** 2 * 0.035, wz + (k + 1) * 0.12],
      0.42 - k * 0.055,
      8,
      as("render", k % 2 ? [0.7, 0.69, 0.66] : [0.72, 0.17, 0.03]),
    );
  lights.push({ p0: [wx, y + 6.6, wz], col: [4, 0.3, 0.1], size: 0.7, blink: 1, duty: 0.2 });
  // ── the bar's deck ──
  const cx = 24,
    cz = 14,
    W = 34,
    D = 22,
    dy = 0.22;
  b.quad(
    [P.x + cx - W / 2, y + dy, P.z + cz - D / 2],
    [P.x + cx + W / 2, y + dy, P.z + cz - D / 2],
    [P.x + cx + W / 2, y + dy, P.z + cz + D / 2],
    [P.x + cx - W / 2, y + dy, P.z + cz + D / 2],
    teak,
    [0, 1, 0],
    { sub: 6 },
  );
  for (const s of [-1, 1]) {
    box(cx, 0, cz + (s * D) / 2, W, dy + 0.01, 0.08, wood);
    box(cx + (s * W) / 2, 0, cz, 0.08, dy + 0.01, D, wood);
  }
  for (const [x, z, col, k] of [
    [cx, cz - 6, 7, 8],
    [cx - 10, cz + 4, 3, 7],
    [cx + 10, cz + 4, 3, 7],
  ])
    lamps.push({ p: [P.x + x, y + 4, P.z + z], col: mul(warm, col), r: k });
  // planters round it: rendered troughs, clipped hedges, grasses, four small trees
  const leaf = as("leaf", [0.075, 0.13, 0.04]);
  const trough = (x: number, z: number, w: number, d: number) => {
    box(x, 0, z, w, 0.85, d, as("render", [0.3, 0.29, 0.27]));
    box(x, 0.85, z, w - 0.2, 0.55, d - 0.2, leaf);
    const n = Math.round(Math.max(w, d) / 0.8);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n - 0.5;
      const px = x + (w > d ? u * (w - 0.5) : 0),
        pz = z + (w > d ? 0 : u * (d - 0.5));
      b.lathe(
        P.x + px,
        P.z + pz,
        [
          [0.3, y + 1.2],
          [0.44, y + 1.45 + R() * 0.12],
          [0.2, y + 1.75 + R() * 0.2],
        ],
        6,
        mul(leaf, 0.85 + 0.5 * R()),
        { top: mul(leaf, 1.4) },
      );
    }
  };
  for (const x of [cx - 12, cx - 4, cx + 4, cx + 12]) trough(x, cz + D / 2 + 0.1, 6.4, 1);
  for (const z of [cz - 3.5, cz + 6]) {
    trough(cx + W / 2 - 0.4, z, 1, 6);
    trough(cx - W / 2 + 0.4, z, 1, 6);
  }
  for (const [x, z] of [
    [cx - 16, cz - 9.4],
    [cx + 16, cz - 9.4],
    [cx - 16, cz + 1.3],
    [cx + 16, cz + 10],
  ]) {
    box(x, 0.2, z, 1.3, 0.9, 1.3, as("render", [0.24, 0.12, 0.08]));
    b.cards.push(treeCard([P.x + x, y + 1.05, P.z + z], 3.6 + R() * 0.7, 3, R));
  }
  // ── the bar: a counter in tiles and stone, a back bar with bottles, a pergola over it ──
  const bz = cz - 7;
  box(cx, dy, bz, 14, 1.05, 0.9, as("paving", [0.06, 0.16, 0.17]));
  box(cx, dy + 1.05, bz + 0.05, 14.4, 0.08, 1.25, as("render", [0.6, 0.58, 0.54]));
  box(cx, dy + 0.98, bz + 0.52, 14, 0.05, 0.04, as("none", [0.3, 0.2, 0.1]));
  b.box(P.x + cx, y + dy + 0.96, P.z + bz + 0.6, 13.8, 0.05, 0.05, 0, mul(warm, 2.2), { emit: true, sub: 1e3 });
  for (const s of [-1, 1]) box(cx + s * 7, dy, bz - 1, 0.9, 1.1, 2.6, as("paving", [0.06, 0.16, 0.17]));
  box(cx, dy, bz - 2.9, 14, 2.6, 0.5, wood);
  for (const h of [0.95, 1.5, 2.05]) {
    box(cx, dy + h, bz - 2.55, 12.6, 0.05, 0.34, as("timber", [0.36, 0.24, 0.14]));
    b.box(P.x + cx, y + dy + h - 0.05, P.z + bz - 2.62, 12.4, 0.03, 0.04, 0, mul(warm, 1.8), { emit: true, sub: 1e3 });
    if (!o.lite)
      for (let i = 0; i < 44; i++) {
        if (R() < 0.15) continue;
        const g: V3 = ([[0.05, 0.16, 0.05], [0.3, 0.12, 0.02], [0.45, 0.45, 0.42], [0.06, 0.1, 0.25], [0.35, 0.03, 0.03]] as V3[])[Math.floor(R() * 5)]; // prettier-ignore
        const bh = 0.24 + R() * 0.12,
          px = cx - 6 + i * 0.28;
        box(px, dy + h + 0.05, bz - 2.52, 0.09, bh, 0.09, as("none", g));
        box(px, dy + h + 0.05 + bh, bz - 2.52, 0.035, 0.09, 0.035, as("none", mul(g, 0.6)));
      }
  }
  for (let i = 0; i < 9; i++) {
    const x = P.x + cx - 6 + i * 1.5,
      z = P.z + bz + 1.35;
    b.bar([x, y + dy, z], [x, y + dy + 0.74, z], 0.04, steel);
    b.lathe(x, z, [[0.24, y + dy], [0.05, y + dy + 0.05]], 8, steel); // prettier-ignore
    b.lathe(x, z, [[0.2, y + dy + 0.72], [0.21, y + dy + 0.8]], 10, wood, { top: as("render", [0.42, 0.2, 0.08]) }); // prettier-ignore
  }
  for (const x of [-8.4, -2.8, 2.8, 8.4])
    for (const z of [bz - 3.1, bz + 2.3]) box(cx + x, dy, z, 0.22, 3.1, 0.22, wood);
  for (const z of [bz - 3.1, bz + 2.3]) box(cx, dy + 3.05, z, 18.4, 0.3, 0.16, wood);
  for (let x = -9; x <= 9.01; x += 0.6) box(cx + x, dy + 3.35, bz - 0.4, 0.09, 0.2, 7, wood);
  for (let k = 0; k < 4; k++) {
    // canvas drawn over alternate bays of the slats, sagging a little
    if (k % 2) continue;
    const xa = P.x + cx - 8.4 + k * 5.6,
      cv = as("render", [0.62, 0.56, 0.45]);
    for (let j = 0; j < 6; j++) {
      const sag = (t: number) => y + dy + 3.62 - 0.16 * Math.sin(t * Math.PI * 3) ** 2;
      const za = P.z + bz - 3.6 + j * 1.05;
      b.quad([xa, sag(j / 6), za], [xa + 5.6, sag(j / 6), za], [xa + 5.6, sag((j + 1) / 6), za + 1.05], [xa, sag((j + 1) / 6), za + 1.05], cv, [0, 1, 0], { sub: 1e3 }); // prettier-ignore
    }
  }
  signs.push({
    p: [P.x + cx, y + dy + 3.42, P.z + bz + 3.15],
    yaw: 0,
    w: 8,
    h: 1.35,
    lit: [0.5, 0.48, 0.42],
    emit: 0.9,
    px: 60,
    draw: (g, cw, ch) => {
      g.fillStyle = "#1c1410";
      g.fillRect(0, 0, cw, ch);
      g.fillStyle = "#ffe2ae";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `800 ${ch * 0.86}px ${FONTS.display}`;
      g.fillText("THE  OVERLOOK", cw / 2, ch * 0.55, cw * 0.98);
    },
  });
  // ── tables, chairs, parasols ──
  const chair = (x: number, z: number, a: number, col: V3) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    const Q = (u: number, h: number, v: number): V3 => [P.x + x + u * c + v * s, y + dy + h, P.z + z - u * s + v * c];
    const seat = Q(0, 0.44, 0),
      back = Q(0, 0.56, 0.23);
    b.box(seat[0], seat[1], seat[2], 0.48, 0.06, 0.48, a, col, { sub: 1e3 });
    b.box(back[0], back[1], back[2], 0.46, 0.36, 0.04, a, col, { sub: 1e3 });
    for (const u of [-0.21, 0.21]) {
      b.bar(Q(u, 0, 0.24), Q(u, 0.92, 0.24), 0.022, steel);
      b.bar(Q(u, 0, -0.21), Q(u, 0.44, -0.2), 0.022, steel);
    }
  };
  const CLOTH: [V3, V3][] = [
    [as("render", [0.66, 0.6, 0.48]), as("render", [0.62, 0.55, 0.42])],
    [as("render", [0.5, 0.15, 0.07]), as("render", [0.66, 0.6, 0.48])],
    [as("render", [0.05, 0.13, 0.2]), as("render", [0.66, 0.6, 0.48])],
  ];
  const parasol = (x: number, z: number, k: number, turn: number) => {
    const [ca, cb] = CLOTH[k % 3];
    const X = P.x + x,
      Z = P.z + z,
      Y = y + dy;
    const S = 8,
      rr = 1.75;
    b.box(X, Y, Z, 0.62, 0.1, 0.62, turn, conc, { sub: 1e3 });
    b.bar([X, Y, Z], [X, Y + 2.95, Z], 0.035, wood);
    const e = (i: number, q: number, h: number): V3 => {
      const a = turn + (i / S) * Math.PI * 2;
      return [X + Math.cos(a) * q, Y + h, Z + Math.sin(a) * q];
    };
    for (let i = 0; i < S; i++) {
      const am = turn + ((i + 0.5) / S) * Math.PI * 2,
        out: V3 = [Math.cos(am), 0, Math.sin(am)],
        col = i % 2 ? ca : cb;
      const over: V3 = [out[0] * 0.4, 1, out[2] * 0.4],
        under: V3 = [-out[0] * 0.4, -1, -out[2] * 0.4];
      // the canopy in two pitches with a vent cap over it, its shaded side, a valance, a rib a seam
      for (const [q0, h0, q1, h1] of [
        [rr, 2.2, 0.95, 2.55],
        [0.95, 2.55, 0.2, 2.78],
        [0.42, 2.82, 0.03, 3.0],
      ])
        b.quad(e(i, q0, h0), e(i + 1, q0, h0), e(i + 1, q1, h1), e(i, q1, h1), col, over, { sub: 1e3 });
      b.quad(e(i, rr - 0.02, 2.19), e(i + 1, rr - 0.02, 2.19), e(i + 1, 0.2, 2.74), e(i, 0.2, 2.74), mul(col, 0.5), under, { sub: 1e3 }); // prettier-ignore
      b.quad(e(i, rr, 2.02), e(i + 1, rr, 2.02), e(i + 1, rr, 2.2), e(i, rr, 2.2), mul(col, 0.92), out, { sub: 1e3 });
      if (!o.lite) b.bar(e(i, rr, 2.2), e(i, 0.95, 2.56), 0.018, mul(col, 0.6));
      if (!o.lite) b.bar(e(i, 0.9, 2.48), e(i, 0.04, 2.0), 0.014, wood);
    }
  };
  const sets: [number, number][] = [
    [cx - 11.5, cz - 1],
    [cx - 4, cz - 0.6],
    [cx + 4, cz - 1],
    [cx + 11, cz - 0.6],
    [cx - 8, cz + 6],
    [cx, cz + 6.4],
    [cx + 8, cz + 6],
  ];
  sets.forEach(([x, z], k) => {
    const X = P.x + x,
      Z = P.z + z,
      Y = y + dy;
    b.lathe(X, Z, [[0.56, Y + 0.7], [0.56, Y + 0.76]], 14, wood, { top: as("timber", [0.4, 0.27, 0.16]) }); // prettier-ignore
    b.bar([X, Y, Z], [X, Y + 0.7, Z], 0.05, steel);
    // glasses, a plate, a lantern
    for (let i = 0; i < 3; i++) {
      const a = R() * 6.28;
      box(x + Math.cos(a) * 0.34, dy + 0.76, z + Math.sin(a) * 0.34, 0.07, 0.14, 0.07, as("none", [0.5, 0.35, 0.12]));
    }
    b.box(X + 0.12, Y + 0.76, Z, 0.1, 0.16, 0.1, 0.4, mul(warm, 1.7), { emit: true, sub: 1e3 });
    const a0 = R() * 1.5;
    for (let i = 0; i < 4; i++) {
      const a = a0 + (i * Math.PI) / 2,
        q = 0.92 + R() * 0.12;
      chair(x + Math.sin(a) * q, z + Math.cos(a) * q, a, as("timber", [0.34, 0.22, 0.12]));
    }
    parasol(x, z, k, a0);
    for (let i = 0; i < 3; i++) {
      const a = a0 + i * 2.1 + 0.8;
      b.cards.push(guest([X + Math.cos(a) * 1.7, Y, Z + Math.sin(a) * 1.7], R));
    }
  });
  // two lounge corners: low sofas with cushions round a table
  for (const s of [-1, 1]) {
    const lx = cx + s * 13.2,
      lz = cz + 8,
      fabric = as("render", [0.42, 0.41, 0.38]);
    for (const [ux, uz, w, d] of [
      [0, 1.3, 3, 0.85],
      [s * 1.4, -0.2, 0.85, 2.1],
    ]) {
      box(lx + ux, dy + 0.08, lz + uz, w, 0.12, d, wood);
      box(lx + ux, dy + 0.2, lz + uz, w - 0.06, 0.22, d - 0.06, fabric);
      const along = w > d;
      box(
        lx + ux + (along ? 0 : s * 0.34),
        dy + 0.4,
        lz + uz + (along ? 0.34 : 0),
        along ? w : 0.18,
        0.36,
        along ? 0.18 : d,
        fabric,
      );
      for (let i = 0; i < 3; i++) {
        const u = (i - 1) * (Math.max(w, d) / 3.4);
        box(lx + ux + (along ? u : s * 0.18), dy + 0.42, lz + uz + (along ? 0.18 : u), along ? 0.42 : 0.14, 0.32, along ? 0.14 : 0.42, CLOTH[(i + 1) % 3][0]); // prettier-ignore
      }
    }
    box(lx - s * 0.1, dy + 0.3, lz - 0.1, 1.1, 0.06, 0.7, wood);
    box(lx - s * 0.1, dy, lz - 0.1, 0.8, 0.3, 0.5, steel);
  }
  for (let i = 0; i < 8; i++) b.cards.push(guest([P.x + cx - 6.4 + i * 1.75, y + dy, P.z + bz + 2 + R() * 0.6], R));
  for (const x of [-3, 3.4]) b.cards.push(guest([P.x + cx + x, y + dy, P.z + bz - 1.3], R, 7));
  // string lights: posts, a sagging cable, a bulb and its cap every couple of metres
  for (let k = 0; k < 3; k++) {
    const z = P.z + cz - 3.2 + k * 6.3;
    for (const s of [-1, 1]) b.bar([P.x + cx + s * 16, y, z], [P.x + cx + s * 16, y + 4.8, z], 0.05, steel);
    const cord = (u: number): V3 => [P.x + cx - 16 + u * 32, y + 4.7 - Math.sin(u * Math.PI) * 0.95, z];
    for (let i = 0; i < 16; i++) {
      b.bar(cord(i / 16), cord((i + 1) / 16), 0.014, as("none", [0.03, 0.03, 0.03]));
      if (!i) continue;
      const q = cord(i / 16);
      b.box(q[0], q[1] - 0.18, q[2], 0.09, 0.13, 0.09, 0, as("none", [0.62, 0.56, 0.4]), { sub: 1e3 });
      lights.push({ p0: [q[0], q[1] - 0.14, q[2]], col: mul(warm, 1.8), size: 0.32 });
    }
  }
  // ── plant: four chillers on dunnage with fan cowls, a duct run between them, pipes; condensers; the stair hut ──
  for (let k = 0; k < 4; k++) {
    const ux = -30 + k * 9,
      uz = -22 + (k % 2) * 3.5;
    for (const s of [-1, 1]) box(ux + s * 1.9, 0, uz, 0.2, 0.35, 3.9, steel);
    b.box(P.x + ux, y + 0.35, P.z + uz, 5, 2.1, 3.4, 0, [0.95, 0.95, 0.95], { fac: [crown("louvre"), 60 + k], faces: "xXzZ", sub: 1e3 }); // prettier-ignore
    box(ux, 2.45, uz, 5.2, 0.16, 3.6, as("tank", [0.48, 0.49, 0.48]));
    for (const s of [-1, 1]) {
      const X = P.x + ux + s * 1.25,
        Z = P.z + uz;
      b.lathe(X, Z, [[1.02, y + 2.6], [0.95, y + 3.05], [0.86, y + 3.05], [0.86, y + 2.7]], 16, galv, { top: [0.03, 0.03, 0.03] }); // prettier-ignore
      for (let q = 0; q < 3; q++) b.box(X, y + 2.94, Z, 1.86, 0.03, 0.05, (q * Math.PI) / 3 + k, galv, { sub: 1e3 });
    }
    if (k < 3) {
      const z2 = -22 + ((k + 1) % 2) * 3.5,
        zd = -17.2;
      box(ux, 0.9, (uz + zd) / 2, 0.9, 0.8, zd - uz - 1.7 > 0 ? zd - uz : 1, galv);
      box(ux + 4.5, 0.9, zd, 9.9, 0.8, 0.9, galv);
      box(ux + 9, 0.9, (z2 + zd) / 2, 0.9, 0.8, zd - z2, galv);
      for (let j = 0; j < 4; j++) {
        box(ux + j * 2.3 + 0.8, 0.87, zd, 0.07, 0.86, 0.96, steel);
        if (j % 2) box(ux + j * 2.3, 0, zd, 0.1, 0.9, 0.9, steel);
      }
    }
  }
  for (const [dz, c] of [
    [-25.6, as("tank", [0.1, 0.2, 0.3])],
    [-26.1, galv],
  ] as [number, V3][])
    b.tube([P.x - 34, y + 0.5, P.z + dz], [P.x + 18, y + 0.5, P.z + dz], 0.14, 8, c);
  for (let k = 0; k < 6; k++) {
    const x = 8 + k * 1.9;
    box(x, 0.12, -26, 1.25, 0.95, 1.1, as("tank", [0.5, 0.51, 0.5]));
    b.lathe(P.x + x, P.z - 26, [[0.44, y + 1.07], [0.44, y + 1.13]], 12, steel, { top: [0.03, 0.03, 0.035] }); // prettier-ignore
    for (let q = 0; q < 2; q++)
      b.box(P.x + x, y + 1.13, P.z - 26, 0.86, 0.02, 0.05, q * 1.57 + 0.6, galv, { sub: 1e3 });
  }
  b.box(P.x + 36, y, P.z - 24, 5, 3.1, 4, 0, [0.95, 0.95, 0.95], { fac: [Surf.Precast, 33], faces: "xXzZ", sub: 1e3 });
  box(36, 0, -24, 5.04, 3.1, 4.04, as("render", [0.44, 0.42, 0.38]), 0, "xXzZ");
  box(36, 3.1, -24, 5.5, 0.22, 4.5, galv);
  box(33.45, 0, -23.4, 0.08, 2.15, 1.05, as("steel", [0.1, 0.2, 0.19]));
  box(33.2, 2.4, -23.4, 0.7, 0.08, 1.5, galv);
  b.box(P.x + 33.3, y + 2.3, P.z - 23.4, 0.2, 0.09, 0.4, 0, lin("#fff0d0"), { emit: true, sub: 1e3 });
}
