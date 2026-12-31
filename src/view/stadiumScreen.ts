// The Stadium's two video screens, run like a broadcast's: the live score beside a picture from the trackside cameras,
// a slab for a kill, a run through the hoop and the win, the kill again under a REPLAY card (the feed's own last frames),
// and a sponsor now and then. The lettering is one canvas, drawn again only when it changes; feed and sponsors are laid
// into it by the shader. The feed (`Feed`): six cameras on the wall, each with a fixed wide view the culler works out once
// and a lens that follows the car within it; a few small pictures a second into one sheet, and none while no player's
// view has a screen in it. LOW and MOBILE have no feed (game.ts): the score takes the screen's width.
import * as THREE from "three";
import ads from "../../data/ads.json" with { type: "json" };
import type { World } from "../sim/world.ts";
import { adsAtlas } from "./billboards.ts";
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { GLOW, glsl } from "./glow.ts";
import type { Renderer } from "./renderer.ts";
import { THEMES } from "./themes.ts";

type V3 = [number, number, number];
const W = 1024,
  H = 452;
/** Where the feed is on the canvas: x, y, w, h. */
const PIC = [18, 78, 562, 316] as const;
/** A sponsor's board: 4.2 to 1 across the width. */
const AD = [12, 84, 1000, 304] as const;
/** The players' colours, as the HUD has them. */
export const TEAM_COLS = ["#3a7aff", "#ff3a30", "#ffcc22", "#38c050"];
const NAMES = ["BLUE", "RED", "YELLOW", "GREEN"];
const INK = "#0a0b0f",
  PAPER = "#f2efe8",
  ORANGE = "#ff5b14";
const BS = `"Big Shoulders", "Arial Narrow", Impact, sans-serif`;
/** Seconds: a sponsor every so often, three boards of so long; a slab, the REPLAY card, the replay. */
const LOOP = 34,
  BOARD = 3,
  SLAB = 2.2,
  CARD = 0.8,
  AGAIN = 3.4;
const WIDE = Object.values(ads.brands).map((b) => (b as { wide: number[] }).wide);

/** The feed's sheet of frames. */
const COLS = 5,
  ROWS = 4,
  FW = 320,
  FH = 180;
const FRAMES = COLS * ROWS;

export class Feed {
  readonly sheet: THREE.WebGLRenderTarget;
  /** How many a second (0: none). */
  rate = 0;
  /** The newest frame, and how many there are; when the last was taken; a replay holds the sheet still. */
  at = -1;
  count = 0;
  hold = false;
  /** The car it follows, and where that is. */
  subject = -1;
  private since = -1e3;
  private last = -1e3;
  private eye = -1;
  private cut = -1e3;
  private aim = new THREE.Vector3();
  private eyes: THREE.PerspectiveCamera[] = [];
  /** How many cameras it has. */
  get places(): number {
    return this.eyes.length;
  }
  private lens = new THREE.PerspectiveCamera(24, FW / FH, 0.5, 2400);
  private spots: THREE.Sphere[];
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private v = new THREE.Vector3();

  constructor(
    spots: V3[],
    /** The screens themselves: they cannot be in the picture they show. */
    private hide: THREE.Object3D[],
    packed: boolean,
  ) {
    this.spots = spots.map((p) => new THREE.Sphere(new THREE.Vector3(...p), 24));
    this.sheet = new THREE.WebGLRenderTarget(COLS * FW, ROWS * FH, {
      ...(packed ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } : { type: THREE.HalfFloatType }),
      depthBuffer: true,
      generateMipmaps: false,
    });
    this.sheet.scissorTest = true;
    for (let i = 0; i < 6; i++) {
      const a = ((22 + i * 60) * Math.PI) / 180;
      const c = new THREE.PerspectiveCamera(78, FW / FH, 0.5, 2400);
      c.position.set(Math.sin(a) * 109, 12.6, Math.cos(a) * 109);
      c.lookAt(0, 0, 0);
      c.updateMatrixWorld(true);
      this.eyes.push(c);
    }
  }

  /** The lens can turn to p from eye e without leaving that eye's wide view. */
  private sees(e: THREE.PerspectiveCamera, p: THREE.Vector3): number {
    const v = this.v.copy(p).project(e);
    if (v.z > 1 || Math.abs(v.x) > 0.8 || Math.abs(v.y) > 0.72) return -1;
    const d = e.position.distanceTo(p);
    return d < 18 ? -1 : 200 - Math.abs(d - 52);
  }

  /** Once a frame, before the views are drawn (Renderer.inset). */
  frame(r: Renderer, views: { cam: THREE.PerspectiveCamera }[], w: World): void {
    const now = w.time;
    if (now < this.last) ((this.last = this.since = this.cut = -1e3), (this.count = 0));
    if (!this.rate || this.hold || now - this.last < 1 / this.rate) return;
    const shown = views.some(({ cam }) => {
      this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      return this.spots.some((s) => this.frustum.intersectsSphere(s));
    });
    if (!shown) return;
    // (nothing old in a replay)
    if (now - this.last > 1.2) this.count = 0;
    this.last = now;
    // who: the leader, for a while at least
    const alive = w.cars.filter((c) => c.alive && now >= c.invisUntil);
    let car = w.cars[this.subject];
    if (!car || !alive.includes(car) || now - this.since > 7) {
      const best = [...alive].sort((a, b) => b.score - a.score || a.id - b.id);
      // (all level: they take turns)
      const lead = best.filter((c) => c.score === best[0].score);
      const next = lead[(lead.findIndex((c) => c.id === this.subject) + 1) % Math.max(1, lead.length)];
      if (next && next !== car) ((car = next), (this.eye = -1));
      this.subject = car?.id ?? -1;
      this.since = now;
    }
    if (!car) return;
    const p = car.body.pos;
    const to = this.v.set(p.x, p.y + 0.6, p.z).clone();
    // from where: a camera that has it, not one that has only just been cut to
    const held = this.eye >= 0 ? this.sees(this.eyes[this.eye], to) : -1;
    if (held < 0 || now - this.cut > 8) {
      let most = -1,
        pick = this.eye < 0 ? 0 : this.eye;
      this.eyes.forEach((e, i) => {
        let s = this.sees(e, to) - (i === this.eye ? 30 : 0);
        if (s <= most) return;
        const o = e.position,
          d = to.clone().sub(o),
          L = d.length();
        d.divideScalar(L);
        const hit = w.arena.world.raycast({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z }, L - 2.5);
        if (hit) s -= 120;
        if (s > most) ((most = s), (pick = i));
      });
      if (pick !== this.eye) this.aim.copy(to);
      this.eye = pick;
      this.cut = now;
    }
    this.aim.lerp(to, 0.55);
    const E = this.eyes[this.eye],
      L = this.lens;
    L.position.copy(E.position);
    L.lookAt(this.aim);
    L.fov = Math.min(34, Math.max(9, (2 * Math.atan(5.2 / E.position.distanceTo(this.aim)) * 180) / Math.PI));
    L.updateProjectionMatrix();
    L.updateMatrixWorld(true);
    this.at = (this.at + 1) % FRAMES;
    this.count = Math.min(FRAMES, this.count + 1);
    const x = (this.at % COLS) * FW,
      y = Math.floor(this.at / COLS) * FH;
    this.sheet.viewport.set(x, y, FW, FH);
    this.sheet.scissor.set(x, y, FW, FH);
    r.shoot(this.eye, E, L, this.sheet, this.hide);
  }

  /** A frame's corner on the sheet: `ago` frames back from the newest. */
  cell(ago: number, out: THREE.Vector2): void {
    const i = (((this.at - Math.min(ago, Math.max(0, this.count - 1))) % FRAMES) + FRAMES) % FRAMES;
    out.set((i % COLS) / COLS, Math.floor(i / COLS) / ROWS);
  }
}

type Slab = { text: string; from: number; col: string; ink: string; replay: boolean };

export class Screens {
  mesh: THREE.Mesh;
  feed: Feed | null = null;
  private cv = document.createElement("canvas");
  private tex: THREE.CanvasTexture;
  private slab: Slab | null = null;
  private key = "";
  private won = false;
  private u = {
    uFlash: { value: 0 },
    /** 0 the canvas alone, 1 the feed in uRect, 2 a sponsor there. */
    uMode: { value: 0 },
    uRect: { value: new THREE.Vector4() },
    uCell: { value: new THREE.Vector2() },
    uAd: { value: new THREE.Vector4() },
    uTime: { value: 0 },
    tFeed: { value: null as THREE.Texture | null },
    tAds: { value: null as THREE.Texture | null },
  };

  constructor(
    private angles: number[],
    private size: { r: number; y: number; w: number; h: number },
    fog: THREE.Color,
    fogDensity: number,
  ) {
    this.cv.width = W;
    this.cv.height = H;
    // (kept in ordinary memory: it is drawn anew in the battle, and a canvas the browser keeps on the graphics card is
    // only copied from there once all that is queued is done: a frame lost on integrated graphics each time)
    this.cv.getContext("2d", { willReadFrequently: true });
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const pos: number[] = [],
      uv: number[] = [];
    const P = (a: number, y: number): V3 => [Math.sin(a) * size.r, y, Math.cos(a) * size.r];
    const m = 8,
      da = size.w / size.r;
    for (const a of angles)
      for (let j = 0; j < m; j++) {
        const t0 = j / m,
          t1 = (j + 1) / m;
        const A = P(a + da * (0.5 - t0), size.y),
          B = P(a + da * (0.5 - t1), size.y),
          C = P(a + da * (0.5 - t1), size.y + size.h),
          D = P(a + da * (0.5 - t0), size.y + size.h);
        pos.push(...A, ...B, ...C, ...A, ...C, ...D);
        uv.push(t0, 0, t1, 0, t1, 1, t0, 0, t1, 1, t0, 1);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const th = THEMES.stadium,
      level = th.exposure * 2 ** -(th.dim ?? 0);
    void adsAtlas()?.then((t) => (this.u.tAds.value = t));
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: {
          map: { value: this.tex },
          fogCol: { value: fog.clone().convertSRGBToLinear() },
          fogDensity: { value: fogDensity },
          ...this.u,
          ...DAY_U,
        },
        vertexShader: `varying vec2 vUv; varying float vD;
          void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform sampler2D map; uniform sampler2D tFeed; uniform sampler2D tAds;
          uniform vec3 fogCol; uniform float fogDensity; uniform float uFlash; uniform float uMode; uniform float uTime;
          uniform vec4 uRect; uniform vec2 uCell; uniform vec4 uAd;
          varying vec2 vUv; varying float vD;
          ${DAY_GLSL}
          void main(){
            vec3 c = texture2D(map, vUv).rgb;
            vec2 q = (vUv - uRect.xy) / uRect.zw, dx = dFdx(q), dy = dFdy(q);
            if (uMode > 0.5 && all(greaterThan(q, vec2(0.0))) && all(lessThan(q, vec2(1.0)))) {
              if (uMode < 1.5) {
                vec2 e = clamp(q, vec2(0.004), vec2(0.996));
                // (linear light out of the scene, through a curve of its own: brighter than the battle by night, as a camera is set)
                vec3 f = textureLod(tFeed, uCell + e / vec2(${COLS}.0, ${ROWS}.0), 0.0).rgb * ${glsl(level)};
                f = 1.0 - exp(-f * mix(1.5, 3.2, dyLamp.x));
                c = f * f * (1.6 - 0.6 * f);
              } else {
                vec2 s = uAd.zw - uAd.xy;
                c = textureGrad(tAds, vec2(uAd.x + s.x * q.x, uAd.w - s.y * q.y), dx * vec2(s.x, -s.y), dy * vec2(s.x, -s.y)).rgb;
              }
            }
            // a slab comes in under a bar of light that runs up the panel
            c += uFlash * (0.35 + 0.65 * smoothstep(0.12, 0.0, abs(vUv.y - fract(uTime * 1.7)))) * vec3(0.6);
            // the panel's diodes, until they are too small to see
            vec2 g = vUv * vec2(440.0, 194.0), w = fwidth(g), d = abs(fract(g) - 0.5);
            vec2 m = mix(1.0 - smoothstep(0.34, 0.44, d), vec2(0.79), smoothstep(0.25, 0.6, w));
            c *= 0.55 + 0.72 * m.x * m.y;
            c = min(c * ${glsl(GLOW.screen / level)} * mix(1.3, 0.85, dyLamp.x), vec3(${glsl(1.9 / level)}));
            gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD) * 0.6 - 0.4), 1.0);
          }`,
      }),
    );
    this.mesh.material = this.mesh.material as THREE.ShaderMaterial;
  }

  /** The feed, where the preset has one (game.ts). */
  live(packed: boolean): Feed {
    const { r, y, h } = this.size;
    this.feed ??= new Feed(
      this.angles.map((a): V3 => [Math.sin(a) * r, y + h / 2, Math.cos(a) * r]),
      [this.mesh],
      packed,
    );
    this.u.tFeed.value = this.feed.sheet.texture;
    return this.feed;
  }

  kill(w: World, killer: number, victim: number): void {
    const own = killer < 0 || killer === victim;
    const team = own ? -1 : w.cars[killer].team % 4;
    // (only what the cameras had can be shown again)
    const F = this.feed;
    const near = (i: number) => {
      const a = w.cars[i]?.body.pos,
        b = F && F.subject >= 0 ? w.cars[F.subject].body.pos : null;
      return !!a && !!b && Math.hypot(a.x - b.x, a.z - b.z) < 14;
    };
    const again = !!F && F.rate > 0 && F.count > 8 && (near(victim) || (!own && near(killer)));
    this.say(
      own ? "WRECKED" : `P${killer + 1} KILL`,
      w.time,
      own ? ORANGE : TEAM_COLS[team],
      team === 0 || team === 1 ? PAPER : INK,
      again,
    );
  }
  hoop(w: World, car: number): void {
    this.say(
      "THROUGH THE HOOP!",
      w.time,
      ORANGE,
      INK,
      !!this.feed?.rate && this.feed.count > 8 && this.feed.subject === car,
    );
  }
  private say(text: string, from: number, col: string, ink: string, replay: boolean): void {
    if (this.won) return;
    // (the frames of a replay under way are gone by the next one)
    this.slab = { text, from, col, ink, replay: replay && !this.feed?.hold };
  }

  update(w: World, now: number): void {
    const U = this.u,
      F = this.feed;
    U.uTime.value = now;
    if (w.over && !this.won) {
      this.won = true;
      const i = w.over.team;
      const text = T2(w)
        ? `${NAMES[i % 4]} TEAM WINS`
        : `P${
            Math.max(
              0,
              w.cars.findIndex((c) => c.team === i),
            ) + 1
          } WINS`;
      this.slab = { text, from: now, col: TEAM_COLS[i % 4] ?? ORANGE, ink: i % 4 < 2 ? PAPER : INK, replay: false };
    }
    const S = this.slab;
    let since = S ? now - S.from : 1e3;
    if (S && since < 0) ((this.slab = null), (since = 1e3));
    let state: "score" | "slab" | "card" | "replay" | "ad" = "score";
    if (this.won || since < SLAB) state = "slab";
    else if (S?.replay && since < SLAB + CARD) state = "card";
    else if (S?.replay && since < SLAB + CARD + AGAIN) state = "replay";
    else if (now % LOOP > LOOP - 3 * BOARD && U.tAds.value) state = "ad";
    if (F) F.hold = !!S?.replay && (state === "slab" ? since > 0.7 : state === "card" || state === "replay");
    U.uFlash.value = state === "slab" && !this.won ? Math.max(0, 1 - since * 1.3) : 0;
    const pic = !!F && F.rate > 0 && F.count > 0;
    U.uMode.value = state === "ad" ? 2 : pic && (state === "score" || state === "replay") ? 1 : 0;
    const [x, y, pw, ph] = state === "ad" ? AD : PIC;
    U.uRect.value.set(x / W, 1 - (y + ph) / H, pw / W, ph / H);
    if (state === "ad") {
      const n = Math.floor(now / LOOP) * 3 + Math.floor((now % LOOP) / BOARD);
      const [u0, t0, u1, t1] = WIDE[(n * 5) % WIDE.length];
      U.uAd.value.set(u0, t0, u1, t1);
    }
    if (F && pic) {
      const t = (since - SLAB - CARD) / AGAIN;
      F.cell(state === "replay" ? Math.floor((1 - Math.min(1, Math.max(0, t))) * (F.count - 1)) : 0, U.uCell.value);
    }
    const key = `${state}|${pic}|${state === "slab" ? S!.text : ""}|${w.cars.map((c) => w.mods.shown(c)).join(",")}`;
    if (key === this.key) return;
    this.key = key;
    this.draw(w, state, pic);
    this.tex.needsUpdate = true;
  }

  private draw(w: World, state: string, pic: boolean): void {
    const g = this.cv.getContext("2d")!;
    g.fillStyle = "#06070a";
    g.fillRect(0, 0, W, H);
    g.textBaseline = "middle";
    g.textAlign = "center";
    if (state === "slab" || state === "card") {
      const S = this.slab!,
        card = state === "card";
      g.fillStyle = card ? ORANGE : S.col;
      g.fillRect(0, 0, W, H);
      // hazard bars behind the slab, as the broadcast's wipes
      g.fillStyle = "rgba(0,0,0,0.16)";
      for (let x = -H; x < W; x += 92) {
        g.beginPath();
        g.moveTo(x, H);
        g.lineTo(x + H * 0.5, 0);
        g.lineTo(x + H * 0.5 + 40, 0);
        g.lineTo(x + 40, H);
        g.fill();
      }
      g.fillStyle = card ? INK : PAPER;
      g.beginPath();
      g.moveTo(70, 92);
      g.lineTo(W - 20, 92);
      g.lineTo(W - 70, H - 92);
      g.lineTo(20, H - 92);
      g.closePath();
      g.fill();
      const t = card ? "REPLAY" : S.text;
      g.fillStyle = card ? PAPER : INK;
      g.font = `900 ${t.length > 10 ? 132 : 226}px ${BS}`;
      g.fillText(t, W / 2, H / 2 + 8, W - 170);
      return;
    }
    // the header: the show, the venue, LIVE or REPLAY
    g.fillStyle = ORANGE;
    g.fillRect(0, 0, W, 64);
    g.fillStyle = INK;
    g.font = `900 50px ${BS}`;
    g.textAlign = "left";
    g.fillText("FSF LIVE  ·  STADIUM", 22, 35);
    const re = state === "replay";
    g.fillStyle = re ? INK : "#e01a1a";
    g.fillRect(W - 196, 9, 180, 46);
    g.fillStyle = PAPER;
    g.font = `900 38px ${BS}`;
    g.textAlign = "center";
    g.fillText(re ? "REPLAY" : "● LIVE", W - 106, 34);
    if (state !== "ad") {
      const cars = [...w.cars].sort((a, b) => b.score - a.score || a.id - b.id);
      const best = cars[0]?.score ?? 0;
      if (pic) {
        g.fillStyle = PAPER;
        g.fillRect(PIC[0] - 5, PIC[1] - 5, PIC[2] + 10, PIC[3] + 10);
        // the standings down the side
        const x = 600,
          rw = W - x - 16,
          rh = Math.min(100, 326 / Math.max(1, cars.length));
        cars.forEach((c, i) => {
          const y = 73 + i * rh,
            lead = cars.length > 1 && c.score === best && best > 0;
          g.fillStyle = lead ? PAPER : "#171a22";
          g.fillRect(x, y, rw, rh - 7);
          g.fillStyle = TEAM_COLS[c.team % 4];
          g.fillRect(x, y, 26, rh - 7);
          g.fillStyle = lead ? INK : PAPER;
          g.textAlign = "left";
          g.font = `800 ${Math.min(62, rh * 0.72)}px ${BS}`;
          g.fillText(`P${c.id + 1}`, x + 46, y + rh / 2 - 1);
          g.textAlign = "right";
          g.font = `900 ${Math.min(92, rh * 0.98)}px ${BS}`;
          g.fillText(String(w.mods.shown(c)), x + rw - 22, y + rh / 2 + 1, 220);
        });
      } else {
        const n = w.cars.length,
          cw = Math.min(W / n, 300),
          x0 = (W - cw * n) / 2;
        g.textAlign = "center";
        w.cars.forEach((c, i) => {
          const x = x0 + (i + 0.5) * cw,
            lead = n > 1 && c.score === best && best > 0;
          g.fillStyle = lead ? PAPER : "#14161c";
          g.fillRect(x - cw / 2 + 10, 78, cw - 20, 316);
          g.fillStyle = TEAM_COLS[c.team % 4];
          g.fillRect(x - cw / 2 + 10, 78, cw - 20, 20);
          g.fillStyle = lead ? INK : PAPER;
          g.font = `800 56px ${BS}`;
          g.fillText(`P${i + 1}`, x, 138);
          g.font = `900 220px ${BS}`;
          g.fillText(String(w.mods.shown(c)), x, 282, cw - 40);
        });
      }
    }
    g.fillStyle = PAPER;
    g.fillRect(0, H - 48, W, 48);
    g.fillStyle = INK;
    g.textAlign = "center";
    g.font = `800 32px ${BS}`;
    const line =
      state === "ad"
        ? "FULL SEND FUTURE  ·  BROUGHT TO YOU BY"
        : "NOVA COLA  ·  HYPERGRIP  ·  PITSTOP 49  ·  ZAPRA  ·  WHIRLBOOST  ·  VULCORE";
    g.fillText(line, W / 2, H - 22, W - 40);
  }
}

/** Whether more than one car drives for a side. */
const T2 = (w: World): boolean => new Set(w.cars.map((c) => c.team)).size < w.cars.length;
