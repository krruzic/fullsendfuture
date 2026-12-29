// Floor decals that break up the tiling (docs/style.md): oil stains, tyre marks, cracks, drains / manholes and grime
// blotches, drawn once into a canvas atlas and scattered (seeded, deterministic) over the arena's driveable tops.
// One draw, multiplied over what's already there (they only darken, so they sit in the baked light for free), faded
// with distance so they don't fight the fog. Nothing here collides.
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { Mat, type Arena } from "../sim/arena.ts";
import { onGrass } from "../sim/arenas/plazaGreen.ts";

const CELLS = 4; // 4 x 4 atlas
type Kind = "oil" | "tyre" | "crack" | "drain" | "manhole" | "grime";
const LAYOUT: Kind[] = [
  "oil",
  "oil",
  "oil",
  "grime",
  "tyre",
  "tyre",
  "tyre",
  "grime",
  "crack",
  "crack",
  "crack",
  "grime",
  "drain",
  "manhole",
  "oil",
  "grime",
];

/** Per arena: how many decals and of which kinds (weights), and their tint. */
const MIX: Record<string, { n: number; w: Partial<Record<Kind, number>>; tint: string; k?: number }> = {
  stadium: { n: 260, w: { oil: 3, tyre: 5, crack: 1, grime: 3 }, tint: "#2a2418" },
  melee: { n: 110, w: { tyre: 3, grime: 2 }, tint: "#14201e" },
  tundra: { n: 160, w: { tyre: 4, crack: 4, grime: 2 }, tint: "#28303c" },
  atomic: { n: 200, w: { oil: 2, tyre: 3, crack: 2, grime: 4, drain: 1 }, tint: "#1a2418" },
  downtown: { n: 240, w: { oil: 3, tyre: 3, crack: 3, manhole: 1, grime: 2 }, tint: "#1a1a1e" },
  plaza: { n: 200, w: { oil: 2, tyre: 2, crack: 2, drain: 1, grime: 3 }, tint: "#18181e" },
  roadkill: { n: 340, w: { oil: 3, tyre: 4, crack: 4, manhole: 1, grime: 2 }, tint: "#20141c" },
  dungeon: { n: 180, w: { crack: 4, grime: 5, oil: 1 }, tint: "#0c160e" },
  hirise: { n: 900, w: { oil: 2, tyre: 5, crack: 4, drain: 2, grime: 3 }, tint: "#4a4a4e", k: 0.5 },
  test: { n: 200, w: { oil: 3, tyre: 4, crack: 2, grime: 2 }, tint: "#202020" },
};

let atlas: THREE.CanvasTexture | null = null;

function makeAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S * CELLS;
  const g = c.getContext("2d")!;
  let seed = 99;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  LAYOUT.forEach((kind, i) => {
    const ox = (i % CELLS) * S,
      oy = Math.floor(i / CELLS) * S;
    g.save();
    g.beginPath();
    g.rect(ox + 2, oy + 2, S - 4, S - 4);
    g.clip();
    g.translate(ox + S / 2, oy + S / 2);
    const blob = (x: number, y: number, r: number, a: number) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(0,0,0,${a})`);
      gr.addColorStop(0.7, `rgba(0,0,0,${a * 0.6})`);
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    };
    if (kind === "oil" || kind === "grime") {
      const n = kind === "oil" ? 18 : 40;
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2,
          d = rnd() * (kind === "oil" ? 60 : 90);
        blob(Math.cos(a) * d, Math.sin(a) * d, 12 + rnd() * (kind === "oil" ? 50 : 35), kind === "oil" ? 0.35 : 0.12);
      }
      if (kind === "oil") blob(0, 0, 50, 0.5);
    } else if (kind === "tyre") {
      // a pair of skid arcs (or a straight streak), patchy
      const bend = (rnd() - 0.5) * 0.012;
      for (const off of [-34, 34])
        for (let k = 0; k < 120; k++) {
          const t = (k / 120) * 2 - 1;
          const y = t * 120;
          const x = off + bend * y * y * 2.4;
          g.fillStyle = `rgba(0,0,0,${0.18 + rnd() * 0.25})`;
          g.fillRect(x - 9 + rnd() * 2, y, 18, 3);
        }
    } else if (kind === "crack") {
      g.strokeStyle = "rgba(0,0,0,0.85)";
      g.lineCap = "round";
      const walk = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < len; k++) {
          a += (rnd() - 0.5) * 0.9;
          x += Math.cos(a) * 6;
          y += Math.sin(a) * 6;
          g.lineTo(x, y);
          if (depth < 2 && rnd() < 0.08) {
            g.stroke();
            walk(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd()), len / 2, w * 0.6, depth + 1);
            g.lineWidth = w;
            g.beginPath();
            g.moveTo(x, y);
          }
        }
        g.stroke();
      };
      walk(-100, (rnd() - 0.5) * 60, rnd() * 0.6 - 0.3, 34, 3.2, 0);
      blob(0, 0, 110, 0.08);
    } else if (kind === "drain") {
      blob(0, 0, 120, 0.25);
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillRect(-70, -42, 140, 84);
      g.fillStyle = "rgba(0,0,0,0.9)";
      for (let k = -5; k <= 5; k++) g.fillRect(k * 12 - 4, -34, 7, 68);
    } else if (kind === "manhole") {
      blob(0, 0, 120, 0.2);
      g.strokeStyle = "rgba(0,0,0,0.85)";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(0, 0, 80, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.beginPath();
      g.arc(0, 0, 76, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(0,0,0,0.55)";
      for (let k = -3; k <= 3; k++) g.fillRect(-60, k * 16 - 3, 120, 6);
    }
    g.restore();
  });
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.anisotropy = 16;
  return atlas;
}

export function makeDecals(arena: Arena, fogDensity: number): THREE.Mesh | null {
  const name = arena.def.name;
  const mix = MIX[name] ?? MIX.test;
  const kinds = Object.entries(mix.w) as [Kind, number][];
  const total = kinds.reduce((s, [, w]) => s + w, 0);
  let seed = 4242 + name.length * 97;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pos: number[] = [],
    uv: number[] = [];
  const half = arena.def.size / 2 - 4;
  const tint = new THREE.Color(mix.tint);
  let placed = 0;
  for (let tries = 0; tries < mix.n * 6 && placed < mix.n; tries++) {
    const x = (rnd() * 2 - 1) * half,
      z = (rnd() * 2 - 1) * half;
    // (an arena of stacked floors: a random storey, from under its ceiling)
    const st = arena.def.storeys;
    const y0 = st ? st[Math.floor(rnd() * st.length)] + 3 : 60;
    const hit = arena.world.raycast({ x, y: y0, z }, { x: 0, y: -1, z: 0 }, st ? 4 : 120);
    if (!hit || hit.normal.y < 0.97) continue;
    const t = arena.col[hit.tri];
    if (t.hidden || ![Mat.Floor, Mat.Deck, Mat.Ramp].includes(t.mat)) continue;
    let pick = rnd() * total,
      kind: Kind = kinds[0][0];
    for (const [k, w] of kinds) if ((pick -= w) <= 0) ((kind = k), (pick = Infinity));
    if (name === "plaza" && kind !== "tyre" && onGrass(x, hit.point.y, z)) continue;
    const cells = LAYOUT.map((k, i) => (k === kind ? i : -1)).filter((i) => i >= 0);
    const cell = cells[Math.floor(rnd() * cells.length)];
    const size =
      kind === "tyre"
        ? (4 + rnd() * 5) * (mix.k ? 0.7 : 1)
        : kind === "manhole" || kind === "drain"
          ? 1.6
          : (2 + rnd() * 5) * (mix.k ?? 1);
    // all four corners must be on this surface (no decals hanging off edges)
    const a = rnd() * Math.PI * 2;
    const ca = Math.cos(a) * size * 0.5,
      sa = Math.sin(a) * size * 0.5;
    const corners: [number, number][] = [
      [-ca + sa, -sa - ca],
      [ca + sa, sa - ca],
      [ca - sa, sa + ca],
      [-ca - sa, -sa + ca],
    ];
    const ys = corners.map(([dx, dz]) =>
      arena.world.raycast({ x: x + dx, y: hit.point.y + 2, z: z + dz }, { x: 0, y: -1, z: 0 }, 4),
    );
    if (ys.some((h) => !h || Math.abs(h.point.y - hit.point.y) > 0.05)) continue;
    const y = hit.point.y + 0.02;
    const u0 = (cell % CELLS) / CELLS,
      v0 = Math.floor(cell / CELLS) / CELLS,
      du = 1 / CELLS;
    const P = corners.map(([dx, dz]) => [x + dx, y, z + dz]);
    const U = [
      [u0, v0],
      [u0 + du, v0],
      [u0 + du, v0 + du],
      [u0, v0 + du],
    ];
    for (const k of [0, 2, 1, 0, 3, 2]) {
      pos.push(...P[k]);
      uv.push(U[k][0], 1 - U[k][1]);
    }
    placed++;
  }
  if (!placed) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: makeAtlas() },
      tint: { value: tint.convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
    },
    vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv = uv;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${RAW}uniform sampler2D map; uniform vec3 tint; uniform float fogDensity; varying vec2 vUv; varying float vD;
      void main(){ float a = texture2D(map, vUv).a * exp(-fogDensity * vD * 1.5);
        gl_FragColor = vec4(mix(vec3(1.0), tint * 2.0, a), 1.0); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendEquation: THREE.AddEquation,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  // (stains: a share of what is under them)
  mat.userData.day = "none";
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
