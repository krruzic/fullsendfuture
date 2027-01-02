// Arenas as data: a list of primitives (boxes, ramps with a profile, cylinders, convex prisms, lathes, swept
// profiles), spawn points, weapon pickup spots and power-up spots. buildArena() turns the primitives into closed,
// outward-facing triangles. Solid primitives go to the collision world (src/sim/collide.ts) AND the renderer
// (src/view/arenaView.ts); `deco` ones are drawn and baked only (wall-base fillets, copings, railings, set-piece
// detail), `ghost` ones collide but aren't drawn (simple proxies under rich deco). Faces steeper than ~60 degrees
// are walls (no grip, wall sparks).
import * as dm from "./dmath.ts";
import { type Box, CollisionWorld, Surface } from "./collide.ts";
import { add, norm, qAxisAngle, qMul, qYaw, rot, type Quat, type V3 } from "./math.ts";
import type { OozePool } from "./arenas/ooze.ts";
import { SLIDE, SLIDE_GAP, type SlideDef } from "./slide.ts";
import type { TrainsDef } from "./trains.ts";
import type { PowerKind, WeaponKind } from "./tuning.ts";

/** Render material per face (the arena shader's looks; docs/style.md, data/textures.json). */
export const enum Mat {
  Floor = 0,
  Wall = 1,
  Ramp = 2,
  Metal = 3,
  Ice = 4,
  Glow = 5,
  Deck = 6,
  Brick = 7,
  /** Speed boost pad (Rush's arrow strips): chevrons point the push direction. */
  Boost = 8,
  /** Copings, kerbs, skirting, fillets, cornices. */
  Trim = 9,
  /** Supports, piers, buttresses, columns. */
  Struct = 10,
  /** Set-piece paint (containers, tanks, statues...). */
  Prop = 11,
  /** Set-piece second material. */
  Prop2 = 12,
  /** Railings, scaffolding, trusses, ladders. */
  Rail = 13,
  /** Awnings: striped canvas (coloured per shop by the renderer). */
  Canvas = 14,
  /** Painted sheet-metal canopies (the gas station's). */
  Canopy = 15,
}
export const MAT_COUNT = 16;

type Look = { mat?: Mat; topMat?: Mat };
type P3 = [number, number, number];
type P2 = [number, number];
/** deco: drawn and baked, no collision. ghost: collision only, not drawn. */
/** tint: albedo multiplier (hex) for this piece (painted containers, cars...). */
/** tag: the set piece it belongs to (tools/hitbox.ts groups and names props by it; no effect on the build). */
/** skin: which part of a structure it is ("cove", "leg", "fascia" ...; view only): the arena's textures.json gives parts
 * and set pieces (by tag) their own materials ("skins"). */
/** mover: part of the moving platform with this id (ArenaDef.lifts): collision only, at its rest position. */
type Flags = {
  deco?: boolean;
  ghost?: boolean;
  surf?: Surface;
  col?: string;
  tint?: string;
  tag?: string;
  skin?: string;
  /** Part of a bigger wall: its stones are counted, its grime laid, from this foot to this head (y), not from its own; its faces go
   * into the wall's chart (ArenaDef.packed). */
  courses?: [number, number];
  /** No snow drifts against its foot or creeps down from its top (it starts where the ground does, or hangs). */
  dry?: boolean;
  /** Pieces in a row with the same one share a light map chart (ArenaDef.packed): leaves, letters, a string of bulbs. */
  bundle?: string;
  mover?: string;
  /** View only: not a piece of the arena's mesh but one of the marker lamps src/view/edgeMarks.ts draws, its foot at the
   * box's p (s only says how big it is), its glass of the prim's tint. `wall`: bolted to a face that looks along the yaw;
   * `edge`: how far (m) the surface goes on toward the yaw (negative: and as far the other way; none: open ground);
   * `pool`: the reach of its light on the surface (0: none), which is `drop` m under its foot; `always`: lit by day too. */
  fixture?: {
    kind: "stud" | "marker" | "beacon" | "bar";
    wall?: boolean;
    size?: number;
    edge?: number;
    pool?: number;
    pulse?: boolean;
    drop?: number;
    always?: boolean;
  };
  /** With surf Launch (a boost ramp's strip): the speed (m/s) a crawling car leaves it at. With surf Pad: the speed the
   * strip pushes up to and no further (none: tuning boost.speed). */
  launch?: number;
};

export type Prim = Look &
  Flags &
  /** Box: centre p, size s (w, h, d), yaw in degrees; tilt [about x, about z] degrees before the yaw. */
  /** `pic`: what of its layer's picture each upright side shows, in the layer's metres (left, top, right, bottom; view only).
   * `flush` (deco): it stands with its back (local -z) in something: that side is left out. */
  (
    | { t: "box"; p: P3; s: P3; yaw?: number; tilt?: P2; pic?: [number, number, number, number]; flush?: boolean }
    /**
     * Ramp: base centre p (its low edge at local z = -d/2, rising toward +z), width w, length d, height h;
     * shape linear (wedge), kicker (steepening curve: launches), qpipe (quarter circle to near vertical),
     * hump (up and down), ease (s-curve: blends into the floor at the foot and into a deck at the top). `top` adds
     * a flat deck of that length after the rise.
     */
    | {
        t: "ramp";
        p: P3;
        w: number;
        d: number;
        h: number;
        shape?: "linear" | "kicker" | "qpipe" | "hump" | "ease";
        yaw?: number;
        top?: number;
        base?: number;
        /** Open underneath from u (0..1 of the rise) on: a slab `slab` m thick there instead of a solid wedge. */
        open?: { u: number; slab: number };
        /** The road unrolled into one lightmap chart instead of one per segment, so no segment shows an edge of its own
         * in the baked light (setting it moves the charts: the arena has to be baked again). */
        strip?: boolean;
        /** The same for its underside (`open`). */
        soffit?: boolean;
      }
    /** Cylinder (pillar): base centre p, radius r, height h. */
    | { t: "cyl"; p: P3; r: number; h: number; seg?: number }
    /**
     * Convex prism: footprint pts (local x, z; any winding) from y = p[1] up by h; the top is inset by `inset` m
     * (a frustum / pyramid when large) and its top edge chamfered by `bevel` m.
     */
    | { t: "poly"; p: P3; pts: P2[]; h: number; inset?: number; bevel?: number; yaw?: number; tilt?: P2 }
    /**
     * Lathe: profile points (r, y) revolved round the vertical axis at p, seg segments over a0..a1 degrees (default
     * the full turn). The face's outside is to the right walking along the profile (r right, y up): bottom to top
     * faces out, top to bottom faces in. Smooth normals except at creases.
     */
    | {
        t: "lathe";
        p: P3;
        prof: P2[];
        seg?: number;
        a0?: number;
        a1?: number;
        yaw?: number;
        tilt?: P2;
        /** Texture laid along the curve on every face, flat to upright, without a seam; metres round at this radius. */
        wrap?: number;
      }
    /**
     * Sweep: profile points (s, y) extruded along a path (world points; mitred corners). s is the horizontal offset
     * to the right of travel. The outside is to the right walking along the profile (s right, y up); a closed
     * profile (counter-clockwise) gets end caps on an open path.
     */
    | { t: "sweep"; path: P3[]; prof: P2[]; closed?: boolean; shut?: boolean }
    /**
     * A generated model (src/sim/arenas/models/, tools/blender/*_build.py) at p turned by yaw: part "draw" is its
     * drawn mesh (textured with the model's own albedo, a lightmap chart per uv island; make it deco), "col" its
     * collision mesh (make it ghost). `scale` stretches it per axis (local, before the turn); tilt as a box's.
     * `mark` (1..15, view only): which set of painted markings the arena's shader lays over it (Melee's containers).
     */
    | { t: "mesh"; p: P3; model: MeshModel; part: "draw" | "col"; yaw?: number; tilt?: P2; scale?: P3; mark?: number }
    /** Convex polyhedron: its faces as loops of local points (any winding; turned outward from the centroid). */
    | { t: "hull"; p: P3; faces: P3[][]; yaw?: number }
    /**
     * Patch: a smooth surface through a grid of local points (rows of equal length), facing up: graded ground (Tundra's
     * river banks). Only the surface: nothing under it. `round`: each row goes round a body and closes on its first point; the
     * surface looks out of it.
     */
    | { t: "patch"; p: P3; rows: P3[][]; yaw?: number; round?: boolean }
  );

/**
 * A generated model's meshes, little-endian base64: pos int16 mm, nrm int8 / 127, uv uint16 / 65535 (its texture,
 * public/models/arena/<tex>.webp), lm int16 / 500 m (lightmap chart coordinates), isl uint16 (the chart of each
 * triangle), idx uint16; colPos / colIdx the collision mesh.
 */
export interface MeshModel {
  tex: string;
  verts: number;
  tris: number;
  pos: string;
  nrm: string;
  uv: string;
  lm: string;
  isl: string;
  idx: string;
  colVerts: number;
  colTris: number;
  colPos: string;
  colIdx: string;
  /** In the release build the drawn arrays (pos .. idx) are empty here and in this file, one after the other
   * (tools/lib/meshsplit.ts); giveDrawn() must hand it over before anything reads them. */
  drawn?: { url: string; sizes: number[] };
}

export interface ArenaDef {
  /** Its ice is a road: the engine's pull holds on it (tuning ice.drive), steering and brakes slide as on any ice. */
  rink?: boolean;
  /** Pools that slide like ice, stick and burn (src/sim/arenas/ooze.ts, tuning `ooze`): this arena's ice is all theirs. */
  ooze?: OozePool[];
  name: string;
  prims: Prim[];
  spawns: { p: [number, number, number]; yaw: number }[];
  /** More places to come back at after a wreck (src/sim/arenas/respawns.ts); a match starts on `spawns` only. */
  respawns?: { p: [number, number, number]; yaw: number }[];
  weapons: { p: [number, number, number]; kind: WeaponKind }[];
  powerSpots: [number, number, number][];
  /** How far (m) a power-up on that spot reaches, by spot; none: tuning rules.pickupRadius (items hung in a
   * jump; the Stadium's hoop: its whole opening). */
  powerReach?: (number | undefined)[];
  powers: PowerKind[];
  /** Theme name (src/view/themes.ts). */
  theme?: string;
  /**
   * Billboards: a band of boards along the wall tops at height y (rectangle half sizes = inner wall + 1, or circle
   * radius = inner wall + 3; band false: none), and panels on the walls below (src/view/billboards.ts).
   */
  boards?: { y: number; hx?: number; hz?: number; r?: number; h?: number; band?: boolean };
  /**
   * The air fence: an invisible wall on the inner face of the perimeter, to any height, so a car (or a shot)
   * launched over the walls bounces back in (Rush's battle arenas never let you out). Default: from `boards`.
   */
  fence?: { hx: number; hz: number } | { r: number };
  /** Lights that belong to set pieces (lamp posts, fittings...), added to data/lights.json's for the bake. */
  lights?: {
    p: [number, number, number];
    color: string;
    power: number;
    r: number;
    /** A spot: what it points at, and its cone (degrees). */
    at?: [number, number, number];
    angle?: number;
    /** What kind of fitting it is, for a view that draws its glow (HIRISE: src/view/hiriseMood.ts). */
    tag?: string;
  }[];
  /** A car below this height wrecks (default tuning sim.killY): arenas with a pit wreck the car soon after it drops. */
  killY?: number;
  /** Its small and slender pieces take one light map chart each, not one a face (packLm). */
  /** (a number: the least width of a chart, m; its light map is coarse for its slats and posts) */
  packed?: boolean | number;
  /** Floor heights of an arena of stacked storeys (the view scatters its floor decals over all of them). */
  storeys?: number[];
  /** Moving platforms (src/sim/world.ts steps them; their collision is the prims with `mover: id`). */
  lifts?: LiftDef[];
  /** Tracks with trains on them (src/sim/trains.ts): the Station's. */
  trains?: TrainsDef;
  /** An avalanche (src/sim/slide.ts): the Lodge's. The snow it leaves is the prims with `mover: SLIDE` (and SLIDE_GAP), at their full height. */
  slide?: SlideDef;
  size: number;
}

/**
 * A lift: a platform that cycles up and down between stops (heights of its deck, ascending; its prims are placed at
 * stops[0]). Its footprint x0..x1 / z0..z1 and deck thickness are what the sim checks for cars underneath.
 */
export interface LiftDef {
  id: string;
  stops: number[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  thick: number;
}

/** The arena's air fence (ArenaDef.fence, else the inner wall faces implied by its billboard band). */
export function fenceOf(def: ArenaDef): { hx: number; hz: number } | { r: number } | null {
  if (def.fence) return def.fence;
  const b = def.boards;
  if (b?.r) return { r: b.r - 3 };
  if (b?.hx && b.hz) return { hx: b.hx - 1, hz: b.hz - 1 };
  return null;
}

export interface Tri {
  a: V3;
  b: V3;
  c: V3;
  surface: Surface;
  color: string;
  mat: Mat;
  /** Boost direction (x, z) for pads. */
  dir?: [number, number];
  /** Albedo multiplier (hex). */
  tint?: string;
  /** Collision only: not drawn, no lightmap space. */
  hidden?: boolean;
  /** Height range of the whole piece (curved / bevelled pieces: wall-foot grime and side textures run across facets). */
  span?: [number, number];
  /** Smooth normals at a, b, c (curved pieces, ramps' roads). */
  ns?: [V3, V3, V3];
  /** A ramp's road: smooth along the ramp, but its outer edges are edges (src/view/arenaGeo.ts boundaryDistances). */
  road?: boolean;
  /** Lightmap chart key and corner coordinates in metres (curved pieces unroll into one chart). */
  /** `pack`: only a place in the light map (packLm), not a way to lay a texture. */
  lm?: { k: number; uv: [number, number, number, number, number, number]; pack?: boolean };
  /** Joints to its neighbours are looked for (src/view/flush.ts, ArenaDef.packed): the number of its piece, from 1. */
  fuse?: number;
  /** Texture coordinates (m) along a curved piece at a, b, c (a lathe's `wrap`), or a box's `pic`. */
  wrap?: [number, number, number, number, number, number];
  /** A model's triangle: its texture name and corner uvs (MeshModel). */
  tex?: { name: string; uv: [number, number, number, number, number, number]; mark?: number };
  /** The piece's skin and tag (view only: src/view/matNames.ts skinOf). */
  part?: [string | undefined, string | undefined];
}

export interface Arena {
  def: ArenaDef;
  /** The collision triangles (index = the collision world's): all the sim needs. */
  col: Tri[];
  /** Everything drawn: the collision triangles first, then the deco (most of them): built when first read, which
   * the client leaves to its worker (src/view/arenaGeo.ts). */
  readonly tris: Tri[];
  /** How many of `tris` are collision triangles. */
  nCol: number;
  world: CollisionWorld;
  /** The movers' triangles (the last of the collision ones, hidden), per lift id. */
  movers: { id: string; first: number; count: number }[];
}

const DEFAULT_COL = "#b9bcc4";

let LOOK: Look & { launch?: number } = {};
let TOPMAT: Mat = Mat.Floor;
let YAW = 0;
let CHART = 0;

function quad(out: Tri[], a: V3, b: V3, c: V3, d: V3, surf: Surface | undefined, col: string): void {
  // a b c d counter-clockwise seen from outside
  out.push(mk(a, b, c, surf, col), mk(a, c, d, surf, col));
}

function mk(a: V3, b: V3, c: V3, surf: Surface | undefined, col: string): Tri {
  const t = mk0(a, b, c, surf, col);
  if (surf === Surface.Pad) {
    // (a capped strip carries its top speed as the direction's length)
    const v = LOOK.launch ?? 1;
    t.dir = [dm.sin(YAW) * v, dm.cos(YAW) * v];
  } else if (t.surface === Surface.Launch) {
    const v = LOOK.launch ?? 1;
    t.dir = [dm.sin(YAW) * v, dm.cos(YAW) * v];
  }
  const up = t.surface !== Surface.Wall;
  // topMat wins on faces you can drive on, mat on the rest (and on tops when there is no topMat)
  t.mat = up ? (LOOK.topMat ?? LOOK.mat ?? TOPMAT) : (LOOK.mat ?? (surf === Surface.Ice ? Mat.Ice : Mat.Wall));
  if (up && surf === Surface.Ice && LOOK.topMat === undefined && LOOK.mat === undefined) t.mat = Mat.Ice;
  if (t.mat === Mat.Boost && !t.dir) t.dir = [dm.sin(YAW), dm.cos(YAW)];
  return t;
}

function mk0(a: V3, b: V3, c: V3, surf: Surface | undefined, col: string): Tri {
  const e1 = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const e2 = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
  const ny = e1.z * e2.x - e1.x * e2.z;
  const l = dm.hypot(e1.y * e2.z - e1.z * e2.y, ny, e1.x * e2.y - e1.y * e2.x) || 1;
  const steep = ny / l < 0.5;
  return {
    a,
    b,
    c,
    surface: steep && surf !== Surface.Bank ? Surface.Wall : (surf ?? Surface.Road),
    color: col,
    mat: Mat.Floor,
  };
}

const faceN = (a: V3, b: V3, c: V3): V3 => {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    uz = b.z - a.z,
    vx = c.x - a.x,
    vy = c.y - a.y,
    vz = c.z - a.z;
  return { x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx };
};
const area = (a: V3, b: V3, c: V3) => {
  const n = faceN(a, b, c);
  return dm.hypot(n.x, n.y, n.z);
};

/**
 * A curved-surface triangle: wound so its face normal agrees with `want`, smooth normals ns, lightmap chart k with
 * coordinates uv (metres). Degenerate ones are dropped.
 */
function curved(
  out: Tri[],
  p: [V3, V3, V3],
  ns: [V3, V3, V3],
  uv: [number, number, number, number, number, number],
  want: V3,
  k: number,
  surf: Surface | undefined,
  col: string,
  wrap?: [number, number, number, number, number, number],
): void {
  if (area(p[0], p[1], p[2]) < 1e-6) return;
  const n = faceN(p[0], p[1], p[2]);
  if (n.x * want.x + n.y * want.y + n.z * want.z < 0) {
    p = [p[0], p[2], p[1]];
    ns = [ns[0], ns[2], ns[1]];
    uv = [uv[0], uv[1], uv[4], uv[5], uv[2], uv[3]];
    if (wrap) wrap = [wrap[0], wrap[1], wrap[4], wrap[5], wrap[2], wrap[3]];
  }
  const t = mk(p[0], p[1], p[2], surf, col);
  t.ns = ns;
  t.lm = { k, uv };
  if (wrap) t.wrap = wrap;
  out.push(t);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function unb64(s: string): Uint8Array {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0));
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n =
      (B64.indexOf(s[i]) << 18) |
      (B64.indexOf(s[i + 1]) << 12) |
      ((B64.indexOf(s[i + 2]) & 63) << 6) |
      (B64.indexOf(s[i + 3]) & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
const files = new Map<string, Uint8Array>();
/** A model's file (MeshModel.drawn), once fetched. */
export function giveDrawn(url: string, bytes: ArrayBuffer): void {
  files.set(url, new Uint8Array(bytes));
}
/** The files the arena's drawn meshes (and `extra` models) still need. */
export function drawnFiles(def: ArenaDef, extra: MeshModel[] = []): string[] {
  const all = [...def.prims.flatMap((p) => (p.t === "mesh" && p.part === "draw" ? [p.model] : [])), ...extra];
  return [...new Set(all.flatMap((m) => (m.drawn && !files.has(m.drawn.url) ? [m.drawn.url] : [])))];
}

type Arrays = Record<string, Int16Array | Int8Array | Uint16Array>;
const decodedDraw = new WeakMap<MeshModel, Arrays>(),
  decodedCol = new WeakMap<MeshModel, Arrays>();
/** The model's arrays; the drawn ones only when asked for (the sim asks for the collision mesh alone). */
function unpack(m: MeshModel, part: "draw" | "col") {
  let d = (part === "draw" ? decodedDraw : decodedCol).get(m);
  if (!d) {
    const view = <T>(s: string, C: { new (b: ArrayBuffer): T }, k = -1) => {
      if (k < 0 || !m.drawn) return new C(unb64(s).slice().buffer as ArrayBuffer);
      const file = files.get(m.drawn.url);
      if (!file) throw new Error(`the mesh file ${m.drawn.url} is not loaded`);
      const at = m.drawn.sizes.slice(0, k).reduce((a, b) => a + b, 0);
      return new C(file.slice(at, at + m.drawn.sizes[k]).buffer as ArrayBuffer);
    };
    if (part === "col") {
      d = { colPos: view(m.colPos, Int16Array), colIdx: view(m.colIdx, Uint16Array) };
      decodedCol.set(m, d);
    } else {
      d = {
        pos: view(m.pos, Int16Array, 0),
        nrm: view(m.nrm, Int8Array, 1),
        uv: view(m.uv, Uint16Array, 2),
        lm: view(m.lm, Int16Array, 3),
        isl: view(m.isl, Uint16Array, 4),
        idx: view(m.idx, Uint16Array, 5),
      };
      decodedDraw.set(m, d);
    }
  }
  return d;
}

export interface MeshArrays {
  pos: Float32Array;
  nrm: Float32Array;
  uv: Float32Array;
  idx: Uint16Array;
}
const given = new WeakMap<MeshModel, MeshArrays>();
/** Hands over a model's drawn mesh unpacked elsewhere (the arena worker: src/view/arenaPrep.ts). */
export function giveMesh(m: MeshModel, a: MeshArrays): void {
  given.set(m, a);
}
/** A model's drawn mesh as plain arrays (metres, unit normals, texture uvs): for pieces the view draws itself. */
export function meshArrays(m: MeshModel): MeshArrays {
  const have = given.get(m);
  if (have) return have;
  const d = unpack(m, "draw");
  return {
    pos: Float32Array.from(d.pos as Int16Array, (v) => v / 1000),
    nrm: Float32Array.from(d.nrm as Int8Array, (v) => v / 127),
    uv: Float32Array.from(d.uv as Uint16Array, (v) => v / 65535),
    idx: d.idx as Uint16Array,
  };
}

/** A model's meshes (Prim "mesh"): the drawn one with smooth normals, texture uvs and a chart per island, or the collision one. */
function meshPrim(
  out: Tri[],
  p: Extract<Prim, { t: "mesh" }>,
  T: (x: number, y: number, z: number) => V3,
  q: Quat,
): void {
  const d = unpack(p.model, p.part);
  const col = p.col ?? DEFAULT_COL;
  const mat = p.mat ?? Mat.Prop;
  const [kx, ky, kz] = p.scale ?? [1, 1, 1];
  if (p.scale) {
    const T0 = T;
    T = (x, y, z) => T0(x * kx, y * ky, z * kz);
  }
  if (p.part === "col") {
    const P = d.colPos,
      I = d.colIdx;
    const v = (i: number) => T(P[i * 3] / 1000, P[i * 3 + 1] / 1000, P[i * 3 + 2] / 1000);
    for (let t = 0; t < I.length; t += 3) {
      const a = v(I[t]),
        b = v(I[t + 1]),
        c = v(I[t + 2]);
      if (area(a, b, c) < 1e-8) continue;
      const tr = mk0(a, b, c, p.surf, col);
      tr.mat = mat;
      out.push(tr);
    }
    return;
  }
  const { pos: P, nrm: N, uv: U, lm: L, isl: S, idx: I } = d;
  const k0 = CHART;
  let kMax = 0;
  for (let t = 0; t < I.length / 3; t++) {
    const [ia, ib, ic] = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    const v = (i: number) => T(P[i * 3] / 1000, P[i * 3 + 1] / 1000, P[i * 3 + 2] / 1000);
    const n = (i: number) =>
      norm(rot(q, { x: N[i * 3] / 127 / kx, y: N[i * 3 + 1] / 127 / ky, z: N[i * 3 + 2] / 127 / kz }));
    const a = v(ia),
      b = v(ib),
      c = v(ic);
    if (area(a, b, c) < 1e-8) continue;
    const tr = mk0(a, b, c, p.surf, col);
    tr.mat = mat;
    tr.ns = [n(ia), n(ib), n(ic)];
    tr.lm = {
      k: k0 + S[t],
      uv: [
        L[ia * 2] / 500,
        L[ia * 2 + 1] / 500,
        L[ib * 2] / 500,
        L[ib * 2 + 1] / 500,
        L[ic * 2] / 500,
        L[ic * 2 + 1] / 500,
      ],
    };
    tr.tex = {
      name: p.model.tex,
      uv: [
        U[ia * 2] / 65535,
        U[ia * 2 + 1] / 65535,
        U[ib * 2] / 65535,
        U[ib * 2 + 1] / 65535,
        U[ic * 2] / 65535,
        U[ic * 2 + 1] / 65535,
      ],
      ...(p.mark ? { mark: p.mark } : {}),
    };
    kMax = Math.max(kMax, S[t]);
    out.push(tr);
  }
  CHART = k0 + kMax + 1;
}

/** Profile heights for a ramp shape at u in 0..1. */
export function profile(shape: string, u: number): number {
  switch (shape) {
    case "kicker":
      return u * u * 0.6 + u * 0.4;
    case "qpipe": {
      const a = u * 1.38; // up to ~79 degrees
      return (1 - dm.cos(a)) / (1 - dm.cos(1.38));
    }
    case "hump":
      return dm.sin(u * Math.PI);
    case "ease":
      return u * u * (3 - 2 * u);
    default:
      return u;
  }
}

/** Unit profile normals (right of travel) per segment, and smooth per-point normals (split at creases > 35 deg). */
function profNormals(prof: P2[], closed: boolean): { seg: P2[]; at: (i: number, s: number) => P2 } {
  const n = prof.length;
  const segs = closed ? n : n - 1;
  const seg: P2[] = [];
  for (let i = 0; i < segs; i++) {
    const [x0, y0] = prof[i],
      [x1, y1] = prof[(i + 1) % n];
    const l = dm.hypot(x1 - x0, y1 - y0) || 1;
    seg.push([(y1 - y0) / l, -(x1 - x0) / l]);
  }
  // normal at point i as used by segment s (s = i or i - 1)
  const at = (i: number, s: number): P2 => {
    const prev = closed ? (i - 1 + segs) % segs : i - 1;
    const next = closed ? i % segs : i;
    const a = prev >= 0 ? seg[prev] : null,
      b = next < segs ? seg[next] : null;
    if (!a || !b) return (a ?? b)!;
    if (a[0] * b[0] + a[1] * b[1] < 0.82) return seg[s];
    const x = a[0] + b[0],
      y = a[1] + b[1];
    const l = dm.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  return { seg, at };
}

function quatOf(yaw = 0, tilt?: P2): Quat {
  let q = qYaw((yaw * Math.PI) / 180);
  if (tilt) {
    const tx = qAxisAngle({ x: 1, y: 0, z: 0 }, (tilt[0] * Math.PI) / 180);
    const tz = qAxisAngle({ x: 0, y: 0, z: 1 }, (tilt[1] * Math.PI) / 180);
    q = qMul(q, qMul(tx, tz));
  }
  return q;
}

/** Offset a convex polygon (ccw, x/z) inward by d. */
function inset(pts: P2[], d: number): P2[] {
  if (d === 0) return pts;
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const ex = q[0] - p[0],
      ez = q[1] - p[1];
    const l = dm.hypot(ex, ez) || 1;
    // inward normal of a ccw polygon (x right, z down the screen seen from above => left of travel)
    const nx = -ez / l,
      nz = ex / l;
    return { px: p[0] + nx * d, pz: p[1] + nz * d, ex, ez };
  });
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const A = lines[(i - 1 + n) % n],
      B = lines[i];
    const den = A.ex * B.ez - A.ez * B.ex;
    if (Math.abs(den) < 1e-9) {
      out.push([B.px, B.pz]);
      continue;
    }
    const t = ((B.px - A.px) * B.ez - (B.pz - A.pz) * B.ex) / den;
    out.push([A.px + A.ex * t, A.pz + A.ez * t]);
  }
  return out;
}

function addPrim(out: Tri[], p: Prim): void {
  const col = p.col ?? DEFAULT_COL;
  LOOK = p;
  const yawDeg = (p as { yaw?: number }).yaw ?? 0;
  YAW = yawDeg * (Math.PI / 180);
  const top = (): number =>
    p.t === "box" ? p.p[1] + p.s[1] / 2 : p.t === "poly" ? p.p[1] + p.h : p.t === "sweep" ? 1 : p.p[1];
  TOPMAT = p.t === "ramp" ? Mat.Ramp : p.t === "cyl" ? Mat.Metal : top() > 0.6 ? Mat.Deck : Mat.Floor;
  const s = p.surf;
  if (p.t === "sweep") return sweep(out, p.path, p.prof, !!p.closed, !!p.shut, s, col);
  const q = quatOf(yawDeg, (p as { tilt?: P2 }).tilt);
  const T = (x: number, y: number, z: number): V3 => add(rot(q, { x, y, z }), { x: p.p[0], y: p.p[1], z: p.p[2] });
  if (p.t === "mesh") return meshPrim(out, p, T, q);
  if (p.t === "box") {
    const [w, h, d] = p.s;
    const x = w / 2,
      y = h / 2,
      z = d / 2;
    const v = (i: number, j: number, k: number) => T(i * x, j * y, k * z);
    quad(out, v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), s, col); // top (+y)
    quad(out, v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1), s, col); // bottom
    quad(out, v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1), s, col); // +z
    if (!p.flush) quad(out, v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1), s, col); // -z
    quad(out, v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), s, col); // +x
    quad(out, v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), s, col); // -x
    if (p.pic) {
      // (the ends take the picture's edge strip, as wide as they are)
      const [u0, v0, u1, v1] = p.pic;
      const n = p.flush ? 3 : 4;
      for (let f = 0; f < n; f++) {
        const e = f < n - 2 ? u1 : u0 + (u1 - u0) * Math.min(1, d / w),
          at = out.length - n * 2 + f * 2;
        out[at].wrap = [u0, -v1, e, -v1, e, -v0];
        out[at + 1].wrap = [u0, -v1, e, -v0, u0, -v0];
      }
    }
    return;
  }
  if (p.t === "cyl") {
    const n = p.seg ?? 10;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2,
        a1 = ((i + 1) / n) * Math.PI * 2;
      const b0 = T(dm.cos(a0) * p.r, 0, dm.sin(a0) * p.r),
        b1 = T(dm.cos(a1) * p.r, 0, dm.sin(a1) * p.r);
      const t0 = T(dm.cos(a0) * p.r, p.h, dm.sin(a0) * p.r),
        t1 = T(dm.cos(a1) * p.r, p.h, dm.sin(a1) * p.r);
      quad(out, b1, b0, t0, t1, undefined, col);
      out.push(mk(T(0, p.h, 0), t1, t0, s, col));
      out.push(mk(T(0, 0, 0), b0, b1, s, col));
    }
    return;
  }
  if (p.t === "poly") {
    let pts = p.pts.slice();
    let a2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i],
        [x1, z1] = pts[(i + 1) % pts.length];
      a2 += x0 * z1 - x1 * z0;
    }
    // ccw in (x, z) here means the inward side is on the left of travel (see inset)
    if (a2 < 0) pts = pts.reverse();
    const bev = Math.min(p.bevel ?? 0, p.h * 0.5);
    const rings: { y: number; pts: P2[] }[] = [{ y: 0, pts }];
    if (bev > 0) rings.push({ y: p.h - bev, pts: inset(pts, p.inset ?? 0) });
    const last = rings[rings.length - 1].pts;
    rings.push({ y: p.h, pts: bev > 0 ? inset(last, bev) : inset(pts, p.inset ?? 0) });
    const n = pts.length;
    for (let r = 0; r < rings.length - 1; r++) {
      const A = rings[r],
        B = rings[r + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a0 = T(A.pts[i][0], A.y, A.pts[i][1]),
          a1 = T(A.pts[j][0], A.y, A.pts[j][1]),
          b0 = T(B.pts[i][0], B.y, B.pts[i][1]),
          b1 = T(B.pts[j][0], B.y, B.pts[j][1]);
        orientQuad(out, a0, a1, b1, b0, T(...centroid(A.pts, A.y)), s, col);
      }
    }
    const tp = rings[rings.length - 1];
    const c = T(...centroid(tp.pts, tp.y)),
      cb = T(...centroid(pts, 0));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      orientTri(out, c, T(tp.pts[i][0], tp.y, tp.pts[i][1]), T(tp.pts[j][0], tp.y, tp.pts[j][1]), cb, s, col);
      orientTri(out, cb, T(pts[j][0], 0, pts[j][1]), T(pts[i][0], 0, pts[i][1]), c, s, col);
    }
    return;
  }
  if (p.t === "lathe") return lathe(out, p, T, s, col);
  if (p.t === "patch") return patch(out, p, T, s, col);
  if (p.t === "hull") {
    let cx = 0,
      cy = 0,
      cz = 0,
      n = 0;
    for (const f of p.faces) for (const v of f) ((cx += v[0]), (cy += v[1]), (cz += v[2]), n++);
    const c = T(cx / n, cy / n, cz / n);
    for (const f of p.faces) {
      const v = f.map((q) => T(q[0], q[1], q[2]));
      for (let i = 1; i < v.length - 1; i++) orientTri(out, v[0], v[i], v[i + 1], c, s, col);
    }
    return;
  }
  // ramp: extrude the profile along x; sides are strips down to the base
  const shape = p.shape ?? "linear";
  const n = shape === "linear" ? 1 : 10;
  const hw = p.w / 2;
  const z0 = -p.d / 2;
  const topLen = p.top ?? 0;
  const base = p.base ?? 0;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) pts.push([z0 + (p.d * i) / n, base + p.h * profile(shape, i / n)]);
  if (shape === "hump") pts[pts.length - 1][1] = base;
  if (topLen > 0) pts.push([z0 + p.d + topLen, pts[pts.length - 1][1]]);
  const zEnd = pts[pts.length - 1][0];
  const from = p.open ? Math.max(1, Math.round(p.open.u * n)) : pts.length;
  // (drawn as one curved road: the slope at a joint is the mean of the two segments', at an end carried on)
  const slope = pts.slice(1).map(([z, y], i) => dm.atan2(y - pts[i][1], z - pts[i][0]));
  const joint = (i: number): V3 => {
    const m = slope.length - 1;
    const a =
      m === 0
        ? slope[0]
        : i === 0
          ? slope[0] - (slope[1] - slope[0]) / 2
          : i > m
            ? slope[m] + (slope[m] - slope[m - 1]) / 2
            : (slope[i - 1] + slope[i]) / 2;
    return rot(q, { x: 0, y: dm.cos(a), z: -dm.sin(a) });
  };
  const chart = p.strip && n > 1 ? CHART++ : -1,
    under = p.soffit && p.open ? CHART++ : -1;
  let run = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [za, ya] = pts[i],
      [zb, yb] = pts[i + 1];
    const k = out.length;
    quad(out, T(hw, ya, za), T(-hw, ya, za), T(-hw, yb, zb), T(hw, yb, zb), s, col);
    if (n > 1 && shape !== "hump") {
      const na = joint(i),
        nb = joint(i + 1);
      out[k].ns = [na, na, nb];
      out[k + 1].ns = [na, nb, nb];
      out[k].road = out[k + 1].road = true;
      const to = run + dm.hypot(zb - za, yb - ya);
      if (chart >= 0) {
        out[k].lm = { k: chart, uv: [hw, run, -hw, run, -hw, to] };
        out[k + 1].lm = { k: chart, uv: [hw, run, -hw, to, hw, to] };
      }
      run = to;
    }
    // side caps (strips to y = 0 of the base, or a slab's edge where it is open underneath)
    const slab = p.open && i >= from ? p.open.slab : 0;
    const la = slab ? ya - slab : 0,
      lb = slab ? yb - slab : 0;
    quad(out, T(hw, la, za), T(hw, ya, za), T(hw, yb, zb), T(hw, lb, zb), undefined, col);
    quad(out, T(-hw, lb, zb), T(-hw, yb, zb), T(-hw, ya, za), T(-hw, la, za), undefined, col);
    if (slab) {
      const u = out.length;
      quad(out, T(-hw, la, za), T(hw, la, za), T(hw, lb, zb), T(-hw, lb, zb), undefined, col);
      if (under >= 0) {
        const at = run - dm.hypot(zb - za, yb - ya);
        out[u].lm = { k: under, uv: [-hw, at, hw, at, hw, run], pack: true };
        out[u + 1].lm = { k: under, uv: [-hw, at, hw, run, -hw, run], pack: true };
      }
    }
  }
  const yEnd = pts[pts.length - 1][1];
  const yLow = p.open ? yEnd - p.open.slab : 0;
  if (yEnd > 0.01)
    quad(out, T(hw, yLow, zEnd), T(hw, yEnd, zEnd), T(-hw, yEnd, zEnd), T(-hw, yLow, zEnd), undefined, col);
  if (base > 0.01) quad(out, T(-hw, 0, z0), T(-hw, base, z0), T(hw, base, z0), T(hw, 0, z0), undefined, col);
  // (open: the solid part ends in a wall under the slab)
  const zFoot = p.open ? pts[from][0] : zEnd;
  if (p.open) {
    const yw = pts[from][1] - p.open.slab;
    quad(out, T(hw, 0, zFoot), T(hw, yw, zFoot), T(-hw, yw, zFoot), T(-hw, 0, zFoot), undefined, col);
  }
  quad(out, T(-hw, 0, z0), T(hw, 0, z0), T(hw, 0, zFoot), T(-hw, 0, zFoot), undefined, col);
}

function centroid(pts: P2[], y: number): [number, number, number] {
  let x = 0,
    z = 0;
  for (const p of pts) ((x += p[0] / pts.length), (z += p[1] / pts.length));
  return [x, y, z];
}

/** A quad wound to face away from `inside`. */
function orientQuad(out: Tri[], a: V3, b: V3, c: V3, d: V3, inside: V3, s: Surface | undefined, col: string) {
  const n = faceN(a, b, c);
  const away = (a.x - inside.x) * n.x + (a.y - inside.y) * n.y + (a.z - inside.z) * n.z;
  if (area(a, b, c) + area(a, c, d) < 1e-6) return;
  if (away >= 0) quad(out, a, b, c, d, s, col);
  else quad(out, a, d, c, b, s, col);
}

function orientTri(out: Tri[], a: V3, b: V3, c: V3, inside: V3, s: Surface | undefined, col: string) {
  if (area(a, b, c) < 1e-6) return;
  const n = faceN(a, b, c);
  const away = (a.x - inside.x) * n.x + (a.y - inside.y) * n.y + (a.z - inside.z) * n.z;
  out.push(away >= 0 ? mk(a, b, c, s, col) : mk(a, c, b, s, col));
}

/** Longest lightmap chart along a curve (m): longer pieces start a new chart. */
const CHART_MAX = 90;

function lathe(
  out: Tri[],
  p: Extract<Prim, { t: "lathe" }>,
  T: (x: number, y: number, z: number) => V3,
  s: Surface | undefined,
  col: string,
): void {
  const prof = p.prof;
  const a0 = ((p.a0 ?? 0) * Math.PI) / 180,
    a1 = ((p.a1 ?? 360) * Math.PI) / 180;
  const n = p.seg ?? 16;
  const rmax = Math.max(...prof.map((q) => Math.abs(q[0])), 0.01);
  const { seg, at } = profNormals(prof, false);
  // cumulative profile length (v)
  const v: number[] = [0];
  for (let i = 1; i < prof.length; i++)
    v.push(v[i - 1] + dm.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const o = T(0, 0, 0);
  const dirN = (x: number, y: number, z: number): V3 => {
    const w = T(x, y, z);
    return norm({ x: w.x - o.x, y: w.y - o.y, z: w.z - o.z });
  };
  let k = CHART++;
  let aStart = a0;
  for (let i = 0; i < n; i++) {
    const ta = a0 + ((a1 - a0) * i) / n,
      tb = a0 + ((a1 - a0) * (i + 1)) / n;
    if ((tb - aStart) * rmax > CHART_MAX) ((k = CHART++), (aStart = ta));
    const P = (a: number, j: number) => T(dm.cos(a) * prof[j][0], prof[j][1], dm.sin(a) * prof[j][0]);
    const N = (a: number, j: number, sg: number) => {
      const [nr, ny] = at(j, sg);
      return dirN(dm.cos(a) * nr, ny, dm.sin(a) * nr);
    };
    for (let j = 0; j < prof.length - 1; j++) {
      const [nr, ny] = seg[j];
      const am = (ta + tb) / 2;
      const want = dirN(dm.cos(am) * nr, ny, dm.sin(am) * nr);
      const r0 = prof[j][0],
        r1 = prof[j + 1][0];
      const ua0 = (ta - aStart) * r0,
        ub0 = (tb - aStart) * r0,
        ua1 = (ta - aStart) * r1,
        ub1 = (tb - aStart) * r1;
      const A = P(ta, j),
        B = P(tb, j),
        C = P(tb, j + 1),
        D = P(ta, j + 1);
      const nA = N(ta, j, j),
        nB = N(tb, j, j),
        nC = N(tb, j + 1, j),
        nD = N(ta, j + 1, j);
      const [v0, v1] = [v[j], v[j + 1]];
      const w = p.wrap ? [ta * p.wrap, tb * p.wrap] : null;
      const w1 = w ? ([w[0], v0, w[1], v0, w[1], v1] as Tri["wrap"]) : undefined,
        w2 = w ? ([w[0], v0, w[1], v1, w[0], v1] as Tri["wrap"]) : undefined;
      curved(out, [A, B, C], [nA, nB, nC], [ua0, v0, ub0, v0, ub1, v1], want, k, s, col, w1);
      curved(out, [A, C, D], [nA, nC, nD], [ua0, v0, ub1, v1, ua1, v1], want, k, s, col, w2);
    }
  }
}

function patch(
  out: Tri[],
  p: Extract<Prim, { t: "patch" }>,
  T: (x: number, y: number, z: number) => V3,
  s: Surface | undefined,
  col: string,
): void {
  const P = p.rows.map((r) => r.map((q) => T(q[0], q[1], q[2])));
  const m = P.length,
    n = P[0].length;
  // (a body's faces all wind one way: which, the whole of it says)
  let turn = 0;
  if (p.round)
    for (let j = 0; j < m - 1; j++) {
      const row = P[j].concat(P[j + 1]);
      let cx = 0,
        cy = 0,
        cz = 0;
      for (const q of row) ((cx += q.x / row.length), (cy += q.y / row.length), (cz += q.z / row.length));
      for (let i = 0; i < n - 1; i++) {
        const f = faceN(P[j][i], P[j][i + 1], P[j + 1][i + 1]);
        turn += f.x * (P[j][i].x - cx) + f.y * (P[j][i].y - cy) + f.z * (P[j][i].z - cz);
      }
    }
  const up = (v: V3): V3 => ((p.round ? turn < 0 : v.y < 0) ? { x: -v.x, y: -v.y, z: -v.z } : v);
  const N = P.map((r) => r.map((): V3 => ({ x: 0, y: 0, z: 0 })));
  for (let j = 0; j < m - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = up(faceN(P[j][i], P[j][i + 1], P[j + 1][i + 1])),
        b = up(faceN(P[j][i], P[j + 1][i + 1], P[j + 1][i]));
      for (const [f, js] of [
        [a, [j, i, j, i + 1, j + 1, i + 1]],
        [b, [j, i, j + 1, i + 1, j + 1, i]],
      ] as [V3, number[]][])
        for (let k = 0; k < 6; k += 2) {
          const q = N[js[k]][js[k + 1]];
          ((q.x += f.x), (q.y += f.y), (q.z += f.z));
        }
    }
  if (p.round)
    for (const r of N) {
      const a = r[0],
        b = r[n - 1];
      r[0] = r[n - 1] = { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
    }
  const ns = N.map((r) => r.map((v) => (v.x || v.y || v.z ? norm(v) : { x: 0, y: 1, z: 0 })));
  const len = (a: V3, b: V3) => dm.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  // unrolled: u along the rows (the longer of the two edge rows, so no strip is squeezed), v across at each column
  let k = CHART++,
    u = 0;
  const V = (i: number): number[] => {
    const v = [0];
    for (let j = 1; j < m; j++) v.push(v[j - 1] + len(P[j - 1][i], P[j][i]));
    return v;
  };
  for (let i = 0; i < n - 1; i++) {
    // (a body's ends may close to a point: there the widest of all rows)
    const du = p.round
      ? Math.max(...P.map((r) => len(r[i], r[i + 1])))
      : Math.max(len(P[0][i], P[0][i + 1]), len(P[m - 1][i], P[m - 1][i + 1]));
    if (u > 0 && u + du > CHART_MAX) ((k = CHART++), (u = 0));
    const va = V(i),
      vb = V(i + 1);
    for (let j = 0; j < m - 1; j++) {
      const A = P[j][i],
        B = P[j][i + 1],
        C = P[j + 1][i + 1],
        D = P[j + 1][i];
      const w1 = up(faceN(A, B, C)),
        w2 = up(faceN(A, C, D));
      curved(out, [A, B, C], [ns[j][i], ns[j][i + 1], ns[j + 1][i + 1]], [u, va[j], u + du, vb[j], u + du, vb[j + 1]], w1, k, s, col); // prettier-ignore
      curved(out, [A, C, D], [ns[j][i], ns[j + 1][i + 1], ns[j + 1][i]], [u, va[j], u + du, vb[j + 1], u, va[j + 1]], w2, k, s, col); // prettier-ignore
    }
    u += du;
  }
}

function sweep(
  out: Tri[],
  path: P3[],
  prof: P2[],
  closed: boolean,
  shut: boolean,
  s: Surface | undefined,
  col: string,
): void {
  const m = path.length;
  const segs = closed ? m : m - 1;
  // horizontal travel directions per segment, the right-hand side (x, z) and mitred offsets per path point
  const dir: P2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = path[i],
      b = path[(i + 1) % m];
    const dx = b[0] - a[0],
      dz = b[2] - a[2];
    const l = dm.hypot(dx, dz) || 1;
    dir.push([dx / l, dz / l]);
  }
  const right = (d: P2): P2 => [-d[1], d[0]];
  const side: P2[] = [];
  for (let i = 0; i < m; i++) {
    const prev = closed ? dir[(i - 1 + segs) % segs] : i > 0 ? dir[i - 1] : null;
    const next = closed ? dir[i % segs] : i < segs ? dir[i] : null;
    const r0 = right((prev ?? next)!),
      r1 = right((next ?? prev)!);
    let x = r0[0] + r1[0],
      z = r0[1] + r1[1];
    const l = dm.hypot(x, z) || 1;
    ((x /= l), (z /= l));
    const c = Math.max(0.25, x * r0[0] + z * r0[1]);
    side.push([x / c, z / c]);
  }
  if (shut) {
    // closed profiles run counter-clockwise (outside on the right)
    let a2 = 0;
    for (let j = 0; j < prof.length; j++) {
      const p = prof[j],
        q = prof[(j + 1) % prof.length];
      a2 += p[0] * q[1] - q[0] * p[1];
    }
    if (a2 < 0) prof = prof.slice().reverse();
  }
  const np = prof.length;
  const pclosed = shut;
  const { seg, at } = profNormals(prof, pclosed);
  const psegs = pclosed ? np : np - 1;
  const v: number[] = [0];
  for (let j = 1; j <= psegs; j++) {
    const a = prof[j - 1],
      b = prof[j % np];
    v.push(v[j - 1] + dm.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const P = (i: number, j: number): V3 => {
    const q = path[i % m];
    const sd = side[i % m];
    return { x: q[0] + sd[0] * prof[j % np][0], y: q[1] + prof[j % np][1], z: q[2] + sd[1] * prof[j % np][0] };
  };
  const nrm = (sd: P2, n: P2): V3 => {
    const l = dm.hypot(sd[0], sd[1]) || 1;
    return norm({ x: (sd[0] / l) * n[0], y: n[1], z: (sd[1] / l) * n[0] });
  };
  const u = new Array(np).fill(0);
  let k = CHART++;
  let run = 0;
  for (let i = 0; i < segs; i++) {
    const i1 = i + 1;
    const segLen = dm.hypot(path[i1 % m][0] - path[i][0], path[i1 % m][2] - path[i][2]);
    if (run > 0 && run + segLen > CHART_MAX) ((k = CHART++), (run = 0), u.fill(0));
    run += segLen;
    const r = right(dir[i]);
    const u1 = prof.map((_, j) => {
      const a = P(i, j),
        b = P(i1, j);
      return u[j] + dm.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    });
    for (let j = 0; j < psegs; j++) {
      const j1 = j + 1;
      const want = nrm(r, seg[j]);
      const A = P(i, j),
        B = P(i1, j),
        C = P(i1, j1),
        D = P(i, j1);
      const nA = nrm(side[i % m], at(j, j)),
        nB = nrm(side[i1 % m], at(j, j)),
        nC = nrm(side[i1 % m], at(j1 % np, j)),
        nD = nrm(side[i % m], at(j1 % np, j));
      const jj = j1 % np;
      curved(out, [A, B, C], [nA, nB, nC], [u[j], v[j], u1[j], v[j], u1[jj], v[j1]], want, k, s, col);
      curved(out, [A, C, D], [nA, nC, nD], [u[j], v[j], u1[jj], v[j1], u[jj], v[j1]], want, k, s, col);
    }
    for (let j = 0; j < np; j++) u[j] = u1[j];
  }
  if (!closed && pclosed) {
    // end caps (fans; convex profiles)
    for (const [i, sgn] of [
      [0, -1],
      [m - 1, 1],
    ] as const) {
      const d = dir[Math.min(i, segs - 1)];
      const ctr = prof.reduce((acc, q) => [acc[0] + q[0] / np, acc[1] + q[1] / np], [0, 0]);
      const C = { x: path[i][0] + side[i][0] * ctr[0], y: path[i][1] + ctr[1], z: path[i][2] + side[i][1] * ctr[0] };
      const inside = { x: C.x - d[0] * sgn, y: C.y, z: C.z - d[1] * sgn };
      for (let j = 0; j < np; j++) orientTri(out, C, P(i, j), P(i, j + 1), inside, s, col);
    }
  }
}

/**
 * One lightmap chart for a small or a slender piece (ArenaDef.packed): its faces by the way they look, each of the six laid flat
 * beside the others. On its own every face of a strap or a rope took a chart with its margin, and an arena full of them had no
 * texels left for its floors.
 */
const GAP = 1;
function packLm(out: Tri[], n0: number, p: Prim, thin = 0): void {
  if (n0 === out.length || p.t === "mesh" || p.t === "ramp") return;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = n0; i < out.length; i++) {
    if (out[i].lm) return;
    const t = out[i];
    for (let e = 0; e < 3; e++) {
      const v = e === 0 ? t.a : e === 1 ? t.b : t.c;
      if (v.x < lo[0]) lo[0] = v.x;
      if (v.x > hi[0]) hi[0] = v.x;
      if (v.y < lo[1]) lo[1] = v.y;
      if (v.y > hi[1]) hi[1] = v.y;
      if (v.z < lo[2]) lo[2] = v.z;
      if (v.z > hi[2]) hi[2] = v.z;
    }
  }
  const d = hi.map((q, k) => q - lo[k]);
  const [a, b] = d.slice().sort((x, y) => y - x);
  if (!p.bundle && a >= 8 && b >= 0.5) return;
  const least = Math.max(thin, a < 0.5 ? 0.4 : b < 0.5 ? 0.45 : 0.7);
  const k = CHART++;
  // (each way of looking: the longer of its two sides along u)
  const cells = [0, 1, 2].map((ax) => {
    const [g, h] = [0, 1, 2].filter((q) => q !== ax).sort((x, y) => d[y] - d[x] || x - y);
    return { g, h, w: Math.max(least, d[g]), t: Math.max(least, d[h]) };
  });
  const wide = Math.max(...cells.map((c) => c.w)),
    side = wide < 2;
  const at: [number, number][] = [];
  let y = 0;
  for (const c of cells) {
    // (a texel between any two: the light on a face against a window ran over onto its neighbour)
    at.push([0, y], side ? [wide + GAP, y] : [0, y + c.t + GAP]);
    y += side ? c.t + GAP : 2 * (c.t + GAP);
  }
  for (let i = n0; i < out.length; i++) {
    const t = out[i];
    const nx = (t.b.y - t.a.y) * (t.c.z - t.a.z) - (t.b.z - t.a.z) * (t.c.y - t.a.y),
      ny = (t.b.z - t.a.z) * (t.c.x - t.a.x) - (t.b.x - t.a.x) * (t.c.z - t.a.z),
      nz = (t.b.x - t.a.x) * (t.c.y - t.a.y) - (t.b.y - t.a.y) * (t.c.x - t.a.x);
    const mx = Math.abs(nx),
      my = Math.abs(ny),
      mz = Math.abs(nz),
      ax = my >= mx && my >= mz ? 1 : mx >= mz ? 0 : 2;
    const c = cells[ax],
      [u0, v0] = at[ax * 2 + ((ax === 0 ? nx : ax === 1 ? ny : nz) > 0 ? 0 : 1)];
    const g = c.g === 0 ? "x" : c.g === 1 ? "y" : "z",
      h = c.h === 0 ? "x" : c.h === 1 ? "y" : "z";
    const dg = Math.max(d[c.g], 1e-4),
      dh = Math.max(d[c.h], 1e-4),
      u = (v: Tri["a"]) => u0 + ((v[g] - lo[c.g]) / dg) * c.w,
      w = (v: Tri["a"]) => v0 + ((v[h] - lo[c.h]) / dh) * c.t;
    t.lm = { k, uv: [u(t.a), w(t.a), u(t.b), w(t.b), u(t.c), w(t.c)], pack: true };
  }
}

/** The arena's collision triangles (movers last) and, unless `colOnly`, its deco. */
function buildTris(def: ArenaDef, colOnly: boolean) {
  const col: Tri[] = [];
  const deco: Tri[] = [];
  const moving = new Map<string, Tri[]>();
  CHART = 0;
  const thin = typeof def.packed === "number" ? def.packed : 0;
  let piece = 0;
  const bundle: { id: string; from: number; out: Tri[] | null } = { id: "", from: 0, out: null };
  for (const p of def.prims) {
    if (p.fixture || (colOnly && p.deco && !p.mover)) continue;
    let out = p.deco ? deco : col;
    if (p.mover) {
      if (!moving.has(p.mover)) moving.set(p.mover, []);
      out = moving.get(p.mover)!;
    }
    const n0 = out.length;
    piece++;
    addPrim(out, p);
    if (p.ghost || p.mover) for (let i = n0; i < out.length; i++) out[i].hidden = true;
    if (def.packed && !colOnly) for (let i = n0; i < out.length; i++) out[i].fuse = piece;
    if (p.courses && !colOnly) for (let i = n0; i < out.length; i++) out[i].span = p.courses;
    if (def.packed && !colOnly && !p.ghost && !p.mover && !p.courses) {
      // (a bundle: pieces one after the other that share a chart)
      if (p.bundle && p.bundle === bundle.id && bundle.out === out) {
        for (let i = bundle.from; i < n0; i++) out[i].lm = undefined;
        packLm(out, bundle.from, p, thin);
      } else {
        packLm(out, n0, p, thin);
        bundle.from = n0;
      }
      [bundle.id, bundle.out] = [p.bundle ?? "", out];
    }
    if (p.tint) for (let i = n0; i < out.length; i++) out[i].tint = p.tint;
    if (!colOnly && (p.skin || p.tag)) for (let i = n0; i < out.length; i++) out[i].part = [p.skin, p.tag];
    // (in a packed arena every piece counts from its own foot, not each of its triangles)
    if (
      p.t === "lathe" ||
      p.t === "sweep" ||
      p.t === "poly" ||
      p.t === "patch" ||
      (def.packed && !colOnly && !p.courses)
    ) {
      let lo = Infinity,
        hi = -Infinity;
      for (let i = n0; i < out.length; i++)
        for (const v of [out[i].a, out[i].b, out[i].c]) ((lo = Math.min(lo, v.y)), (hi = Math.max(hi, v.y)));
      if (!p.courses) for (let i = n0; i < out.length; i++) out[i].span = [lo, hi];
    }
    if (p.dry && !colOnly) for (let i = n0; i < out.length; i++) out[i].span = [-60, 60];
  }
  const dynFrom = col.length;
  const movers: Arena["movers"] = [];
  for (const [id, tris] of moving) {
    movers.push({ id, first: col.length, count: tris.length });
    col.push(...tris);
  }
  return { col, deco, dynFrom, movers };
}

/** The track beds as boxes (CollisionWorld.pits): what lies in them is no floor. */
const bedsOf = (t: TrainsDef): Box[] =>
  t.tracks.map((D) => ({
    x0: D.x - D.half - 0.01,
    x1: D.x + D.half + 0.01,
    y0: t.y0 - 2,
    y1: t.killY,
    z0: -D.z - 40,
    z1: D.z + 40,
  }));

export function buildArena(def: ArenaDef): Arena {
  const { col, dynFrom, movers } = buildTris(def, true);
  let all: Tri[] | null = null;
  const world = new CollisionWorld(col, 4, dynFrom, def.rink, !!def.ooze);
  if (def.slide)
    for (const m of movers)
      if (m.id === SLIDE || m.id === SLIDE_GAP)
        world.moveTris(m.first, m.count, -(m.id === SLIDE ? def.slide.low : def.slide.deep), 0);
  if (def.trains) {
    world.pits = bedsOf(def.trains);
    world.jumps = def.trains.jumps.map((j) => {
      const [fx, fy, fz] = j.foot,
        [lx, ly, lz] = j.lip;
      const l = dm.hypot(lx - fx, lz - fz);
      const dir = { x: (lx - fx) / l, y: 0, z: (lz - fz) / l };
      return { foot: { x: fx, y: fy, z: fz }, lip: { x: lx, y: ly, z: lz }, dir };
    });
  }
  return {
    def,
    col,
    get tris() {
      if (!all) {
        // (both lists again: the lightmap charts are numbered across them in the order of the pieces)
        const b = buildTris(def, false);
        all = [...b.col, ...b.deco];
      }
      return all;
    },
    nCol: col.length,
    world,
    movers,
  };
}

/** A boost pad: chevrons pushing toward yaw. */
export function boostPad(x: number, z: number, yaw: number, w = 10, len = 14, y = 0, cap = 0): Prim {
  return {
    t: "box",
    p: [x, y + 0.03, z],
    s: [w, 0.06, len],
    yaw,
    surf: Surface.Pad,
    mat: Mat.Boost,
    ...(cap > 1.5 ? { launch: cap } : {}),
  };
}
