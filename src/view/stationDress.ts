// What the Station has that is only drawn and changes, or lies flat on something (src/sim/arenas/stationDress.ts has the
// things themselves):
//   boards   the departures board and the platforms' indicators, set by the trains' own timetable: they never say what does
//            not happen
//   mural    the painting on the vault's crown (public/textures/station_mural.webp), multiplied into the lit plaster
//   paint    the platforms' yellow lines, hatching at the kickers, words
//   sparks   the live rails', now and then
//   and the air (stationAir.ts), the marks on the walls (stationWalls.ts)
import * as THREE from "three";
import { BOARD, HALL, HN, ROTUNDA, JUMPS, jumpAt, KICK, PN, TRACK, WELLS, STAIRS } from "../sim/arenas/station.ts";
import { INDICATORS, vaultAt } from "../sim/arenas/stationDress.ts";
import type { Arena } from "../sim/arena.ts";
import { trainsNear, warningOn, type TrainRun } from "../sim/trains.ts";
import type { World } from "../sim/world.ts";
import { DAY_GLSL, DAY_NOW, DAY_U } from "./day/relight.ts";
import { envFonts, FONTS, lin, type Air, type V3 } from "./env/kit.ts";
import { loadImage } from "./images.ts";
import { Paint, paintMesh } from "./paint.ts";
import { makeStationAir } from "./stationAir.ts";
import { makeStationWalls } from "./stationWalls.ts";

/** Where they go, by the arrival's number: every one of them ours. */
const PLACES = [
  "BANFF & LAKE LOUISE",
  "DRUMHELLER",
  "MEDICINE HAT",
  "WAITING ROOM, B.C.",
  "MOOSE JAW",
  "HEAD-SMASHED-IN",
  "VULCAN",
  "NOWHERE FAST",
  "SPARWOOD",
  "OKOTOKS VIA THE ROCK",
];
const NAMES = ["THE CHINOOK", "WHEAT KING", "BADLANDS FLYER", "NIGHT TRAIN", "THE LATE ONE"];
const numberOf = (n: number): string => `M&W ${2049 - ((n * 17) % 60)}`;

class Boards {
  readonly root = new THREE.Group();
  private g: CanvasRenderingContext2D | null = null;
  private tex: THREE.CanvasTexture | null = null;
  private said = "";
  private ready = false;
  // (the hall's board above, two indicators side by side under it)
  private readonly W = 1664;
  private readonly H = 832;
  private readonly big = 640;

  constructor(
    fogDensity: number,
    private readonly k: number,
  ) {
    if (typeof document === "undefined") return;
    const cv = document.createElement("canvas");
    cv.width = this.W * k;
    cv.height = this.H * k;
    // (in ordinary memory, as the Stadium's screens are: src/view/stadiumScreen.ts)
    this.g = cv.getContext("2d", { willReadFrequently: true })!;
    this.g.scale(k, k);
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    void envFonts().then(() => ((this.ready = true), (this.said = "")));
    const pos: number[] = [],
      uv: number[] = [];
    /** A flat facing `n`, its middle c, half width along r. */
    const quad = (c: V3, r: V3, hh: number, u0: number, v0: number, u1: number, v1: number) => {
      const P = (s: number, t: number): V3 => [c[0] + r[0] * s, c[1] + hh * t, c[2] + r[2] * s];
      for (const [s, t] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        pos.push(...P(s, t));
        uv.push(s < 0 ? u0 : u1, 1 - (t > 0 ? v0 : v1));
      }
    };
    const vb = this.big / this.H;
    quad(
      [0, HALL + (BOARD.y0 + BOARD.y1) / 2, BOARD.n - 0.53],
      [-BOARD.e, 0, 0],
      (BOARD.y1 - BOARD.y0) / 2,
      0,
      0,
      1,
      vb,
    );
    // the platforms': hung across the walk, one a track, both ways
    for (const [e, n, t] of INDICATORS)
      for (const d of [-1, 1]) quad([-e, 5.62, n + d * 0.13], [d * 1.9, 0, 0], 0.42, t / 2, vb, (t + 1) / 2, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...DAY_U, map: { value: this.tex }, fogDensity: { value: fogDensity } },
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying float vD; void main() { vUv = uv; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${DAY_GLSL} uniform sampler2D map; uniform float fogDensity; varying vec2 vUv; varying float vD;
        void main() { vec3 c = texture2D(map, vUv).rgb; gl_FragColor = vec4(c * (0.7 + 0.5 * dyLamp.z) * exp(-fogDensity * vD), 1.0); }`,
    });
    m.userData.day = "none";
    const o = new THREE.Mesh(g, m);
    o.matrixAutoUpdate = false;
    o.name = "station boards";
    this.root.add(o);
  }

  update(w: World): void {
    const g = this.g,
      def = w.spec.arena.trains;
    if (!g || !def || !this.ready) return;
    const T = w.spec.tuning.train,
      seed = w.spec.seed,
      t = w.time;
    const runs = trainsNear(def, T, seed, t, T.every * 7).slice(0, 6);
    const clock = (s: number) =>
      `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
    const state = (r: TrainRun): [string, string] => {
      const due = r.in - t;
      if (due > 0)
        return due <= T.warnRed
          ? [r.express ? "STAND BACK" : "ARRIVING", "#ff5a34"]
          : due < 14
            ? [`DUE ${Math.ceil(due)}`, "#ffd25a"]
            : r.express
              ? ["NO STOP", "#ff9a5a"]
              : [r.n % 5 === 3 ? "ON TIME?" : "ON TIME", "#8fe08a"];
      if (r.express) return ["THROUGH", "#ff5a34"];
      return t < r.stand
        ? ["ARRIVING", "#ff5a34"]
        : t < r.go
          ? [`BOARDING ${Math.ceil(r.go - t)}`, "#8fe08a"]
          : ["DEPARTED", "#b8b0a0"];
    };
    const rows = runs.map((r) => [
      clock(r.in),
      PLACES[(r.n + (seed % 7)) % PLACES.length],
      r.express ? "EXPRESS" : NAMES[(r.n + (seed % 3)) % NAMES.length],
      numberOf(r.n),
      String(r.track + 1),
      ...state(r),
    ]);
    const small = [0, 1].map((k) => {
      const q = warningOn(def, T, seed, t, k);
      return [String(k + 1), PLACES[(q.run.n + (seed % 7)) % PLACES.length], ...state(q.run)];
    });
    const says = JSON.stringify([rows, small, clock(t)]);
    if (says === this.said) return;
    this.said = says;

    const { W, big } = this;
    g.fillStyle = "#08090a";
    g.fillRect(0, 0, W, this.H);
    g.textBaseline = "middle";
    const put = (
      s: string,
      x: number,
      y: number,
      px: number,
      col: string,
      wide = 1e4,
      align: CanvasTextAlign = "left",
    ) => {
      g.font = `800 ${px}px ${FONTS.display}`;
      g.fillStyle = col;
      g.textAlign = align;
      g.fillText(s, x, y, wide);
    };
    /** Split flaps: n of them from x, the word on them letter by letter, the fold across the middle. */
    const flaps = (s: string, x: number, y: number, n: number, cw: number, ch: number, col: string) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = "#1b1c1e";
        g.fillRect(x + i * cw + 1, y - ch / 2, cw - 2, ch);
        g.fillStyle = "#232527";
        g.fillRect(x + i * cw + 1, y - ch / 2, cw - 2, ch / 2);
        if (s[i] && s[i] !== " ") put(s[i], x + (i + 0.5) * cw, y + 2, ch * 0.86, col, cw - 3, "center");
        g.fillStyle = "rgba(0,0,0,0.55)";
        g.fillRect(x + i * cw + 1, y - 1, cw - 2, 2);
      }
    };
    put("TIME", 26, 34, 34, "#c8a868");
    put("DESTINATION", 176, 34, 34, "#c8a868");
    put("TRAIN", 846, 34, 34, "#c8a868");
    put("TRACK", 1240, 34, 34, "#c8a868");
    put("REMARKS", 1362, 34, 34, "#c8a868");
    put(clock(t), W - 24, 34, 40, "#f4ead0", 200, "right");
    rows.forEach((r, i) => {
      const y = 112 + i * 93;
      flaps(r[0].padStart(4), 24, y, 4, 34, 74, "#f4ead0");
      flaps(r[1], 176, y, 20, 32, 74, "#f4ead0");
      put(r[2], 846, y - 14, 46, r[2] === "EXPRESS" ? "#ff9a5a" : "#f4ead0", 370);
      put(r[3], 846, y + 24, 26, "#a89c80", 370);
      flaps(r[4], 1262, y, 1, 50, 74, "#ffd25a");
      flaps(r[5], 1346, y, 11, 27, 74, r[6]);
    });
    small.forEach((q, k) => {
      const x0 = k * (W / 2),
        y0 = big;
      g.fillStyle = "#050607";
      g.fillRect(x0, y0, W / 2, this.H - big);
      put(q[0], x0 + 66, y0 + 100, 150, "#ffd25a", 90, "center");
      put(q[1], x0 + 140, y0 + 62, 66, "#ffb648", 660);
      put(q[2], x0 + 140, y0 + 136, 66, q[3], 660);
      // (rows of lamps)
      g.fillStyle = "rgba(0,0,0,0.38)";
      for (let y = y0; y < this.H; y += 6) g.fillRect(x0, y, W / 2, 2);
      for (let x = x0; x < x0 + W / 2; x += 6) g.fillRect(x, y0, 2, this.H - big);
    });
    this.tex!.needsUpdate = true;
  }
}

/** The painting: a skin under the crown's plaster, between the two gilt beams. */
function mural(): THREE.Mesh {
  const pos: number[] = [],
    uv: number[] = [];
  const N = 28,
    E = 34.4;
  let run = 0;
  const at: [number, number, number][] = [];
  for (let i = 0; i <= N; i++) {
    // (on the vault's own facets: its 5 m steps are halved here)
    const e = -E + (2 * E * i) / N;
    const a = Math.floor((e + 70) / 5) * 5 - 70,
      y = vaultAt(a) + ((vaultAt(a + 5) - vaultAt(a)) * (e - a)) / 5 - 0.04;
    if (i) run += Math.hypot(e - at[i - 1][0], y - at[i - 1][1]);
    at.push([e, y, run]);
  }
  for (let i = 0; i < N; i++)
    for (const [k, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      const [e, y, r] = at[i + k];
      pos.push(-e, y, t ? HN : -HN);
      // (its fields run along the east side: who looks up from the ticket windows has them upright)
      uv.push(t, r / run);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const map = { value: null as THREE.Texture | null },
    on = { value: 0 };
  void loadImage("textures/station_mural.webp", { srgb: true, aniso: 8, arena: true })
    .then((t) => ((map.value = t), (on.value = 1)))
    .catch(() => undefined);
  const m = new THREE.ShaderMaterial({
    uniforms: { map, on },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    // (over the plaster's own 0.55)
    fragmentShader: `uniform sampler2D map; uniform float on; varying vec2 vUv;
      void main() { vec3 c = texture2D(map, vUv).rgb; c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.62) * vec3(1.5, 1.72, 2.05); gl_FragColor = vec4(mix(vec3(1.0), c, on), 1.0); }`,
  });
  m.userData.day = "none";
  const o = new THREE.Mesh(g, m);
  o.renderOrder = 1;
  o.matrixAutoUpdate = false;
  o.name = "station mural";
  return o;
}

const WORDS = ["MIND THE GAP", "TRACK 1", "TRACK 2", "STAND BACK", "arrow", "JUMP", "KEEP CLEAR", "LOOK LEFT", "NO"];
function floorPaint(fogDensity: number): THREE.Mesh {
  const N = 3,
    S = 1024,
    C = Math.floor(S / N);
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!;
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 8;
  const draw = () => {
    g.clearRect(0, 0, S, S);
    g.fillStyle = "#fff";
    WORDS.forEach((s, i) => {
      const x = ((i % N) * S) / N,
        y = (Math.floor(i / N) * S) / N;
      g.save();
      g.translate(x + C / 2, y + C / 2);
      if (s === "arrow") {
        g.beginPath();
        for (const [a, b] of [[0, -0.46], [0.34, -0.06], [0.13, -0.06], [0.13, 0.46], [-0.13, 0.46], [-0.13, -0.06], [-0.34, -0.06]]) g.lineTo(a * C, b * C); // prettier-ignore
        g.fill();
      } else {
        g.font = `900 200px ${FONTS.display}`;
        g.textAlign = "center";
        const m = g.measureText(s);
        const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
        g.scale((C * 0.94) / m.width, (C * 0.94) / h);
        g.fillText(s, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      }
      g.restore();
    });
    tex.needsUpdate = true;
  };
  draw();
  void envFonts().then(draw);
  const P = new Paint(WORDS, N, 0.006);
  // (over concrete of 0.21)
  const YEL = [3.1, 2.25, 0.3],
    WHT = [3.0, 2.95, 2.8];
  const y = 0.014;
  /** A mark on the plan: its middle, half its width to the right of `to`, half its depth along it. */
  const mark = (e: number, n: number, to: number, hw: number, hh: number, what: string, col: number[], wear = 1) => {
    const a = (to * Math.PI) / 180,
      f = [Math.sin(a), Math.cos(a)],
      r = [f[1], -f[0]];
    P.add([-e, y, n], [-r[0] * hw, 0, r[1] * hw], [-f[0] * hh, 0, f[1] * hh], what, col, 1, wear);
  };
  for (const edge of [-TRACK.out, -TRACK.in, TRACK.in, TRACK.out]) {
    const back = Math.abs(edge) === TRACK.in ? -Math.sign(edge) : Math.sign(edge);
    // where a kicker stands on this edge the line stops
    const cut = JUMPS.filter((j) => j.e === edge).map((j) => {
      const { lip, dir, foot } = jumpAt(j);
      const ns = [lip, foot].flatMap((q) => [q[1] + (dir[0] * KICK.w) / 2, q[1] - (dir[0] * KICK.w) / 2]);
      return [Math.min(...ns) - 0.6, Math.max(...ns) + 0.6];
    });
    let runs: number[][] = [[-PN, PN]];
    for (const [a, b] of cut) runs = runs.flatMap(([p, q]) => [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([s, t]) => t - s > 1)); // prettier-ignore
    for (const [a, b] of runs) {
      const k = Math.ceil((b - a) / 12);
      for (let i = 0; i < k; i++) {
        const n0 = a + ((b - a) * i) / k,
          n1 = a + ((b - a) * (i + 1)) / k;
        mark(edge + back * 1.15, (n0 + n1) / 2, 0, 0.21, (n1 - n0) / 2, "open", YEL, 1);
      }
    }
    // words along it, to be read from the platform
    for (const n of [-66, -32, -4, 12, 38, 68]) {
      if (cut.some(([a, b]) => n > a - 4 && n < b + 4)) continue;
      mark(
        edge + back * 2.75,
        n,
        -back * 90,
        2.6,
        0.32,
        n === -4 || n === 38 ? "STAND BACK" : "MIND THE GAP",
        YEL,
        0.9,
      );
    }
  }
  for (const j of JUMPS) {
    const { foot, dir } = jumpAt(j);
    const to = j.to;
    // the way on to it: arrows, and hatching beside the foot
    for (const [d, k] of [
      [5, 1],
      [10, 0.9],
      [15, 0.8],
    ]) {
      const [e, n] = [foot[0] - dir[0] * d, foot[1] - dir[1] * d];
      if (Math.abs(e) > 65 || Math.abs(n) > 72) continue;
      mark(e, n, to, 1.1 * k, 1.5 * k, "arrow", WHT, 1);
    }
    mark(foot[0] - dir[0] * 1.1, foot[1] - dir[1] * 1.1, to, KICK.w / 2, 0.45, "hatch", YEL, 1);
  }
  // the ways up, the platforms' numbers
  for (const S of STAIRS) {
    const e = (S.r[0] + S.r[1]) / 2,
      n = S.up > 0 ? S.r[2] - 4.5 : S.r[3] + 4.5;
    mark(e, n, S.up > 0 ? 0 : 180, 1.2, 1.9, "arrow", WHT, 1);
    mark(e, S.up > 0 ? S.r[2] - 1 : S.r[3] + 1, 0, (S.r[1] - S.r[0]) / 2 - 0.4, 0.3, "hatch", YEL, 1);
  }
  mark(-50.5, 16, 0, 2.6, 1.7, "TRACK 1", WHT);
  mark(-50.5, -60, 0, 2.6, 1.7, "TRACK 1", WHT);
  mark(50.5, -14, 180, 2.6, 1.7, "TRACK 2", WHT);
  mark(50.5, 64, 180, 2.6, 1.7, "TRACK 2", WHT);
  mark(-32, 4, -90, 2.4, 1.5, "TRACK 1", WHT);
  mark(32, -4, 90, 2.4, 1.5, "TRACK 2", WHT);
  // under the light wells nothing may stand
  for (const [e0, e1, n0, n1] of WELLS) {
    const e = (e0 + e1) / 2,
      n = (n0 + n1) / 2;
    for (const [a, b, c, d] of [
      [e, n0, (e1 - e0) / 2, 0],
      [e, n1, (e1 - e0) / 2, 0],
      [e0, n, 0, (n1 - n0) / 2],
      [e1, n, 0, (n1 - n0) / 2],
    ])
      mark(a, b, 0, c || 0.09, d || 0.09, "solid", YEL, 1);
    mark(e, n, 0, 2.6, 1.1, "KEEP CLEAR", YEL, 1);
  }
  const mesh = paintMesh(P, tex, fogDensity);
  mesh.name = "station paint";
  return mesh;
}

/** The live rails spit: a burst of sparks at a place and moment of their own, about one in four seconds a track. */
/** `loose`: not the rails but the ends of these wires. */
function railSparks(time: { value: number }, loose?: V3[]): THREE.Mesh {
  const n = 2 * 22;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([i % 2, Math.floor(i / 2), (i * 0.618) % 1, (i * 0.377) % 1], i * 4);
  g.setAttribute("aS", new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  const rail = (TRACK.in + TRACK.out) / 2 - 1.75;
  const m = new THREE.ShaderMaterial({
    uniforms: { time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aS; uniform float time; varying vec2 vQ; varying vec3 vC;
      float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
      void main() {
        float every = ${loose ? "6.1" : "3.7"} + aS.x * 1.3, k = floor(time / every) + aS.x * 91.0, t = fract(time / every) * every - h1(k) * 1.6;
        float z = (h1(k + 3.0) * 2.0 - 1.0) * ${(PN - 4).toFixed(1)};
        vec3 at = ${loose ? `aS.x < 0.5 ? vec3(${loose[0].map((v) => v.toFixed(2)).join()}) : vec3(${loose[1].map((v) => v.toFixed(2)).join()})` : `vec3((aS.x < 0.5 ? 1.0 : -1.0) * ${rail.toFixed(2)}, -0.72, z)`};
        float core = step(aS.y, 0.5), life = core > 0.5 ? 0.16 : 0.25 + 0.55 * aS.z;
        float on = step(0.0, t) * step(t, life);
        float w = h1(k * 3.7 + aS.y) * 6.283, up = ${loose ? "0.2 + 0.9" : "1.5 + 3.4"} * h1(k + aS.y * 5.1);
        vec3 v = vec3(cos(w) * (0.6 + 2.0 * aS.w), up, sin(w) * (0.6 + 2.0 * aS.w));
        vec3 p = at + v * t - vec3(0.0, 4.9 * t * t, 0.0);
        vec3 q = at + v * max(t - 0.05, 0.0) - vec3(0.0, 4.9 * max(t - 0.05, 0.0) * max(t - 0.05, 0.0), 0.0);
        vec4 a = viewMatrix * vec4(q, 1.0), b = viewMatrix * vec4(p, 1.0), mv;
        vQ = position.xy;
        if (core > 0.5) { mv = viewMatrix * vec4(at, 1.0); mv.xy += (position.xy * vec2(1.0, 2.0) - vec2(0.0, 1.0)) * 1.5; }
        else {
          vec2 d = b.xy / b.z - a.xy / a.z; d = length(d) > 1e-6 ? normalize(-d) : vec2(0.0, 1.0);
          mv = mix(a, b, position.y); mv.xy += vec2(-d.y, d.x) * position.x * max(0.012, -mv.z * 0.0009);
        }
        float flick = 0.5 + 0.5 * h1(floor(time * 60.0) + k);
        vC = (core > 0.5 ? vec3(0.45, 0.7, 1.0) * 1.6 * flick : mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.4, 0.1), t / life) * 5.0) * on * (1.0 - t / life);
        gl_Position = on < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; vQ.x += core > 0.5 ? 0.0 : 10.0;
      }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC;
      void main() { float a = vQ.x > 5.0 ? 1.0 : pow(max(1.0 - length(vec2(vQ.x, vQ.y * 2.0 - 1.0)), 0.0), 2.2); gl_FragColor = vec4(vC * a, 1.0); }`,
  });
  m.userData.day = "none";
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = 6;
  o.userData.air = true;
  o.name = "station sparks";
  return o;
}

/** The clocks' hands: the one on the south wall and the rotunda's four, at the arena's own hour. */
class Clocks {
  readonly mesh: THREE.InstancedMesh;
  private last = -1;
  private readonly faces: { p: V3; to: number; r: number }[] = [
    { p: [0, HALL + 14.2, -HN + 0.13], to: 0, r: 3.05 },
    ...[0, 1, 2, 3].map((k) => ({
      p: [Math.sin((k * Math.PI) / 2) * 1.83, HALL + ROTUNDA.h + 9.35, Math.cos((k * Math.PI) / 2) * 1.83] as V3,
      to: (k * Math.PI) / 2,
      r: 1.65,
    })),
    // (on the piers, toward the middle of the hall)
    ...[-46, 46].flatMap((e) =>
      [-52, 52].map((n) => ({
        p: [-(e - Math.sign(e) * 1.9), HALL + 10.4, n] as V3,
        to: (Math.sign(e) * Math.PI) / 2,
        r: 1.22,
      })),
    ),
  ];
  constructor() {
    const m = new THREE.MeshBasicMaterial({ color: "#0c0a08" });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.42, 0), m, 18);
    this.mesh.frustumCulled = false;
    this.mesh.name = "station clocks";
  }
  update(): void {
    const min = Math.floor(DAY_NOW.hour * 60 * 4) / 4;
    if (min === this.last) return;
    this.last = min;
    const M = new THREE.Matrix4(),
      T = new THREE.Matrix4();
    this.faces.forEach((f, i) => {
      for (const k of [0, 1]) {
        const a = k ? (min / 60) * Math.PI * 2 : (min / 720) * Math.PI * 2;
        M.makeTranslation(...f.p)
          .multiply(T.makeRotationY(f.to))
          .multiply(T.makeRotationZ(-a))
          .multiply(T.makeTranslation(0, 0, k * 0.03))
          .multiply(T.makeScale(f.r * (k ? 0.05 : 0.085), f.r * (k ? 0.86 : 0.58), 0.025));
        this.mesh.setMatrixAt(i * 2 + k, M);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function makeStationDress(arena: Arena, air: Air, lite: boolean): { root: THREE.Group; update(w: World): void } {
  const root = new THREE.Group();
  const time = { value: 0 };
  const boards = new Boards(air.density, lite ? 0.5 : 1);
  const mood = makeStationAir(arena.def, air, lite);
  const clocks = new Clocks();
  root.add(clocks.mesh, boards.root, mood.root, mural(), makeStationWalls(air.density, lite));
  if (typeof document !== "undefined") root.add(floorPaint(air.density));
  if (!lite) {
    root.add(railSparks(time));
    const loose = (arena.def.lights ?? []).filter((l) => l.tag?.startsWith("spark")).map((l) => l.p as V3);
    if (loose.length === 2) root.add(railSparks(time, loose));
  }
  for (const o of root.children) if (!o.userData.day) o.userData.day = "none";
  return {
    root,
    update(w: World): void {
      time.value = w.time % 3600;
      boards.update(w);
      clocks.update();
      mood.update(w);
    },
  };
}
