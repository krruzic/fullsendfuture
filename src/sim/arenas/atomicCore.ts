// Atomic's reactor: the vessel that rises out of the shaft and carries the apex. All of it is drawn only (deco); what a car
// hits is the plain column in battle.ts. From the pool up: a shield of cast concrete, a bolted closure on the service
// gallery, five strakes of welded plate with ribs over their seams, a second closure at the shaft's rim, and a flared head
// with gussets and bearing brackets where the platform and the four bridges sit. Up it go the coolant standpipes (they
// leave under the north and south bridges for the pump houses), a cable tray and two caged ladders.
// Angles are the arena's (degrees from +z toward +x). src/view/atomicDress.ts and coreWear.ts read ATOMIC_CORE.
import * as dm from "../dmath.ts";
import { Mat, profile, type Prim } from "../arena.ts";
import { circleProf, named, skinned, xf, type P2, type P3 } from "./kit.ts";

const RAD = Math.PI / 180;

export const ATOMIC_CORE = {
  /** Facets round, and the plates of a strake: a plate is four facets, 3.14 m. */
  seg: 40,
  r: 5,
  shield: { r: 5.3, y0: -46, y1: -7.9 },
  /** Strakes of plate: foot, top, radius (every other one laps over its neighbours), turned by. */
  strakes: [
    { y0: -6.9, y1: -4.3, r: 5.0, yaw: 13 },
    { y0: -4.3, y1: -1.5, r: 5.04, yaw: 0 },
    { y0: -1.5, y1: 1.42, r: 5.0, yaw: 22 },
    { y0: 1.98, y1: 4.2, r: 5.04, yaw: 9 },
    { y0: 4.2, y1: 6.0, r: 5.0, yaw: 27 },
  ],
  head: { r: 6.5, y0: 7.5, y1: 8.8 },
  gallery: { y: -4.6, r: 6.8 },
  /** Inspection ports: angle, height, radius of what they sit on. */
  ports: [
    [72, 3.1, 5.04],
    [162, 3.1, 5.04],
    [216, 3.1, 5.04],
    [306, 3.1, 5.04],
    [144, -3.0, 5.04],
    [288, -3.0, 5.04],
    [28, -10.4, 5.3],
    [118, -12.2, 5.3],
    [205, -10.4, 5.3],
    [298, -14, 5.3],
  ] as [number, number, number][],
  hatch: { a: 126, y: -0.15, r: 1.05 },
  handhole: { a: 306, y: 0.1, r: 0.5 },
  door: { a: 78, y: -4.6 },
  ladders: [
    { a: 45, y0: -4.5, y1: 5.7 },
    { a: 64, y0: -19.4, y1: -4.8 },
  ],
  tray: 252,
  /** Bulkhead lamps (data/lights.json): angle, height. */
  lamps: [
    [78, -2.0],
    [258, -2.0],
    [36, 5.2],
    [234, 5.2],
  ] as [number, number][],
  /** The standpipes' places across the bridge: x, radius, colour. */
  pipes: [
    [-1.45, 0.3, "#c8b040"],
    [-0.62, 0.2, "#5a8acc"],
  ] as [number, number, string][],
};

const pol = (r: number, a: number, y: number): P3 => [dm.sin(a * RAD) * r, y, dm.cos(a * RAD) * r];
const apart = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** A plate standing out from the vessel at angle a: its outline in (radius, height), `th` thick, `u` to the side. */
function web(a: number, pts: P2[], th: number, skin: string, u = 0): Prim {
  const side = (s: number): P3[] => pts.map(([r, y]) => [u + (s * th) / 2, y, r]);
  const f = side(1),
    b = side(-1);
  const n = pts.length;
  const faces = [f, b, ...pts.map((_, i) => [f[i], f[(i + 1) % n], b[(i + 1) % n], b[i]])];
  return { t: "hull", p: [0, 0, 0], faces, yaw: a, mat: Mat.Trim, skin, deco: true };
}

export function atomicCore(ay: number): Prim[] {
  const C = ATOMIC_CORE;
  const out: Prim[] = [];
  const ring = (
    prof: P2[],
    skin: string,
    o: { yaw?: number; seg?: number; mat?: Mat; wrap?: boolean; turn?: number } = {},
  ) =>
    out.push({
      t: "lathe",
      p: [0, 0, 0],
      prof,
      seg: o.seg ?? C.seg,
      yaw: o.yaw ?? 0,
      // (every strake a whole turn further on: its plates are cut from other places of the sheet)
      a0: 360 * (o.turn ?? 0),
      a1: 360 * (o.turn ?? 0) + 360,
      ...(o.wrap ? { wrap: C.r } : {}),
      mat: o.mat ?? Mat.Trim,
      skin,
      deco: true,
    });
  const box = (
    a: number,
    r: number,
    y: number,
    s: P3,
    skin: string,
    o: { u?: number; tilt?: P2; tint?: string } = {},
  ) => {
    const u = o.u ?? 0,
      [x, , z] = pol(r, a, y);
    out.push({
      t: "box",
      p: [x + dm.cos(a * RAD) * u, y, z - dm.sin(a * RAD) * u],
      s,
      yaw: a,
      ...(o.tilt ? { tilt: o.tilt } : {}),
      ...(o.tint ? { tint: o.tint } : {}),
      mat: Mat.Rail,
      skin,
      deco: true,
    });
  };
  /** Something round lying on the vessel's side: profile (radius, how far out). */
  const boss = (a: number, r: number, y: number, prof: P2[], skin: string, seg = 16, mat = Mat.Trim, tint?: string) =>
    out.push({
      t: "lathe",
      p: pol(r, a, y),
      prof,
      seg,
      yaw: a,
      tilt: [90, 0],
      mat,
      skin,
      ...(tint ? { tint } : {}),
      deco: true,
    });

  // ── the vessel ──
  ring(
    [
      [C.shield.r, C.shield.y0],
      [C.shield.r, C.shield.y1],
    ],
    "core shield",
    { wrap: true },
  );
  C.strakes.forEach((s, i) =>
    ring(
      [
        [s.r - 0.06, s.y0],
        [s.r, s.y0],
        [s.r, s.y1],
        [s.r - 0.06, s.y1],
      ],
      "core plate",
      { yaw: s.yaw, wrap: true, turn: i + 1 },
    ),
  );
  ring(
    [
      [C.r, 6],
      [C.head.r, C.head.y0],
    ],
    "core plate",
    { wrap: true, turn: 7, yaw: 4 },
  );
  ring(
    [
      [C.head.r, C.head.y0],
      [C.head.r + 0.12, C.head.y0],
      [C.head.r + 0.12, C.head.y0 + 0.22],
      [C.head.r, C.head.y0 + 0.26],
      [C.head.r, C.head.y1],
    ],
    "core steel",
  );
  // the closures: two flanges face to face with the joint between them, studs right through
  const flange = (y: number, r0: number, r: number, h: number) => {
    ring(
      [
        [r0, y - h - 0.05],
        [r, y - h],
        [r, y - 0.03],
        [r - 0.07, y - 0.03],
        [r - 0.07, y + 0.03],
        [r, y + 0.03],
        [r, y + h],
        [r0, y + h + 0.05],
      ],
      "core steel",
    );
  };
  flange(1.7, C.r - 0.02, 5.44, 0.24);
  flange(-7.4, C.r - 0.02, 5.98, 0.42);
  for (let i = 0; i < 40; i++) box(i * 9 + 4.5, 5.27, 1.7, [0.13, 0.74, 0.13], "core stud");
  for (let i = 0; i < 30; i++) box(i * 12 + 3, 5.7, -7.4, [0.2, 1.2, 0.2], "core stud");
  // a stiffening ring under the flare
  ring(
    [
      [C.r, 5.62],
      [5.3, 5.66],
      [5.3, 5.84],
      [C.r, 5.88],
    ],
    "core steel",
  );

  // ── ribs over the seams, where nothing else stands ──
  const busy: [number, number][] = [
    ...C.ladders.map((l): [number, number] => [l.a, 7.5]),
    [C.tray, 7],
    ...[0, 180].flatMap((a) =>
      C.pipes.map(([x, r]): [number, number] => [a + x / 5.4 / RAD, 3 + (r / 5.4 / RAD) * 1.2]),
    ),
  ];
  const rib = (a: number, y0: number, y1: number, keep: [number, number][] = []) => {
    if ([...busy, ...keep].some(([b, w]) => apart(a, b) < w)) return;
    out.push(
      web(
        a,
        [
          [4.95, y0],
          [5.3, y0 + 0.25],
          [5.3, y1 - 0.25],
          [4.95, y1],
        ],
        0.09,
        "core steel",
      ),
    );
  };
  // (none where the names are painted)
  for (let i = 0; i < 20; i++)
    rib(i * 18 + 9, 2.0, 5.6, [
      [130, 27],
      [283, 20],
    ]);
  for (let i = 0; i < 10; i++)
    rib(i * 36 + 18 + 22, -1.45, 1.4, [
      [C.hatch.a, 16],
      [C.handhole.a, 9],
    ]);
  for (let i = 0; i < 10; i++)
    rib(i * 36 + 18, -4.4, -1.5, [[C.door.a, 12], ...C.ports.map(([a]): [number, number] => [a, 6])]);
  // gussets under the flare
  for (let i = 0; i < 20; i++)
    out.push(
      web(
        i * 18,
        [
          [4.95, 5.0],
          [5.18, 5.0],
          [6.45, 7.05],
          [6.52, 7.55],
          [4.95, 5.98],
        ],
        0.1,
        "core steel",
      ),
    );

  // ── what it carries: brackets with a bearing on each under the platform's corners and the bridges' girders ──
  const under = ay - 1.2;
  const arm = (a: number, u: number, r1: number) => {
    const r0 = Math.sqrt(C.head.r * C.head.r - u * u) - 0.1;
    out.push(
      web(
        a,
        [
          [r0, 6.95],
          [r0 + 0.5, 6.95],
          [r1, 8.12],
          [r1, 8.5],
          [r0, 8.5],
        ],
        0.34,
        "core bracket",
        u,
      ),
    );
    // (the shoe, the rubber under it, the plate let into the slab)
    box(a, r1 - 0.42, 8.55, [0.9, 0.1, 0.9], "core steel", { u });
    box(a, r1 - 0.42, 8.66, [0.7, 0.12, 0.7], "core cable", { u, tint: "#242424" });
    box(a, r1 - 0.42, under - 0.04, [1.0, 0.1, 1.0], "core steel", { u });
  };
  for (const a of [0, 90, 180, 270]) for (const u of [-3, 3]) arm(a, u, 9.3);
  for (const a of [45, 135, 225, 315]) arm(a, 0, 9.0);

  // ── the service gallery round the lower closure's upper side ──
  const G = C.gallery;
  ring(
    [
      [C.r, G.y - 0.22],
      [G.r, G.y - 0.22],
      [G.r, G.y + 0.1],
      [G.r - 0.06, G.y + 0.1],
      [G.r - 0.06, G.y],
    ],
    "core steel",
  );
  ring(
    [
      [G.r - 0.06, G.y],
      [C.r, G.y],
    ],
    "core grating",
    { mat: Mat.Deck },
  );
  for (let i = 0; i < 12; i++)
    out.push(
      web(
        i * 30 + 15,
        [
          [4.95, G.y - 1.5],
          [5.15, G.y - 1.5],
          [G.r - 0.1, G.y - 0.45],
          [G.r - 0.1, G.y - 0.22],
          [4.95, G.y - 0.22],
        ],
        0.1,
        "core steel",
      ),
    );

  // ── hatches, the gallery's door, the ports ──
  const cover = (a: number, y: number, r: number, bolts: number) => {
    boss(
      a,
      4.8,
      y,
      [
        [r + 0.14, 0],
        [r + 0.14, 0.3],
        [r, 0.34],
        [r, 0.42],
        [r * 0.82, 0.5],
        [0, 0.58],
      ],
      "core hatch",
      20,
      Mat.Trim,
      "#c08a3c",
    );
    for (let i = 0; i < bolts; i++) {
      const t = ((i + 0.5) / bolts) * Math.PI * 2;
      box(a, 5.17, y + dm.sin(t) * (r + 0.02), [0.1, 0.1, 0.16], "core stud", { u: dm.cos(t) * (r + 0.02) });
    }
  };
  cover(C.hatch.a, C.hatch.y, C.hatch.r, 14);
  cover(C.handhole.a, C.handhole.y, C.handhole.r, 8);
  // (the big one swings on a davit)
  box(C.hatch.a, 5.3, C.hatch.y, [0.16, 2.0, 0.16], "core steel", { u: -C.hatch.r - 0.32 });
  box(C.hatch.a, 5.42, C.hatch.y + 0.55, [1.5, 0.14, 0.14], "core steel", { u: -C.hatch.r * 0.42 });
  box(C.hatch.a, 5.42, C.hatch.y - 0.55, [1.5, 0.14, 0.14], "core steel", { u: -C.hatch.r * 0.42 });
  const D = C.door;
  box(D.a, 5.02, D.y + 1.1, [1.5, 2.36, 0.24], "core steel");
  box(D.a, 5.13, D.y + 1.08, [1.1, 2.0, 0.12], "core hatch", { tint: "#7f958c" });
  boss(D.a, 5.18, D.y + 1.1, wheel(0.24), "core valve", 12);
  for (const [a, y, r] of C.ports) {
    boss(
      a,
      r - 0.08,
      y,
      [
        [0.46, 0],
        [0.46, 0.2],
        [0.34, 0.24],
        [0.3, 0.14],
      ],
      "core steel",
      14,
    );
    boss(
      a,
      r - 0.08,
      y,
      [
        [0.31, 0.13],
        [0, 0.13],
      ],
      "core port",
      14,
      Mat.Glow,
    );
    box(a, r + 0.13, y, [0.05, 0.66, 0.05], "core steel");
    box(a, r + 0.13, y, [0.66, 0.05, 0.05], "core steel");
  }
  for (const [a, y] of C.lamps) box(a, 5.14, y, [0.5, 0.2, 0.26], "core steel");

  // ── ladders in their cages ──
  for (const { a, y0, y1 } of C.ladders) {
    const r = y1 < -4 ? 5.62 : 5.5,
      mid = (y0 + y1) / 2,
      h = y1 - y0;
    for (const u of [-0.26, 0.26]) box(a, r, mid, [0.06, h, 0.09], "core ladder", { u });
    for (let y = y0 + 0.3; y < y1; y += 0.42) box(a, r, y, [0.52, 0.05, 0.05], "core ladder");
    for (let y = y0 + 2.4; y < y1 + 0.1; y += 1.5) {
      box(a, r + 0.7, y, [0.62, 0.07, 0.04], "core ladder");
      for (const s of [-1, 1]) box(a, r + 0.36, y, [0.04, 0.07, 0.76], "core ladder", { u: s * 0.36 });
      for (const s of [-1, 1]) box(a, r - 0.25, y, [0.06, 0.06, 0.5], "core ladder", { u: s * 0.26 });
    }
    const c0 = y0 + 2.4;
    for (const [u, dr] of [
      [-0.36, 0.36],
      [0.36, 0.36],
      [0, 0.72],
    ])
      box(a, r + dr, (c0 + y1) / 2, [0.04, y1 - c0, 0.04], "core ladder", { u });
  }

  // ── the cable tray: side rails, rungs, cables of several sizes ──
  {
    const a = C.tray,
      r = 5.68,
      y0 = -19.4,
      y1 = 5.5,
      mid = (y0 + y1) / 2,
      h = y1 - y0;
    for (const u of [-0.42, 0.42]) box(a, r, mid, [0.05, h, 0.16], "core ladder", { u });
    for (let y = y0 + 0.5; y < y1; y += 1.7) {
      box(a, r - 0.02, y, [0.84, 0.08, 0.05], "core ladder");
      if (Math.abs(y + 7.4) > 1) box(a, 5.35, y, [0.5, 0.1, 0.62], "core steel");
    }
    [
      [-0.31, 0.055, "#1c1c1e", 0],
      [-0.17, 0.08, "#26262a", 0],
      [0.0, 0.06, "#7a2c18", 1.4],
      [0.13, 0.05, "#1c1c1e", 0.5],
      [0.27, 0.075, "#2c3036", 0],
    ].forEach(([u, cr, tint, less]) => {
      const [x, , z] = pol(r + 0.05 + (cr as number), a, 0);
      const dx = dm.cos(a * RAD) * (u as number),
        dz = -dm.sin(a * RAD) * (u as number);
      out.push({
        t: "cyl",
        p: [x + dx, y0, z + dz],
        r: cr as number,
        h: h - (less as number),
        seg: 6,
        mat: Mat.Rail,
        tint: tint as string,
        skin: "core cable",
        deco: true,
      });
    });
    // the junction box they end in
    box(a, 5.5, 4.9, [1.1, 0.9, 0.5], "core hatch", { tint: "#8a9298" });
  }

  // ── the coolant standpipes: up the vessel, out under the north and south bridges, down along the ramp's underside into
  // its solid foot (the mains go on under the yard to the pump houses) ──
  const run = (r0: number) => {
    const p: [number, number][] = [
      [7.1, 6.75],
      [9.4, 8.02 - r0],
      [31.4, 8.02 - r0],
    ];
    for (let r = 33.5; r < 47; r += 2.2) p.push([r, ay * profile("ease", (60 - r) / 28) - 0.86 - r0 * 1.2]);
    return p;
  };
  for (const a of [0, 180]) {
    const loc: Prim[] = [];
    for (const [x, r, tint] of C.pipes) {
      const z = Math.sqrt(5.52 * 5.52 - x * x);
      const pipe = (p: Prim) => loc.push({ ...p, mat: Mat.Rail, tint, skin: "core pipe", deco: true } as Prim);
      pipe({ t: "cyl", p: [x, -41.8, z], r, h: 46.9, seg: 12 });
      pipe({
        t: "sweep",
        path: [[x, 5.0, z - 0.02], ...run(r).map(([q, y]): P3 => [x, y, q])],
        prof: circleProf(r, 0, 0, 12),
        shut: true,
      });
      // couplings at uneven heights, clamps to the vessel, hangers under the bridge
      for (const y of [-16.2, -9.3, -3.1, 0.5, 4.3].map((v) => v + x * 0.35))
        loc.push({
          t: "cyl",
          p: [x, y, z],
          r: r + 0.1,
          h: 0.2,
          seg: 12,
          mat: Mat.Trim,
          skin: "core steel",
          deco: true,
        });
      for (const q of [12.8, 18.6, 24.4, 30.2])
        loc.push({
          t: "box",
          p: [x, 8.02 - r, q],
          s: [r * 2 + 0.12, r * 2 + 0.12, 0.12],
          mat: Mat.Rail,
          skin: "core steel",
          deco: true,
        });
    }
    for (const y of [-18, -12.5, -5.9, -0.6, 3.4])
      loc.push({ t: "box", p: [-1.05, y, 5.2], s: [1.7, 0.16, 0.34], mat: Mat.Rail, skin: "core steel", deco: true });
    // (the collar where they go into the ramp's foot)
    loc.push({
      t: "box",
      p: [-1.05, 3.85, 45.95],
      s: [1.9, 1.1, 0.3],
      mat: Mat.Rail,
      skin: "core steel",
      deco: true,
    });
    // the main's valve, its wheel toward whoever stands on the rim
    const [vx, vr] = C.pipes[0],
      vz = Math.sqrt(5.52 * 5.52 - vx * vx);
    loc.push(
      {
        t: "box",
        p: [vx, 2.62, vz],
        s: [vr * 2 + 0.26, 0.62, vr * 2 + 0.2],
        mat: Mat.Rail,
        skin: "core valve",
        deco: true,
      },
      { t: "box", p: [vx, 2.62, vz + 0.6], s: [0.12, 0.12, 0.5], mat: Mat.Rail, skin: "core steel", deco: true },
      {
        t: "lathe",
        p: [vx, 2.62, vz + 0.8],
        prof: wheel(0.42),
        seg: 14,
        tilt: [90, 0],
        mat: Mat.Trim,
        skin: "core valve",
        deco: true,
      },
      { t: "box", p: [vx, 2.62, vz + 0.84], s: [0.8, 0.06, 0.05], mat: Mat.Rail, skin: "core valve", deco: true },
      { t: "box", p: [vx, 2.62, vz + 0.84], s: [0.06, 0.8, 0.05], mat: Mat.Rail, skin: "core valve", deco: true },
    );
    out.push(...xf(loc, 0, 0, 0, a));
  }
  return named("reactor", out);
}

/** A hand wheel's rim, r out: a square section. */
const wheel = (r: number): P2[] => [
  [r - 0.07, 0.08],
  [r - 0.07, 0],
  [r, 0],
  [r, 0.08],
  [r - 0.07, 0.08],
];

/** Under a bridge (local: it runs out along +z from the apex): floor beams between its trusses, a plate and a shoe at the
 * ends of the raked struts. */
export function bridgeSteel(ay: number): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < 8; i++)
    out.push({ t: "box", p: [0, ay - 1.34, 10.9 + i * 2.8], s: [9.6, 0.3, 0.26], mat: Mat.Rail, deco: true });
  const parts: Prim[] = [];
  for (const x of [-3.5, 3.5]) {
    parts.push({ t: "box", p: [x, ay - 1.62, 13.35], s: [0.88, 0.86, 1.7], mat: Mat.Rail, deco: true });
    parts.push({ t: "box", p: [x, -2.9, 21.55], s: [1.3, 1.5, 0.7], mat: Mat.Rail, deco: true });
  }
  return [...skinned("bridge", out), ...skinned("gusset", parts)];
}
