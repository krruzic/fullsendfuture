// Glide wings (docs/cars.md, Wings): one procedural swept aerofoil per side (Rush 2049's wings come out of the car's
// flanks: tapered, swept, a pod at the tip), ~250 triangles each: a cambered NACA-style section lofted over a swept,
// tapered planform with a little dihedral, a slide rail and hinge knuckle at the root, an endplate fin and a tip pod
// with a glowing nozzle (the wingtip vortices start there, src/view/fx.ts). Painted in the car's three zones from a
// small generated mask (zone 1 skin = a plain field for liveries, a zone 2 chevron and tip band, zone 3 leading edge
// and flaps, panel lines and rivets). Deploy: the rail slides out of the sill, then the wing swings forward from
// swept-back-and-drooped to spread with a little overshoot; the anchor is found on each body (cars.json `wing`
// overrides: y, z, scale).
import * as THREE from "three";
import { leafTexture } from "./leaf.ts";
import { carMask } from "./carMask.ts";
import { carDef, carTuning } from "../sim/cars.ts";
import { defaultTuning } from "../sim/tuning.ts";
import { bodyGeometry } from "./carModels.ts";

/** Wing planform in metres for a 4.6 m car (scaled per car): root at x 0 (the hinge), span outward along +x. */
const SPAN = 1.45;
const ROOT = { le: 0.36, te: -0.7, t: 0.1 };
const TIP = { le: -0.22, te: -0.66, t: 0.075 };
const DIHEDRAL = 0.08;
const SLIDE = 0.34;
const SWEEP_BACK = 1.35;
const DROOP = 0.35;

interface Anchor {
  x: number;
  y: number;
  z: number;
  k: number;
}
const anchors = new Map<string, Anchor>();

/** Where a car's left wing hinge sits (car frame) and its scale: on the body's flank between the wheels. */
function anchor(id: string): Anchor {
  let a = anchors.get(id);
  if (a) return a;
  const def = carDef(id);
  const T = defaultTuning();
  const c = carTuning(T, id).car;
  const comp = T.sim.gravity / (2 * Math.PI * c.springHz) ** 2;
  const yc = c.wheelY - c.suspRest + comp;
  const o = def?.wing ?? {};
  const z = o.z ?? (c.wheelFront + c.wheelBack) / 2 - 0.15;
  const y = o.y ?? yc + 0.2;
  let x = (def?.body[1] ?? 2) / 2 - 0.1;
  const geo = bodyGeometry(id);
  if (geo) {
    const p = geo.attributes.position;
    let best = 0;
    for (let i = 0; i < p.count; i++)
      if (Math.abs(p.getZ(i) - z) < 0.45 && Math.abs(p.getY(i) - y) < 0.14) best = Math.max(best, Math.abs(p.getX(i)));
    if (best > 0.2) x = best - 0.05;
  }
  const k = o.scale ?? Math.min(1.1, Math.max(0.82, (def?.body[0] ?? 4.6) / 4.6));
  a = { x, y, z, k };
  anchors.set(id, a);
  return a;
}

const ease = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const backOut = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

const tmpE = new THREE.Euler(0, 0, 0, "YXZ");
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();

/** A wing's transform in the car frame at deploy amount `o` (0..1); side 1 = left (+x), -1 = right. */
export function wingMatrix(id: string, side: number, o: number, m: THREE.Matrix4): THREE.Matrix4 {
  const a = anchor(id);
  const s = ease(0, 0.4, o);
  const t = Math.min(1, Math.max(0, (o - 0.2) / 0.8));
  const sw = backOut(t);
  tmpE.set(0, side * SWEEP_BACK * (1 - sw), -side * DROOP * (1 - ease(0, 1, t)));
  tmpQ.setFromEuler(tmpE);
  tmpP.set(side * (a.x - SLIDE * a.k * (1 - s)), a.y, a.z);
  tmpS.setScalar(a.k);
  return m.compose(tmpP, tmpQ, tmpS);
}

const tipLocal = new THREE.Vector3(SPAN + 0.02, DIHEDRAL + 0.0, TIP.te - 0.12);
const tmpM = new THREE.Matrix4();
/** The rear of a wing's tip pod in the car frame (wingtip vortices start here). */
export function wingTip(id: string, side: number, o: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * tipLocal.x, tipLocal.y, tipLocal.z).applyMatrix4(wingMatrix(id, side, o, tmpM));
}

// --- the mesh -------------------------------------------------------------------------------------------------------

/** Vertex colour: r = surface kind (1 skin from the mask, 0.5 zone 2 paint, 0 metal), g = glow, b = shade. */
function build(): THREE.BufferGeometry {
  const pos: number[] = [],
    nrm: number[] = [],
    uv: number[] = [],
    colr: number[] = [];
  const v = (p: number[], n: number[], t: number[], c: number[]) => {
    pos.push(...p);
    nrm.push(...n);
    uv.push(...t);
    colr.push(...c);
  };
  const SKIN = [1, 0, 1],
    Z2 = [0.5, 0, 0.9],
    METAL = [0, 0, 0.55],
    DARK = [0, 0, 0.3],
    GLOW = [0, 1, 1];
  const tri = (a: number[][], b: number[][], c: number[][]) => {
    for (const [p, n, t, k] of [a, b, c]) v(p, n, t, k);
  };
  // aerofoil: chord stations (0 = leading edge), half thickness (NACA 00xx), camber lifts the top a little
  const C = [0, 0.03, 0.1, 0.22, 0.38, 0.58, 0.8, 1];
  const half = (c: number) =>
    5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
  const camber = (c: number) => 0.04 * Math.sin(Math.PI * c);
  const X = [0, 0.16, 0.8, SPAN];
  const at = (x: number) => {
    const f = x / SPAN;
    return {
      le: ROOT.le + (TIP.le - ROOT.le) * f,
      te: ROOT.te + (TIP.te - ROOT.te) * f,
      t: ROOT.t + (TIP.t - ROOT.t) * f,
      y: DIHEDRAL * f,
    };
  };
  // surface point (x, chord c, top?) -> position; normals from neighbours
  const P = (x: number, c: number, top: boolean) => {
    const s = at(x);
    const ch = s.le - s.te;
    const y = s.y + (camber(c) + (top ? 1 : -1) * half(c)) * s.t * ch * 0.5 * 2.2;
    return [x, y, s.le - c * ch];
  };
  const N = (x: number, c: number, top: boolean) => {
    const e = 1e-3;
    const a = P(x, Math.min(1, c + e), top),
      b = P(x, Math.max(0, c - e), top),
      d = P(Math.min(SPAN, x + 0.01), c, top),
      f = P(Math.max(0, x - 0.01), c, top);
    const tc = new THREE.Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const ts = new THREE.Vector3(d[0] - f[0], d[1] - f[1], d[2] - f[2]);
    const n = top ? ts.cross(tc) : tc.cross(ts);
    if (c < 0.01) n.set(0, top ? 0.2 : -0.2, 1);
    n.normalize();
    return [n.x, n.y, n.z];
  };
  for (const top of [true, false]) {
    const vOff = top ? 0 : 0.5;
    for (let i = 0; i < X.length - 1; i++)
      for (let j = 0; j < C.length - 1; j++) {
        const q = [
          [X[i], C[j]],
          [X[i + 1], C[j]],
          [X[i + 1], C[j + 1]],
          [X[i], C[j + 1]],
        ].map(([x, c]) => [P(x, c, top), N(x, c, top), [x / SPAN, vOff + c * 0.5], SKIN]);
        if (top) {
          tri(q[0], q[1], q[2]);
          tri(q[0], q[2], q[3]);
        } else {
          tri(q[0], q[2], q[1]);
          tri(q[0], q[3], q[2]);
        }
      }
  }
  // box helper: centre, half sizes, colour (flat normals)
  const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, k: number[], skew = 0) => {
    const p = (sx: number, sy: number, sz: number) => [cx + sx * hx, cy + sy * hy + (sz > 0 ? skew : 0), cz + sz * hz];
    const faces: [number[], number[][]][] = [
      [
        [1, 0, 0],
        [p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)],
      ],
      [
        [-1, 0, 0],
        [p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), p(-1, -1, -1)],
      ],
      [
        [0, 1, 0],
        [p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)],
      ],
      [
        [0, -1, 0],
        [p(-1, -1, 1), p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1)],
      ],
      [
        [0, 0, 1],
        [p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)],
      ],
      [
        [0, 0, -1],
        [p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)],
      ],
    ];
    for (const [n, [a, b, c, d]] of faces) {
      tri([a, n, [0.99, 0.99], k], [b, n, [0.99, 0.99], k], [c, n, [0.99, 0.99], k]);
      tri([a, n, [0.99, 0.99], k], [c, n, [0.99, 0.99], k], [d, n, [0.99, 0.99], k]);
    }
  };
  // root: the slide rail (mostly inside the body) and the hinge knuckle
  box(-0.17, -0.005, -0.05, 0.2, 0.045, 0.34, DARK);
  const cyl = (
    x: number,
    y: number,
    z0: number,
    z1: number,
    r0: number,
    r1: number,
    k: number[],
    cap: number[] | null,
  ) => {
    const M = 8;
    for (let j = 0; j < M; j++) {
      const a0 = (j / M) * Math.PI * 2,
        a1 = ((j + 1) / M) * Math.PI * 2;
      const ring = (z: number, r: number, a: number) => [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
      const n = (a: number) => [Math.cos(a), Math.sin(a), 0];
      const t = [0.99, 0.99];
      tri([ring(z0, r0, a0), n(a0), t, k], [ring(z0, r0, a1), n(a1), t, k], [ring(z1, r1, a1), n(a1), t, k]);
      tri([ring(z0, r0, a0), n(a0), t, k], [ring(z1, r1, a1), n(a1), t, k], [ring(z1, r1, a0), n(a0), t, k]);
      if (cap)
        tri(
          [[x, y, z0], [0, 0, -1], t, cap],
          [ring(z0, r0 * 0.8, a1), [0, 0, -1], t, cap],
          [ring(z0, r0 * 0.8, a0), [0, 0, -1], t, cap],
        );
    }
  };
  cyl(0.03, 0, -0.62, 0.3, 0.05, 0.05, METAL, null);
  // endplate fin at the tip, swept, zone 2
  const tip = at(SPAN);
  box(SPAN - 0.015, tip.y + 0.07, (tip.le + tip.te) / 2 - 0.05, 0.014, 0.2, 0.25, Z2, -0.12);
  // tip pod: nose cone, body, glowing nozzle at the back
  const py = tip.y,
    px = SPAN + 0.02;
  cyl(px, py, tip.le + 0.14, tip.le + 0.32, 0.075, 0.012, METAL, null);
  cyl(px, py, TIP.te - 0.12, tip.le + 0.14, 0.085, 0.075, METAL, GLOW);
  return finish(pos, nrm, uv, colr);
}

function finish(pos: number[], nrm: number[], uv: number[], colr: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
  g.computeBoundingSphere();
  return g;
}

/** The right wing: the left one mirrored in x (winding flipped so it stays outward-facing). */
function mirror(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = Array.from(g.attributes.position.array),
    n = Array.from(g.attributes.normal.array),
    t = Array.from(g.attributes.uv.array),
    c = Array.from(g.attributes.color.array);
  for (let i = 0; i < p.length; i += 3) {
    p[i] = -p[i];
    n[i] = -n[i];
  }
  const swap = (a: number[], w: number) => {
    for (let i = 0; i < a.length; i += 3 * w)
      for (let k = 0; k < w; k++) [a[i + w + k], a[i + 2 * w + k]] = [a[i + 2 * w + k], a[i + w + k]];
  };
  swap(p, 3);
  swap(n, 3);
  swap(t, 2);
  swap(c, 3);
  return finish(p, n, t, c);
}

/** The paint mask: r, g, b = zone 1, 2, 3 weights, a = shade (panel lines, rivets). Top skin in v 0..0.5 (u span,
 * v chord from the leading edge), underside in 0.5..1. */
function maskTexture(): THREE.Texture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S,
        vv = (y + 0.5) / S;
      const top = vv < 0.5;
      const c = (top ? vv : vv - 0.5) * 2;
      let z = 1;
      let shade = 1;
      if (top) {
        // zone 2 chevron pointing out along the span, and the tip band
        const chev = Math.abs(c - 0.22 - 0.3 * Math.abs(u - 0.55)) < 0.075 && u > 0.22 && u < 0.88;
        if (chev || u > 0.9) z = 2;
        if (c < 0.07) z = 3;
        if (c > 0.8 && u > 0.16 && u < 0.9) z = 3;
      } else z = c < 0.07 || c > 0.8 ? 3 : 1;
      const line = (d: number, w = 0.01) => Math.abs(d) < w;
      if (line(c - 0.8, 0.016) && u > 0.16) shade = 0.25;
      if ((line(u - 0.16) || line(u - 0.53) || line(u - 0.9)) && c > 0.05) shade = 0.35;
      if (c > 0.8 && line(u - 0.53, 0.014)) shade = 0.15;
      if (line(c - 0.07)) shade = Math.min(shade, 0.45);
      // rivet rows along the spar lines
      const rv = (u * 40) % 1,
        onRow = line(c - 0.12, 0.016) || line(c - 0.72, 0.016);
      if (onRow && rv > 0.38 && rv < 0.62 && u > 0.18) shade = Math.min(shade, 0.5);
      // a faint wash toward the trailing edge
      shade *= 1 - 0.12 * c;
      const o = (y * S + x) * 4;
      data[o] = z === 1 ? 255 : 0;
      data[o + 1] = z === 2 ? 255 : 0;
      data[o + 2] = z === 3 ? 255 : 0;
      data[o + 3] = Math.round(shade * 255);
    }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let geos: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null;
let mask: THREE.Texture | null = null;

/** The leaf's size on a wing's skin (metres at scale 1). */
const LEAF_SKIN = 0.62;

/** The two wing meshes of a car (left, right): matrices set by poseWings. `lights`: the body material's uLocal / uRim
 * uniforms (the baked light where the car is and its rim light), shared so the wings match the body. `leaf`: a maple leaf
 * on the skins and end plates (src/view/leaf.ts), on plain paint. */
export function makeWings(
  zones: THREE.Color[],
  lights?: Record<string, { value: unknown }>,
  leaf = false,
): THREE.Mesh[] {
  if (!geos) {
    const l = build();
    geos = [l, mirror(l)];
    mask = maskTexture();
  }
  const m = new THREE.MeshPhongMaterial({ map: mask, vertexColors: true, shininess: 60, specular: 0x4a4a4a });
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    sh.uniforms.uZ = { value: zones };
    sh.uniforms.uLocal = lights?.uLocal ?? { value: new THREE.Color(0, 0, 0) };
    sh.uniforms.uRim = lights?.uRim ?? { value: new THREE.Color(0, 0, 0) };
    sh.uniforms.uLeaf = { value: leafTexture() };
    sh.uniforms.uLeafOn = { value: leaf ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uZ[3];
        uniform vec3 uLocal, uRim;
        uniform sampler2D uLeaf;
        uniform float uLeafOn;
        varying vec3 vWP;`,
      )
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * uLocal;",
      )
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);\n#include <opaque_fragment>",
      )
      .replace(
        "#include <map_fragment>",
        `vec4 wm = texture2D(map, vMapUv);
        vec3 skin = (wm.r * uZ[0] + wm.g * uZ[1] + wm.b * uZ[2]) / max(1e-3, wm.r + wm.g + wm.b) * (0.4 + 0.6 * wm.a);
        vec3 metal = vec3(0.3, 0.31, 0.34) * vColor.b;
        vec3 plate = uZ[1] * vColor.b;
        // (its derivatives before any branch)
        vec2 onSkin = vec2(abs(vWP.x) - ${(SPAN * 0.5).toFixed(3)}, vWP.z - ${((ROOT.le + ROOT.te + TIP.le + TIP.te) / 4).toFixed(3)}) / ${LEAF_SKIN.toFixed(2)} + 0.5;
        vec2 onPlate = vec2(vWP.z - ${((TIP.le + TIP.te) / 2 - 0.05).toFixed(3)}, vWP.y - ${(DIHEDRAL + 0.01).toFixed(3)}) / 0.33 + 0.5;
        float a = texture2D(uLeaf, onSkin).r, b = texture2D(uLeaf, onPlate).r;
        if (uLeafOn > 0.5) {
          if (vMapUv.x < 0.9) skin = mix(uZ[0], uZ[1], a) * (0.4 + 0.6 * wm.a);
          plate = mix(plate, uZ[0], b);
        }
        diffuseColor.rgb = vColor.r > 0.75 ? skin : vColor.r > 0.25 ? plate : metal;`,
      )
      .replace("#include <color_fragment>", "")
      .replace("#include <specularmap_fragment>", "float specularStrength = vColor.r > 0.25 ? 0.5 + 0.5 * wm.a : 0.8;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.g * vec3(0.35, 0.95, 1.0) * 2.2;",
      );
  };
  m.customProgramCacheKey = () => "carwing";
  return geos.map((g) => {
    const w = new THREE.Mesh(g, m);
    w.matrixAutoUpdate = false;
    w.visible = false;
    return w;
  });
}

/** Place both wings for deploy amount `o` (hidden while stowed). */
export function poseWings(id: string, wings: THREE.Mesh[], o: number): void {
  wings.forEach((w, k) => {
    w.visible = o > 0.02;
    if (w.visible) wingMatrix(id, k === 0 ? 1 : -1, o, w.matrix);
  });
}
