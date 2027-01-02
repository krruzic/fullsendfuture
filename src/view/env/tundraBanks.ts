// The station's two great halls behind Tundra's long walls (data/tundraroof.json): on the wall's top an open gallery between
// steel columns, warm inside, and over it, on trusses as deep as a man, a steep roof under the winter's snow. Five sheds a
// side, end to end, each with its own eave, ridge, sheet and skyline (lanterns with lit panes, a row of cowls, a radome, the
// station's name in letters, aerials, flags). The roofs are one picture (tools/tundra_roof.py: metal, rust and snow, its depth
// in the alpha), 248 m a side without a repeat: the depth lifts the surface, curls it over the eave as a cornice, lights its
// slopes and throws the hour's shadow across it. Icicles hang from the eaves. Six floodlights a side hang from the trusses,
// where data/lights.json's `spots` are.
import * as THREE from "three";
import type { ArenaDef } from "../../sim/arena.ts";
import plan from "../../../data/tundraroof.json" with { type: "json" };
import { HE } from "../../sim/arenas/lodge.ts";
import { loadImage } from "../images.ts";
import { HASH_GLSL } from "./kit.ts";
import { HALL } from "../arenaTextures.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";

type V3 = [number, number, number];
type Shed = (typeof cfg.sheds)[number];
/** (the north side's gave way to the mountain; the south's end with the wall) */
const END = HE + 4;
const here = <T extends (number | string)[]>(l: T[]): T[] =>
  l.filter((q) => q[0] === -1 && Math.abs(q[1] as number) < END - 3);
const cfg = {
  ...plan,
  sheds: plan.sheds
    .filter((q) => q.side < 0 && q.x1 > -END && q.x0 < END)
    .map((q) => ({ ...q, x0: Math.max(q.x0, -END), x1: Math.min(q.x1, END) })),
  signs: here(plan.signs),
  vents: here(plan.vents),
  skylights: here(plan.skylights),
  hatches: here(plan.hatches),
  guards: here(plan.guards).map((g) => [g[0], g[1], Math.min(g[2], END), g[3]]),
  masts: here(plan.masts),
  flags: here(plan.flags),
  floods: here(plan.floods),
};
const DEEP = 1.6;
/** Layers of the halls' materials (tools/tundra_hall.py): the roofing of each sheet; the others by number in the shaders:
 * 3 riveted plate, 4 wind crust, 5 settled snow, 6 a tumble of slabs, 7 melt glaze, 8 icicles. */
const ROOFING: Record<string, number> = { slate: 0, green: 0, zinc: 1, oxide: 2 };
/** The eaves stand this far behind the wall's face (the fence is at the face); the columns; the gallery's back wall. */
const BACK = 0.1,
  POST = 1.5,
  ROOM = 5.2;

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => add(a, b, -1);
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The mast tips and the floodlights, for the beacons and the light in the air (env/tundra.ts). */
export function roofMasts(hz: number): V3[] {
  return cfg.masts.map(([s, x, h]) => {
    const q = shedAt(s, x);
    return [x, q.ridge + h + 0.1, s * (hz + BACK + q.run)];
  });
}
const shedAt = (side: number, x: number): Shed => cfg.sheds.find((q) => q.side === side && x >= q.x0 && x <= q.x1)!;

export function tundraLightBanks(def: ArenaDef): THREE.Group {
  const g = new THREE.Group();
  const hz = (def.boards?.hz ?? 89) - 1;
  const at = (q: Shed, x: number, t: number, up = 0): V3 => {
    const n = unit([0, q.run, -(q.ridge - q.eave) * q.side]);
    return add([x, q.eave + (q.ridge - q.eave) * t, q.side * (hz + BACK + q.run * t)], n, up);
  };
  const span = cfg.x1 - cfg.x0;

  // the roofs: a grid over each shed's two slopes; the far one shows the same picture, from the ridge down
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    push: number[] = [],
    lay: number[] = [];
  const v = (_side: number, t: number) => Math.min(0.994, Math.max(0.006, t));
  for (const q of cfg.sheds) {
    const n = unit([0, q.run, -(q.ridge - q.eave) * q.side]),
      far: V3 = [0, n[1], -n[2]];
    const nx = Math.round((q.x1 - q.x0) / 1.25),
      nt = 15;
    // (rows: the cornice, from the metal's edge out, up and over; the slope; the far slope. `lift` along the roof's own way
    // up, `out` down its slope, both in depths of snow)
    type Row = { t: number; lift: number; out: number; back?: boolean; over?: number; n: V3 };
    const down = unit([0, -(q.ridge - q.eave), -q.run * q.side]);
    const lean = (a: number, b: number): V3 => unit(add([n[0] * a, n[1] * a, n[2] * a], down, b));
    const rows: Row[] = [
      { t: 0, lift: -0.1, out: 0, over: 2.1, n: lean(-1, 0.4) },
      { t: 0, lift: -0.12, out: 0.4, over: 1.5, n: lean(-0.7, 0.7) },
      { t: 0, lift: 0.3, out: 0.62, over: 0.8, n: lean(0.15, 1) },
      { t: 0, lift: 0.75, out: 0.4, over: 0.3, n: lean(0.8, 0.6) },
    ];
    for (let k = 0; k <= nt; k++) rows.push({ t: (k / nt) ** 1.15, lift: 1, out: 0, n });
    for (let k = 1; k <= 3; k++) rows.push({ t: 1 - k / 3, lift: k < 3 ? 1 : 0, out: 0, back: true, n: far });
    const put = (r: Row, x: number) => {
      const p: V3 = r.back
        ? [x, q.eave + (q.ridge - q.eave) * r.t, q.side * (hz + BACK + q.run * (1 + (1 - r.t) * 0.7))]
        : at(q, x, r.t);
      pos.push(...p);
      nor.push(...r.n);
      // (the cornice hangs far out here, has just broken off there)
      const hang =
        0.75 + 0.55 * Math.sin(x * 0.37 + q.x0) + 0.4 * Math.sin(x * 0.91 + 1.3) + 0.25 * Math.sin(x * 2.3 + 0.4);
      const o = r.over ? Math.min(1.7, Math.max(0.12, hang)) : 1;
      push.push(
        ...[0, 1, 2].map(
          (i) => (r.back ? far : n)[i] * r.lift * (r.over ? 0.35 + 0.65 * Math.min(1, o) : 1) + down[i] * r.out * o,
        ),
      );
      uv.push((x - cfg.x0) / span, v(q.side, r.t));
      // (which roofing, and metres up the slope)
      // (over the cornice the metres go on, or its snow would be drawn out)
      lay.push(ROOFING[q.sheet], Math.hypot(q.run, q.ridge - q.eave) * r.t - (r.over ?? 0));
    };
    for (let k = 0; k + 1 < rows.length; k++)
      for (let i = 0; i < nx; i++) {
        const xa = q.x0 + ((q.x1 - q.x0) * i) / nx,
          xb = q.x0 + ((q.x1 - q.x0) * (i + 1)) / nx;
        const [a, b] = [rows[k], rows[k + 1]];
        const c: [Row, number][] = [[a, xa], [a, xb], [b, xb], [a, xa], [b, xb], [b, xa]]; // prettier-ignore
        for (const [r, x] of q.side > 0 ? c.slice().reverse() : c) put(r, x);
      }
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  roof.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  roof.setAttribute("aUv", new THREE.Float32BufferAttribute(uv, 2));
  roof.setAttribute("aLay", new THREE.Float32BufferAttribute(lay, 2));
  roof.setAttribute("aPush", new THREE.Float32BufferAttribute(push, 3));
  const tRoof = { value: null as THREE.Texture | null };
  const D = DEEP.toFixed(2);
  const roofMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...DAY_U, tRoof, tSlope: HALL.slope, hAlb: HALL.alb, hNrm: HALL.nrm },
    vertexShader: /* glsl */ `
      attribute vec2 aUv; attribute vec2 aLay; attribute vec3 aPush; uniform sampler2D tRoof;
      flat varying float vL; varying float vS;
      varying vec2 vR; varying vec3 vNn; varying vec3 vP;
      void main() {
        vR = aUv; vNn = normal; vL = aLay.x; vS = aLay.y;
        vP = position + aPush * textureLod(tRoof, aUv, 3.0).a * ${D};
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler2DArray;
      uniform sampler2D tRoof; uniform sampler2D tSlope; uniform sampler2DArray hAlb; uniform sampler2DArray hNrm;
      flat varying float vL; varying float vS;
      varying vec2 vR; varying vec3 vNn; varying vec3 vP;
      ${HASH_GLSL}
      ${DAY_GLSL}
      float deep(vec2 o) { return texture2D(tRoof, vR + o).a * ${D}; }
      void main() {
        vec4 A = texture2D(tRoof, vR);
        vec3 n = normalize(vNn);
        float t = vR.y;
        // the depth's slope: a slab's broken edge catches the light or lies in its own shade
        vec2 d = texture2D(tSlope, vR).rg * 3.4 - 1.7;
        // (the moon is a hard light: under it the relief is drawn softer)
        d = d * mix(1.0, 0.55, dyKey.w);
        vec3 up = normalize(vec3(0.0, abs(n.z), -n.y * sign(n.z)));
        // what it is made of: the picture gives the colour, the sheets their seams, chips and screws, the snow its crust
        float bare = 1.0 - smoothstep(0.04, 0.1, A.a);
        vec2 q = vec2(vP.x, -vS), gx = dFdx(q), gy = dFdy(q);
        vec3 C = vec3(1.0), M = vec3(0.0);
        if (bare > 0.0) {
          vec3 c = vec3(q / 4.0 + vL * 0.37, vL);
          C = textureGrad(hAlb, c, gx / 4.0, gy / 4.0).rgb * 2.5;
          M = textureGrad(hNrm, c, gx / 4.0, gy / 4.0).rgb * 2.0 - 1.0;
        }
        float fine = clamp(1.25 - length(gx) * 9.0 - length(gy) * 5.0, 0.0, 1.0);
        if (bare < 1.0 && fine <= 0.0) C = mix(vec3(0.985), C, bare);
        else if (bare < 1.0) {
          // (two snows in fields that drift into each other, the one turned against the other: neither's repeat can be found.
          // Broken blocks where a slab came down, a glaze where melt has run)
          float f = smoothstep(0.36, 0.64, n2(vP.xy * vec2(0.075, 0.16) + sign(vP.z) * 5.0));
          bool tumble = A.a < 0.34 && t < 0.33, glaze = dot(A.rgb, vec3(0.33)) < 0.4 && t < 0.8;
          float la = tumble ? 6.0 : 4.0, lb = glaze ? 7.0 : 5.0;
          f = glaze ? 1.0 : tumble ? 0.0 : f;
          vec3 c = vec3(0.0), k = vec3(0.0);
          if (f < 0.99) {
            c += textureGrad(hAlb, vec3(q / 3.3, la), gx / 3.3, gy / 3.3).rgb * (1.0 - f);
            k += (textureGrad(hNrm, vec3(q / 3.3, la), gx / 3.3, gy / 3.3).rgb * 2.0 - 1.0) * (1.0 - f);
          }
          if (f > 0.01) {
            mat2 r = glaze ? mat2(1.0) : mat2(0.83, 0.557, -0.557, 0.83);
            c += textureGrad(hAlb, vec3(r * q / 2.6, lb), r * gx / 2.6, r * gy / 2.6).rgb * f;
            vec3 j = textureGrad(hNrm, vec3(r * q / 2.6, lb), r * gx / 2.6, r * gy / 2.6).rgb * 2.0 - 1.0;
            k += vec3(transpose(r) * j.xy, j.z) * f;
          }
          C = mix(mix(vec3(1.0), c * 2.5, 0.8), C, bare);
          // (from afar only the great shapes: the crust's hollows, seen small, would count out its repeat; the settled snow's are fainter)
          C = mix(mix(vec3(0.985), C, 0.35 + 0.65 * fine), C, bare);
          M = mix(k * (glaze || tumble ? 1.25 : 1.25 - 0.65 * f) * fine, M, bare);
          if (glaze) bare = max(bare, 0.5);
        }
        vec3 m = normalize(n - vec3(1.0, 0.0, 0.0) * (d.x - M.x) - up * (d.y + M.y));
        // the hour's own shadow: along the light over the snow, step by longer step
        float open = 1.0, rise = dot(dyDir, n);
        if (rise > 0.0 && dyKey.r + dyKey.g > 0.01) {
          vec2 way = vec2(dyDir.x / 248.0, dot(dyDir, up) / 43.0);
          float h = A.a * ${D}, s = 0.3, most = 0.0;
          for (int i = 0; i < 3; i++) { most = max(most, (deep(way * s) - h - rise * s) / (0.05 + 0.1 * s)); s *= 2.6; }
          open = 1.0 - clamp(most, 0.0, 1.0) * mix(1.0, 0.7, dyKey.w);
        }
        float key = max(dot(m, dyDir), 0.0) * smoothstep(-0.05, 0.12, rise) * open;
        // (light goes a little way into snow: its shaded slopes are never dead)
        float sky = 0.5 + 0.5 * m.y;
        vec3 light = dySky * sky * mix(1.05, 1.6, dyKey.w) + dyGround * (1.0 - sky) + dyKey.rgb * (key + 0.1 * (1.0 - bare) * max(rise, 0.0));
        // the metal is wet and gives back the sky and the low sun
        vec3 v = normalize(cameraPosition - vP), hv = normalize(v + dyDir);
        float fres = pow(1.0 - max(dot(m, v), 0.0), 4.0);
        A.rgb *= C;
        vec3 col = A.rgb * light;
        col += bare * (dySky * (0.05 + 0.3 * fres) + dyKey.rgb * open * pow(max(dot(m, hv), 0.0), 60.0) * 0.6);
        col += (1.0 - bare) * dyKey.rgb * open * pow(max(dot(m, hv), 0.0), 24.0) * 0.05;
        // by night: the gallery's warmth on the cornice and up the first metres, the lanterns' on the snow beside the ridge, the
        // northern lights on what looks north
        float bay = 0.55 + 0.45 * sin(vP.x * 0.83 + 2.0 * sin(vP.x * 0.21));
        vec3 warm = vec3(1.0, 0.56, 0.24) * (bay * (0.55 * exp(-t * 26.0) + 0.14 * exp(-t * 7.0)) * (0.35 + 0.65 * max(-m.y + 0.9, 0.0)));
        warm += vec3(1.0, 0.66, 0.34) * 0.2 * exp(-(1.0 - t) * 16.0) * smoothstep(0.35, 0.8, n2(vec2(vP.x * 0.045 + sign(vP.z) * 9.0, 3.0)));
        col += A.rgb * (warm + vec3(0.012, 0.055, 0.04) * max(m.z, 0.0) * dyKey.w) * dyLamp.x;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const rm = new THREE.Mesh(roof, roofMat);
  rm.userData.reach = 0.01 + DEEP * push.reduce((m, _, i) => (i % 3 ? m : Math.max(m, Math.hypot(push[i], push[i + 1], push[i + 2]))), 0); // prettier-ignore
  rm.visible = false;
  void loadImage("textures/tundra_roof.webp", { srgb: true, flipY: true, aniso: 16, arena: true }).then((t) => {
    tRoof.value = t;
    rm.visible = true;
  });

  // everything else: plain faces with a colour, a grain (sheet or steel) and, for lamps, a glow
  const P: number[] = [],
    N: number[] = [],
    C: number[] = [];
  /** `kind`: 0 steel, 1 sheet, 2 inside the gallery, 3 ice, 4 a sign (it glows in its own colour). */
  const face = (q: V3[], c: V3, glow = 0, kind = 0) => {
    const n = unit(cross(sub(q[1], q[0]), sub(q[2], q[0])));
    for (let i = 1; i + 1 < q.length; i++)
      for (const p of [q[0], q[i], q[i + 1]]) (P.push(...p), N.push(...n), C.push(...c, glow + kind * 100));
  };
  /** A box about c with half axes a, b, d. */
  const block = (
    c: V3,
    a: V3,
    b: V3,
    d: V3,
    col: V3,
    o: { glow?: number; top?: V3; kind?: number; open?: boolean } = {},
  ) => {
    const k = (i: number, j: number, l: number) => add(add(add(c, a, i), b, j), d, l);
    const flip = cross(a, b)[0] * d[0] + cross(a, b)[1] * d[1] + cross(a, b)[2] * d[2] < 0;
    const ends = o.open ? 2 : 3;
    for (const s of [-1, 1])
      for (const f of [
        [k(s, -1, -1), k(s, 1, -1), k(s, 1, 1), k(s, -1, 1)],
        [k(-1, s, -1), k(-1, s, 1), k(1, s, 1), k(1, s, -1)],
        [k(-1, -1, s), k(1, -1, s), k(1, 1, s), k(-1, 1, s)],
      ].slice(0, ends)) {
        const r = s < 0 !== flip ? f.slice().reverse() : f;
        const up = unit(cross(sub(r[1], r[0]), sub(r[2], r[0])))[1];
        face(r, o.top && up > 0.6 ? o.top : col, o.glow ?? 0, o.kind ?? 0);
      }
  };
  const bar = (a: V3, b: V3, w: number, col: V3, o: { glow?: number; top?: V3; kind?: number } = {}) => {
    const d = unit(sub(b, a)),
      s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
      u = cross(s, d);
    const half = (v0: V3, k: number): V3 => [v0[0] * k, v0[1] * k, v0[2] * k];
    const L = Math.hypot(...sub(b, a)) / 2;
    block(
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      half(s, w / 2),
      half(u, w / 2),
      half(d, L),
      col,
      o,
    );
  };
  const drum = (a: V3, b: V3, r: number, col: V3, top?: V3) => {
    const d = unit(sub(b, a)),
      s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
      u = cross(s, d);
    const M = 10;
    const ring = (o: V3) =>
      Array.from({ length: M }, (_, i) => {
        const t = (i / M) * Math.PI * 2;
        return add(add(o, s, Math.cos(t) * r), u, Math.sin(t) * r);
      });
    const [A, B] = [ring(a), ring(b)];
    for (let i = 0; i < M; i++) face([A[(i + 1) % M], A[i], B[i], B[(i + 1) % M]].reverse(), col);
    face(cross(sub(B[1], B[0]), sub(B[2], B[0]))[1] > 0 ? B : B.slice().reverse(), top ?? col);
  };
  const STEEL: V3 = [0.17, 0.122, 0.084],
    DARK: V3 = [0.075, 0.056, 0.042],
    SNOW: V3 = [0.5, 0.555, 0.62],
    RED: V3 = [0.17, 0.105, 0.062],
    WOOD: V3 = [0.13, 0.1, 0.075],
    PALE: V3 = [0.34, 0.34, 0.32];
  const WALL: Record<string, V3> = {
    zinc: [0.17, 0.125, 0.085],
    oxide: [0.19, 0.12, 0.07],
    slate: [0.14, 0.1, 0.068],
    green: [0.15, 0.115, 0.078],
  };
  const IN: V3 = [0.27, 0.2, 0.135];
  let seed = 7;
  const R = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 16777216;
  for (const q of cfg.sheds) {
    const s = q.side,
      z = (back: number) => s * (hz + BACK + back),
      zr = z(q.run),
      zb = z(q.run * 1.7),
      c = WALL[q.sheet],
      len = q.x1 - q.x0,
      E = q.eave;
    /** A flat piece across the hall's length, seen from the arena. */
    const pane = (x0: number, x1: number, y0: number, y1: number, back: number, col: V3, glow = 0, kind = 0) => {
      const f: V3[] = [[x0, y0, z(back)], [x1, y0, z(back)], [x1, y1, z(back)], [x0, y1, z(back)]]; // prettier-ignore
      face(s > 0 ? f.slice().reverse() : f, col, glow, kind);
    };
    // the gallery: its floor, its back wall in planks and sheet, its ceiling on joists
    const F = 10.1;
    const flat = (y: number, b0: number, b1: number, up: boolean, col: V3, kind: number) => {
      const f: V3[] = [[q.x0, y, z(b0)], [q.x1, y, z(b0)], [q.x1, y, z(b1)], [q.x0, y, z(b1)]]; // prettier-ignore
      face(s > 0 === up ? f.slice().reverse() : f, col, 0, kind);
    };
    flat(F, 0, ROOM, true, SNOW, 2);
    flat(E + 0.02, 0, ROOM, false, IN, 2);
    const rear: V3[] = [[q.x0, -1, zb], [q.x1, -1, zb], [q.x1, E, zb], [q.x0, E, zb]]; // prettier-ignore
    face(s > 0 ? rear : rear.slice().reverse(), c, 0, 1);
    const bays = Math.max(3, Math.round(len / (6.4 + 2 * R()))),
      W = len / bays;
    for (let i = 0; i < bays; i++) {
      const a = q.x0 + i * W,
        r = R(),
        tone = 0.8 + 0.4 * R();
      const wall: V3 =
        i % 3 === 1 ? [0.2 * tone, 0.13 * tone, 0.08 * tone] : [IN[0] * tone, IN[1] * tone, IN[2] * tone];
      pane(a, a + W, F, E, ROOM, wall, 0, 2);
      // what there is in it: a wall of windows, a workshop's door standing open, stores, a boat under its cover, nothing
      const h = Math.min(E - F - 1.5, 2.6);
      if (r < 0.42) {
        const n = 3 + Math.floor(R() * 2);
        for (let k = 0; k < n; k++) {
          const u = a + 0.7 + (k * (W - 1.4)) / n;
          pane(
            u,
            u + (W - 1.4) / n - 0.18,
            F + 1,
            F + 1 + h,
            ROOM - 0.08,
            [0.32, 0.22, 0.12],
            R() < 0.2 ? 0.12 : 0.75 + 0.5 * R(),
          );
        }
        pane(a + 0.55, a + W - 0.55, F + 0.88, F + 1, ROOM - 0.14, STEEL, 0, 2);
        pane(a + 0.55, a + W - 0.55, F + 1 + h * 0.5, F + 1.08 + h * 0.5, ROOM - 0.12, STEEL, 0, 2);
      } else if (r < 0.62) {
        pane(a + 1, a + W - 1.4, F, F + 3.1, ROOM - 0.06, [0.3, 0.2, 0.1], 0.55);
        pane(a + 1, a + 1 + (W - 2.4) * 0.45, F, F + 3.1, ROOM - 0.12, [0.16, 0.05, 0.03], 0, 2);
        pane(a + 0.8, a + W - 1.2, F + 3.1, F + 3.3, ROOM - 0.2, STEEL, 0, 2);
      } else if (r < 0.86) {
        let u = a + 0.6;
        while (u < a + W - 1.6) {
          const w = 0.8 + R() * 1.1,
            y = 0.8 + R() * 1.3,
            col = [WOOD, [0.2, 0.06, 0.035], [0.05, 0.09, 0.13], PALE][Math.floor(R() * 4)] as V3;
          block([u + w / 2, F + y / 2, z(ROOM - 1.3)], [w / 2, 0, 0], [0, y / 2, 0], [0, 0, 0.7], col, { kind: 2 });
          u += w + 0.1 + R() * 0.8;
        }
      }
      // its lamp, under the ceiling
      if (R() > 0.22) pane(a + W / 2 - 0.9, a + W / 2 + 0.9, E - 0.42, E - 0.24, POST + 1.2, [0.3, 0.2, 0.1], 2.2);
    }
    // the frame: columns with raking struts out to the eave, a truss from one to the next, joists, a handrail with its snow
    const y1 = E - 0.12,
      y0 = E - 1.55;
    const P0: V3 = [0, 0, z(POST)];
    const on = (x: number, y: number, back = POST): V3 => [x, y, back === POST ? P0[2] : z(back)];
    bar(on(q.x0, y1), on(q.x1, y1), 0.3, STEEL);
    bar(on(q.x0, y0), on(q.x1, y0), 0.26, STEEL, { top: SNOW });
    for (let i = 0; i <= bays; i++) {
      const x = q.x0 + i * W + (i === 0 ? 0.25 : i === bays ? -0.25 : 0);
      bar(on(x, F), on(x, E), 0.42, RED);
      bar(on(x, y0 - 0.9), on(x, E - 0.1, 0.12), 0.24, RED);
      block([x, F + 0.15, P0[2]], [0.42, 0, 0], [0, 0.18, 0], [0, 0, 0.42], STEEL, { top: SNOW });
      if (i === bays) break;
      // (a Warren truss: up and down between the chords)
      const m = 4;
      for (let k = 0; k < m; k++) {
        const u0 = x + (W * k) / m,
          u1 = x + (W * (k + 1)) / m;
        bar(on(u0, k % 2 ? y1 : y0), on(u1, k % 2 ? y0 : y1), 0.15, STEEL);
      }
      for (const k of [0.25, 0.5, 0.75]) bar([x + W * k, E - 0.14, z(0.1)], [x + W * k, E - 0.14, z(ROOM)], 0.14, DARK);
      bar(on(x, F + 1.05, 0.35), on(x + W, F + 1.05, 0.35), 0.08, STEEL, { top: SNOW });
      for (const k of [0, 0.33, 0.67]) bar(on(x + W * k, F, 0.35), on(x + W * k, F + 1.05, 0.35), 0.07, STEEL);
    }
    // the gutter under the eave, its pipes down to the wall's top, a sheath of ice on some
    bar([q.x0, E - 0.12, z(0.02)], [q.x1, E - 0.12, z(0.02)], 0.24, c, { top: SNOW });
    for (const x of [q.x0 + 0.7, q.x0 + len * (0.35 + 0.3 * R()), q.x1 - 0.7]) {
      drum([x, F, z(0.75)], [x, E - 0.7, z(0.75)], 0.11, PALE);
      bar([x, E - 0.7, z(0.75)], [x, E - 0.15, z(0.1)], 0.16, PALE);
      if (R() < 0.6) drum([x + 0.04, F, z(0.72)], [x, F + 1.2 + R(), z(0.74)], 0.24, [0.34, 0.46, 0.54]);
    }
    // the gables, framed
    for (const [x, e] of [
      [q.x0, -1],
      [q.x1, 1],
    ]) {
      const gable: V3[] = [[x, -1, z(ROOM)], [x, -1, zb], [x, E, zb], [x, q.ridge, zr], [x, E, z(0)], [x, E, z(ROOM)]]; // prettier-ignore
      face(e * s > 0 ? gable.slice().reverse() : gable, c, 0, 1);
      bar([x, E, z(0)], [x, q.ridge + 0.05, zr], 0.5, STEEL, { top: SNOW });
      bar([x, q.ridge + 0.05, zr], [x, E, zb], 0.5, STEEL, { top: SNOW });
      const lit = R() < 0.6;
      block([x + e * 0.06, q.ridge - 3.6, zr], [0.06, 0, 0], [0, 1.2, 0], [0, 0, 1.3], lit ? [0.3, 0.2, 0.1] : DARK, { glow: lit ? 0.8 : 0 }); // prettier-ignore
      for (const k of [-0.45, 0.45]) block([x + e * 0.14, q.ridge - 3.6, zr + k], [0.05, 0, 0], [0, 1.2, 0], [0, 0, 0.06], STEEL); // prettier-ignore
      block([x + e * 0.14, q.ridge - 3.6, zr], [0.05, 0, 0], [0, 0.06, 0], [0, 0, 1.3], STEEL);
    }
    // the ridge
    const Y = q.ridge;
    if (q.top === "lantern") {
      // a long raised lantern: louvres and lit panes by turns under a roof of its own
      const a = q.x0 + len * 0.14,
        b = q.x1 - len * 0.16,
        n = Math.round((b - a) / 2.6);
      block([(a + b) / 2, Y + 0.7, zr], [(b - a) / 2, 0, 0], [0, 1.5, 0], [0, 0, 1.5], c, { kind: 1 });
      for (let i = 0; i < n; i++) {
        const x = a + ((i + 0.5) * (b - a)) / n,
          lit = R() < 0.62;
        for (const f of [-1, 1]) block([x, Y + 1.2, zr + f * 1.52], [((b - a) / n) * 0.4, 0, 0], [0, 0.62, 0], [0, 0, 0.05], lit ? [0.34, 0.24, 0.13] : DARK, { glow: lit ? 0.7 + 0.5 * R() : 0 }); // prettier-ignore
      }
      for (const f of [-1, 1]) {
        const t: V3[] = [[a - 0.5, Y + 2.05, zr + f * 2.1], [b + 0.5, Y + 2.05, zr + f * 2.1], [b + 0.5, Y + 3.3, zr], [a - 0.5, Y + 3.3, zr]]; // prettier-ignore
        face(f > 0 ? t : t.slice().reverse(), SNOW);
        bar([a - 0.5, Y + 2.05, zr + f * 2.1], [b + 0.5, Y + 2.05, zr + f * 2.1], 0.34, SNOW);
      }
      for (const [x, e] of [
        [a, -1],
        [b, 1],
      ]) {
        const t: V3[] = [[x, Y + 2.1, zr - 1.5], [x, Y + 2.1, zr + 1.5], [x, Y + 3.2, zr]]; // prettier-ignore
        face(e < 0 ? t : t.slice().reverse(), c, 0, 1);
      }
    } else if (q.top === "cowls") {
      // a row of cowls that turn with the wind, no two gaps alike, one gone
      for (let x = q.x0 + 2.6; x < q.x1 - 2; x += 3.4 + R() * 1.6) {
        if (R() < 0.14) continue;
        const h = 1.5 + R() * 0.5;
        drum([x, Y - 0.4, zr], [x, Y + h, zr], 0.5, STEEL);
        drum([x - 0.45, Y + h + 0.35, zr], [x + 0.95, Y + h + 0.35, zr], 0.72, PALE);
        block([x + 0.2, Y + h + 1.07, zr], [0.6, 0, 0], [0, 0.09, 0], [0, 0, 0.42], SNOW);
      }
    } else if (q.top === "radome") {
      const x = q.x0 + len * 0.44,
        r = 3.6,
        cy = Y + 4.2;
      for (const [i, k] of [[-1.7, 1], [1.7, 1], [-1.7, -1], [1.7, -1]]) bar([x + i * 1.2, Y - 1.6, zr + k * 1.9], [x + i, cy - 2.6, zr + k * 1.5], 0.24, RED); // prettier-ignore
      drum([x, cy - 3, zr], [x, cy - 2.5, zr], 2.9, STEEL);
      const p = (i: number, j: number): V3 => {
        const th = (i / 14) * Math.PI * 2 + (j % 2) * 0.22,
          ph = -0.62 + (j / 7) * (Math.PI / 2 + 0.62);
        return [x + Math.cos(th) * Math.cos(ph) * r, cy + Math.sin(ph) * r, zr + Math.sin(th) * Math.cos(ph) * r];
      };
      for (let j = 0; j < 7; j++)
        for (let i = 0; i < 14; i++) {
          const k = 0.52 + 0.03 * (((i * 7 + j * 3) % 5) - 2),
            col: V3 = j > 4 ? SNOW : [k, k * 1.01, k * 1.0];
          const quad = [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)];
          face([quad[0], quad[1], quad[2]], col);
          face([quad[0], quad[2], quad[3]], col.map((v) => v * 0.9) as V3);
        }
    }
  }
  // the names, on trestles along the ridge: letters of plate, red by day, lit from dusk
  const GLYPH: Record<string, number[][]> = {
    A: [[0, 0, 0, 4.6], [0, 4.6, 1.4, 6], [1.4, 6, 2.6, 6], [2.6, 6, 4, 4.6], [4, 4.6, 4, 0], [0, 2.6, 4, 2.6]],
    D: [[0, 0, 0, 6], [0, 6, 2.6, 6], [2.6, 6, 4, 4.6], [4, 4.6, 4, 1.4], [4, 1.4, 2.6, 0], [2.6, 0, 0, 0]],
    I: [[2, 0, 2, 6]],
    N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
    O: [[1.2, 0, 0, 1.2], [0, 1.2, 0, 4.8], [0, 4.8, 1.2, 6], [1.2, 6, 2.8, 6], [2.8, 6, 4, 4.8], [4, 4.8, 4, 1.2], [4, 1.2, 2.8, 0], [2.8, 0, 1.2, 0]],
    R: [[0, 0, 0, 6], [0, 6, 2.9, 6], [2.9, 6, 4, 5], [4, 5, 4, 3.8], [4, 3.8, 2.9, 2.8], [2.9, 2.8, 0, 2.8], [1.9, 2.8, 4, 0]],
    S: [[0, 0, 2.9, 0], [2.9, 0, 4, 1], [4, 1, 4, 2.1], [4, 2.1, 2.9, 3], [2.9, 3, 1.1, 3], [1.1, 3, 0, 3.9], [0, 3.9, 0, 5], [0, 5, 1.1, 6], [1.1, 6, 4, 6]],
    T: [[0, 6, 4, 6], [2, 6, 2, 0]],
    U: [[0, 6, 0, 1.2], [0, 1.2, 1.2, 0], [1.2, 0, 2.8, 0], [2.8, 0, 4, 1.2], [4, 1.2, 4, 6]],
    "7": [[0, 6, 4, 6], [4, 6, 1.4, 0]],
    "8": [[1, 3, 0, 4], [0, 4, 0, 5], [0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 1, 3], [1, 3, 0, 2], [0, 2, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 2], [4, 2, 3, 3]],
  }; // prettier-ignore
  for (const [s, cx, text, H] of cfg.signs as [number, number, string, number][]) {
    const q = shedAt(s, cx),
      k = H / 6,
      step = 5.7 * k,
      L = text.length * step - 1.7 * k;
    // (it stands before the ridge, on the slope, and reads from the arena: to the right is -x in the north, +x in the south)
    const z0 = s * (hz + BACK + q.run * 0.94),
      base = q.ridge + 0.9;
    const X = (u: number) => cx - s * (u - L / 2);
    for (const y of [base - 0.35, base + H * 0.5]) bar([X(-0.8), y, z0 + s * 0.45], [X(L + 0.8), y, z0 + s * 0.45], 0.2, STEEL, { top: SNOW }); // prettier-ignore
    for (let u = 0; u <= L + 0.1; u += L / Math.round(L / 4.4)) {
      bar([X(u), q.ridge - 1.6, z0 + s * 0.45], [X(u), base + H * 0.62, z0 + s * 0.45], 0.2, STEEL);
      bar([X(u), base + H * 0.5, z0 + s * 0.5], [X(u), q.ridge - 1.4, z0 + s * 4], 0.16, STEEL);
    }
    [...text].forEach((ch, i) => {
      for (const [x0, y0, x1, y1] of GLYPH[ch] ?? []) {
        const a: V3 = [X(i * step + x0 * k), base + y0 * k, z0],
          b: V3 = [X(i * step + x1 * k), base + y1 * k, z0];
        const d = unit(sub(b, a)),
          m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0],
          half = Math.hypot(...sub(b, a)) / 2 + 0.5 * k;
        const n: V3 = [-d[1], d[0], 0];
        const ax = (v0: V3, w: number): V3 => [v0[0] * w, v0[1] * w, v0[2] * w];
        block(m, ax(d, half), ax(n, 0.62 * k), [0, 0, 0.3], [0.36, 0.045, 0.028], { top: SNOW });
        // (the tube down its middle)
        block([m[0], m[1], z0 - s * 0.34], ax(d, half - 0.3 * k), ax(n, 0.3 * k), [0, 0, 0.04], [0.62, 0.5, 0.42], { kind: 4 }); // prettier-ignore
      }
    });
  }
  for (const [s, x, t, r] of cfg.vents) {
    const q = shedAt(s, x),
      p = at(q, x, t, -0.2),
      R = 0.24 + 0.13 * r,
      h = 2 + r * 0.8;
    drum(p, [p[0], p[1] + h, p[2]], R, r > 1.6 ? RED : STEEL);
    drum([p[0], p[1] + h + 0.12, p[2]], [p[0], p[1] + h + 0.4, p[2]], R * 1.5, DARK, SNOW);
    for (const k of [-1, 1]) bar([p[0] + k * 0.9, p[1] + 0.1, p[2]], [p[0], p[1] + h * 0.7, p[2]], 0.07, DARK);
  }
  const slopeAxes = (q: Shed): [V3, V3] => [
    unit(sub(at(q, 0, 1), at(q, 0, 0))),
    unit([0, q.run, -(q.ridge - q.eave) * q.side]),
  ];
  const by = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
  for (const [s, x, t, n, lit] of cfg.skylights)
    for (let k = 0; k < n; k++) {
      const q = shedAt(s, x),
        [u, w] = slopeAxes(q);
      block(at(q, x + k * 2.6, t, 0.12), [0.85, 0, 0], by(u, 1.35), by(w, 0.16), STEEL);
      block(at(q, x + k * 2.6, t, 0.26), [0.72, 0, 0], by(u, 1.2), by(w, 0.05), lit ? [0.2, 0.19, 0.15] : [0.06, 0.08, 0.1], { glow: lit ? 0.55 : 0 }); // prettier-ignore
    }
  for (const [s, x, t] of cfg.hatches) {
    const q = shedAt(s, x),
      [u, w] = slopeAxes(q);
    block(at(q, x, t, 0.4), [0.75, 0, 0], by(u, 0.75), by(w, 0.45), PALE, { top: SNOW });
    // the ladder down to the eave
    for (const k of [-0.3, 0.3]) bar(at(q, x + k, 0.01, 0.75), at(q, x + k, t - 0.05, 0.75), 0.09, WOOD);
    for (let y = 0.03; y < t - 0.06; y += 0.034) bar(at(q, x - 0.3, y, 0.75), at(q, x + 0.3, y, 0.75), 0.07, WOOD);
  }
  for (const [s, a, b, t] of cfg.guards) {
    const q = shedAt(s, (a + b) / 2);
    for (const y of [0.35, 0.75]) bar(at(q, a, t, y), at(q, b, t, y), 0.09, DARK, { top: SNOW });
    for (let x = a; x <= b + 0.01; x += (b - a) / Math.round((b - a) / 3)) bar(at(q, x, t, -0.1), at(q, x, t, 0.95), 0.1, DARK); // prettier-ignore
  }
  for (const [s, x, h] of cfg.masts) {
    const q = shedAt(s, x),
      p = at(q, x, 1);
    const top: V3 = [p[0], p[1] + h, p[2]];
    bar(p, top, 0.2, STEEL);
    for (const k of [0.62, 0.8, 0.93]) bar([x - 1.6 * (1.3 - k), p[1] + h * k, p[2]], [x + 1.6 * (1.3 - k), p[1] + h * k, p[2]], 0.08, STEEL); // prettier-ignore
    for (const [i, k] of [[-4.2, 0.75], [4.2, 0.75]]) bar([x, p[1] + h * 0.7, p[2]], at(q, x + i, k, 0.2), 0.045, DARK); // prettier-ignore
    // a cable from its foot down the slope to the eave, laid over the snow
    bar(at(q, x + 0.6, 0.98, 0.7), at(q, x + 2.4, 0.02, 0.75), 0.07, DARK);
  }
  for (const [s, x] of cfg.flags) {
    const q = shedAt(s, x),
      p = at(q, x, 1);
    bar(p, [x, p[1] + 5, p[2]], 0.1, STEEL);
    for (let k = 0; k < 4; k++) {
      const y = p[1] + 4.2 - 0.05 * k * k;
      block([x + 0.35 + k * 0.6, y, p[2] + 0.1 * Math.sin(k * 1.7)], [0.31, -0.04, 0.04], [0, 0.55, 0], [0, 0, 0.02], k % 2 ? PALE : RED); // prettier-ignore
    }
  }
  for (const [s, x] of cfg.floods) {
    // hung out from the truss on an arm: two heads turned down on the snow
    const z = s * (hz + 0.35),
      y = 12.9,
      q = shedAt(s, x);
    for (const k of [-1.1, 1.1]) bar([x + k, y + 0.1, z], [x + k, q.eave - 1.5, s * (hz + BACK + POST)], 0.13, STEEL);
    bar([x - 1.5, y + 0.1, z], [x + 1.5, y + 0.1, z], 0.18, STEEL, { top: SNOW });
    for (const k of [-0.85, 0.85]) {
      const d = unit([k * 0.25, -0.5, -s]),
        r = unit(cross(d, [0, 1, 0])),
        u = cross(r, d),
        c: V3 = [x + k, y - 0.2, z];
      block(c, by(r, 0.6), by(u, 0.42), by(d, 0.24), DARK, { top: SNOW });
      block(add(c, d, 0.25), by(r, 0.5), by(u, 0.32), by(d, 0.02), PALE, { glow: 3.2 });
    }
  }
  // the ice: curtains of it from the snow's lip and the gutter, thick where the roof above has slid, thin or none between
  for (const q of cfg.sheds) {
    let x = q.x0 + 0.5;
    while (x < q.x1 - 0.5) {
      const n = 5 + Math.floor(R() * 22),
        big = 0.45 + R() ** 1.6 * 1.9;
      for (let i = 0; i < n && x < q.x1 - 0.3; i++) {
        const l = big * (0.25 + 0.75 * R()) * (0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / n)),
          r = 0.03 + l * 0.034,
          y = q.eave - 0.2,
          zz = q.side * (hz + BACK + 0.02 + R() * 0.2);
        if (l < 0.22) {
          x += 0.16;
          continue;
        }
        const tip: V3 = [x + 0.03 * l, y - l, zz];
        const M = 3,
          ring = (h: number, w: number) =>
            Array.from({ length: M }, (_, k): V3 => {
              const t = (k / M) * Math.PI * 2 + i;
              return [x + Math.cos(t) * r * w, y - h, zz + Math.sin(t) * r * w];
            });
        const [top, mid] = [ring(0, 1.5), ring(l * (0.22 + 0.2 * R()), 0.72)];
        const side = (q: V3[]) =>
          [q[0], q[1], q[2], ...(q[3] ? [q[0], q[2], q[3]] : [])].forEach((p) => {
            P.push(...p);
            N.push(...unit([p[0] - x + (p === tip ? 0 : 1e-4), 0.12, p[2] - zz]));
            // (clouded at the root, clear toward the tip)
            const k = (y - p[1]) / l;
            C.push(0.4 - 0.14 * k, 0.53 - 0.13 * k, 0.62 - 0.1 * k, 300);
          });
        for (let k = 0; k < M; k++) {
          const j = (k + 1) % M;
          side([top[k], top[j], mid[j], mid[k]]);
          side([mid[k], mid[j], tip]);
        }
        x += 0.1 + R() ** 2 * 0.42;
      }
      x += 0.6 + R() * R() * 7;
    }
  }
  const works = new THREE.BufferGeometry();
  works.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  works.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  works.setAttribute("aCol", new THREE.Float32BufferAttribute(C, 4));
  const wm = new THREE.Mesh(
    works,
    new THREE.ShaderMaterial({
      uniforms: { ...DAY_U, hAlb: HALL.alb, hNrm: HALL.nrm },
      vertexShader: /* glsl */ `
        attribute vec4 aCol; varying vec4 vC; varying vec3 vNn; varying vec3 vP;
        void main() { vC = aCol; vNn = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp sampler2DArray;
        uniform sampler2DArray hAlb; uniform sampler2DArray hNrm;
        varying vec4 vC; varying vec3 vNn; varying vec3 vP;
        ${HASH_GLSL}
        ${DAY_GLSL}
        ${DAY_ON_GLSL}
        void main() {
          vec3 n = normalize(vNn);
          float kind = floor(vC.a / 100.0 + 0.001), glow = vC.a - kind * 100.0;
          bool level = abs(n.y) > 0.7, along = abs(n.x) > 0.7;
          vec2 q = level ? vP.xz : vec2(along ? vP.z : vP.x, -vP.y);
          if (kind == 3.0) q = vec2((vP.x + vP.z) * 2.2, -vP.y * 0.9);
          // (riveted plate; roofing on the gables; seamed sheet in the gallery; ice; settled snow on what is snow)
          bool white = kind == 0.0 && vC.b > 0.45 && vC.r > 0.45;
          float lay = kind == 3.0 ? 8.0 : kind == 1.0 ? (vC.r > vC.b * 1.8 ? 2.0 : 1.0) : kind == 2.0 ? 0.0 : white ? 5.0 : 3.0;
          vec2 uv = q / (kind == 3.0 ? 1.5 : kind > 0.5 ? 4.0 : 2.0);
          vec3 S = texture(hAlb, vec3(uv, lay)).rgb * 2.5, M = texture(hNrm, vec3(uv, lay)).rgb * 2.0 - 1.0;
          if (kind < 2.5) n = normalize(n + (level ? vec3(M.x, 0.0, M.y) : along ? vec3(0.0, -M.y, M.x) : vec3(M.x, -M.y, 0.0)));
          vec3 lit = dayOn(n);
          if (kind == 3.0) {
            // ice: what is behind it, the sky in its flanks, a glint of the key and of the lamps
            if (!gl_FrontFacing) n = -n;
            n = normalize(n + vec3(M.x, M.y * 0.4, M.x) * 0.9);
            vec3 v = normalize(cameraPosition - vP);
            float rim = pow(1.0 - abs(dot(n, v)), 2.0), g = pow(max(dot(n, normalize(v + dyDir)), 0.0), 34.0), core = dot(S, vec3(0.33));
            // (light runs down inside it: bright where the sun stands behind)
            float through = pow(clamp(dot(-v, dyDir), 0.0, 1.0), 3.0);
            vec3 c = vC.rgb * (0.45 + 0.55 * core * core) * (dySky * (0.5 + 1.1 * rim) + dyKey.rgb * (0.16 + 0.9 * through)) + dyKey.rgb * g * 0.9 + dySky * rim * 0.12;
            gl_FragColor = vec4(c + vC.rgb * vec3(1.0, 0.68, 0.38) * (0.1 + 0.3 * core + 0.5 * rim) * dyLamp.x, 1.0);
            return;
          }
          if (kind == 4.0) { gl_FragColor = vec4(vC.rgb * lit + vec3(1.0, 0.13, 0.05) * 2.3 * dyLamp.x, 1.0); return; }
          vec3 col = vC.rgb * mix(vec3(1.0), S, white ? 0.7 : 1.0);
          // (in the gallery: what of the day gets in under the eave, its own lamps at night)
          float bay = 0.55 + 0.45 * sin(vP.x * 0.83 + 2.0 * sin(vP.x * 0.21));
          vec3 warm = vec3(1.0, 0.6, 0.28) * dyLamp.x;
          if (kind == 2.0) col *= lit * 0.42 + warm * (0.3 + 1.1 * bay);
          else {
            // (the frame stands in that light from behind: its flanks and undersides take it)
            float in_ = smoothstep(17.5, 14.0, vP.y) * step(9.0, vP.y) * step(abs(vP.z), 94.0) * (1.0 - step(0.5, kind));
            col *= lit + warm * (0.05 + 0.55 * in_ * bay * (0.35 + 0.65 * max(abs(n.x), max(-n.y, n.z * sign(vP.z)))));
          }
          if (glow > 0.1 && glow < 2.0) {
            // a window: by day dark glass with the sky in it, at night a room, brighter toward its lamp, a blind half down
            vec3 v = normalize(cameraPosition - vP);
            vec2 id = floor(vec2(vP.x + vP.z, 0.0) / 1.45);
            float h = h21(id + 3.0), y = fract(vP.y * 0.31 + 0.2 + h * 0.3);
            col = vec3(0.012, 0.016, 0.02) + dySky * (0.1 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 3.0)) + vC.rgb * vec3(1.0, 0.6, 0.28) * 0.12;
            gl_FragColor = vec4(col + vec3(1.0, 0.56 + 0.12 * h, 0.2 + 0.16 * h) * glow * (0.35 + 0.75 * y) * dyLamp.x, 1.0);
            return;
          }
          vec3 lamp = glow > 3.0 ? vec3(1.0, 0.95, 0.86) : vec3(1.0, 0.6, 0.25);
          gl_FragColor = vec4(col + lamp * glow * dyLamp.x, 1.0);
        }`,
    }),
  );
  rm.matrixAutoUpdate = wm.matrixAutoUpdate = false;
  g.add(rm, wm);
  return g;
}

/** Snow blown off the ridges: thin sheets of it leaning down the wind (+x), in gusts. */
export function ridgePlumes(hz: number, time: { value: number }): THREE.Mesh {
  const p: number[] = [],
    a: number[] = [];
  cfg.sheds.forEach((q, i) => {
    const z = q.side * (hz + BACK + q.run),
      y = q.ridge + (q.top === "lantern" ? 2.6 : 0.4);
    for (let x = q.x0 + 5, k = 0; x < q.x1 - 6; x += 24 + ((i * 7 + k * 5) % 17), k++) {
      const w = 13 + ((k * 5 + i) % 7),
        h = 2.2 + ((k * 3 + i) % 4) * 0.6,
        c: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]; // prettier-ignore
      for (const [u, v] of c) {
        p.push(x + u * w + v * h * 1.4, y + v * h + u * 0.9, z - q.side * v * 0.6);
        a.push(u, v, i * 3.7 + k * 1.9);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aAt", new THREE.Float32BufferAttribute(a, 3));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...DAY_U, time },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aAt; varying vec3 vA;
        void main() { vA = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float time; varying vec3 vA;
        ${HASH_GLSL}
        ${DAY_GLSL}
        void main() {
          float gust = smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(time * 0.37 + vA.z) * sin(time * 0.113 + vA.z * 2.3));
          vec2 q = vec2(vA.x * 4.0 - time * 1.5, vA.y * 3.2 - vA.x * 1.6 + vA.z * 9.0);
          float n = n2(q) * 0.6 + n2(q * vec2(2.3, 2.9) - time * 0.7) * 0.4;
          float a = smoothstep(0.32 + 0.45 * vA.y, 0.95, n) * smoothstep(0.0, 0.12, vA.x) * (1.0 - vA.x) * (1.0 - vA.y) * gust;
          gl_FragColor = vec4(vec3(0.6, 0.66, 0.74) * (dySky * 0.9 + dyKey.rgb * 0.6 + dyGround * 0.3), min(a * 1.3, 0.7));
        }`,
    }),
  );
  m.matrixAutoUpdate = false;
  m.renderOrder = 2;
  return m;
}
