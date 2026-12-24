// Sponsor billboards (brands.md): made-up brands' ads from one KTX2 atlas (tools/ads.py, data/ads.json), placed
// per arena (grandstand bands, wall panels, rooftop frames, poles behind the walls; some lit). Boards are one draw,
// their steel frames / poles another. Nothing here collides: everything sits on walls, roofs or outside them.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import ads from "../../data/ads.json" with { type: "json" };
import { buildArena, fenceOf, Mat, type ArenaDef, type Prim } from "../sim/arena.ts";
import { CollisionWorld } from "../sim/collide.ts";
import { dropKtx, loadKtx } from "./arenaTextures.ts";
import { stadiumFascia } from "./stadium.ts";
import { surroundBoards } from "./surround.ts";

type Kind = "wide" | "square" | "tall" | "logo";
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
}

const BRANDS = Object.values(ads.brands) as Record<Kind, number[]>[];

/**
 * Signage is an accent (docs/style.md): the Stadium keeps a sponsor band above its walls, the city arenas a few
 * rooftop frames and highway poles, the rest a handful of wall panels; most are printed (unlit), a few backlit.
 */
const ACCENTS: Record<string, { band: boolean; panels: number; roofs: number; poles: number }> = {
  stadium: { band: true, panels: 4, roofs: 0, poles: 0 },
  downtown: { band: false, panels: 0, roofs: 4, poles: 0 },
  roadkill: { band: false, panels: 2, roofs: 3, poles: 4 },
  plaza: { band: false, panels: 3, roofs: 1, poles: 0 },
  // (a stone hall: its walls carry banners, no printed sponsor panels)
  dungeon: { band: false, panels: 0, roofs: 0, poles: 0 },
};
const NO_ACCENTS = { band: false, panels: 3, roofs: 0, poles: 0 };

/** Billboard spots for an arena (deterministic), only those that fit the layout (boardFits). */
export function placeBoards(def: ArenaDef): Board[] {
  const acc = ACCENTS[def.name] ?? NO_ACCENTS;
  const fit = layoutOf(def);
  const all = placeAll(def, acc.band, fit).filter((b) => boardFits(b, fit));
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
    // out in the surroundings (src/view/surround.ts)
    ...surroundBoards(def.name).filter((b) => boardFits(b, fit)),
  ];
}

/** What a board is checked against: the air fence (the play space, as test/surround.ts) and every arena triangle
 * (collision and deco). */
export interface Layout {
  fence: ReturnType<typeof fenceOf>;
  world: CollisionWorld;
}
const LAYOUTS = new WeakMap<ArenaDef, Layout>();
export function layoutOf(def: ArenaDef): Layout {
  let l = LAYOUTS.get(def);
  if (!l) {
    const a = buildArena(def);
    l = { fence: fenceOf(def), world: new CollisionWorld(a.tris) };
    LAYOUTS.set(def, l);
  }
  return l;
}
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

function placeAll(def: ArenaDef, withBand: boolean, fit: Layout): Board[] {
  const out: Board[] = [];
  /** A wall panel: the first of a few nudged / smaller variants that lies flush (clear of ribs, copings, decks). */
  const panelAt = (p: (k: number) => P3, yaw: number, w: number, h: number, kind: Kind) => {
    for (const sc of [1, 0.75, 0.55])
      for (const k of [0, 1, -1, 2, -2]) {
        const bd: Board = { p: p(k), yaw, w: w * sc, h: h * sc, kind, lit: 0, tag: "panel" };
        if (h * sc + 1.5 < wallH && boardFits(bd, fit)) return out.push(bd);
      }
  };
  const b = def.boards;
  const name = def.name;
  const wallH = b?.y ?? 10;
  // grandstand band along the top of the walls: wide boards
  if (b && b.band !== false && withBand) {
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
          lit: 0.12,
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
  // the Stadium's LED ribbon along the upper tier's fascia (src/view/stadium.ts), backlit
  if (name === "stadium" && withBand)
    for (const f of stadiumFascia()) out.push({ ...f, kind: "wide", lit: 0.55, tag: "band" });
  // wall panels at eye height on the perimeter: squares, talls and logos, alternating
  const panel = (i: number): [Kind, number, number] =>
    i % 3 === 0 ? ["square", 5, 5] : i % 3 === 1 ? ["tall", 2.4, 7.2] : ["wide", 12, 3];
  if (b?.r) {
    const segs = 32;
    for (let i = 0; i < segs; i += 2) {
      const a = (i / segs) * Math.PI * 2;
      const [kind, w, h] = panel(i / 2);
      const r = b.r - 3.12;
      // nudged along the wall segment (its face is flat over ~2 r tan(pi / segs))
      const tx = Math.cos(a),
        tz = -Math.sin(a);
      panelAt((k) => [Math.sin(a) * r + tx * k * 3, 1.5, Math.cos(a) * r + tz * k * 3], deg(a) + 180, w, h, kind);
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
    } else if (h > 12 && (name === "roadkill" || name === "plaza")) {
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

let atlas: Promise<THREE.Texture> | null = null;

/** The boards (one draw) and their frames / poles (one draw). */
/** The ad atlas once makeBillboards has asked for it (dressing that shows ads of its own: Downtown's LED wall). */
export function adsAtlas(): Promise<THREE.Texture> | null {
  return atlas ?? null;
}

export function makeBillboards(
  boards: Board[],
  gl: THREE.WebGLRenderer,
  fog: THREE.Color,
  fogDensity: number,
): THREE.Group {
  const root = new THREE.Group();
  if (!boards.length) {
    // no boards here: the ad atlas (22 MB on the GPU) goes
    dropKtx((file) => file === "ads.ktx2");
    atlas = null;
    return root;
  }
  const pos: number[] = [],
    uv: number[] = [],
    lit: number[] = [];
  const frames: THREE.BufferGeometry[] = [];
  let k = 0;
  const pick: Record<Kind, number> = { wide: 0, square: 7, tall: 13, logo: 3 };
  for (const bd of boards) {
    const brand = BRANDS[(pick[bd.kind]++ * 11 + k++ * 0) % BRANDS.length];
    const r = brand[bd.kind] ?? brand.wide;
    const a = (bd.yaw * Math.PI) / 180;
    const fx = Math.sin(a),
      fz = Math.cos(a);
    const rx = fz,
      rz = -fx; // right along the face, seen from the front
    const [x, y, z] = bd.p;
    const off = (bd.frame ?? 0) > 0 ? 0.02 : 0.06;
    const c = [x + fx * off, y, z + fz * off];
    const hw = bd.w / 2;
    const P = (s: number, t: number) => [c[0] + rx * hw * s, c[1] + t * bd.h, c[2] + rz * hw * s];
    const v00 = P(-1, 0),
      v10 = P(1, 0),
      v11 = P(1, 1),
      v01 = P(-1, 1);
    pos.push(...v00, ...v10, ...v11, ...v00, ...v11, ...v01);
    const [u0, t0, u1, t1] = r;
    uv.push(u0, t1, u1, t1, u1, t0, u0, t1, u1, t0, u0, t0);
    for (let i = 0; i < 6; i++) lit.push(bd.lit);
    if (bd.frame) {
      const d = bd.frame;
      const g = new THREE.BoxGeometry(bd.w + 0.5, bd.h + 0.5, d);
      g.rotateY(a);
      g.translate(x - fx * d * 0.5, y + bd.h / 2, z - fz * d * 0.5);
      frames.push(g);
      if (bd.legs) {
        for (const s of bd.w > 8 ? [-0.3, 0.3] : [0]) {
          const lg = new THREE.BoxGeometry(0.5, bd.legs, 0.5);
          lg.translate(x - rx * bd.w * s - fx * d, y - bd.legs / 2, z - rz * bd.w * s - fz * d);
          frames.push(lg);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("aLit", new THREE.Float32BufferAttribute(lit, 1));
  const u = {
    map: { value: null as THREE.Texture | null },
    ready: { value: 0 },
    fogCol: { value: fog.clone().convertSRGBToLinear() },
    fogDensity: { value: fogDensity },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute float aLit; varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vUv = uv; vLit = aLit; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform float ready; uniform vec3 fogCol; uniform float fogDensity;
      varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vec4 t = ready > 0.5 ? texture2D(map, vUv) : vec4(0.1, 0.12, 0.2, 1.0);
        if (t.a < 0.5) discard;
        vec3 c = t.rgb * (0.13 + vLit * 0.9);
        gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD)), 1.0); }`,
  });
  root.add(new THREE.Mesh(geo, mat));
  if (frames.length) {
    const fg = mergeGeometries(frames.map((g) => g.toNonIndexed()));
    // galvanised steel; a floor of its own light (the arena's light is baked, the frame isn't), so the back of a
    // board reads as a steel frame, not a black slab
    root.add(
      new THREE.Mesh(
        fg,
        new THREE.MeshLambertMaterial({ color: "#8a9098", emissive: new THREE.Color("#1c2026").convertSRGBToLinear() }),
      ),
    );
  }
  atlas = loadKtx(gl, "ads.ktx2").then((t) => {
    // (an atlas: its cells don't wrap)
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });
  root.userData.loaded = atlas.then((t) => {
    u.map.value = t;
    u.ready.value = 1;
  });
  return root;
}
