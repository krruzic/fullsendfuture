// Wheels (docs/cars.md, Tyres): one closed lathe per tyre part (stock radials, all-terrain, off-road, slicks, pro
// slicks), unit size (outer radius 1, width 1, axle along X, rim face toward +X; scaled per car to its tyre radius /
// width and the big-tyres option). The tyre is a smooth round profile (crown, rounded shoulder, bulging sidewall, a
// bead that meets the rim face's edge on the same ring of vertices: no gap, no cracks), the rim face a disc with the
// rim atlas, and an inner plate with a hub closes the back. Tread and sidewall detail come from an atlas made from a
// Nano Banana 3 sheet (tools/tyres.py: public/models/cars/tyres.webp albedo + tyres_n.webp normals, tyres.json the
// tread heights round the tyre): the second uv set picks the part's tread band and the HYPERGRIP sidewall band; the
// off-road and all-terrain knobs also shape the silhouette. At speed the tread is blurred along the tyre (several
// taps, a mip bias) and its normals fade, so spinning tyres never strobe (wheelSpin).
import * as THREE from "three";
import { carMask } from "./carMask.ts";
import { loadImage } from "./images.ts";

export const TYRE_KINDS = ["stock", "allterrain", "offroad", "slicks", "proslicks"];
/** Atlas rows in a 1024-row layout (shipped at 512): band i at rows 8 + 170 i (160 tall); band 5 is the sidewall;
 * rows 1016.. are flat rubber. */
const ATLAS_H = 1024;
const band = (i: number, t: number) => (8 + i * 170 + 1 + t * 158) / ATLAS_H;
const FLAT = 1020 / ATLAS_H;
/** Knob depth in the silhouette (fraction of the radius) per tyre kind. */
const KNOB = [0.008, 0.022, 0.05, 0, 0];
/** Radial segments per kind (knobby tyres need more to carry their knobs). */
const SEGS = [56, 64, 80, 56, 56];

/** Half the tyre's profile (x across, r) from the crown to the bead; mirrored for the inner side. */
const HALF: [number, number][] = [
  [0, 1],
  [0.2, 0.997],
  [0.34, 0.988],
  [0.43, 0.962],
  [0.49, 0.91],
  [0.512, 0.83],
  [0.505, 0.745],
  [0.47, 0.682],
  [0.42, 0.655],
];
const SHOULDER = 3;
const RR = 0.655;
const XF = 0.42;

let alb: THREE.Texture | null = null;
let nrm: THREE.Texture | null = null;
const geos = new Map<string, THREE.BufferGeometry>();
let crowns: number[][] = [];

export async function loadTyres(): Promise<void> {
  const [a, n, j] = await Promise.all([
    loadImage("models/cars/tyres.webp", { srgb: true, aniso: 4, wrapS: THREE.RepeatWrapping }),
    loadImage("models/cars/tyres_n.webp", { aniso: 4, wrapS: THREE.RepeatWrapping }),
    fetch("models/cars/tyres.json").then((r) => r.json() as Promise<{ crown: number[][] }>),
  ]);
  alb = a;
  nrm = n;
  crowns = j.crown;
  geos.clear();
}

/** The wheel mesh for a tyre part (unknown ids: stock radials). */
export function tyreGeometry(kind: string): THREE.BufferGeometry {
  const k = Math.max(0, TYRE_KINDS.indexOf(kind));
  let g = geos.get(TYRE_KINDS[k]);
  if (!g) {
    g = build(k);
    geos.set(TYRE_KINDS[k], g);
  }
  return g;
}

function build(kind: number): THREE.BufferGeometry {
  const N = SEGS[kind];
  // profile rows from the inner bead to the outer bead; the shoulder rows are doubled (tread uv | sidewall uv)
  type Row = { x: number; r: number; tread: boolean; side: number };
  const rows: Row[] = [];
  const push = (x: number, r: number, side: number, k: number) => {
    if (k === SHOULDER) {
      // inner side: sidewall row then tread row; outer side: tread then sidewall
      const pair = side < 0 ? [false, true] : [true, false];
      for (const tread of pair) rows.push({ x, r, tread, side });
    } else rows.push({ x, r, tread: k < SHOULDER, side });
  };
  for (let k = HALF.length - 1; k > 0; k--) push(-HALF[k][0], HALF[k][1], -1, k);
  push(0, 1, 0, 0);
  for (let k = 1; k < HALF.length; k++) push(HALF[k][0], HALF[k][1], 1, k);
  const crown = crowns[kind] ?? [];
  const cmin = crown.length ? Math.min(...crown) : 0,
    cmax = crown.length ? Math.max(...crown) : 1;
  // only the crown rows carry knobs (by radius): the shoulder, sidewall and bead ring stay round and sealed to the rim
  const knob = (u: number, r: number) => {
    if (!KNOB[kind] || !crown.length || r < HALF[SHOULDER - 1][1] - 1e-6) return 1;
    const f = ((u % 1) + 1) % 1;
    const i = f * crown.length;
    const i0 = Math.floor(i) % crown.length,
      i1 = (i0 + 1) % crown.length;
    const h = crown[i0] + (crown[i1] - crown[i0]) * (i - Math.floor(i));
    const hn = (h - cmin) / Math.max(1e-6, cmax - cmin);
    const s = Math.min(1, Math.max(0, (hn - 0.35) / 0.3));
    return 1 - KNOB[kind] * (1 - s * s * (3 - 2 * s));
  };
  const R = rows.length;
  // positions on an (N + 1) x R grid (column N repeats column 0 for the uv seam)
  const P = (j: number, k: number): THREE.Vector3 => {
    const row = rows[k];
    const a = (j / N) * Math.PI * 2;
    const r = row.r * knob(j / N, row.r);
    return new THREE.Vector3(row.x, Math.cos(a) * r, Math.sin(a) * r);
  };
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    uv1: number[] = [],
    col: number[] = [];
  const idx: number[] = [];
  const geomPrev = (k: number) => (k > 0 && rows[k - 1].x === rows[k].x && rows[k - 1].r === rows[k].r ? k - 2 : k - 1);
  const geomNext = (k: number) =>
    k < R - 1 && rows[k + 1].x === rows[k].x && rows[k + 1].r === rows[k].r ? k + 2 : k + 1;
  for (let j = 0; j <= N; j++)
    for (let k = 0; k < R; k++) {
      const p = P(j, k);
      const ta = P(j + 1, k).sub(P(j - 1, k));
      const kp = Math.max(0, geomPrev(k)),
        kn = Math.min(R - 1, geomNext(k));
      const ts = P(j, kn).sub(P(j, kp));
      const n = new THREE.Vector3().crossVectors(ta, ts).normalize();
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(0.01, 0.99);
      const row = rows[k];
      const u = j / N;
      if (row.tread) uv1.push(u, band(kind, (row.x + HALF[SHOULDER][0]) / (2 * HALF[SHOULDER][0])));
      else {
        const t = (HALF[SHOULDER][1] - row.r) / (HALF[SHOULDER][1] - RR);
        uv1.push(row.side > 0 ? -u : u, band(5, Math.min(1, Math.max(0, t))));
      }
      col.push(0, 1, 0);
    }
  const at = (j: number, k: number) => j * R + k;
  for (let j = 0; j < N; j++)
    for (let k = 0; k < R - 1; k++) {
      // the doubled shoulder rows sit on top of each other: no quad between them
      if (rows[k].x === rows[k + 1].x && rows[k].r === rows[k + 1].r) continue;
      const a = at(j, k),
        b = at(j + 1, k),
        c = at(j + 1, k + 1),
        d = at(j, k + 1);
      idx.push(a, b, c, a, c, d);
    }
  // rim face on the outer bead's ring, the inner plate on the inner bead's ring, a hub on the plate
  const vert = (p: number[], n: number[], t: number[], c: number[]) => {
    pos.push(...p);
    nor.push(...n);
    uv.push(...t);
    // inside the flat rows, but varying: the normal map's tangent frame comes from these uvs' derivatives
    uv1.push(0.5 + 0.2 * p[1], FLAT + (0.5 * p[2]) / ATLAS_H);
    col.push(...c);
    return pos.length / 3 - 1;
  };
  const ring = (x: number, r: number, j: number) => {
    const a = (j / N) * Math.PI * 2;
    return [x, Math.cos(a) * r, Math.sin(a) * r];
  };
  const rimUv = (j: number) => {
    const a = (j / N) * Math.PI * 2;
    return [0.5 - 0.5 * Math.sin(a), 0.5 + 0.5 * Math.cos(a)];
  };
  const white = [1, 1, 1],
    dark = [0.1, 0.1, 0.11],
    hub = [0.2, 0.2, 0.22];
  const fc = vert([XF, 0, 0], [1, 0, 0], [0.5, 0.5], white);
  const face: number[] = [];
  for (let j = 0; j <= N; j++) face.push(vert(ring(XF, RR, j), [1, 0, 0], rimUv(j), white));
  for (let j = 0; j < N; j++) idx.push(fc, face[j], face[j + 1]);
  const plate: number[] = [],
    inner: number[] = [];
  for (let j = 0; j <= N; j++) {
    plate.push(vert(ring(-XF, RR, j), [-1, 0, 0], [0.01, 0.99], dark));
    inner.push(vert(ring(-XF, 0.3, j), [-1, 0, 0], [0.01, 0.99], dark));
  }
  for (let j = 0; j < N; j++) idx.push(plate[j], inner[j], inner[j + 1], plate[j], inner[j + 1], plate[j + 1]);
  const M = 16;
  const hc = vert([-XF - 0.06, 0, 0], [-1, 0, 0], [0.01, 0.99], hub);
  const h0: number[] = [],
    h1: number[] = [];
  for (let j = 0; j <= M; j++) {
    const a = (j / M) * Math.PI * 2;
    const n = [-0.6, Math.cos(a) * 0.8, Math.sin(a) * 0.8];
    h0.push(vert([-XF, Math.cos(a) * 0.3, Math.sin(a) * 0.3], n, [0.01, 0.99], hub));
    h1.push(vert([-XF - 0.06, Math.cos(a) * 0.22, Math.sin(a) * 0.22], n, [0.01, 0.99], hub));
  }
  for (let j = 0; j < M; j++) idx.push(h0[j], h1[j], h1[j + 1], h0[j], h1[j + 1], h0[j + 1], hc, h1[j + 1], h1[j]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("uv1", new THREE.Float32BufferAttribute(uv1, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** The wheel's look, shared by the plain material and the batch's (whose per-wheel values are flat varyings). */
function patchFragment(sh: Shader, inputs: string): void {
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", `#include <common>\n${inputs}\nuniform sampler2D uTyre;`)
    .replace(
      "#include <lights_fragment_end>",
      // (the rim is metal: its highlights take the finish's colour too, or a gold or black rim reads as chrome)
      "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * (vColor.g > 0.5 && vColor.r < 0.5 ? vec3(dot(uLocal, vec3(0.3, 0.59, 0.11))) : uLocal);\nif (vColor.r > 0.5) { reflectedLight.directSpecular *= uTint; reflectedLight.indirectSpecular *= uTint; }",
    )
    .replace(
      "#include <opaque_fragment>",
      `float fres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
      // (rubber is the green vertices; the rim face is white, so test red too: it was being drained with the rubber,
      // which is why gold and black rims looked chrome)
      if (vColor.g > 0.5 && vColor.r < 0.5) {
        // rubber stays near-black and neutral under coloured arena light: a grey rim sheen, the colour mostly drained
        outgoingLight += 0.12 * vec3(dot(uRim, vec3(0.3, 0.59, 0.11))) * fres;
        outgoingLight = mix(outgoingLight, vec3(dot(outgoingLight, vec3(0.3, 0.59, 0.11))), 0.75);
      } else outgoingLight += 0.6 * uRim * fres * (vColor.r > 0.5 ? uTint : vec3(1.0));
      #include <opaque_fragment>`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      if (vColor.r > 0.5) diffuseColor.rgb *= uTint;
      else if (vColor.g > 0.5) {
        // the tread / sidewall, blurred round the tyre while it spins (no strobing)
        float bias = clamp(log2(1.0 + uBlur * 60.0), 0.0, 1.5);
        vec3 s = vec3(0.0);
        for (int i = 0; i < 5; i++)
          s += texture2D(uTyre, vNormalMapUv + vec2((float(i) / 4.0 - 0.5) * uBlur, 0.0), bias).rgb;
        diffuseColor.rgb = s * (1.5 / 5.0) * (1.0 - 4.0 * min(uBlur, 0.06));
      }`,
    )
    .replace(
      "#include <specularmap_fragment>",
      "float specularStrength = vColor.r > 0.5 ? 0.6 + 0.4 * diffuseColor.g : vColor.g > 0.5 ? 0.35 : 0.08;",
    );
}

/** The wheel material: the rim face from the rim atlas cell `rim` (tinted), the tyre from the tyre atlas. `lights`:
 * the body material's uLocal / uRim (the baked light where the car is, its rim light), so the wheels match the body. */
export function tyreMaterial(
  rim: THREE.Texture,
  tint: THREE.Color,
  lights?: Record<string, { value: unknown }>,
): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({
    map: rim,
    normalMap: nrm,
    vertexColors: true,
    shininess: 90,
    specular: 0x888888,
  });
  if (nrm) nrm.channel = 1;
  const u = {
    uTint: { value: tint },
    uTyre: { value: alb },
    uBlur: { value: 0 },
    uLocal: lights?.uLocal ?? { value: new THREE.Color(0, 0, 0) },
    uRim: lights?.uRim ?? { value: new THREE.Color(0, 0, 0) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    Object.assign(sh.uniforms, u);
    patchFragment(sh, "uniform vec3 uTint, uLocal, uRim;\nuniform float uBlur;");
  };
  m.customProgramCacheKey = () => "carwheel3";
  return m;
}

/** The batch's material (src/view/wheelBatch.ts): the same shader with each wheel's view-space matrices, rim cell,
 * finish, blur, normal strength and light as instance attributes instead of uniforms. */
export function tyreBatchMaterial(rims: THREE.Texture): THREE.MeshPhongMaterial {
  const m = tyreMaterial(rims, new THREE.Color());
  const flat = "vec3 uTint, uLocal, uRim;\nflat varying float uBlur, uNormal, uOoze;";
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    sh.uniforms.uTyre = { value: alb };
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute vec4 i0, i1, i2, i3, i4, i5, i6;\nattribute vec3 i7;\nattribute vec4 i8;\nflat varying ${flat}`,
      )
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        vMapUv = uv / 3.0 + vec2(i4.w, i5.w);
        uTint = vec3(i0.w, i1.w, i2.w);
        uBlur = i3.w;
        uNormal = i6.w;
        uLocal = i7;
        uRim = i8.xyz;
        uOoze = i8.w;`,
      )
      .replace(
        "#include <defaultnormal_vertex>",
        "vec3 transformedNormal = mat3(i4.xyz, i5.xyz, i6.xyz) * objectNormal;",
      )
      .replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        mvPosition = mat4(i0.xyz, 0.0, i1.xyz, 0.0, i2.xyz, 0.0, i3.xyz, 1.0) * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    patchFragment(sh, `flat varying ${flat}`);
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      THREE.ShaderChunk.normal_fragment_maps.replace("normalScale", "vec2(uNormal)"),
    );
    // Atomic's ooze on it (src/view/ooze.ts): gobs round the tread and the sidewall, spatter on the rim
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <opaque_fragment>",
      `if (uOoze > 0.0) {
        bool rubber = vColor.g > 0.5 && vColor.r < 0.5;
        vec2 g = rubber ? vNormalMapUv * vec2(37.7, 9.0) : vMapUv * 90.0;
        float gob = 0.5 + 0.28 * sin(g.x + 2.0 * sin(g.y)) + 0.22 * sin(g.x * 2.0 + g.y * 1.7 + 1.3);
        gob = mix(smoothstep(0.35, 0.7, gob), 0.5, min(uBlur * 25.0, 1.0));
        outgoingLight = mix(outgoingLight, vec3(0.1, 1.0, 0.035) * uOoze * (0.55 + 0.45 * gob), gob * (rubber ? 0.9 : 0.4) * min(uOoze * 3.0, 1.0));
      }
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => "carwheels3";
  return m;
}

/** Tread blur and normal strength of a wheel spinning at `w` rad/s over a frame of `dt` s. */
export function wheelSpin(w: number, dt: number, out: { blur: number; k: number }): void {
  const du = Math.min(0.06, (Math.abs(w) * Math.max(dt, 1 / 240)) / (Math.PI * 2));
  out.blur = du < 0.004 ? 0 : du;
  out.k = 1 - Math.min(1, Math.max(0, (du - 0.004) / 0.03));
}
