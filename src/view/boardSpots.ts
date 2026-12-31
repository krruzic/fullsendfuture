// Where an arena's billboards go (src/view/billboards.ts draws them): candidates per arena, checked against the whole
// layout, collision and deco. Pure (no three.js): it runs in the arena worker (src/view/arenaGeo.ts).
import { fenceOf, Mat, type Arena, type ArenaDef, type Prim } from "../sim/arena.ts";
import { CollisionWorld } from "../sim/collide.ts";

export type Kind = "wide" | "square" | "tall" | "logo";
export interface Board {
  /** Bottom centre of the face. */
  p: [number, number, number];
  /** Facing direction in degrees (0 = the face looks toward +z). */
  yaw: number;
  w: number;
  h: number;
  kind: Kind;
  /** 0 = lit by the scene only, 1 = fully backlit (blooms). */
  lit: number;
  /** Frame depth behind the face (0: flat on a wall). */
  frame?: number;
  /** Pole / legs down to this height. */
  legs?: number;
  tag?: "band" | "panel" | "roof" | "pole";
  /** A banner standing off a wall on its frame, edge on to it, higher than a car gets: may hang inside the play
   * space as long as nothing passes through it. */
  blade?: boolean;
  /** Flush on a wall: a steel surround this far out from it, so that it reads as a panel of the wall (m). */
  trim?: number;
}

/**
 * Signage is an accent (docs/style.md): the Stadium keeps a sponsor band above its walls, the city arenas a few
 * rooftop frames and highway poles, the rest a handful of wall panels; most are printed (unlit), a few backlit.
 */
const ACCENTS: Record<string, { band: boolean; panels: number; roofs: number; poles: number }> = {
  stadium: { band: true, panels: 16, roofs: 0, poles: 0 },
  downtown: { band: false, panels: 0, roofs: 4, poles: 0 },
  roadkill: { band: false, panels: 2, roofs: 3, poles: 4 },
  plaza: { band: false, panels: 3, roofs: 1, poles: 0 },
  // (a stone hall: its walls carry banners, no printed sponsor panels)
  dungeon: { band: false, panels: 0, roofs: 0, poles: 0 },
  // (it has its own posters)
  station: { band: false, panels: 0, roofs: 0, poles: 0 },
  // (the station's long walls are rows of modules with their own windows and numbers)
  tundra: { band: false, panels: 0, roofs: 0, poles: 0 },
};
const NO_ACCENTS = { band: false, panels: 3, roofs: 0, poles: 0 };

/** Billboard spots for an arena (deterministic), only those that fit the layout (boardFits); `extra`: boards
 * that belong to the dressing (src/view/arenaPrep.ts): the Stadium's ribbon, the ones out in the surroundings. */
export function placeBoards(def: ArenaDef, extra: { ribbon: Board[]; around: Board[] }, fit: Layout): Board[] {
  const acc = ACCENTS[def.name] ?? NO_ACCENTS;
  const all = placeAll(def, acc.band ? extra.ribbon : null, fit).filter((b) => boardFits(b, fit));
  const pick = (list: Board[], n: number) =>
    n <= 0 ? [] : list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
  const band = all.filter((b) => b.tag === "band");
  return [
    ...band,
    ...pick(
      all.filter((b) => b.tag === "panel"),
      acc.panels,
    ),
    ...pick(
      all.filter((b) => b.tag === "roof"),
      acc.roofs,
    ),
    ...pick(
      all.filter((b) => b.tag === "pole"),
      acc.poles,
    ),
    ...extra.around.filter((b) => boardFits(b, fit)),
  ];
}

/** What a board is checked against: the air fence (the play space, as test/surround.ts) and every arena triangle
 * (collision and deco). */
export interface Layout {
  fence: ReturnType<typeof fenceOf>;
  world: CollisionWorld;
}
export const layoutOf = (arena: Arena): Layout => ({
  fence: fenceOf(arena.def),
  world: new CollisionWorld(arena.tris),
});
type P3 = [number, number, number];
const inPlay = (f: Layout["fence"], p: P3) =>
  !!f &&
  ("r" in f ? Math.hypot(p[0], p[2]) < f.r - 0.05 : Math.abs(p[0]) < f.hx - 0.05 && Math.abs(p[2]) < f.hz - 0.05);
/** Points on the board's face (s, t in -1..1 x 0..1, n metres in front), its frame's back and its legs. */
function boardFrame(bd: Board) {
  const a = (bd.yaw * Math.PI) / 180;
  const n: P3 = [Math.sin(a), 0, Math.cos(a)],
    r: P3 = [Math.cos(a), 0, -Math.sin(a)];
  const at = (s: number, t: number, f: number): P3 => [
    bd.p[0] + r[0] * (bd.w / 2) * s + n[0] * f,
    bd.p[1] + bd.h * t,
    bd.p[2] + r[2] * (bd.w / 2) * s + n[2] * f,
  ];
  return { n, at };
}
/**
 * Does a board fit the layout? A flat one (no frame, no legs) is a print on a wall: inside the play space only if it
 * lies flush on a vertical surface over its whole face. Anything framed or on legs stands outside the play space
 * (never on a roof, deck or road a car can reach) and none of its face, frame or legs passes through geometry.
 */
export function boardFits(bd: Board, L: Layout): boolean {
  const { n, at } = boardFrame(bd);
  const flat = !bd.frame && !bd.legs;
  const grid: [number, number][] = [];
  for (const s of [-0.97, -0.5, 0, 0.5, 0.97]) for (const t of [0.03, 0.5, 0.97]) grid.push([s, t]);
  const inside = grid.some(([s, t]) => inPlay(L.fence, at(s, t, 0)));
  if (flat) {
    if (!inside) return true;
    // flush: a wall right behind every sample (within 0.45 m of the face), facing the board
    return grid.every(([s, t]) => {
      const o = at(s, t, 0.3);
      const h = L.world.raycast({ x: o[0], y: o[1], z: o[2] }, { x: -n[0], y: 0, z: -n[2] }, 0.75, true);
      return !!h && h.t > 0.1 && h.normal.x * n[0] + h.normal.z * n[2] > 0.7;
    });
  }
  if (inside && !bd.blade) return false;
  const d = bd.frame ?? 0;
  const pts: P3[] = grid.map(([s, t]) => at(s, t, -d));
  // legs: down from the board's foot to the ground, behind the face
  const legs = bd.legs ? (bd.w > 8 ? [-0.6, 0.6] : [0]) : [];
  for (const s of legs) {
    const top = at(s, 0, -d);
    for (let k = 1; k <= 8; k++) pts.push([top[0], top[1] - (bd.legs! - 0.1) * (k / 8), top[2]]);
  }
  if (!bd.blade && pts.some((p) => inPlay(L.fence, p))) return false;
  // nothing passes through: the face's edges and diagonals, the frame's depth, each leg, as segments both ways
  const segs: [P3, P3][] = [
    [at(-0.97, 0.03, 0.05), at(0.97, 0.03, 0.05)],
    [at(-0.97, 0.97, 0.05), at(0.97, 0.97, 0.05)],
    [at(-0.97, 0.03, 0.05), at(-0.97, 0.97, 0.05)],
    [at(0.97, 0.03, 0.05), at(0.97, 0.97, 0.05)],
    [at(-0.97, 0.03, 0.05), at(0.97, 0.97, 0.05)],
    [at(0.97, 0.03, 0.05), at(-0.97, 0.97, 0.05)],
  ];
  if (d > 0) for (const [s, t] of grid) segs.push([at(s, t, 0.05), at(s, t, -d)]);
  for (const s of legs) {
    const top = at(s, 0, -d);
    segs.push([top, [top[0], top[1] - bd.legs! + 0.15, top[2]]]);
  }
  for (const [p, q] of segs)
    for (const [o, e] of [
      [p, q],
      [q, p],
    ]) {
      const v = { x: e[0] - o[0], y: e[1] - o[1], z: e[2] - o[2] };
      const len = Math.hypot(v.x, v.y, v.z);
      if (len < 1e-3) continue;
      if (L.world.raycast({ x: o[0], y: o[1], z: o[2] }, { x: v.x / len, y: v.y / len, z: v.z / len }, len, true))
        return false;
    }
  return true;
}

/** `ribbon`: the boards of the band beside the ones along the walls (null: no band here). */
function placeAll(def: ArenaDef, ribbon: Board[] | null, fit: Layout): Board[] {
  const out: Board[] = [];
  /** A wall panel: the first of a few nudged / smaller variants that lies flush (clear of ribs, copings, decks). */
  const panelAt = (p: (k: number) => P3, yaw: number, w: number, h: number, kind: Kind, trim?: number) => {
    for (const sc of [1, 0.75, 0.55])
      for (const k of [0, 1, -1, 2, -2]) {
        const bd: Board = {
          p: p(k),
          yaw,
          w: w * sc,
          h: h * sc,
          kind,
          lit: trim ? 0.35 : 0,
          tag: "panel",
          ...(trim ? { trim } : {}),
        };
        if (h * sc + 1.5 < wallH && boardFits(bd, fit)) return out.push(bd);
      }
  };
  const b = def.boards;
  const name = def.name;
  const wallH = b?.y ?? 10;
  // grandstand band along the top of the walls: wide boards
  if (b && b.band !== false && ribbon) {
    const H = b.h ?? 6;
    if (b.r) {
      const n = Math.max(8, Math.round((2 * Math.PI * b.r) / (H * 4.2)));
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        const w = 2 * b.r * Math.sin(Math.PI / n) - 0.4;
        out.push({
          p: [Math.sin(a) * b.r, b.y, Math.cos(a) * b.r],
          yaw: deg(a) + 180,
          w,
          h: H,
          kind: "wide",
          // (its row of lamps is on from dusk)
          lit: 0.4,
          tag: "band",
        });
      }
    } else {
      const hx = b.hx ?? 100,
        hz = b.hz ?? 100;
      const side = (ax: number, az: number, bx: number, bz: number, yaw: number) => {
        const L = Math.hypot(bx - ax, bz - az);
        const m = Math.max(1, Math.round(L / (H * 4.2)));
        for (let i = 0; i < m; i++) {
          const t = (i + 0.5) / m;
          out.push({
            p: [ax + (bx - ax) * t, b.y, az + (bz - az) * t],
            yaw,
            w: L / m - 0.6,
            h: H,
            kind: "wide",
            lit: 0.12,
            tag: "band",
          });
        }
      };
      side(-hx, -hz, hx, -hz, 0);
      side(hx, -hz, hx, hz, -90);
      side(hx, hz, -hx, hz, 180);
      side(-hx, hz, -hx, -hz, 90);
    }
  }
  if (ribbon) out.push(...ribbon);
  // wall panels at eye height on the perimeter: squares, talls and logos, alternating
  const panel = (i: number): [Kind, number, number] =>
    i % 3 === 0 ? ["square", 5, 5] : i % 3 === 1 ? ["tall", 2.4, 7.2] : ["wide", 12, 3];
  if (b?.r) {
    const segs = 32;
    for (let i = 0; i < segs; i += 2) {
      const a = (i / segs) * Math.PI * 2;
      const own = name === "stadium";
      // (the Stadium's: a board between a rib, in the middle of its segment, and the wall's next corner, over bumper
      // height, in a steel surround)
      const [kind, w, h]: [Kind, number, number] = own ? ["wide", 9, 2.15] : panel(i / 2);
      const r = b.r - 3.12;
      // nudged along the wall segment (its face is flat over ~2 r tan(pi / segs))
      const tx = Math.cos(a),
        tz = -Math.sin(a);
      const on = (k: number) => (own ? 5.6 : k * 3);
      panelAt(
        (k) => [Math.sin(a) * r + tx * on(k), own ? 4.7 : 1.5, Math.cos(a) * r + tz * on(k)],
        deg(a) + 180,
        w,
        h,
        kind,
        own ? 0.09 : undefined,
      );
    }
  } else if (b) {
    const hx = (b.hx ?? 100) - 1.06,
      hz = (b.hz ?? 100) - 1.06;
    let k = 0;
    const along = (ax: number, az: number, bx: number, bz: number, yaw: number) => {
      const L = Math.hypot(bx - ax, bz - az);
      const m = Math.floor(L / 34);
      // Plaza's wall has a rib every 14 m: its panels sit in the bays between them (and are nudged by whole bays)
      const bay = name === "plaza" ? 14 : 0;
      for (let i = 0; i < m; i++) {
        let t = (i + 0.5) / m;
        if (bay) t = (Math.round((L * t - L / 2 - bay / 2) / bay) * bay + bay / 2 + L / 2) / L;
        const [kind, w, h] = panel(k++);
        const ux = (bx - ax) / L,
          uz = (bz - az) / L;
        const step = bay || 6;
        panelAt((j) => [ax + (bx - ax) * t + ux * j * step, 1.5, az + (bz - az) * t + uz * j * step], yaw, w, h, kind);
      }
    };
    along(-hx, -hz, hx, -hz, 0);
    along(hx, -hz, hx, hz, -90);
    along(hx, hz, -hx, hz, 180);
    along(-hx, hz, -hx, -hz, 90);
  }
  // rooftop frames on tall buildings, facing the arena centre; tall ads on the street faces
  for (const p of def.prims) {
    if (!isBuilding(p)) continue;
    const [x, y, z] = p.p;
    const [w, h, d] = p.s;
    const top = y + h / 2;
    if (top < 7) continue;
    const toC = Math.atan2(-x, -z);
    const yaw = Math.round(deg(toC) / 90) * 90;
    const a = (yaw * Math.PI) / 180;
    const half = Math.abs(Math.sin(a)) > 0.5 ? w / 2 : d / 2;
    const span = Math.abs(Math.sin(a)) > 0.5 ? d : w;
    const bw = Math.min(span - 2, 18);
    if (bw > 6)
      out.push({
        p: [x + Math.sin(a) * (half - 2), top + 2, z + Math.cos(a) * (half - 2)],
        yaw,
        w: bw,
        h: bw / 4,
        kind: "wide",
        lit: 0.7,
        frame: 0.5,
        legs: top,
        tag: "roof",
      });
    if (h > 12 && name === "downtown") {
      // a blade banner (two faces back to back) standing off the pier nearest the middle of the face, above the
      // shop row: the flat one hung across the windows
      const n = Math.max(1, Math.floor(span / 6.25 + 0.5));
      const along = n % 2 ? span / n / 2 : 0;
      const bw = 2.2,
        bh = 6.6,
        out0 = half + 0.45 + bw / 2;
      const cx = x + Math.sin(a) * out0 + Math.cos(a) * along,
        cz = z + Math.cos(a) * out0 - Math.sin(a) * along;
      for (const s of [-1, 1]) {
        const ya = yaw + s * 90,
          an = (ya * Math.PI) / 180;
        out.push({
          p: [cx + Math.sin(an) * 0.07, y - h / 2 + 6.4, cz + Math.cos(an) * 0.07],
          yaw: ya,
          w: bw,
          h: bh,
          kind: "tall",
          lit: 0.6,
          frame: 0.07,
          blade: true,
          tag: "roof",
        });
      }
    } else if (h > 12 && name === "plaza") {
      // a framed light box standing off the curtain wall, clear of its pilasters, over the string course and the canopy.
      // (a print 10 cm off the glass flickered with it: the curtain wall is drawn with a depth offset that grows with the
      // slant it is seen at, and its lit windows came through)
      out.push({
        p: [x + Math.sin(a) * (half + 0.75), 11, z + Math.cos(a) * (half + 0.75)],
        yaw,
        w: 4,
        h: 12,
        kind: "tall",
        lit: 0.5,
        frame: 0.4,
        blade: true,
        tag: "roof",
      });
    } else if (h > 12 && name === "roadkill") {
      const hh = Math.min(h - 6, 12);
      out.push({
        p: [x + Math.sin(a) * (half + 0.08), y - h / 2 + 4, z + Math.cos(a) * (half + 0.08)],
        yaw,
        w: hh / 3,
        h: hh,
        kind: "tall",
        lit: 0.5,
        tag: "roof",
      });
    }
  }
  // Road Kill: billboards on poles behind the walls (highway style)
  if (name === "roadkill" && b?.hx) {
    const H = b.hx + 10;
    for (let i = -2; i <= 2; i++)
      for (const [yaw, sx, sz] of [
        [0, 1, -1],
        [180, 1, 1],
        [90, -1, 1],
        [-90, 1, 1],
      ] as const) {
        const t = i * 60 + 30 * (yaw === 0 || yaw === 180 ? 1 : 0);
        // (a board faces the arena: the one looking +x stands behind the west wall)
        const px = yaw === 0 || yaw === 180 ? t * sx : yaw === 90 ? -H : H;
        const pz = yaw === 0 || yaw === 180 ? sz * H : t;
        out.push({
          p: [px, wallH + 4, pz],
          yaw,
          w: 22,
          h: 5.5,
          kind: "wide",
          lit: 0.8,
          frame: 0.6,
          legs: wallH + 4 + 30,
          tag: "pole",
        });
      }
  }
  return out;
}

const deg = (r: number) => (r * 180) / Math.PI;
function isBuilding(p: Prim): p is Extract<Prim, { t: "box" }> {
  return p.t === "box" && p.mat === Mat.Metal && !p.yaw && p.s[1] > 5 && p.s[0] >= 10 && p.s[2] >= 10;
}
