// The Dungeon has no outside; its "surroundings" are what lies under the play space: the bottom of the chasm. A slow
// river of glowing slime 41 m down (the green light the chasm's rock is baked with: src/sim/arenas/dungeonDress.ts),
// drifting layers of mist between it and the lip so the depth reads, and slime running out of three drains in the
// chasm's faces (their spouts are deco prims). All below the kill height (-7 m): nothing here is in the play space.
// The hall's air (the mood pass, docs/handoff/mood-dungeon.md) is drawn here too, light only, nothing solid: a
// flickering glow round every lamp of the arena (def.lights: the lanterns, chandeliers and crystals), soft cones
// and drifting dust under the chandeliers, and the slime's green glow rising past the chasm's lip.
import * as THREE from "three";
import { GLOW } from "../glow.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import { noiseTexture } from "../noise.ts";
import { cones, envGroup, lin, rng, type V3 } from "./kit.ts";

const CX = 52,
  CZ = 8,
  BED = -41;
/** Drains: x, the face (z sign), the spout's height. Matches dungeonDress.ts DRAINS. */
export const DRAINS: [number, number, number][] = [
  [-9, -1, -9.5],
  [21, 1, -10.5],
  [-41, 1, -9],
];

export function dungeon(c: EnvCtx): Surround {
  const root = envGroup();
  const tNoise = { value: noiseTexture() };
  const time = c.time;
  const add = (m: THREE.Mesh, order: number) => {
    // (under the floor, inside the fence's footprint: below the kill height, so outside the play space)
    m.userData.air = true;
    m.renderOrder = order;
    m.frustumCulled = false;
    root.add(m);
  };
  const plane = (y: number) => {
    const g = new THREE.PlaneGeometry(CX * 2, CZ * 2);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    return g;
  };
  // the river
  add(
    new THREE.Mesh(
      plane(BED),
      new THREE.ShaderMaterial({
        uniforms: { tNoise, time },
        vertexShader: /* glsl */ `
          varying vec3 vW;
          void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tNoise; uniform float time;
          varying vec3 vW;
          void main() {
            vec2 p = vW.xz;
            // a slow current along the chasm, bent by the banks; brighter veins where two layers meet
            vec2 w = texture2D(tNoise, p / 37.0 + vec2(time * 0.004, 0.0)).rg - 0.5;
            float a = texture2D(tNoise, (p + w * 9.0) / 23.0 + vec2(time * 0.011, time * 0.002)).g;
            float b = texture2D(tNoise, (p - w * 6.0) / 11.0 + vec2(time * 0.019, -time * 0.004)).b;
            float vein = smoothstep(0.42, 0.5, a) * smoothstep(0.62, 0.5, a);
            float crust = smoothstep(0.35, 0.75, b);
            float bank = smoothstep(${CZ.toFixed(1)}, ${(CZ - 4).toFixed(1)}, abs(p.y));
            vec3 col = mix(vec3(0.004, 0.03, 0.012), vec3(0.05, 0.55, 0.16), a * a * bank);
            col += vec3(0.25, 1.9, 0.6) * vein * bank * (0.5 + 0.5 * crust);
            col *= 0.75 + 0.25 * sin(time * 0.7 + p.x * 0.11);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    ),
    0,
  );
  // mist: sheets between the river and the lip, thicker toward the bottom
  const mist = new THREE.ShaderMaterial({
    uniforms: { tNoise, time },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tNoise; uniform float time;
      varying vec3 vW;
      void main() {
        float k = (vW.y + 10.0) / ${(BED + 10).toFixed(1)};
        vec2 p = vW.xz + vW.y * 3.1;
        float n = texture2D(tNoise, p / 43.0 + vec2(time * 0.006, time * 0.002 * (1.0 + k))).r * 0.6
          + texture2D(tNoise, p / 15.0 - vec2(time * 0.009, 0.0)).g * 0.4;
        float a = smoothstep(0.25, 0.8, n) * mix(0.3, 0.62, k);
        // the view's own depth through the sheet: thin when looked at edge-on from inside the chasm
        a *= smoothstep(0.0, 6.0, abs(cameraPosition.y - vW.y));
        vec3 col = mix(vec3(0.012, 0.05, 0.03), vec3(0.03, 0.2, 0.08), k * k);
        gl_FragColor = vec4(col, a);
      }`,
  });
  const sheets = c.lite ? [-18, -30] : [-12, -17, -22, -27, -32, -37];
  const geos = sheets.map(plane);
  const mg = new THREE.BufferGeometry();
  const pos: number[] = [],
    idx: number[] = [];
  geos.forEach((g, i) => {
    pos.push(...(g.getAttribute("position").array as Float32Array));
    idx.push(...Array.from(g.getIndex()!.array).map((v) => v + i * 4));
  });
  mg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  mg.setIndex(idx);
  add(new THREE.Mesh(mg, mist), 2);
  // the falls
  if (!c.lite) {
    const fp: number[] = [],
      fu: number[] = [],
      fi: number[] = [];
    DRAINS.forEach(([x, sz, y], i) => {
      const z = sz * (CZ - 1.15),
        w = 0.55;
      fp.push(x - w, y, z, x + w, y, z, x + w * 1.6, BED, z, x - w * 1.6, BED, z);
      fu.push(0, 0, 1, 0, 1, y - BED, 0, y - BED);
      fi.push(...[0, 1, 2, 0, 2, 3].map((v) => v + i * 4));
    });
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3));
    fg.setAttribute("uv", new THREE.Float32BufferAttribute(fu, 2));
    fg.setIndex(fi);
    add(
      new THREE.Mesh(
        fg,
        new THREE.ShaderMaterial({
          uniforms: { tNoise, time },
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          vertexShader: /* glsl */ `
            varying vec2 vUv; varying vec3 vW;
            void main() { vUv = uv; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
          fragmentShader: /* glsl */ `
            uniform sampler2D tNoise; uniform float time;
            varying vec2 vUv; varying vec3 vW;
            void main() {
              float fall = vUv.y;
              // strands speeding up as they drop, breaking into drips lower down
              float t = time * (0.55 + 0.02 * fall);
              float s = texture2D(tNoise, vec2(vUv.x * 0.16 + vW.x * 0.13, fall * 0.011 - t * 0.2)).b;
              float s2 = texture2D(tNoise, vec2(vUv.x * 0.05 + 0.4, fall * 0.035 - t * 0.37)).g;
              float core = 1.0 - abs(vUv.x - 0.5) * 2.0;
              float a = smoothstep(0.0, 0.6, core) * smoothstep(0.38, 0.7, s) * (0.4 + 0.6 * s2);
              a *= mix(1.0, smoothstep(0.35, 0.7, s2), smoothstep(5.0, 20.0, fall));
              a *= smoothstep(0.0, 0.4, fall) * (1.0 - 0.7 * smoothstep(6.0, 30.0, fall));
              gl_FragColor = vec4(vec3(0.1, 0.7, 0.24) * a, 1.0);
            }`,
        }),
      ),
      1,
    );
  }
  hallAir(c, tNoise, add);
  return { root };
}

/** Light in the hall's air: glows, cones, dust, the chasm's glow. Four draws (two on phones). */
function hallAir(c: EnvCtx, tNoise: { value: THREE.Texture }, add: (m: THREE.Mesh, order: number) => void): void {
  const time = c.time;
  const lamps = (c.def.lights ?? []).filter((l) => l.p[1] > 0 && !l.at);
  // glows: a camera-facing sprite per lamp; flames flicker, crystals breathe
  const gp: number[] = [],
    gc: number[] = [],
    gk: number[] = [],
    gi: number[] = [];
  lamps.forEach((l, i) => {
    const col = lin(l.color);
    const big = l.tag === "big";
    const flame = col[0] > col[2];
    // (the lamp sits under its lantern's middle; the chandelier's is at its wheel)
    const y = l.p[1] + (big ? 0 : 0.35);
    const size = big ? (flame ? 5.5 : 4.2) : flame ? 1.7 : 2.1;
    const gain = (big ? (flame ? 0.5 : 0.75) : flame ? 0.8 : 0.95) * GLOW.halo;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      gp.push(l.p[0], y, l.p[2]);
      gc.push(col[0] * gain, col[1] * gain, col[2] * gain, flame ? 1 : 0);
      gk.push(u, v, size, (i * 0.618) % 1);
    }
    gi.push(...[0, 1, 2, 0, 2, 3].map((k) => k + i * 4));
  });
  const gg = new THREE.BufferGeometry();
  gg.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3));
  gg.setAttribute("aCol", new THREE.Float32BufferAttribute(gc, 4));
  gg.setAttribute("aK", new THREE.Float32BufferAttribute(gk, 4));
  gg.setIndex(gi);
  const fogDensity = { value: c.air.density };
  add(
    new THREE.Mesh(
      gg,
      new THREE.ShaderMaterial({
        uniforms: { time, fogDensity },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aCol; attribute vec4 aK;
          uniform float time; uniform float fogDensity;
          varying vec2 vUv; varying vec3 vCol;
          void main() {
            vec4 mv = viewMatrix * vec4(position, 1.0);
            float d = -mv.z;
            float ph = aK.w * 6.283;
            // a flame: two beating flutters, a slow sway and now and then a gutter (it read as a steady glow at
            // +-9%); a crystal: a slow breath
            float gut = pow(max(sin(time * 0.83 + ph * 5.0) * sin(time * 2.9 + ph * 11.0), 0.0), 6.0);
            float f = aCol.a > 0.5
              ? 0.84 + 0.15 * sin(time * 11.0 + ph * 7.0) * sin(time * 6.1 + ph * 3.0) + 0.09 * sin(time * 2.3 + ph)
                - 0.3 * gut
              : 0.88 + 0.12 * sin(time * 0.9 + ph);
            vUv = aK.xy;
            vCol = aCol.rgb * f * smoothstep(1.5, 6.0, d) * exp(-fogDensity * d);
            // (toward the eye by the fixture's depth, so its cage does not cut the glow in half)
            mv.xyz *= max(d - 0.7, 0.1) / max(d, 0.1);
            mv.xy += aK.xy * aK.z * (0.8 + 0.2 * f);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; varying vec3 vCol;
          void main() {
            float r = length(vUv);
            float halo = pow(max(1.0 - r, 0.0), 2.4);
            float core = exp(-r * r * 40.0);
            gl_FragColor = vec4(vCol * (halo * 0.32 + core * 0.9), 1.0);
          }`,
      }),
    ),
    4,
  );

  // the slime's glow rising out of the chasm: curtains of lit mist just inside the lip, fading out above the floor
  const W = CX - 0.2,
    D = CZ - 0.25,
    Y0 = -12,
    Y1 = 3.6;
  const cp: number[] = [],
    ci: number[] = [];
  const wall = (ax: number, az: number, bx: number, bz: number) => {
    const k = cp.length / 3;
    cp.push(ax, Y0, az, bx, Y0, bz, bx, Y1, bz, ax, Y1, az);
    ci.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  wall(-W, -D, W, -D);
  wall(-W, D, W, D);
  wall(-W, -D, -W, D);
  wall(W, -D, W, D);
  if (!c.lite) wall(-W, 0, W, 0);
  const cg = new THREE.BufferGeometry();
  cg.setAttribute("position", new THREE.Float32BufferAttribute(cp, 3));
  cg.setIndex(ci);
  add(
    new THREE.Mesh(
      cg,
      new THREE.ShaderMaterial({
        uniforms: { tNoise, time, fogDensity },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec3 vW;
          void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tNoise; uniform float time; uniform float fogDensity;
          varying vec3 vW;
          void main() {
            float u = abs(vW.z) > ${(D - 0.1).toFixed(2)} ? vW.x : vW.z + vW.x * 0.37;
            // wisps climbing, thinning out over the lip
            float n = texture2D(tNoise, vec2(u / 19.0, vW.y / 13.0 - time * 0.022)).r * 0.6
              + texture2D(tNoise, vec2(u / 7.0 + 0.3, vW.y / 6.0 - time * 0.04)).g * 0.4;
            float up = smoothstep(${Y1.toFixed(1)}, -4.0, vW.y);
            float a = up * up * (0.2 + 0.8 * smoothstep(0.35, 0.8, n)) * smoothstep(${Y0.toFixed(1)}, -8.0, vW.y);
            float d = length(vW - cameraPosition);
            a *= smoothstep(1.0, 7.0, d) * exp(-fogDensity * d);
            gl_FragColor = vec4(vec3(0.07, 0.5, 0.17) * a * 0.34, 1.0);
          }`,
      }),
    ),
    3,
  );
  if (c.lite) return;

  // the chandeliers' and the violet lanterns' light in the dusty air
  const big = lamps.filter((l) => l.tag === "big");
  const cone = cones(
    big.map((l) => {
      const col = lin(l.color);
      const k = col[0] > col[2] ? 0.085 : 0.06;
      return {
        p: [l.p[0], l.p[1] - 0.6, l.p[2]] as V3,
        w: 2.6,
        d: 2.6,
        h: l.p[1] - 0.8,
        spread: 5.5,
        col: [col[0] * k, col[1] * k, col[2] * k] as V3,
      };
    }),
    c.air,
  );
  add(cone, 3);
  // dust motes turning in the chandeliers' light
  const R = rng(7);
  const mp: number[] = [],
    mk: number[] = [];
  for (const l of big.filter((b) => lin(b.color)[0] > lin(b.color)[2]))
    for (let i = 0; i < 90; i++) {
      const h = R(),
        a = R() * Math.PI * 2,
        r = Math.sqrt(R()) * (1.5 + h * 5.5);
      mp.push(l.p[0] + Math.cos(a) * r, l.p[1] - 1 - h * (l.p[1] - 2), l.p[2] + Math.sin(a) * r);
      mk.push(R(), 0.5 + R(), 1 - h * 0.6);
    }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute("position", new THREE.Float32BufferAttribute(mp, 3));
  mg.setAttribute("aK", new THREE.Float32BufferAttribute(mk, 3));
  const motes = new THREE.Points(
    mg,
    new THREE.ShaderMaterial({
      uniforms: { time, scale: { value: 900 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aK; uniform float time; uniform float scale;
        varying float vA;
        void main() {
          float ph = aK.x * 6.283;
          vec3 p = position;
          p.x += sin(time * 0.21 * aK.y + ph) * 0.9;
          p.z += cos(time * 0.17 * aK.y + ph * 1.7) * 0.9;
          p.y += sin(time * 0.13 * aK.y + ph * 2.3) * 0.7;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          gl_PointSize = clamp(scale * 0.05 / d, 1.0, 5.0);
          // a mote catches the light as it turns
          vA = aK.z * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * 1.3 * aK.y + ph * 5.0), 3.0))
            * smoothstep(70.0, 30.0, d) * smoothstep(1.0, 4.0, d);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vec3(1.0, 0.8, 0.5) * vA * 0.5 * max(1.0 - r, 0.0), 1.0);
        }`,
    }),
  );
  add(motes as unknown as THREE.Mesh, 4);
}
