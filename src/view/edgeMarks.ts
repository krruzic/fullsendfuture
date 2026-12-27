// Edge markers: small reflector studs along the open edges you can drive off (docs/handoff/dim.md), as car parks,
// quays and ramps have them: amber where there is floor below, red where there is none. Found once per arena from the
// collision faces: a top's edge with a drivable floor behind it, nothing beyond it for 2 m down and no kerb or rail on
// it. One instanced draw; far studs are drawn larger, so a drop's line still shows from across the arena.
import * as THREE from "three";
import { GLOW } from "./glow.ts";
import type { Arena } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
import { Surface } from "../sim/collide.ts";
import { navFor } from "../sim/nav.ts";

const STEP = 5;
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };

export function makeEdgeMarks(arena: Arena, exposure: number, fogDensity: number): THREE.InstancedMesh | null {
  const W = arena.world,
    nav = navFor(W, arena.def.size);
  // (what can be driven to from the spawns: not the roofs over it)
  const open = new Uint8Array(nav.count);
  const todo = arena.def.spawns
    .map((s) => nav.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] }, 1.6, 2))
    .filter((n) => n >= 0);
  for (const n of todo) open[n] = 1;
  for (let n = todo.pop(); n !== undefined; n = todo.pop())
    for (let k = nav.fStart[n]; k < nav.fStart[n + 1]; k++) {
      const m = nav.fTo[k];
      if (!open[m]) ((open[m] = 1), todo.push(m));
    }
  const at = new Map<string, true>();
  const spots: { x: number; y: number; z: number; ox: number; oz: number; pit: boolean }[] = [];
  for (const t of arena.col) {
    if (t.surface === Surface.Pad) continue;
    const P = [t.a, t.b, t.c];
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (ny < 0.8 * Math.hypot(nx, ny, nz)) continue;
    for (let e = 0; e < 3; e++) {
      const p = P[e],
        q = P[(e + 1) % 3],
        r = P[(e + 2) % 3];
      const dx = q.x - p.x,
        dz = q.z - p.z,
        len = Math.hypot(dx, dz);
      if (len < 2) continue;
      let ox = dz / len,
        oz = -dx / len;
      if (ox * (r.x - p.x) + oz * (r.z - p.z) > 0) ((ox = -ox), (oz = -oz));
      const n = Math.max(1, Math.round(len / STEP));
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const x = p.x + dx * k,
          y = p.y + (q.y - p.y) * k,
          z = p.z + dz * k;
        const key = `${Math.round(x / 2.5)},${Math.round(y / 2)},${Math.round(z / 2.5)}`;
        if (at.has(key)) continue;
        if (W.raycast({ x: x + ox * 0.6, y: y + 0.5, z: z + oz * 0.6 }, DOWN, 2.5)) continue;
        const inside = { x: x - ox * 2.5, y: y + 1, z: z - oz * 2.5 };
        const node = nav.nearest(inside, 1, 0);
        if (node < 0 || !open[node] || Math.abs(nav.y[node] - y) > 1.6) continue;
        // (a rail, a kerb or a wall on the edge already shows it; something close overhead: not a floor)
        if (W.raycast({ x: inside.x, y: Math.max(y, nav.y[node]) + 0.45, z: inside.z }, { x: ox, y: 0, z: oz }, 3.3))
          continue;
        if (W.raycast({ x: x - ox * 0.4, y: y + 0.1, z: z - oz * 0.4 }, UP, 1.6)) continue;
        at.set(key, true);
        const below = W.raycast({ x: x + ox * 0.6, y, z: z + oz * 0.6 }, DOWN, 80);
        const kill = arena.def.killY;
        const pit = !below || (kill !== undefined && below.point.y < kill + 1);
        spots.push({ x: x - ox * 0.18, y: y + 0.1, z: z - oz * 0.18, ox, oz, pit });
      }
    }
  }
  if (!spots.length) return null;
  // (a coping or lip that is only drawn, laid over the edge: the studs sit on top of it)
  const lift = new Float32Array(spots.length);
  // (from the arena worker's list: in the release build the drawn meshes themselves are only there)
  const { mat: tops, xyz } = arenaGeo(arena.def).floor;
  for (let f = 0; f < tops.length; f++) {
    const o = f * 9,
      top = Math.max(xyz[o + 1], xyz[o + 4], xyz[o + 7]);
    if (top - Math.min(xyz[o + 1], xyz[o + 4], xyz[o + 7]) > 0.3) continue;
    const x0 = Math.min(xyz[o], xyz[o + 3], xyz[o + 6]),
      x1 = Math.max(xyz[o], xyz[o + 3], xyz[o + 6]),
      z0 = Math.min(xyz[o + 2], xyz[o + 5], xyz[o + 8]),
      z1 = Math.max(xyz[o + 2], xyz[o + 5], xyz[o + 8]);
    spots.forEach((s, i) => {
      const h = top - (s.y - 0.1);
      if (h > lift[i] && h < 0.8 && s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1) lift[i] = h;
    });
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: { k: { value: GLOW.stud / exposure }, fogDensity: { value: fogDensity } },
    vertexShader: `varying vec3 vC; varying float vD;
      void main(){ vC = instanceColor;
        float d = length((modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz);
        vD = d;
        vec3 p = position * clamp(d / 22.0, 1.0, 2.4);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float k; uniform float fogDensity; varying vec3 vC; varying float vD;
      void main(){ gl_FragColor = vec4(vC * k * exp(-0.6 * fogDensity * max(vD - 8.0, 0.0)), 1.0); }`,
  });
  mat.userData.day = "none";
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.16, 0.1), mat, spots.length);
  const o = new THREE.Object3D();
  const amber = new THREE.Color(3.4, 1.15, 0.08),
    red = new THREE.Color(5.5, 0.35, 0.12);
  spots.forEach((s, i) => {
    o.position.set(s.x, s.y + lift[i], s.z);
    o.rotation.y = Math.atan2(s.ox, s.oz);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, s.pit ? red : amber);
  });
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
