// Tundra's light banks (Rush's lattice skylights; data/lights.json's grids are their baked light): over each long
// wall a raked bank of troffer luminaires in a steel frame that stands on the wall (stub columns, a sill beam,
// mullions on the wall's 15 m ribs, purlins, a head beam, braced end frames and back legs down to the ground), not
// a glowing sheet in the air. The lamp faces are drawn by a shader: recessed cells with a diffuser and two tubes
// each, uneven cell to cell, a few dim or dead, averaged out with distance (no moire, no blown white slab).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ArenaDef } from "../../sim/arena.ts";
import { HASH_GLSL } from "./kit.ts";
import { ENV_GLSL, envL, envMat, envUniforms } from "./envTex.ts";
import { DAY_GLSL, DAY_U } from "../day/relight.ts";

export function tundraLightBanks(def: ArenaDef): THREE.Group {
  const g = new THREE.Group();
  const hx = def.boards?.hx ?? 121,
    hz = def.boards?.hz ?? 81;
  const RISE = 17,
    RUN = 14,
    Y0 = 13,
    Z0 = hz + 1.5;
  const SL = Math.hypot(RISE, RUN);
  const W = hx * 2 + 6;
  const BAY = 15,
    ROWS = 3;
  const lamp = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...envUniforms(), ...DAY_U },
    vertexShader: /* glsl */ `
      attribute vec2 aCell; varying vec2 vCell;
      void main() { vCell = aCell; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vCell;
      ${HASH_GLSL}
      ${ENV_GLSL}
      ${DAY_GLSL}
      void main() {
        // (the back: profiled sheet over the lamps' housings)
        vec3 back = envTex(${envL("clad")}.0, vCell * 1.5);
        if (!gl_FrontFacing) { gl_FragColor = vec4(vec3(0.03, 0.038, 0.055) * back * dyLit, 1.0); return; }
        vec2 id = floor(vCell), f = fract(vCell);
        vec2 px = fwidth(vCell);
        float far = smoothstep(0.12, 0.45, max(px.x, px.y));
        // the cell: a steel rim, a recessed diffuser brighter over its two tubes, darker into the corners
        vec2 e = min(f, 1.0 - f);
        float rim = smoothstep(0.055 - px.x, 0.055 + px.x, e.x) * smoothstep(0.055 - px.y, 0.055 + px.y, e.y);
        float tube = max(exp(-pow((f.x - 0.3) / 0.085, 2.0)), exp(-pow((f.x - 0.7) / 0.085, 2.0)));
        float body = 0.5 + 0.2 * smoothstep(0.0, 0.3, e.y) + 0.55 * tube * smoothstep(0.06, 0.2, e.y);
        body *= 0.82 + 0.18 * smoothstep(0.05, 0.3, e.x);
        // louvre blades across the diffuser
        body *= mix(0.86 + 0.14 * step(0.22, abs(fract(f.y * 6.0) - 0.5)), 0.95, far);
        float h = h21(id + 7.0);
        float lvl = 0.86 + 0.28 * h21(id * 1.7 + 3.0);
        if (h > 0.988) lvl = 0.06; else if (h > 0.955) lvl *= 0.55;
        float v = mix(mix(0.03, body, rim), 0.62, far) * lvl;
        vec3 tintc = mix(vec3(0.80, 0.90, 1.0), vec3(0.95, 0.97, 1.0), h21(id + 19.0));
        // frost creeping over the lower corners of each cell
        float frost = (1.0 - smoothstep(0.0, 0.35, f.y + (h21(floor(vCell * 9.0)) - 0.5) * 0.25)) * (1.0 - far);
        v = mix(v, 0.34, frost * 0.45);
        // (off by day: grey reflectors and dead tubes behind wired glass, the sky in it, snow along the sills)
        float glassy = 0.05 + 0.1 * tube * (1.0 - far) + 0.05 * far + 0.035 * h21(id + 3.0);
        vec3 off = (vec3(0.8, 0.95, 1.1) * glassy * mix(0.35, 1.0, rim) + 0.5 * smoothstep(0.16, 0.05, f.y + 0.05 * h21(floor(vCell * 7.0))) * (1.0 - far * 0.7)) * (dySky + dyKey.rgb * 0.45);
        gl_FragColor = vec4(tintc * v * 1.32 * dyLamp.x + off * (1.0 - dyKey.w), 1.0);
      }`,
  });
  const steelMat = envMat(new THREE.MeshBasicMaterial({ vertexColors: true }), "steel", HASH_GLSL);
  const lit = new THREE.Color(0.13, 0.17, 0.24),
    dark = new THREE.Color(0.035, 0.045, 0.065),
    snow = new THREE.Color(0.42, 0.5, 0.64);
  const boxes: THREE.BufferGeometry[] = [];
  /** A beam from a to b (square section w), coloured by which way each face looks (snow on top, lit toward the
   * lamps, dark behind). */
  const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, glow = 1) => {
    const len = a.distanceTo(b);
    const geo = new THREE.BoxGeometry(w, w, len).toNonIndexed();
    const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0.001));
    m.setPosition(a.clone().add(b).multiplyScalar(0.5));
    geo.applyMatrix4(m);
    const n = geo.getAttribute("normal"),
      p = geo.getAttribute("position");
    const col = new Float32Array(n.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n.count; i++) {
      const inward = -n.getZ(i) * Math.sign(p.getZ(i));
      if (n.getY(i) > 0.6) c.copy(snow);
      else c.copy(dark).lerp(lit, Math.max(0, inward * 0.8 + 0.2) * glow);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.deleteAttribute("uv");
    boxes.push(geo);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const panels: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // a point on the bank's face: u along the wall, t 0..1 up the slope, d m proud of the face (toward the arena)
    const nrm = V(0, RUN / SL, (-RISE / SL) * s);
    const at = (u: number, t: number, d = 0) => V(u, Y0 + RISE * t, s * (Z0 + RUN * t)).addScaledVector(nrm, d);
    const xs: number[] = [];
    for (let x = -W / 2; x <= W / 2 + 0.01; x += W / Math.round(W / BAY)) xs.push(x);
    // luminaires: one per bay and row, 0.3 m gaps under the mullions and purlins
    for (let i = 0; i + 1 < xs.length; i++)
      for (let r = 0; r < ROWS; r++) {
        const u0 = xs[i] + 0.3,
          u1 = xs[i + 1] - 0.3,
          t0 = r / ROWS + 0.35 / SL,
          t1 = (r + 1) / ROWS - 0.35 / SL;
        const nu = Math.round((u1 - u0) / 1.45),
          nv = Math.round(((t1 - t0) * SL) / 1.7);
        const q = [at(u0, t0), at(u1, t0), at(u1, t1), at(u0, t1)];
        const cu = i * 16 + (s > 0 ? 400 : 0),
          cv = r * 8;
        const cell = [
          [cu, cv],
          [cu + nu, cv],
          [cu + nu, cv + nv],
          [cu, cv + nv],
        ];
        const geo = new THREE.BufferGeometry();
        const order = s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        geo.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(
            order.flatMap((k) => q[k].toArray()),
            3,
          ),
        );
        geo.setAttribute(
          "aCell",
          new THREE.Float32BufferAttribute(
            order.flatMap((k) => cell[k]),
            2,
          ),
        );
        panels.push(geo);
      }
    for (const x of xs) {
      // a stub column on the wall, the mullion up the face, a back leg to the ground and a brace
      beam(V(x, 9.6, s * (Z0 + 0.2)), at(x, 0, -0.2), 0.7);
      beam(at(x, -0.02, 0.12), at(x, 1.02, 0.12), 0.5);
      beam(V(x, 0, s * (Z0 + RUN + 1.2)), at(x, 1, -0.9), 0.6, 0.3);
      beam(at(x, 0, -0.5), V(x, Y0 + RISE * 0.45, s * (Z0 + RUN + 1.2)), 0.35, 0.3);
    }
    for (let r = 0; r <= ROWS; r++)
      beam(at(-W / 2 - 0.3, r / ROWS, 0.1), at(W / 2 + 0.3, r / ROWS, 0.1), r % ROWS ? 0.5 : 0.8);
    // a walkway rail along the head
    beam(at(-W / 2, 1, 1.2), at(W / 2, 1, 1.2), 0.12);
  }
  const pm = new THREE.Mesh(mergeGeometries(panels)!, lamp);
  const sm = new THREE.Mesh(mergeGeometries(boxes)!, steelMat);
  pm.matrixAutoUpdate = sm.matrixAutoUpdate = false;
  g.add(pm, sm);
  return g;
}
