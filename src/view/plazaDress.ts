// Plaza's dressing inside the play space that isn't arena geometry (flush surface detail: nothing here collides or
// is baked):
//   tower    the office tower's two open faces as a curtain wall (bays, spandrels, blinds, lit rooms with depth by
//            interior mapping: env/facadeTex.ts), 4 cm off the concrete
//   packs    a wall-pack fitting over each of the perimeter's baked wall lamps (data/lights.json), so every pool on
//            the wall has a source
//   stairs   the car park's stair tower: a strip of lit glass block up each open face, a steel door, its sign
//   deck     the fittings of the deck's lights (in-ground markers along the slope and the south lane, pergola
//            strips, the armillary's lit core) and the car park's bulkhead lamps
//   water    the deck fountain's jet and spray (soft sprites), its underwater lights and the caustics they throw
//            on the deck round it
//   light    what carries the baked lights of data/lights.json (tools/plazalights.py): the strip under the deck's
//            coping, in-ground uplights at the north / south walls and the tower's columns; soft cones in the air
//            under the pole lamps and from the coping floodlights
//   paint    parking bays in both lots and on the car park's decks, lane arrows at the ramps, the tunnel's centre
//            line, hatching at the kicker, the helipad on the tower's roof; one canvas atlas, blended as
//            dst x (1 + paint) so it sits in the baked light
import { BAY, BAY_ROWS, lawnAt, PLAZA_POST, PLAZA_TREES } from "../sim/arenas/plazaGreen.ts";
import { LAMP } from "./edgeLamps.ts";
import { glass, type Spot } from "./edgeMarks.ts";
import { Paint, paintMesh } from "./paint.ts";
import { ground, wall } from "./env/facadeTex.ts";
import { Interiors, interiorsOn, type Room, roomOf, Tone } from "./interiors.ts";
import * as THREE from "three";
import type { Theme } from "./themes.ts";
import LIGHTS from "../../data/lights.json" with { type: "json" };
import {
  airUniforms,
  rng,
  Builder,
  cones,
  envMaterial,
  FONTS,
  FOG_GLSL,
  labels,
  lin,
  mul,
  puffs,
  sparks,
  type Air,
  type Label,
  type Spark,
  type V3,
} from "./env/kit.ts";

const GLYPHS = ["arrow", "H", "P", "1", "2"];
const CELLS = 3;

function drawAtlas(cv: HTMLCanvasElement, font: string): void {
  const S = 512;
  cv.width = cv.height = S * CELLS;
  const g = cv.getContext("2d")!;
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  GLYPHS.forEach((name, i) => {
    const ox = (i % CELLS) * S,
      oy = Math.floor(i / CELLS) * S;
    g.save();
    g.beginPath();
    g.rect(ox + 2, oy + 2, S - 4, S - 4);
    g.clip();
    g.translate(ox + S / 2, oy + S / 2);
    g.scale(S / 256, S / 256);
    if (name === "arrow") {
      g.beginPath();
      g.moveTo(0, -112);
      g.lineTo(62, -22);
      g.lineTo(22, -22);
      g.lineTo(22, 112);
      g.lineTo(-22, 112);
      g.lineTo(-22, -22);
      g.lineTo(-62, -22);
      g.closePath();
      g.fill();
    } else {
      g.font = `900 236px ${font}`;
      g.fillText(name, 0, 12);
    }
    g.restore();
  });
}

const col = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
/** The stone the paint goes on (linear albedo): paint multiplies what is drawn by its colour over this. */
const BASE = 0.2;

type Baked = { p: number[]; at?: number[]; color: string; power: number };
const PLAN = (LIGHTS as unknown as { plaza: { lamps: Baked[]; spots: Baked[] } }).plaza;
/** The deck's in-ground markers, drawn with the edges' (src/view/edgeMarks.ts). */
/** And the uplights at the feet of the trees, two each. */
const treeMarks = (): Spot[] =>
  PLAZA_TREES.filter((t) => !t.pot).flatMap((t) =>
    [-1, 1].map((s) => ({
      kind: "stud" as const,
      p: [t.x + s * 0.95, 0, t.z - Math.sign(t.z) * 0.5] as V3,
      up: [0, 1, 0] as V3,
      out: [0, 0, 1] as V3,
      edge: 99,
      drop: 0,
      color: glass("#ffc27a"),
      pulse: false,
      size: 1,
      pool: LAMP.stud.pool * 1.5,
    })),
  );
export const plazaMarks = (): Spot[] => [...treeMarks(), ...deckMarks()];
const deckMarks = (): Spot[] =>
  PLAN.lamps
    .filter((l) => l.p[1] === 3.2 || l.p[1] === 5.22)
    .map((l) => ({
      kind: "stud",
      p: [l.p[0], l.p[1] === 3.2 ? 3 : 5, l.p[2]],
      up: [0, 1, 0],
      out: [0, 0, 1],
      edge: 99,
      drop: 0,
      color: glass("#ffc27a"),
      pulse: false,
      size: 1,
      pool: LAMP.stud.pool,
    }));
/** The perimeter's wall lamps of data/lights.json (x, y, z of the baked light; the wall is at |x| = 105). */
const WALL_LAMPS = PLAN.lamps.filter((l) => Math.abs(Math.abs(l.p[0]) - 103.2) < 0.01).map((l) => l.p);
/** The strip under the deck's coping (x0, z0, x1, z1, deck height), broken at the ramps and the tunnel mouths: the same
 * runs as tools/plazalights.py's DECK_STRIPS. */
const DECK_STRIPS: [number, number, number, number, number][] = [
  [-45, -40, -10, -40, 5],
  [10, -40, 45, -40, 5],
  [-45, 40, -10, 40, 3],
  [10, 40, 45, 40, 3],
  ...[-1, 1].flatMap((sx) =>
    [
      [-40, -33],
      [-11, -8],
    ].map(([a, b]) => [sx * 45, a, sx * 45, b, 5] as [number, number, number, number, number]),
  ),
];
const FOUNTAIN: V3 = [-PLAZA_POST.x, 5, PLAZA_POST.z];
const ARMILLARY: V3 = [PLAZA_POST.x, 10.6, PLAZA_POST.z];

/** Caustics on the deck round the fountain: a net of thin bright lines drifting over the stone, fading with
 * distance from the bowl. One additive quad. */
function caustics(a: Air, time: { value: number }, col: V3): THREE.Mesh {
  // (on the paved ring: light does not dance on grass)
  const R = 8.4;
  const x0 = FOUNTAIN[0] - R,
    x1 = FOUNTAIN[0] + R,
    z0 = FOUNTAIN[2] - R,
    z1 = FOUNTAIN[2] + R;
  const y = FOUNTAIN[1] + 0.03;
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z1, x1, y, z0, x0, y, z0, x0, y, z1, x1, y, z1], 3),
  );
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        fogDensity: { value: a.density },
        fogCol: { value: new THREE.Vector3(...a.fog) },
        hazeCol: { value: new THREE.Vector3(...a.haze) },
        time,
        uC: { value: new THREE.Vector4(FOUNTAIN[0], FOUNTAIN[2], 5.2, R) },
        uCol: { value: new THREE.Vector3(...col) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform float time; uniform vec4 uC; uniform vec3 uCol; varying vec3 vW;
        // bright where a sum of warped waves crosses zero: thin lines that join into cells and slide
        float net(vec2 p, float t) {
          vec2 q = p + 0.38 * vec2(sin(p.y * 1.7 + t * 0.9), cos(p.x * 1.9 - t * 0.8));
          q += 0.2 * vec2(sin(q.y * 3.1 - t * 1.3), cos(q.x * 2.7 + t * 1.1));
          float s = sin(q.x * 2.3 + t * 0.6) + sin(q.y * 2.1 - t * 0.7) + sin((q.x + q.y) * 1.6 + t * 0.5)
            + sin((q.x - q.y) * 1.8 - t * 0.4);
          return pow(1.0 - min(abs(s) * 0.5, 1.0), 5.0);
        }
        void main() {
          vec2 p = vW.xz - uC.xy;
          float r = length(p);
          float k = smoothstep(uC.z - 0.4, uC.z + 0.6, r) * pow(1.0 - smoothstep(uC.z, uC.w, r), 1.6);
          float c = net(p * 1.15, time * 1.2) * 0.75 + net(p * 2.1 + 7.3, time * 1.6 + 2.0) * 0.45;
          float d = length(vW - cameraPosition);
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          gl_FragColor = vec4(uCol * (c + 0.12) * k * (1.0 - f), 1.0);
        }`,
    }),
  );
  m.renderOrder = 2;
  m.matrixAutoUpdate = false;
  return m;
}

/** The tower's rooms: a lobby all along the ground floor, seven storeys of offices let by the run of bays. */
function towerRooms(air: Air): THREE.Mesh {
  const all = new Interiors("plaza");
  // [the face's left foot as one stands before it, its right, its normal]
  const faces: [V3, V3, V3, number][] = [
    [[65, 0, -104.5], [0, 0, 1], [-1, 0, 0], 11],
    [[65.5, 0, -65], [1, 0, 0], [0, 0, 1], 29],
  ];
  const L = 39,
    // (4 cm off the concrete is the facade)
    out = 0.055;
  for (const [o, a, n, seed] of faces) {
    const R = rng(seed);
    const at = (x: number, y: number): V3 => [o[0] + a[0] * x, y, o[2] + a[2] * x];
    // the lobby: seven bays of the sheet's strip, glass and doors in turn
    const B = 7,
      w = L / B,
      y0 = -0.1,
      h = 4.7;
    for (let k = 0; k < B; k++) {
      // (the west face's bays are counted from its other end)
      const doors = (n[0] ? B - 1 - k : k) % 2 === 1;
      const r: Room = { o: at(k * w, 0), a, n, w, h: 4.4, d: 6, ...roomOf("plaza", k % 3 === 1 ? "board" : "lobby"), flip: k % 2 === 1, lit: 1, tone: Tone.Warm }; // prettier-ignore
      if (k % 3 === 1) r.lit = 0.7;
      const glass = (x0: number, x1: number, v0: number, v1: number) =>
        all.pane(r, x0 * w, y0 + v0 * h, x1 * w, y0 + v1 * h, out);
      for (const [x0, x1] of [
        [0.109, 0.305],
        [0.32, 0.688],
        [0.699, 0.895],
      ]) {
        glass(x0, x1, 0.523, 0.836);
        if (!doors || x1 - x0 < 0.3) glass(x0, x1, 0.082, 0.504);
      }
      if (doors) (glass(0.344, 0.473, 0.066, 0.46), glass(0.527, 0.652, 0.066, 0.46));
    }
    // the offices: tenants take runs of bays; some are in late
    const N = 13,
      S = 7,
      bay = L / N,
      top = 31.1,
      sh = (top - 5.05) / S;
    for (let s = 0; s < S; s++) {
      const dark = R() < 0.18;
      for (let k = 0; k < N;) {
        const run = 1 + Math.floor(R() * 4),
          lit = !dark && R() < 0.42 ? 0.75 + 0.4 * R() : 0.03,
          cool = R() < 0.25;
        for (let j = 0; j < run && k < N; j++, k++) {
          const name = ["manager", "openplan", "office", "openplan", "meeting", "manager"][Math.floor(R() * 6)];
          const r: Room = { o: at(k * bay, 5.05 + s * sh), a, n, w: bay, h: sh - 0.35, d: 4.4, ...roomOf("plaza", name), flip: R() < 0.5, lit, tone: cool ? Tone.Cool : Tone.Warm }; // prettier-ignore
          const b = R();
          all.pane(r, 0.091 * bay, 0.224 * sh, 0.908 * bay, 0.78 * sh, out, { blind: b < 0.7 ? 0 : (b - 0.6) * 4 });
        }
      }
    }
  }
  return all.mesh({
    fog: `${FOG_GLSL}\nvec3 fogged(vec3 c, float d) { return air(c, d); }`,
    fogU: airUniforms(air),
    sky: [0.3, 0.32, 0.42],
    gain: [0.2, 1.7],
    gloss: 0.3,
    reveal: 0.05,
  });
}

export function makePlazaDress(
  th: Theme,
  fogDensity: number,
  /** The arena's pole lamps (ArenaDef.lights): a soft cone in the air under each. */
  posts: { p: number[]; tag?: string }[] = [],
): { root: THREE.Group; update(t: number): void } {
  const root = new THREE.Group();
  const time = { value: 0 };
  const hor = lin(th.skyHorizon),
    glow = lin(th.glow);
  const air: Air = {
    fog: lin(th.fog),
    haze: [hor[0] + glow[0] * 0.5, hor[1] + glow[1] * 0.5, hor[2] + glow[2] * 0.5],
    density: fogDensity,
  };
  const cool = lin("#eef3ff"),
    warm = lin("#ffc27a"),
    aqua = lin("#40dcff");
  const glows: Spark[] = [];
  const b = new Builder({
    sky: mul(lin("#9c9cac"), 1.5),
    ground: mul(lin("#9a9aa8"), 1.3),
    lamps: [
      { p: [56, 8, -60], col: mul(cool, 30), r: 10 },
      { p: [80, 6.6, -52], col: mul(lin("#fff0d0"), 12), r: 8 },
    ],
  });
  const signs: Label[] = [];

  // ── the tower: 26 bays x 8 storeys on the west and north faces (the other two stand against the walls) ──
  {
    const y0 = -0.1,
      y1 = 31.1,
      e = 0.04;
    // a lobby storey under the building's string course (4.6 m), seven storeys of curtain wall over it
    const white: V3 = [0.95, 0.95, 0.95];
    for (const [ya, yb, fac] of [
      [y0, 4.6, [ground("lobby"), 5]],
      [5.05, y1, [wall("bronze"), 5]],
    ] as [number, number, [number, number]][]) {
      // west face (x = 65), seen from -x: u runs toward -z
      b.quad([65 - e, ya, -65.5], [65 - e, ya, -104.5], [65 - e, yb, -104.5], [65 - e, yb, -65.5], white, [-1, 0, 0], {
        fac,
        sub: 10,
      });
      // north face (z = -65), seen from +z: u runs toward +x
      b.quad([65.5, ya, -65 + e], [104.5, ya, -65 + e], [104.5, yb, -65 + e], [65.5, yb, -65 + e], white, [0, 0, 1], {
        fac: [fac[0], 8],
        sub: 10,
      });
    }
  }

  // ── and rooms behind its glass, pane by pane as the facade's sheets have them ──
  if (interiorsOn()) root.add(towerRooms(air));

  // ── wall packs over the baked wall lamps ──
  for (const [x, y, z] of WALL_LAMPS) {
    const s = Math.sign(x);
    const wx = s * 105;
    // a back plate on the wall, the housing leaning out, its lens underneath
    b.box(wx - s * 0.04, y + 1.5, z, 0.08, 0.9, 1.1, 0, lin("#3a3c44"), { sub: 1e3 });
    b.box(wx - s * 0.3, y + 1.85, z, 0.52, 0.3, 0.9, 0, lin("#2c2e36"), { sub: 1e3 });
    b.box(wx - s * 0.32, y + 1.8, z, 0.42, 0.05, 0.74, 0, mul(cool, 3.4), { emit: true, faces: "xXzZ", sub: 1e3 });
    b.quad(
      [wx - s * 0.11, y + 1.795, z - 0.37],
      [wx - s * 0.53, y + 1.795, z - 0.37],
      [wx - s * 0.53, y + 1.795, z + 0.37],
      [wx - s * 0.11, y + 1.795, z + 0.37],
      mul(cool, 3.4),
      [0, -1, 0],
      { emit: true, sub: 1e3 },
    );
    // conduit up the wall to the coping
    b.box(wx - s * 0.05, y + 2.4, z, 0.07, 16 - y - 2.9, 0.07, 0, lin("#33353c"), { sub: 1e3 });
  }

  // ── the strip under the deck's coping: a dark channel with the lit strip in it ──
  for (const [x0, z0, x1, z1, y] of DECK_STRIPS) {
    const along = z0 === z1;
    const len = Math.abs(along ? x1 - x0 : z1 - z0);
    const cx = (x0 + x1) / 2 + (along ? 0 : Math.sign(x0) * 0.05),
      cz = (z0 + z1) / 2 + (along ? Math.sign(z0) * 0.05 : 0);
    const [w, d] = along ? [len, 0.1] : [0.1, len];
    b.box(cx, y - 0.44, cz, w, 0.1, d, 0, lin("#26282e"), { sub: 1e3 });
    b.box(cx, y - 0.51, cz, along ? w : 0.06, 0.07, along ? 0.06 : d, 0, mul(lin("#ffd9a8"), 1.5), {
      emit: true,
      faces: "xXzZy",
      sub: 1e3,
    });
  }
  // ── in-ground uplights (the baked spots at the ground): a steel frame flush in the paving, its lens, a glow ──
  for (const l of PLAN.spots) {
    if (l.p[1] > 1) continue;
    const [x, , z] = l.p;
    const y0 = l.p[1] > 1 ? 5 : 0;
    const c = mul(lin(l.color), 3.4);
    b.box(x, y0, z, 0.8, 0.05, 0.36, 0, lin("#2c2e34"), { sub: 1e3 });
    b.quad(
      [x - 0.33, y0 + 0.056, z - 0.12],
      [x + 0.33, y0 + 0.056, z - 0.12],
      [x + 0.33, y0 + 0.056, z + 0.12],
      [x - 0.33, y0 + 0.056, z + 0.12],
      c,
      [0, 1, 0],
      {
        emit: true,
        sub: 1e3,
      },
    );
    glows.push({ p0: [x, y0 + 0.3, z], col: mul(lin(l.color), 0.5), size: 0.6 });
  }
  // ── the fountain's lights under the water ──
  for (const l of PLAN.lamps) {
    if (Math.hypot(l.p[0] - FOUNTAIN[0], l.p[2] - FOUNTAIN[2]) > 5) continue;
    glows.push({ p0: [l.p[0], FOUNTAIN[1] + 0.95, l.p[2]], col: mul(aqua, 1.1), size: 0.75 });
  }

  // ── the deck's own lights (tools/plazalights.py): each baked lamp gets its fitting ──
  {
    const lens = mul(lin("#ffd9a8"), 2.2);
    const dark = lin("#26282e");
    for (const l of PLAN.lamps) {
      const [x, y, z] = l.p;
      if (y === 3.2 || y === 5.22) {
        // in-ground markers (the slope's foot and top, the south lane's edge)
        // (plazaMarks() below)
      } else if (y === 4.9) {
        // the court's planted corners
        glows.push({ p0: [x, 4.4, z], col: mul(warm, 0.3), size: 0.5 });
      } else if (Math.abs(x) === 104.2 || z === 104.2) {
        // the car park's bulkhead lamps on its back walls
        const onX = Math.abs(x) === 104.2;
        const wx = onX ? -105 : x,
          wz = onX ? z : 105;
        const c = mul(lin(l.color), 2.6);
        b.box(onX ? wx + 0.07 : wx, y - 0.2, onX ? wz : wz - 0.07, onX ? 0.14 : 0.74, 0.4, onX ? 0.74 : 0.14, 0, dark, {
          sub: 1e3,
        });
        b.box(onX ? wx + 0.17 : wx, y - 0.14, onX ? wz : wz - 0.17, onX ? 0.08 : 0.6, 0.28, onX ? 0.6 : 0.08, 0, c, {
          emit: true,
          sub: 1e3,
        });
        glows.push({ p0: [onX ? wx + 0.3 : wx, y, onX ? wz : wz - 0.3], col: mul(lin(l.color), 0.35), size: 0.6 });
      }
    }
    // the pergola: a lit strip along both arrises of each wing's beam (z -35.5, x 15.5..40.5)
    for (const sx of [-1, 1])
      for (const z of [-35.05, -35.95])
        b.box(sx * 28, 9.93, z, 24.4, 0.07, 0.1, 0, lens, { emit: true, faces: "xXzZy", sub: 1e3 });
    // the armillary's core: a lit globe on its mast
    const globe: [number, number][] = Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI - Math.PI / 2;
      return [Math.cos(a) * 1.05, ARMILLARY[1] + Math.sin(a) * 1.05];
    });
    b.lathe(ARMILLARY[0], ARMILLARY[2], globe, 20, mul(lin("#ffd9a0"), 2.4), { emit: true });
    glows.push({ p0: ARMILLARY, col: mul(lin("#ffd9a0"), 0.5), size: 4.2 });
  }

  // ── the stair tower (5 x 5 x 15 at -102.5, 42.5; bevelled 0.3): glass block up the east and south faces ──
  {
    const block = (g: CanvasRenderingContext2D, W: number, H: number) => {
      g.fillStyle = "#1b1d22";
      g.fillRect(0, 0, W, H);
      const n = Math.round(W / 9.6),
        m = Math.round(H / 9.6);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++) {
          const v = 150 + ((i * 37 + j * 53 + ((i * j) % 7) * 19) % 70);
          // the landings show as darker bands behind the glass
          const land = j % 31 < 3 ? 0.55 : 1;
          g.fillStyle = `rgb(${Math.round(v * 0.86 * land)},${Math.round(v * 0.95 * land)},${Math.round(v * land)})`;
          g.fillRect((i * W) / n + 1, (j * H) / m + 1, W / n - 2, H / m - 2);
        }
    };
    const door = (g: CanvasRenderingContext2D, W: number, H: number) => {
      g.fillStyle = "#30333a";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#565b66";
      g.fillRect(W * 0.06, H * 0.05, W * 0.88, H * 0.95);
      g.fillStyle = "#3d4149";
      g.fillRect(W * 0.14, H * 0.12, W * 0.72, H * 0.3);
      g.fillRect(W * 0.14, H * 0.5, W * 0.72, H * 0.42);
      g.fillStyle = "#c8ccd4";
      g.fillRect(W * 0.76, H * 0.5, W * 0.07, H * 0.06);
    };
    const sign = (g: CanvasRenderingContext2D, W: number, H: number) => {
      g.fillStyle = "#1c4fd0";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `800 ${Math.round(H * 0.62)}px ${FONTS.display}`;
      g.fillText("STAIRS  P1 · P2", W / 2, H * 0.56);
    };
    // east face x = -100, south face z = 40
    signs.push({ p: [-100, 3.2, 42.5], yaw: 90, w: 1.5, h: 10.6, lit: [0, 0, 0], emit: 1.5, draw: block });
    signs.push({ p: [-102.5, 3.2, 40], yaw: 180, w: 1.5, h: 10.6, lit: [0, 0, 0], emit: 1.5, draw: block });
    signs.push({ p: [-100, 0.05, 41.1], yaw: 90, w: 1.1, h: 2.15, lit: [0.5, 0.52, 0.62], draw: door });
    signs.push({ p: [-100, 2.35, 41.1], yaw: 90, w: 1.5, h: 0.42, lit: [0, 0, 0], emit: 1.6, draw: sign });
  }

  if (typeof document !== "undefined") {
    // ── paint ──
    const cv = document.createElement("canvas");
    drawAtlas(cv, FONTS.display);
    const atlas = new THREE.CanvasTexture(cv);
    atlas.anisotropy = 8;
    atlas.generateMipmaps = true;
    void document.fonts?.ready.then(() => {
      drawAtlas(cv, FONTS.display);
      atlas.needsUpdate = true;
    });
    const white = col("#e6e6de"),
      yellow = col("#f2c21c");
    const paint = new Paint(GLYPHS, CELLS, 0.012);
    const K = 1 / BASE;
    /** A flat mark: centre, size along its own x (w) and z (l), heading (rad: 0 = +z, toward +x). */
    const mark = (
      x: number,
      y: number,
      z: number,
      w: number,
      l: number,
      yaw: number,
      glyph: string,
      c: THREE.Color,
      rep?: [number, number],
    ) => {
      const cs = Math.cos(yaw),
        sn = Math.sin(yaw);
      const r = [(-cs * w) / 2, 0, (sn * w) / 2],
        u = [(sn * l) / 2, 0, (cs * l) / 2];
      if (glyph !== "dash") return paint.add([x, y + 0.03, z], r, u, glyph, c, K);
      // (a broken line: rep of them along its longer side, half of it paint)
      const [q, n] = w > l ? [r, rep![0]] : [u, rep![1]];
      for (let i = 0; i < n; i++) {
        const o = (2 * i + 1) / n - 1,
          at = [x + q[0] * o, y + 0.03, z + q[2] * o],
          half = [q[0] / n / 2, 0, q[2] / n / 2];
        paint.add(at, w > l ? half : r, w > l ? u : half, "solid", c, K);
      }
    };
    // the two lots: bays 3 m wide either side of each row of cars, a line closing the row's head, aisle arrows
    // (a row's head is the kerb of its median, or of the verge)
    for (const { x0, x1, z } of BAY_ROWS)
      for (let x = x0; x <= x1 + 0.01; x += BAY.w) {
        // (where a lawn ends the row its kerb is the line)
        if (lawnAt(x, z) < -0.35) mark(x, 0, z, 0.12, 2 * BAY.half, 0, "solid", white);
      }
    for (const [x0, x1, za] of [
      [45.5, 78.5, 68],
      [-78.5, -54.5, -82],
    ]) {
      for (const f of [0.2, 0.5, 0.8]) {
        const x = x0 + (x1 - x0) * f;
        mark(x, 0, za - 2.2, 1.3, 4.2, Math.PI / 2, "arrow", white);
        mark(x, 0, za + 2.2, 1.3, 4.2, -Math.PI / 2, "arrow", white);
      }
      mark((x0 + x1) / 2, 0, za, x1 - x0, 0.12, 0, "dash", white, [Math.round((x1 - x0) / 4), 1]);
    }
    mark(40.5, 0, 68, 3.4, 3.4, Math.PI / 2, "P", white);
    mark(-49.5, 0, -82, 3.4, 3.4, -Math.PI / 2, "P", white);
    // the car park: bays along the east edge of level 1 and both edges of the roof, level numbers, a centre line
    for (let z = 57; z <= 99.1; z += 3) {
      mark(-64.9, 5, z, 5.2, 0.12, 0, "solid", white);
      if (z >= 60) mark(-64.9, 10, z, 5.2, 0.12, 0, "solid", white);
      if (z <= 96) mark(-83.3, 10, z, 5.2, 0.12, 0, "solid", white);
    }
    mark(-74, 5, 76, 0.14, 44, 0, "dash", white, [1, 9]);
    mark(-74, 10, 80, 0.14, 36, 0, "dash", white, [1, 7]);
    mark(-78, 5, 50, 3, 4.4, Math.PI, "1", yellow);
    mark(-70, 5, 50, 3, 4.4, Math.PI, "P", yellow);
    mark(-92.5, 10, 97, 3, 4.4, Math.PI / 2, "2", yellow);
    mark(-98.5, 10, 97, 3, 4.4, Math.PI / 2, "P", yellow);
    mark(-95.5, 5, 55, 14, 1.2, 0, "hatch", yellow);
    mark(-95.5, 5, 51, 1.6, 4.6, 0, "arrow", white);
    // under the car park: bays against the west wall
    for (let z = 48; z <= 102.1; z += 3) mark(-100.6, 0, z, 5.6, 0.12, 0, "solid", white);
    // the deck's ramps: an arrow up each at its foot
    for (const s of [-1, 1]) {
      for (const x of [-4.5, 4.5]) mark(x, 0, s > 0 ? 66 : -74, 1.6, 5, s > 0 ? Math.PI : 0, "arrow", white);
      for (const [x, z] of [
        [69, 25],
        [69, 35],
        [73, -17],
        [73, -27],
      ])
        mark(s * x, 0, z, 1.6, 5, s > 0 ? -Math.PI / 2 : Math.PI / 2, "arrow", white);
    }
    mark(-44.5, 0, 55, 1.6, 5, -Math.PI / 2, "arrow", white);
    // the tunnel: a centre line, edge lines, hatching at its mouths
    mark(0, 0, 0, 84, 0.16, 0, "dash", yellow, [14, 1]);
    for (const s of [-1, 1]) {
      mark(0, 0, s * 6.6, 89, 0.12, 0, "solid", white);
      mark(s * 47.5, 0, 0, 1.6, 14, 0, "hatch", yellow);
    }
    // the helipad on the tower's roof
    for (let i = 0; i < 48; i++) {
      const a = ((i + 0.5) / 48) * Math.PI * 2,
        [s, c] = [Math.sin(a), Math.cos(a)],
        half = 10 * Math.tan(Math.PI / 48);
      paint.add(
        [85 + s * 10, 32.03, -85 + c * 10],
        [s * 0.35, 0, c * 0.35],
        [c * half, 0, -s * half],
        "open",
        yellow,
        K,
      );
    }
    mark(85, 32, -85, 15, 15, 0, "H", white);
    root.add(paintMesh(paint, atlas, fogDensity));
  }

  const mat = envMaterial(air, time);
  // the tower's rooms: 2700 K like the light they spill (they were the shared mix of warm and cool-white rooms)
  mat.uniforms.hiTint.value.set(1.0, 0.8, 0.58);
  // (panes with rooms stand before them: what is lit there must not show round their edges)
  if (interiorsOn()) mat.uniforms.hiGain.value = 0;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  for (const m of b.meshes(mat)) {
    m.matrixAutoUpdate = false;
    root.add(m);
  }
  root.add(labels(signs, air));
  // the deck fountain's jet and the spray where it falls back into the bowls
  const water = lin("#cfe8ff");
  root.add(
    puffs(
      "steam",
      [
        { p: [FOUNTAIN[0], 8.7, FOUNTAIN[2]], r: 0.22, h: 2.0, n: 14, col: mul(water, 0.22), lit: mul(water, 0.5) },
        {
          p: [FOUNTAIN[0], 7.5, FOUNTAIN[2]],
          r: 1.3,
          h: 0.8,
          n: 10,
          col: mul(water, 0.14),
          lit: mul(lin("#90e0ff"), 0.3),
        },
        {
          p: [FOUNTAIN[0], 5.5, FOUNTAIN[2]],
          r: 2.4,
          h: 0.9,
          n: 12,
          col: mul(water, 0.12),
          lit: mul(lin("#70d8ff"), 0.3),
        },
      ],
      air,
      time,
    ),
  );
  root.add(sparks(glows, air, time));
  root.add(caustics(air, time, mul(aqua, 0.22)));
  // light in the air: a soft cone under each pole lamp, a wider one thrown in from each coping floodlight
  const shafts: Parameters<typeof cones>[0] = [];
  for (const l of posts) {
    if (l.tag === "tree") continue;
    // (ground posts, the deck's warm ones, the car park roof's)
    const court = Math.abs(l.p[2] - 37.6) < 0.1;
    const ground = l.p[1] > 14 ? 10 : l.p[1] > 9 ? 5 : court ? 3 : 0;
    const c = court || (l.p[1] > 9 && l.p[1] < 14) ? warm : cool;
    shafts.push({
      p: [l.p[0], l.p[1] - 0.1, l.p[2]],
      w: 0.5,
      d: 0.5,
      h: l.p[1] - 0.1 - ground,
      spread: 2.6,
      col: mul(c, 0.035),
    });
  }
  for (const l of PLAN.spots) {
    if (l.p[1] < 15 || !l.at) continue;
    shafts.push({
      p: [l.p[0], l.p[1], l.p[2]],
      w: 1.6,
      d: 1.6,
      h: l.p[1],
      spread: 9,
      col: mul(cool, 0.028),
      lean: [l.at[0] - l.p[0], l.at[2] - l.p[2]],
    });
  }
  root.add(cones(shafts, air));
  return { root, update: (t) => (time.value = t) };
}
