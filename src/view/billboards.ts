// Sponsor billboards (brands.md): made-up brands' ads from one KTX2 atlas (tools/ads.py, data/ads.json), placed
// per arena (grandstand bands, wall panels, rooftop frames, poles behind the walls; some lit). Boards are one draw,
// their steel frames / poles another. Where they go: src/view/boardSpots.ts.
import * as THREE from "three";
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { HASH_GLSL } from "./env/kit.ts";
import { envMat } from "./env/envTex.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import ads from "../../data/ads.json" with { type: "json" };
import type { Board, Kind } from "./boardSpots.ts";
import { dropKtx, loadKtx } from "./arenaTextures.ts";
import { stadiumFascia } from "./stadium.ts";
export type { Board } from "./boardSpots.ts";

const BRANDS = Object.values(ads.brands) as Record<Kind, number[]>[];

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
    if (bd.trim) {
      const e = 0.16;
      const bar = (s: number, t: number, w: number, h: number) => {
        const g = new THREE.BoxGeometry(w, h, bd.trim! + 0.1);
        g.rotateY(a);
        g.translate(x + rx * s + fx * (bd.trim! / 2), y + t, z + rz * s + fz * (bd.trim! / 2));
        frames.push(g);
      };
      for (const s of [-1, 1]) {
        bar(s * (hw + e / 2), bd.h / 2, e, bd.h + e * 2);
        bar(0, bd.h / 2 + s * (bd.h / 2 + e / 2), bd.w, e);
        // (the straps that hold it to the wall's posts)
        for (const q of [-0.25, 0.25]) bar(q * bd.w, bd.h / 2 + s * (bd.h / 2 + 0.34), 0.12, 0.42);
      }
    }
    if (bd.frame) {
      const d = bd.frame;
      // a rim round the art and a panel at the frame's back, nothing close behind the art: with a solid box there the
      // two were 2 cm apart, less than the depth buffer tells apart past 200 m (near plane 0.12 m), and they flickered
      const part = (s: number, t: number, w: number, h: number, deep: number, back: number) => {
        const g = new THREE.BoxGeometry(w, h, deep);
        g.rotateY(a);
        g.translate(x + rx * s - fx * back, y + t, z + rz * s - fz * back);
        frames.push(g);
      };
      const thin = Math.min(0.04, d / 2);
      part(0, bd.h / 2, bd.w + 0.1, bd.h + 0.1, thin, d - thin / 2);
      for (const s of [-1, 1]) {
        part(s * (hw + 0.125), bd.h / 2, 0.25, bd.h + 0.5, d + 0.06, d / 2 - 0.03);
        part(0, bd.h / 2 + s * (bd.h / 2 + 0.125), bd.w, 0.25, d + 0.06, d / 2 - 0.03);
      }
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
    ...DAY_U,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute float aLit; varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vUv = uv; vLit = aLit; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${DAY_GLSL}
      uniform sampler2D map; uniform float ready; uniform vec3 fogCol; uniform float fogDensity;
      varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vec4 t = ready > 0.5 ? texture2D(map, vUv) : vec4(0.1, 0.12, 0.2, 1.0);
        if (t.a < 0.5) discard;
        // (a lit board has its lamps from dusk on, however dark the hour is beside the designed look; dySky: not wrapped)
        vec3 c = t.rgb * (0.13 + vLit * 0.9) * max(dyLit, vec3(vLit > 0.3 ? dyLamp.x : 0.0));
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
        envMat(
          new THREE.MeshLambertMaterial({
            color: "#8a9098",
            emissive: new THREE.Color("#1c2026").convertSRGBToLinear(),
          }),
          "galv",
          HASH_GLSL,
        ),
      ),
    );
  }
  atlas = loadKtx(gl, "ads.ktx2");
  root.userData.loaded = atlas.then((t) => {
    u.map.value = t;
    u.ready.value = 1;
  });
  return root;
}
