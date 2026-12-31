// The backdrop buildings' facades (data/backfac.json, tools/backfac.py -> public/textures/fac_alb.ktx2): photographed-
// looking elevations of twelve kinds of building, a layer each, and two layers of bands (ground floors, crowns), shared
// by every city arena. Alpha is the glass: the shader draws what is in it, the sky and the street opposite by day,
// lit and dark rooms by night. A face is always a whole number of bays and storeys: Builder.quad stretches the grid to
// it, so windows line up with corners and floors. Styles (aFac.z): 40 + a wall, 60 + a ground floor, 70 + a crown; the
// facade coordinates (aFac.xy) of these count bays and storeys, not metres.
import * as THREE from "three";
import cfg from "../../../data/backfac.json" with { type: "json" };

export type Wall = keyof typeof cfg.layers;
export type Ground = keyof typeof cfg.strips.ground.bands;
export type Crown = keyof typeof cfg.strips.crown.bands;
const WALLS = Object.keys(cfg.layers) as Wall[];
const GROUNDS = Object.keys(cfg.strips.ground.bands) as Ground[];
const CROWNS = Object.keys(cfg.strips.crown.bands) as Crown[];
export const wall = (n: Wall): number => 40 + WALLS.indexOf(n);
export const ground = (n: Ground): number => 60 + GROUNDS.indexOf(n);
export const crown = (n: Crown): number => 70 + CROWNS.indexOf(n);
export const groundH = (n: Ground): number => cfg.strips.ground.bands[n].h;
export const crownH = (n: Crown): number => cfg.strips.crown.bands[n].h;
export const storeyH = (n: Wall): number => cfg.layers[n].m[1];
export const bayW = (n: Wall): number => cfg.layers[n].m[0];

/** The array, once loaded (arenaTextures.ts loads it for the arenas below). */
export const FAC = { tex: { value: null as THREE.Texture | null }, on: { value: 0 } };
export const facUniforms = () => ({ sFac: FAC.tex, facOn: FAC.on, facVary: { value: 0 } });
/** The arenas with buildings round them. */
export const hasFacades = (arena: string): boolean =>
  ["downtown", "plaza", "roadkill", "hirise", "atomic", "melee", "stadium", "station"].includes(arena);

type Col = [number, number, number];
const h1 = (s: number) => Math.abs(Math.sin(s * 12.9898 + 4.1) * 43758.5453) % 1;

/** The kit's window styles (kit.ts Win) as facades: which wall a building gets (by its seed and whether its colour is
 * masonry or not), the module the geometry on it was laid out by, and what is left of its colour as a tint. */
export function facadeOf(style: number, seed: number, c: Col): { k: number; m: [number, number]; tint: Col } | null {
  if (style >= 40) {
    const m: [number, number] =
      style >= 70
        ? [cfg.strips.crown.bands[CROWNS[style - 70]].m, 0]
        : style >= 60
          ? [cfg.strips.ground.bands[GROUNDS[style - 60]].m, 0]
          : (cfg.layers[WALLS[style - 40]].m as [number, number]);
    return { k: style, m, tint: c };
  }
  const kinds: Partial<Record<number, [Wall[], Wall[]]>> = {
    1: [
      ["ribbon", "granite", "eggcrate", "bronze", "curtain", "cassette"],
      ["deco", "terracotta", "granite", "ribbon"],
    ],
    2: [
      ["council", "balcony", "eggcrate", "sash"],
      ["sash", "loft", "council", "terracotta"],
    ],
    6: [
      ["curtain", "bronze"],
      ["bronze", "curtain"],
    ],
    7: [
      ["curtain", "bronze"],
      ["bronze", "curtain"],
    ],
    8: [
      ["council", "sash"],
      ["sash", "council"],
    ],
    9: [
      ["granite", "curtain", "deco", "ribbon", "bronze", "eggcrate", "cassette"],
      ["sash", "loft", "terracotta", "deco"],
    ],
  };
  const set = kinds[style];
  if (!set) return null;
  const list = set[c[0] > c[2] * 1.5 ? 1 : 0];
  const s = Math.floor(seed);
  const w = list[Math.floor(h1(s) * list.length) % list.length];
  const top = Math.max(c[0], c[1], c[2], 1e-3);
  const v = 0.82 + 0.18 * h1(s + 0.5);
  return {
    k: wall(w),
    m: style === 7 ? [3, 3.9] : style === 8 ? [3.6, 3.1] : (cfg.layers[w].m as [number, number]),
    tint: [(c[0] / top) ** 0.35 * v, (c[1] / top) ** 0.35 * v, (c[2] / top) ** 0.35 * v],
  };
}
/** How many bays and storeys a face w x h gets. */
export const cellsOf = (m: [number, number], w: number, h: number): [number, number] => [
  Math.max(1, Math.round(w / m[0])),
  m[1] ? Math.max(1, Math.round(h / m[1])) : 1,
];

const vec4s = (l: number[][]) =>
  `vec4[${l.length}](${l.map((v) => `vec4(${v.map((x) => x.toFixed(3)).join(", ")})`).join(", ")})`;
const ROOM = { office: 0, flat: 1, works: 2 } as const;
const W = Object.values(cfg.layers);

/** `vec3 facade(k, c, q, seed, g, W, sky)`: c = the light on the face times its tint; g = the derivatives of q (x, y)
 * and W's (Wx, Wy), taken outside any branch. Needs HASH_GLSL, DAY_GLSL, hazeCol, glSky, hiGain, hiTint, time. */
export const FACADE_GLSL = /* glsl */ `
uniform sampler2DArray sFac; uniform float facOn; uniform float facVary;
const vec4 FACM[${W.length}] = ${vec4s(W.map((l) => [...l.m, ...l.n]))};
const vec4 FACP[${W.length}] = ${vec4s(W.map((l) => [l.gloss, l.lit, ROOM[l.room as keyof typeof ROOM], 0]))};
vec3 facade(int k, vec3 c, vec2 q, float sd, vec2 gx, vec2 gy, vec3 Wx, vec3 Wy, vec3 W, vec3 sky) {
  bool band = k >= 60;
  int i = band ? 0 : clamp(k - 40, 0, ${W.length - 1});
  vec4 M = FACM[i], P = FACP[i];
  float layer = float(i), st = 0.0;
  vec2 uv = vec2(q.x / M.z, -q.y / M.w), s = vec2(1.0 / M.z, -1.0 / M.w);
  if (band) {
    bool low = k < 70;
    st = float(low ? k - 60 : k - 70);
    layer = low ? ${W.length}.0 : ${W.length + 1}.0;
    s = vec2(0.25, -0.25);
    uv = vec2(q.x * 0.25, (st + 1.0 - clamp(q.y, 0.012, 0.988)) * 0.25);
    M = vec4(5.0, 5.0, 4.0, 1.0);
    P = low ? vec4(0.12, st == 2.0 ? 0.3 : 0.85, 0.0, 0.0) : vec4(0.12, 0.3, 0.0, 0.0);
  }
  vec4 A = textureGrad(sFac, vec3(uv, layer), gx * s, gy * s);
  float seed = floor(sd) * 1.37 + fract(sd) * 131.7;
  vec3 N = cross(Wx, Wy);
  N = dot(N, N) > 1e-20 ? normalize(N) : vec3(0.0, 0.0, 1.0);
  float dist = length(W - cameraPosition);
  vec3 V = (W - cameraPosition) / max(dist, 1e-3);
  if (dot(N, V) > 0.0) N = -N;
  float det = gx.x * gy.y - gy.x * gx.y;
  vec3 T = (Wx * gy.y - Wy * gx.y) * (det < 0.0 ? -1.0 : 1.0);
  T = dot(T, T) > 1e-20 ? normalize(T) : vec3(1.0, 0.0, 0.0);
  vec2 id = floor(q), f = q - id;
  vec2 fw = abs(gx) + abs(gy);
  vec3 alb = A.rgb * 1.25;
  #ifndef LITE
  // relief: a step toward the sun; what stands higher there (wall beside glass, a light sill beside a dark joint)
  // throws its shade here
  float key = max(dot(N, dyDir), 0.0);
  if (key > 0.02 && dist < 320.0) {
    vec2 toSun = vec2(dot(dyDir, T), dyDir.y) / max(key, 0.35) * 0.16 / M.xy;
    vec4 B = textureGrad(sFac, vec3(uv + toSun * s, layer), gx * s, gy * s);
    float h0 = (1.0 - A.a) + dot(A.rgb, vec3(0.5)), hB = (1.0 - B.a) + dot(B.rgb, vec3(0.5));
    float kl = dot(dyKey.rgb, vec3(0.333)) * key, sl = dot(dySky, vec3(0.333));
    alb *= 1.0 - clamp((hB - h0) * 1.6, -0.25, 0.85) * (kl / (kl + sl * 0.7 + 1e-3)) * (1.0 - smoothstep(160.0, 320.0, dist));
  }
  #endif
  if (facVary > 0.0 && !band) {
    // close neighbours: no two storeys or stacks of bays weathered alike (rain down the stacks, soot and washed patches,
    // a repointed storey), so the sheet's repeat does not show
    float wash = n2(vec2(q.x * 0.31, q.y * 0.07) + seed) * 0.6 + n2(q * 0.21 + seed * 0.3) * 0.4;
    float stack = h11(id.x * 1.7 + seed), row = h11(id.y * 2.3 + seed * 1.9);
    alb *= 1.0 + facVary * ((wash - 0.5) * 0.7 + (stack - 0.5) * 0.12 - 0.16 * step(0.86, row));
  }
  vec3 wallC = c * alb;
  // what the glass gives back: each pane hangs a hair out of true, so the skyline opposite breaks from pane to pane
  vec2 pid = floor(q * vec2(2.0, 1.0));
  float ph = h21(pid + seed * 0.13), ph2 = h21(pid.yx + seed * 0.07 + 3.0);
  float still = 1.0 - smoothstep(0.35, 0.9, fw.x * 2.0);
  vec3 r = reflect(V, normalize(N + (T * (ph - 0.5) + vec3(0.0, ph2 - 0.5, 0.0)) * 0.035 * still));
  float az = atan(r.z, r.x) * 7.0;
  float line = 0.05 + 0.2 * h11(floor(az * 1.6) + 7.0) * step(0.35, h11(floor(az * 1.6) + 1.0)) + 0.07 * h11(floor(az * 5.0));
  vec3 zen = mix(dySky, glSky, dyKey.w);
  float cloud = smoothstep(0.42, 0.8, n2(r.xz / (max(r.y, 0.0) + 0.22) * 1.6 + 5.0));
  vec3 up = mix(hazeCol, zen * 0.9, smoothstep(0.0, 0.5, r.y)) + (dySky * 0.45 + dyKey.rgb * 0.05) * cloud * (1.0 - dyKey.w) * smoothstep(0.02, 0.2, r.y);
  vec3 town = hazeCol * 0.3 + c * 0.12;
  vec3 refl = mix(town, up, smoothstep(-0.015, 0.015, r.y - line)) + sky * 1.4;
  float glint = pow(max(dot(r, dyDir), 0.0), 220.0);
  refl += dyKey.rgb * glint * 1.5 * (1.0 - dyKey.w);
  float face = clamp(-dot(N, V), 0.0, 1.0);
  float fres = 0.2 + 0.8 * pow(1.0 - face, 4.0);
  // who is in: offices by tenancy (a run of bays on a floor, some floors dark, a few blazing), flats one by one
  bool flat_ = P.z == 1.0;
  float run = flat_ || band ? 1.0 : 2.0 + floor(h11(id.y * 3.7 + seed) * 5.0);
  vec2 room = vec2(floor((id.x + floor(h11(id.y + seed) * 5.0)) / run), id.y);
  float fl = h11(id.y * 1.31 + seed * 0.7);
  float litP = P.y * (band ? 1.0 : 0.6 + 0.8 * h11(seed * 3.1 + 1.0));
  if (!flat_ && !band) litP *= fl < 0.16 ? 0.1 : fl > 0.92 ? 2.4 : 1.0;
  litP = min(litP, 1.0) * dyLamp.y;
  float rh = h21(room + seed), rb = h21(room + seed + 3.0);
  float lit = step(h21(room + seed * 1.37 + 7.0), litP);
  vec3 tone = (rh < 0.5 ? vec3(1.0, 0.83, 0.6) : rh < 0.82 ? vec3(0.86, 0.94, 1.0) : vec3(1.0, 0.68, 0.38)) * hiTint;
  if (P.z == 2.0) tone = vec3(1.0, 0.72, 0.4) * hiTint;
  // (a stair or a lift lobby lit all the way up; storeys of cold light, storeys of warm)
  if (facVary > 0.0 && !band) {
    float well = step(0.93, h11(id.x * 3.1 + seed * 2.7));
    lit = max(lit, well * dyLamp.y * step(0.12, h21(id + seed)));
    tone = mix(tone, vec3(0.8, 0.93, 1.0), max(well * 0.8, step(0.7, h11(id.y * 5.3 + seed)) * 0.6));
  }
  float bright = (0.75 + 0.75 * rb) * (flat_ ? 0.85 : 1.0) * hiGain;
  // the room: lit from its ceiling, darker down the pane, furniture against the light
  vec3 in1 = tone * bright * (0.55 + 0.65 * f.y) * (0.8 + 0.35 * h21(pid + seed));
  #ifndef LITE
  if (max(fw.x, fw.y) < 0.09) {
    // near enough to look in: the ray carried on into a box a room wide
    float rw = run * M.x, ch = band ? 5.0 : M.y, depth = flat_ ? 4.5 : 8.0;
    vec3 d = vec3(dot(V, T), V.y, max(face, 0.03));
    vec3 p = vec3((q.x + floor(h11(id.y + seed) * 5.0) - room.x * run) * M.x, f.y * ch, 0.0);
    float tx = d.x > 0.0 ? (rw - p.x) / d.x : -p.x / min(d.x, -1e-4);
    float ty = d.y > 0.0 ? (ch * 0.92 - p.y) / d.y : -p.y / min(d.y, -1e-4);
    float t = max(min(tx, min(ty, depth / d.z)), 0.0);
    vec3 hp = p + d * t;
    float fall = exp(-hp.z * 0.1);
    vec3 see;
    if (t == ty && d.y > 0.0) {
      vec2 g = abs(fract(vec2(hp.x / 1.5, hp.z / 2.4)) - 0.5);
      see = flat_ ? vec3(0.6 + 2.0 * exp(-dot(hp.xz - vec2(rw, depth) * 0.5, hp.xz - vec2(rw, depth) * 0.5) * 2.0)) : vec3(0.5 + 2.4 * step(g.x, 0.2) * step(g.y, 0.27));
    } else if (t == ty) see = vec3(0.24, 0.2, 0.17) * fall * 1.5;
    else if (t == tx) see = vec3(0.55, 0.53, 0.5) * fall;
    else see = mix(vec3(0.62, 0.6, 0.56), vec3(0.28, 0.24, 0.22) + 0.2 * rh, step(fract(hp.x / 2.7 + rh), 0.32) * step(hp.y, 2.2));
    vec3 fp = p + d * (2.4 / d.z);
    if (2.4 / d.z < t && fp.y > 0.0) {
      float hx = h11(floor(fp.x / 1.5) + room.x * 7.0 + room.y * 3.0 + seed);
      see = mix(see, vec3(0.05, 0.055, 0.06), step(fp.y, 0.8 + 0.5 * step(0.6, hx) * step(abs(fract(fp.x / 1.5) - 0.5), 0.22)) * 0.85);
    }
    in1 = mix(see * tone * bright, in1, smoothstep(0.045, 0.09, max(fw.x, fw.y)));
  }
  #endif
  // blinds and curtains: part-way down in some panes, lit from outside by day and from behind at night
  float bl = step(0.7, h21(pid + seed + 9.0)) * step(1.0 - 0.7 * h21(pid + seed + 4.0), f.y) * (band ? 0.0 : 1.0);
  vec3 dark = c * 0.035 + dySky * 0.01;
  vec3 pane = mix(dark, in1, lit);
  pane = mix(pane, c * 0.11 * (0.8 + 0.4 * ph) + tone * bright * 0.4 * lit, bl);
  // (far off: rooms, then storeys, run together into their mean)
  vec3 mean = mix(dark + c * 0.03, tone * bright * 0.8, litP * 0.9);
  pane = mix(pane, mean, smoothstep(0.35, 0.95, max(fw.x / run, fw.y)));
  vec3 glass = pane * (1.0 - fres * 0.6) + refl * fres;
  vec3 o = mix(wallC + refl * P.x * fres * 0.35, glass, A.a);
  return mix(c * 0.4, o, facOn);
}`;
