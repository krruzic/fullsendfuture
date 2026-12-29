// The Stadium floor's dressing (docs/style.md "No visible tiling"; deco, flush with the floor): one texture laid over
// the whole floor disc and blended into what is already drawn, so it sits in the baked light and under headlights
// like the asphalt itself.
//  - dirt: a skirt of dark, oily grime where anything meets the ground (wall cove, bunker, ramp and kicker feet, deck
//    legs, tyre walls, the hoop's feet, wrecks), made from the arena's own triangles, so it follows the layout;
//  - paint: worn track markings (the outer track's edge lines and a dashed centre line, chevrons running the way the
//    kickers face, numbered grid boxes at the spawns, hatched keep-clear boxes at the bunker's ramps), flaked away by noise;
//  - wear that follows use (a second map): twin tyre ruts fanning into every kicker and ramp foot, through the ring's
//    gaps and the bunker's doors and off the grid boxes, churned soil where cars come down (the kickers' landings, the
//    ramp feet, the hoop line's run-ups), clay packed pale along the loop's line and dust drifted
//    against the wall and whatever stands on the floor.
// The blend is dst * (1 + src): src below 0 darkens (dirt), above 0 lightens (paint), in the HDR target.
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { Mat, type Arena } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
import { noiseTexture } from "./noise.ts";

/** Half extent (m) the texture covers. */
const R2 = 112;
const RAD = Math.PI / 180;

function groundTexture(arena: Arena, S: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const px = (v: number) => (v / R2 + 1) * (S / 2);
  const m = S / (2 * R2); // px a metre
  const layer = () => {
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    return [c, g] as const;
  };

  // footprints: every drawn triangle that reaches the ground and isn't the floor itself, seen from above
  const [foot, fg] = layer();
  fg.fillStyle = fg.strokeStyle = "#fff";
  fg.lineWidth = 0.7 * m;
  fg.lineJoin = "round";
  const { xyz } = arenaGeo(arena.def).foot!;
  for (let o = 0; o < xyz.length; o += 9) {
    fg.beginPath();
    fg.moveTo(px(xyz[o]), px(xyz[o + 2]));
    fg.lineTo(px(xyz[o + 3]), px(xyz[o + 5]));
    fg.lineTo(px(xyz[o + 6]), px(xyz[o + 8]));
    fg.closePath();
    fg.fill();
    fg.stroke();
  }
  // soften it twice (drawn small and back up: no canvas filter needed): a tight dark edge and a wide stain
  const soft = (n: number, passes: number) => {
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(foot, 0, 0, n, n);
    for (let k = 0; k < passes; k++) {
      // a few sub-pixel shifted copies of itself: a cheap box blur
      g.globalAlpha = 0.5;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ])
        g.drawImage(c, dx, dy);
      g.globalAlpha = 1;
    }
    return c;
  };
  const [dirt, dg] = layer();
  dg.imageSmoothingQuality = "high";
  dg.globalCompositeOperation = "lighter";
  dg.globalAlpha = 0.55;
  dg.drawImage(soft(S / 4, 2), 0, 0, S, S);
  dg.globalAlpha = 0.5;
  dg.drawImage(soft(S / 16, 2), 0, 0, S, S);
  dg.globalAlpha = 1;
  dg.globalCompositeOperation = "multiply";
  dg.fillStyle = "#f00";
  dg.fillRect(0, 0, S, S);

  // paint: white into green, yellow into blue
  const [paint, g] = layer();
  const W = "#0f0",
    Y = "#00f";
  const ring = (r: number, w: number, col: string, dash?: [number, number]) => {
    g.strokeStyle = col;
    g.lineWidth = w * m;
    g.setLineDash(dash ? dash.map((d) => d * m) : []);
    g.beginPath();
    g.arc(S / 2, S / 2, r * m, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  };
  // the outer track: edge lines, a dashed centre line
  ring(66.5, 0.3, W);
  ring(91.6, 0.3, W);
  ring(79, 0.22, W, [5, 9]);
  /** Draw in a frame at polar (r, a deg) with canvas "up" along the track's direction (counter-clockwise). */
  const at = (r: number, a: number, f: () => void, turn = 0) => {
    const x = Math.sin(a * RAD) * r,
      z = Math.cos(a * RAD) * r;
    const fx = Math.cos(a * RAD),
      fz = -Math.sin(a * RAD);
    g.save();
    g.translate(px(x), px(z));
    g.rotate(Math.atan2(fx, -fz) + turn);
    g.scale(m, m);
    f();
    g.restore();
  };
  const chevron = (y: number, w: number, t: number) => {
    g.beginPath();
    g.moveTo(-w, y + w * 0.55);
    g.lineTo(0, y - w * 0.45);
    g.lineTo(w, y + w * 0.55);
    g.lineTo(w, y + w * 0.55 + t);
    g.lineTo(0, y - w * 0.45 + t);
    g.lineTo(-w, y + w * 0.55 + t);
    g.closePath();
    g.fill();
  };
  // direction chevrons on the track between the kickers (clear of the decks' ramps)
  for (let k = 0; k < 8; k++)
    at(86, k * 45 + 44, () => {
      g.fillStyle = Y;
      for (let j = 0; j < 3; j++) chevron(j * 3.2 - 3.2, 2.1, 1.0);
    });
  // grid boxes at the spawns (r 70, where the kickers stand on the track): a bracket and the slot's number
  arena.def.spawns.forEach((sp, i) => {
    const a = Math.atan2(sp.p[0], sp.p[2]) / RAD;
    at(Math.hypot(sp.p[0], sp.p[2]), a, () => {
      g.strokeStyle = W;
      g.lineWidth = 0.22;
      g.beginPath();
      g.moveTo(-1.9, 1.2);
      g.lineTo(-1.9, -3.4);
      g.lineTo(1.9, -3.4);
      g.lineTo(1.9, 1.2);
      g.stroke();
      g.fillStyle = W;
      g.font = `900 3.2px "Big Shoulders", "Arial Narrow", Impact, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(i + 1), 0, 4.2);
    });
  });
  // hatched keep-clear boxes: a frame in the plain x / z axes, w across, d deep
  const hatch = (x: number, z: number, w: number, d: number) => {
    g.save();
    g.translate(px(x), px(z));
    g.scale(m, m);
    g.beginPath();
    g.rect(-w / 2, -d / 2, w, d);
    g.clip();
    g.strokeStyle = Y;
    g.lineWidth = 0.45;
    for (let k = -w - d; k < w + d; k += 1.7) {
      g.beginPath();
      g.moveTo(k, -d / 2);
      g.lineTo(k + d, d / 2);
      g.stroke();
    }
    g.lineWidth = 0.7;
    g.strokeRect(-w / 2, -d / 2, w, d);
    g.restore();
  };
  hatch(-41.9, 0, 6, 11);
  hatch(41.9, 0, 6, 11);
  hatch(0, 17.5, 9, 4);

  const [out, og] = layer();
  og.globalCompositeOperation = "lighter";
  og.drawImage(dirt, 0, 0);
  og.drawImage(paint, 0, 0);
  const asTex = (c: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = false;
    tex.anisotropy = 16;
    return tex;
  };
  return [asTex(out), asTex(wearMap(S, px, m, foot, arena))];
}

type P2 = [number, number];
const pol = (r: number, a: number): P2 => [Math.sin(a * RAD) * r, Math.cos(a * RAD) * r];
const seg = (a: P2, b: P2, n = 10): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as P2);
const arc = (r: number, a0: number, a1: number, n = 16): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => pol(r, a0 + ((a1 - a0) * i) / n));

/** Where the floor is driven (the layout's lines, src/sim/arenas/battle.ts stadium): ruts in red, pale packed clay
 * and drifted dust in green, churned soil in blue. */
function wearMap(
  S: number,
  px: (v: number) => number,
  m: number,
  foot: HTMLCanvasElement,
  arena: Arena,
): HTMLCanvasElement {
  let seed = 0x51ad;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const canvas = (n: number) => {
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, n, n);
    g.fillStyle = g.strokeStyle = "#fff";
    g.lineCap = g.lineJoin = "round";
    return [c, g] as const;
  };
  const [rut, rg] = canvas(S);
  // (soft things are drawn small and scaled up)
  const LO = S / 8;
  const [lo, lg] = canvas(LO);
  const [ch, cg] = canvas(LO);
  const k = LO / S;
  /** n cars' twin ruts along a path, spread(t) m either side of it. */
  const ruts = (path: P2[], n: number, spread: (t: number) => number, alpha = 0.3) => {
    rg.lineWidth = 0.4 * m;
    for (let j = 0; j < n; j++) {
      const o = rnd() * 2 - 1,
        half = 0.72 + rnd() * 0.18,
        t0 = rnd() * 0.4,
        t1 = 1 - rnd() * 0.3;
      rg.globalAlpha = Math.min(1, alpha * 1.5 * (0.35 + 0.65 * rnd()));
      for (const sd of [-1, 1]) {
        rg.beginPath();
        let on = false;
        path.forEach((p, i) => {
          const t = i / (path.length - 1);
          if (t < t0 || t > t1) return;
          const q = path[Math.min(i + 1, path.length - 1)],
            r = path[Math.max(i - 1, 0)];
          const nx = -(q[1] - r[1]),
            nz = q[0] - r[0],
            l = Math.hypot(nx, nz) || 1;
          const d = o * spread(t) + sd * half;
          const X = px(p[0] + (nx / l) * d),
            Z = px(p[1] + (nz / l) * d);
          if (on) rg.lineTo(X, Z);
          else rg.moveTo(X, Z);
          on = true;
        });
        rg.stroke();
      }
    }
    rg.globalAlpha = 1;
  };
  /** A soft ragged patch, len x wid m, its long side along yaw (deg from +z toward +x). */
  const patch = (
    g: CanvasRenderingContext2D,
    x: number,
    z: number,
    yaw: number,
    len: number,
    wid: number,
    a: number,
  ) => {
    for (let j = 0; j < 7; j++) {
      const u = j ? (rnd() * 2 - 1) * 0.55 : 0,
        v = j ? (rnd() * 2 - 1) * 0.5 : 0,
        sc = j ? 0.3 + rnd() * 0.4 : 1;
      g.save();
      g.translate(px(x) * k, px(z) * k);
      g.rotate(Math.PI / 2 - yaw * RAD);
      g.scale((len / 2) * m * k, (wid / 2) * m * k);
      const gr = g.createRadialGradient(u, v, 0, u, v, sc);
      gr.addColorStop(0, `rgba(255,255,255,${a * (j ? 0.7 : 1)})`);
      gr.addColorStop(0.55, `rgba(255,255,255,${a * 0.5 * (j ? 0.7 : 1)})`);
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(u - sc, v - sc, sc * 2, sc * 2);
      g.restore();
    }
  };
  // (the packed line is wider and softer still: a canvas of 3.5 m pixels)
  const [wide, wg] = canvas(S / 32);
  const kw = 1 / 32;
  const band = (path: P2[], w: number, a: number) => {
    wg.globalAlpha = a;
    wg.lineWidth = w * m * kw;
    wg.beginPath();
    path.forEach((p, i) => (i ? wg.lineTo(px(p[0]) * kw, px(p[1]) * kw) : wg.moveTo(px(p[0]) * kw, px(p[1]) * kw)));
    wg.stroke();
    wg.globalAlpha = 1;
  };
  const fan = (t: number) => 1.6 + 3.2 * (1 - t);

  // the loop: into each kicker along its heading (they stand 12 deg in from the tangent), churn where the flight
  // comes down, and the lines on from there past the next kicker's outside
  for (let i = 0; i < 8; i++) {
    const a = 22.5 + i * 45,
      big = i % 2 === 0,
      yaw = a + 102;
    const [kx, kz] = pol(80, a);
    const d: P2 = [Math.sin(yaw * RAD), Math.cos(yaw * RAD)];
    const toe: P2 = [kx - d[0] * 6.5, kz - d[1] * 6.5];
    const back: P2 = [kx - d[0] * 34, kz - d[1] * 34];
    ruts(seg(back, toe), 22, fan, 0.34);
    band(seg(back, toe, 4), 9, 0.3);
    patch(cg, toe[0] - d[0] * 2.5, toe[1] - d[1] * 2.5, yaw, 9, 11, 0.55);
    // landings: 60-65 m on, a little outside the line
    const [la, lr, len] = big ? [a + 40, 93, 30] : [a + 37, 89, 24];
    const [lx, lz] = pol(lr, la);
    patch(cg, lx, lz, la + 110, len, 13, 0.8);
    ruts([...seg([lx, lz], pol(lr + 3, la + 9), 5), ...arc(lr + 3, la + 10, la + 26, 8)], 16, () => 4.5, 0.3);
    band(arc(lr, la - 6, la + 24, 8), 14, 0.22);
  }
  // the lane along the wall up each deck's ramp (foot 18.5 deg before the deck, r 105), and the drop off its far end
  for (const c of [0, 90, 180, 270]) {
    ruts(arc(104.5, c - 44, c - 19.5, 12), 14, (t) => 1.4 + 3 * (1 - t), 0.3);
    patch(cg, ...pol(104.5, c - 21), c + 70, 9, 9, 0.6);
    patch(cg, ...pol(101, c + 14), c + 90, 14, 10, 0.55);
    // under the deck: little driven, dust lies
    patch(lg, ...pol(103, c), c + 90, 26, 13, 0.5);
  }
  // into the infield on the diagonals, and east and west onto the bunker's ramps
  for (const c of [45, 135, 225, 315]) {
    ruts(seg(pol(78, c - 4), pol(44, c + 3)), 16, () => 5.5, 0.26);
    ruts(seg(pol(78, c + 5), pol(44, c - 4)), 12, () => 5.5, 0.22);
    band(seg(pol(72, c), pol(52, c), 3), 15, 0.3);
  }
  for (const sx of [-1, 1]) {
    ruts(seg([sx * 74, 0], [sx * 39, 0]), 22, (t) => 1.5 + 4 * (1 - t), 0.34);
    band(seg([sx * 70, 0], [sx * 40, 0], 3), 9, 0.3);
    // the ramp's foot: cars going up, and the ones that flew the roof coming down
    patch(cg, sx * 44, 0, 90, 16, 11, 0.8);
    // round the bunker to its doors
    for (const sz of [-1, 1])
      ruts(
        [...seg([sx * 44, sz * 9], [sx * 22, sz * 20], 5), ...seg([sx * 20, sz * 21], [sx * 2, sz * 17], 5)],
        9,
        () => 2.5,
        0.24,
      );
  }
  // the bunker: in one door and out the other
  for (const sx of [-1, 1])
    ruts(
      [
        [0, 34],
        [0, 12],
        [sx * 3, 2],
        [sx * 9, -9],
        [sx * 30, -30],
      ],
      12,
      () => 2,
      0.3,
    );
  patch(cg, 0, 16, 0, 8, 9, 0.5);
  // the north kicker: its run-up from the wall, and where the jump back through the hoop comes down
  ruts(seg([0, 106], [0, 78.5]), 16, (t) => 1.8 + 3 * (1 - t), 0.34);
  patch(cg, 0, 81, 0, 9, 13, 0.7);
  // the south run-up, between the tyres and onto the strip
  ruts(seg([0, -92], [0, -50]), 18, (t) => 1.6 + 5 * (1 - t), 0.34);
  patch(cg, 0, -66, 0, 9, 12, 0.6);
  // wheelspin off the grid boxes
  for (const sp of arena.def.spawns) {
    const d: P2 = [Math.sin(sp.yaw * RAD), Math.cos(sp.yaw * RAD)];
    const p: P2 = [sp.p[0], sp.p[2]];
    for (let j = 0; j < 3; j++)
      ruts(seg(p, [p[0] + d[0] * (7 + 5 * rnd()), p[1] + d[1] * (7 + 5 * rnd())], 4), 1, () => 0.25, 0.6);
    patch(cg, p[0] + d[0] * 2, p[1] + d[1] * 2, sp.yaw, 7, 4, 0.45);
  }
  // dust drifted against the wall and whatever stands on the floor (the footprints, spread wide)
  lg.globalCompositeOperation = "lighter";
  lg.imageSmoothingQuality = "high";
  const [tiny, tg] = canvas(S / 32);
  tg.imageSmoothingQuality = "high";
  tg.drawImage(foot, 0, 0, S / 32, S / 32);
  lg.globalAlpha = 0.85;
  lg.drawImage(tiny, 0, 0, LO, LO);
  lg.globalAlpha = 0.8;
  lg.drawImage(wide, 0, 0, LO, LO);
  lg.globalAlpha = 1;

  const [out, og] = canvas(S);
  og.imageSmoothingQuality = "high";
  const put = (c: HTMLCanvasElement, col: string) => {
    const [t, tg2] = canvas(S);
    tg2.imageSmoothingQuality = "high";
    tg2.drawImage(c, 0, 0, S, S);
    tg2.globalCompositeOperation = "multiply";
    tg2.fillStyle = col;
    tg2.fillRect(0, 0, S, S);
    og.globalCompositeOperation = "lighter";
    og.drawImage(t, 0, 0);
  };
  put(rut, "#f00");
  put(lo, "#0f0");
  put(ch, "#00f");
  return out;
}

export function makeStadiumGround(arena: Arena, fogDensity: number, lite: boolean): THREE.Mesh {
  const geo = new THREE.CircleGeometry(arena.def.size / 2 - 4, 48).rotateX(-Math.PI / 2).translate(0, 0.012, 0);
  const maps = groundTexture(arena, lite ? 1024 : 2048);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: maps[0] },
      tWear: { value: maps[1] },
      tNoise: { value: noiseTexture() },
      fogDensity: { value: fogDensity },
    },
    vertexShader: `varying vec3 vW; varying float vD; void main(){ vW = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${RAW}uniform sampler2D map; uniform sampler2D tWear; uniform sampler2D tNoise; uniform float fogDensity; varying vec3 vW; varying float vD;
      void main(){
        vec3 t = texture2D(map, vW.xz / ${(2 * R2).toFixed(1)} + 0.5).rgb;
        vec4 n0 = texture2D(tNoise, vW.xz / 23.0), n1 = texture2D(tNoise, vW.xz / 5.3 + 0.41);
        // dirt: patchy, with a ragged edge
        float dirt = smoothstep(0.08, 0.75, t.r * (0.55 + 0.9 * n0.g) + (n1.b - 0.5) * 0.18 * step(0.02, t.r));
        // paint: flaked off in patches (more in the open than at the edges), scuffed everywhere
        float wear = 0.22 + 0.78 * smoothstep(0.3, 0.58, n1.g * 0.6 + n0.r * 0.4) * (0.55 + 0.45 * n1.b);
        wear *= 1.0 - 0.5 * smoothstep(0.45, 0.8, n0.a);
        vec3 src = vec3(-0.5, -0.52, -0.56) * dirt;
        // use: ruts, churned soil (dark, lumpy), packed clay and dust (pale); paint goes where the soil is turned
        vec3 u = texture2D(tWear, vW.xz / ${(2 * R2).toFixed(1)} + 0.5).rgb;
        float fine = texture2D(tNoise, vW.xz / 1.3 + 0.7).r;
        float churn = smoothstep(0.12, 0.6, u.b * (0.45 + 1.1 * n1.r) + (fine - 0.5) * 0.35 * step(0.03, u.b));
        float rut = clamp(u.r * (0.55 + 0.9 * n1.g) * (0.75 + 0.5 * fine), 0.0, 1.0);
        float dust = smoothstep(0.08, 0.7, u.g * (0.45 + 1.0 * n0.b) + (n1.a - 0.5) * 0.2 * step(0.03, u.g));
        src += vec3(-0.34, -0.4, -0.44) * churn * (0.55 + 0.9 * fine);
        src += vec3(-0.5, -0.52, -0.54) * rut * (1.0 - 0.5 * churn);
        src += vec3(0.5, 0.42, 0.3) * dust * (1.0 - churn) * (1.0 - dirt);
        wear *= 1.0 - 0.75 * churn;
        src = max(src, vec3(-0.8));
        src += vec3(3.4, 3.3, 2.9) * t.g * wear + vec3(4.2, 2.9, -0.4) * t.b * wear;
        // (times one more, not added: the packed scene target takes nothing below 0)
        gl_FragColor = vec4(1.0 + src * exp(-fogDensity * vD * 1.5), 1.0); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendEquation: THREE.AddEquation,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  mesh.userData.match = true;
  return mesh;
}
