// The 3D pipeline (grudge's): every view renders into one linear half-float target at drawing-buffer size, split
// screen is scissor viewports in that target (1 full, 2 side by side, 3-4 quadrants), then one grade pass (sRGB,
// saturation, contrast, vignette per view from data/render.json) writes it to the canvas 1:1. One sun and a
// hemisphere fill light Lambert materials; a gradient sky dome; distance fog. Nothing here reads input or writes
// to the sim.
import * as THREE from "three";
import cfg from "../../data/render.json" with { type: "json" };
import { makeSky } from "./backdrop.ts";
import { THEMES, type Theme } from "./themes.ts";
import { GAME_LOOK, setGameLook } from "./carPaint.ts";
import { ProbeCam, type ProbeSet } from "./probes.ts";
import type { Day } from "./day/index.ts";
import { prof } from "./prof.ts";
import { Pacer } from "./pacer.ts";
import { Flat } from "./flat.ts";
import { syncMatrices, UniformsOnce } from "./submit.ts";
import { listening, pieces } from "./loadSteps.ts";
import { Culler, INSET } from "./cull.ts";
import { OwnPath } from "./own.ts";
import { Post, type AA } from "./post.ts";
import { carMaskOn } from "./carMask.ts";
import { Packed } from "./packed.ts";
import { SceneGfx } from "./gfx/index.ts";
import { GhostPass, type Ghost } from "./ghost.ts";
import { capsOf, storeShare, videoSafe, watchShaders, type Caps } from "./caps.ts";

export type RenderCfg = typeof cfg;
export const RENDER = cfg;

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Splits w x h into n views (top-left origin, device px). */
export function splitRects(n: number, w: number, h: number): ViewRect[] {
  if (n <= 1) return [{ x: 0, y: 0, w, h }];
  const hw = Math.floor(w / 2),
    hh = Math.floor(h / 2);
  // two players: stacked halves, like Rush 2049
  if (n === 2)
    return [
      { x: 0, y: 0, w, h: hh },
      { x: 0, y: hh, w, h: h - hh },
    ];
  return [
    { x: 0, y: 0, w: hw, h: hh },
    { x: hw, y: 0, w: w - hw, h: hh },
    { x: 0, y: hh, w: hw, h: h - hh },
    { x: hw, y: hh, w: w - hw, h: h - hh },
  ].slice(0, n === 3 ? 4 : n);
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  /** What each view can see of the static scene (Game.newMatch fills it). */
  readonly cull: Culler;
  readonly scene = new THREE.Scene();
  private flat = new Flat(this.scene, () => this.sky);
  /** Live shadows, occlusion, reflections: the passes before the picture's own (src/view/gfx). */
  readonly gfx: SceneGfx;
  readonly sun: THREE.DirectionalLight;
  private target: THREE.WebGLRenderTarget;
  private mend: () => void;
  private packed: Packed | null = null;
  /** What this machine can do (src/view/caps.ts). */
  readonly caps: Caps;
  /** The menus may play video beside it (videoSafe). */
  readonly videos: boolean;
  private post: Post;
  private sky: THREE.Mesh;
  private ghost = new GhostPass();
  private hemi: THREE.HemisphereLight;
  theme: Theme = THEMES.test;
  private sizeKey = "";
  private once: UniformsOnce;
  /** The views' draws by our own code (src/view/own.ts), or null: three.js's. */
  own: OwnPath | null = null;
  /** The view being drawn. */
  private view = 0;
  /** The graphics driver took the context away at some point: what had left RAM after its upload (the arena, its
   * textures) is gone for good, even if the context came back. Only a reload brings the picture back. */
  lost = false;
  /** The size the views render at (device px); the canvas may be smaller (supersampling) or larger (`over` under 1). */
  width = 1;
  height = 1;
  /** The canvas in device pixels, and the presets' cut of it (LOW, MEDIUM, MOBILE's pacing). */
  scale = cfg.renderScale;
  /** Edge smoothing: "full" multisamples the scene and cleans what that leaves, "fast" only the picture. */
  aa: AA = "full";
  /** Pixels rendered per canvas pixel, each way: up to `most` while the graphics card has time to spare, down to
   * `least` when it has not (pace()); `most` for one view, and for split screen, whose small views need it more. */
  over = 1;
  private most: [number, number] = [1, 1];
  private least = 1;
  /** The scene is never larger than this (million pixels), whatever the screen. */
  private cap = Infinity;
  private viewsNow = 1;
  /** What holds the refresh, for each number of views (since the settings changed): two cost less than four, and a replay's
   * one another again. */
  private pacers: (Pacer | undefined)[] = [];
  private card = { honest: false };
  /** The largest `over` at the window's size. */
  private top = 1;

  constructor(parent: HTMLElement) {
    // (nothing behind it shows and it gets finished pictures only: the browser need not blend it, nor keep a depth for
    // it. three.js always asks for an alpha; without a context of ours it makes its own, and says what is wrong)
    const canvas = document.createElement("canvas");
    const like = { alpha: false, depth: false, stencil: false, antialias: false, powerPreference: "high-performance" };
    const context = canvas.getContext("webgl2", like) as WebGL2RenderingContext | null;
    this.gl = new THREE.WebGLRenderer({
      canvas,
      ...(context ? { context } : {}),
      ...like,
    } as THREE.WebGLRendererParameters);
    const ctx = this.gl.getContext() as WebGL2RenderingContext;
    this.caps = capsOf(ctx);
    this.videos = videoSafe(ctx);
    this.gl.resetState();
    if (!this.caps.float) storeShare(ctx);
    this.mend = watchShaders(this.gl, this.scene);
    carMaskOn(this.gl);
    if (this.caps.packed)
      this.packed = new Packed(this.gl, () => {
        const to = this.gl.getRenderTarget();
        // (or a probe's cube: src/view/probes.ts)
        return to === this.target || to instanceof THREE.WebGLCubeRenderTarget;
      });
    this.cull = new Culler(this.gl);
    this.gfx = new SceneGfx(this.gl);
    this.gl.setPixelRatio(1);
    this.gl.autoClear = false;
    this.once = new UniformsOnce(this.gl, this.scene);
    if (new URLSearchParams(location.search).get("draw") !== "three") {
      const own = new OwnPath(this.gl, this.cull, this.once);
      if (own.able) this.own = own;
      this.cull.cleared = () => own.drop();
    }
    // (render() brings the world matrices up to date once a frame: src/view/submit.ts)
    this.scene.matrixWorldAutoUpdate = false;
    // batches fill their instances for each view (a match object's `userData.beforeView`), its camera up to date
    this.scene.onBeforeRender = (_gl, scene, cam) => {
      for (const o of scene.children) o.userData.beforeView?.(cam, this.view);
    };
    parent.appendChild(this.gl.domElement);
    this.gl.domElement.addEventListener("webglcontextlost", () => (this.lost = true));
    this.gl.domElement.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block";
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      ...(this.caps.float ? { type: THREE.HalfFloatType } : { colorSpace: THREE.SRGBColorSpace }),
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
      count: this.caps.packed ? 2 : 1,
    });
    if (this.caps.packed) {
      const [colour, mask] = this.target.textures;
      colour.format = THREE.RGBFormat;
      colour.type = THREE.UnsignedInt101111Type;
      mask.format = THREE.RedFormat;
      mask.type = THREE.UnsignedByteType;
    }
    this.post = new Post(this.gl, cfg, this.caps.float, this.caps.packed);
    this.scene.fog = new THREE.Fog(cfg.fogColor, 8, 500);
    this.sky = makeSky(this.theme);
    this.scene.add(this.sky, this.ghost.quad);
    this.sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
    this.sun.position.set(cfg.sunDir[0], cfg.sunDir[1], cfg.sunDir[2]).multiplyScalar(100);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(cfg.ambientSky, cfg.ambientGround, cfg.ambientIntensity);
    this.scene.add(this.hemi);
    this.fit();
  }

  /** Small pictures of the scene for things in it (the Stadium's screens), before the views are drawn. */
  inset: ((views: { cam: THREE.PerspectiveCamera }[]) => void) | null = null;
  /** How many places those are taken from. */
  insets = 0;

  /**
   * The scene from `cam` into `to` (its own viewport), `hide` left out, at what the last frame's passes left. `wide`: a
   * camera at the same place whose view holds all that `cam` will ever turn to: the culler's answer for it (number `n`) is
   * worked out once and kept.
   */
  shoot(
    n: number,
    wide: THREE.PerspectiveCamera,
    cam: THREE.PerspectiveCamera,
    to: THREE.WebGLRenderTarget,
    hide: THREE.Object3D[],
  ): void {
    const gl = this.gl,
      clear = gl.autoClear,
      was = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    this.gfx.screen.without(() => {
      this.once.begin();
      this.view = 0;
      this.sky.position.copy(cam.position);
      syncMatrices(this.sky);
      this.cull.view(INSET + n, wide);
      gl.autoClear = true;
      gl.setScissorTest(false);
      gl.setRenderTarget(to);
      gl.render(this.scene, cam);
      this.cull.end();
      gl.autoClear = clear;
      gl.setRenderTarget(null);
    });
    hide.forEach((o, i) => (o.visible = was[i]));
  }

  /** The day over this match, or null (src/view/day). */
  private day: Day | null = null;
  private suns = { sun: 1, hemi: 1 };

  /** Sky, fog and lights for an arena's theme; `day`: where they follow the hour. */
  setTheme(th: Theme, day: Day | null = null): void {
    this.day?.dispose();
    this.day = day;
    this.inset = null;
    // (the last arena's reflections are not taken again from this one's half-built scene)
    this.probeCam?.set.dispose();
    this.probeCam = null;
    this.theme = { ...th };
    this.scene.remove(this.sky);
    this.sky = day ? day.sky.mesh : makeSky(th);
    this.scene.add(this.sky);
    // linear scene fog (the fx shaders read fogNear / fogFar) matched to the arena shader's exponential fog
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(th.fog);
    fog.near = 8;
    fog.far = 8 + 1.6 / th.fogDensity;
    // cars and props: a soft key from above and a dim fill (the baked light where each car is comes on top)
    this.sun.color.set(th.sun);
    this.sun.intensity = th.sunIntensity;
    const sd = th.sunDir ?? [-0.4, 0.8, -0.45];
    this.sun.position.set(sd[0], sd[1], sd[2]).multiplyScalar(100);
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.hemi.intensity = th.hemi;
    // car paint: the arena's reflections and the paint saturation through the grade (src/view/carPaint.ts)
    setGameLook(this.gl, th);
    this.post.setTheme(th);
    this.daily();
  }

  /** The hour's light into what is the renderer's: fog, the lights cars and props are lit by, the grade. */
  daily(): void {
    const S = this.day?.S,
      th = this.day?.th;
    if (!S || !th) return;
    const fog = this.scene.fog as THREE.Fog;
    // (the arena's fog is held in a deeper scale than this one: brought back by the root it was taken from)
    fog.color.set(th.fog).lerp(S.fog, 1 - S.sig);
    fog.far = 8 + 1.6 / S.fogDensity;
    const lit = 0.3 * S.lit.r + 0.5 * S.lit.g + 0.2 * S.lit.b,
      k = 1 - S.sig;
    // (the picture's level is in the light by day, in the exposure by night: these two are only fills)
    this.sun.color.set(th.sun);
    this.sun.intensity = th.sunIntensity * (1 + k * (Math.min(3.2, Math.max(0.5, lit)) - 1));
    // (from straight above while the light changes sides)
    this.sun.position.set(0, 100, 0).lerp(this.tmpV.copy(S.key.dir).multiplyScalar(100), S.turn);
    if (!th.sunDir) this.sun.position.lerp(this.tmpV.set(-40, 80, -45), S.sig);
    this.hemi.color
      .set(th.hemiSky)
      .lerp(this.tmpC.copy(S.sky).multiplyScalar(1 / Math.max(S.sky.r, S.sky.g, S.sky.b, 1e-4)), k);
    this.hemi.intensity = th.hemi * (1 + k * (Math.min(4, Math.max(0.6, lit)) - 1));
    const T = this.theme;
    T.exposure = S.exposure;
    GAME_LOOK.uGlassCap.value = 1.5 / Math.max(0.05, S.exposure * 2 ** -S.dim);
    T.adapt = S.adapt;
    this.post.daily(S);
  }
  private tmpC = new THREE.Color();
  private tmpV = new THREE.Vector3();

  /** The player's BRIGHTNESS (src/ui/setup.ts): stops round the arenas' own level, on the battle's picture only. */
  setBrightness(stops: number): void {
    (this.post.u.tone.value as THREE.Vector4).z = 2 ** stops;
  }

  /** One level of the finished picture (glow.ts) in the scene's units, at this hour. */
  get unit(): number {
    return 1 / Math.max(1e-3, this.theme.exposure * (this.post.u.tone.value as THREE.Vector4).w);
  }

  /** The air shimmering over lava at height `y`, and over one hot thing (`at`: where, how strong; `size`: against the hot potato's); `t` runs the hazards' edges too. */
  setHeat(y: number, k: number, t: number, at: THREE.Vector4 | null = null, size = 1): void {
    this.post.u.hotR.value = size;
    const hot = this.post.u.hotAt.value as THREE.Vector4;
    if (at) hot.copy(at);
    else hot.w = 0;
    (this.post.u.heat.value as THREE.Vector3).set(y, k, t);
  }

  /** Compiles the scene's shaders as render() will use them; resolves when the driver has them. */
  async compile(): Promise<void> {
    const cam = new THREE.PerspectiveCamera();
    this.packed?.ready(this.scene);
    this.gl.setRenderTarget(this.target);
    const done = [this.gl.compileAsync(this.scene, cam)];
    // (what goes into the passes is numbers: made for a target that is not the scene's, src/view/packed.ts)
    const aside = new THREE.WebGLRenderTarget(4, 4);
    const { all, last } = this.post.samples();
    const passes = this.gfx.samples();
    passes.add(this.ghost.copy);
    for (const s of [passes, all, last]) this.packed?.ready(s);
    this.gl.setRenderTarget(aside);
    done.push(this.gl.compileAsync(passes, cam), this.gl.compileAsync(all, cam));
    // (the canvas has a colour space of its own, which a shader is made for)
    this.gl.setRenderTarget(null);
    done.push(this.gl.compileAsync(last, cam));
    // (how many the driver has finished: asked for the loading card's bar alone, and only where asking does not wait)
    const count = () => {
      const all = this.gl.info.programs ?? [];
      pieces("compile", all.filter((p) => (p as unknown as { isReady(): boolean }).isReady()).length, all.length);
    };
    const asks = listening() && this.gl.extensions.has("KHR_parallel_shader_compile");
    const ask = asks ? setInterval(count, 60) : undefined;
    await Promise.all(done).finally(() => clearInterval(ask));
    aside.dispose();
  }

  /**
   * Everything that moves drawn once, unseen, before a match shows: what is hidden, too, and each car as its driver's
   * ghost (a lamp of the scenery's is not in that drawing, so its shaders are others). Vertex buffers, vertex arrays and
   * whatever shader the scene alone does not tell of are there then, not made at their first use in the battle, nor
   * what the culler keeps for each of the `players`' views.
   */
  rehearse(
    cars: { root: THREE.Object3D; views: { root: THREE.Object3D }[] },
    roots: THREE.Object3D[],
    players: number,
  ): void {
    const back: (() => void)[] = [];
    for (const r of roots)
      r.traverse((o) => {
        const { visible, frustumCulled } = o,
          m = o as THREE.InstancedMesh,
          g = m.geometry as THREE.InstancedBufferGeometry | undefined;
        back.push(() => ((o.visible = visible), (o.frustumCulled = frustumCulled)));
        o.visible = true;
        o.frustumCulled = false;
        // (one of none: all its numbers are zero, and it covers nothing)
        if (m.isInstancedMesh && !m.count) ((m.count = 1), back.push(() => (m.count = 0)));
        else if (g?.isInstancedBufferGeometry && !g.instanceCount) {
          g.instanceCount = 1;
          back.push(() => (g.instanceCount = 0));
        }
      });
    const on = this.cull.on;
    this.cull.on = false;
    this.rehearsing = true;
    const cam = new THREE.PerspectiveCamera(60, 1, 0.3, 2000);
    try {
      const views = splitRects(4, this.width, this.height).map((rect) => ({ cam, rect, flash: 0 }));
      this.render(views, (i) => {
        const car = cars.views[i % cars.views.length].root;
        cam.position.setFromMatrixPosition(car.matrixWorld).add(this.tmpV.set(0, 4, 8));
        cam.lookAt(this.tmpV.setFromMatrixPosition(car.matrixWorld));
        cam.updateMatrixWorld();
        return { cars: cars.root, car, k: 1 };
      });
    } finally {
      this.rehearsing = false;
      this.cull.on = on;
      for (const f of back) f();
      this.cull.ready(0, players);
      if (this.inset) this.cull.ready(INSET, this.insets);
    }
  }
  private rehearsing = false;

  /** What `f` renders is seen by nobody: neither finished nor put on the canvas. */
  unseen(f: () => void): void {
    this.rehearsing = true;
    try {
      f();
    } finally {
      this.rehearsing = false;
    }
  }

  /** A quality preset's part of the picture (src/ui/setup.ts QUALITY). */
  setPicture(o: { aa: AA; over?: readonly [number, number]; least?: number; cap?: number }): void {
    this.aa = o.aa;
    this.most = [...(o.over ?? [1, 1])];
    this.least = o.least ?? 1;
    this.cap = (o.cap ?? Infinity) * 1e6;
    // (from the top: the first seconds bring it down where the card is slower)
    this.over = 9;
    this.pacers = [];
  }

  /** Canvas and target follow the window (checked every frame, before the views' rects are made from them). */
  fit(views = this.viewsNow): void {
    if (views !== this.viewsNow) this.over = this.pacers[views]?.over ?? this.over;
    this.viewsNow = views;
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr) * this.scale;
    if (this.still) return this.size(this.still.w, this.still.h, this.still.w, this.still.h, "off", false);
    const cw = Math.max(2, Math.round(window.innerWidth * dpr));
    const ch = Math.max(2, Math.round(window.innerHeight * dpr));
    const most = Math.max(this.least, Math.min(this.most[this.viewsNow > 2 ? 1 : 0], Math.sqrt(this.cap / (cw * ch))));
    this.top = most;
    const over = (this.over = Math.min(most, Math.max(this.least, this.over)));
    // (even: split screen's seams fall on whole pixels in every pass)
    const w = over === 1 ? cw : 2 * Math.round((cw * over) / 2);
    const h = over === 1 ? ch : 2 * Math.round((ch * over) / 2);
    this.size(w, h, cw, ch, this.aa, true);
  }

  private size(w: number, h: number, cw: number, ch: number, aa: AA, canvas: boolean): void {
    this.post.resize({ w, h, cw, ch, aa }, this.viewsNow);
    this.out = { w: cw, h: ch };
    const samples = aa === "full" ? Math.min(4, this.caps.samples) : 0;
    const key = `${w}x${h} ${cw}x${ch} ${samples}`;
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    const c = this.gl.domElement;
    // (setting it wipes the canvas, also to the size it has)
    if (canvas && (c.width !== cw || c.height !== ch)) this.gl.setSize(cw, ch, false);
    if (samples !== this.samples) {
      this.samples = samples;
      this.target.samples = samples;
      this.target.dispose();
    }
    this.target.setSize(w, h);
    prof.stale();
    this.width = w;
    this.height = h;
  }
  private samples = 0;
  /** The finished picture's size. */
  out = { w: 1, h: 1 };

  /** Photo mode (src/app/photo.ts): the size of the picture instead of the window's, and where it goes instead of the
   * canvas (asked with its size). */
  still: { w: number; h: number } | null = null;
  paper: ((w: number, h: number) => THREE.WebGLRenderTarget) | null = null;

  /** Holds the display's refresh by the resolution (every played frame, `ms` after the one before): src/view/pacer.ts. */
  pace(ms: number): void {
    const span = this.most[this.viewsNow > 2 ? 1 : 0] - this.least;
    prof.timing = span > 0;
    if (span <= 0) return;
    const p = (this.pacers[this.viewsNow] ??= new Pacer(this.over, this.least, this.top, this.card));
    p.most = this.top;
    p.over = Math.min(this.top, p.over);
    prof.every = p.found ? 3 : 1;
    if (p.frame(ms, prof.takeGpu(), prof.timed)) this.over = p.over;
  }

  /** Clears the bound scene target (or its scissored part) to a colour, no car on it. */
  private wipe(c: THREE.Color): void {
    const gl = this.gl;
    if (!this.packed) {
      gl.setClearColor(c, 1);
      gl.clear(true, true, false);
      return;
    }
    const ctx = gl.getContext() as WebGL2RenderingContext;
    gl.state.buffers.color.setMask(true);
    gl.state.buffers.depth.setMask(true);
    this.packed.open();
    ctx.clearBufferfv(ctx.COLOR, 0, [c.r, c.g, c.b, 1]);
    ctx.clearBufferfv(ctx.COLOR, 1, ONES);
    ctx.clearBufferfv(ctx.DEPTH, 0, ONES);
  }

  /** The mask's plain texture as a target of its own, made again with it. */
  private flatMask: { of: WebGLFramebuffer; fb: WebGLFramebuffer } | null = null;

  /** The scene as a view shows it, into the scene's target. */
  private picture(cam: THREE.Camera): void {
    this.flat.drawer = this.own;
    this.gl.render(this.scene, cam);
    this.flat.drawer = null;
  }

  /** The multisampled scene into its plain colour and depth textures: once a frame, and `part` of it for a ghost. */
  private resolve(part?: { x: number; y: number; w: number; h: number }): void {
    const t = this.target;
    t.samples = this.samples;
    const at = this.gl.properties.get(t) as {
      __webglFramebuffer?: WebGLFramebuffer;
      __webglMultisampledFramebuffer?: WebGLFramebuffer;
    };
    const flat = at.__webglFramebuffer;
    if (!this.samples || !at.__webglMultisampledFramebuffer || !flat) return;
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const S = this.gl.state;
    S.bindFramebuffer(gl.READ_FRAMEBUFFER, at.__webglMultisampledFramebuffer);
    S.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
    const { x, y, w, h } = part ?? { x: 0, y: 0, w: t.width, h: t.height };
    gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (!part && this.caps.packed) {
      if (this.flatMask?.of !== flat) {
        if (this.flatMask) gl.deleteFramebuffer(this.flatMask.fb);
        const tex = (this.gl.properties.get(t.textures[1]) as { __webglTexture: WebGLTexture }).__webglTexture;
        this.flatMask = { of: flat, fb: gl.createFramebuffer()! };
        S.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flatMask.fb);
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      }
      S.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flatMask.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    }
    if (!part)
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
        gl.COLOR_ATTACHMENT0,
        ...(this.caps.packed ? [gl.COLOR_ATTACHMENT1] : []),
        gl.DEPTH_ATTACHMENT,
      ]);
    S.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    S.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /**
   * Draws each camera into its rect (device px, top-left origin) and grades. `before(i, picture)` runs before view i
   * (per-view visibility, the view's own HUD-only markers), first for its passes and then for its picture, and returns the view's own car when it is invisible, to be
   * drawn see-through (src/view/ghost.ts). `level`: the baked light where the
   * view's car is; the exposure follows it a little, as an eye does (Theme.adapt). `time`: puts the view's own moment in
   * the scene and takes it out again (src/view/past.ts). `pulse`: a blow just taken (0..1); `hit`: where it is in the view
   * (0..1), the blur out of it, and which of the two drawn frames (0: neither).
   */
  render(
    views: {
      cam: THREE.PerspectiveCamera;
      rect: ViewRect;
      flash: number;
      level?: number;
      edge?: THREE.Vector4 | null;
      warn?: THREE.Vector4;
      time?: { enter(): void; leave(): void } | null;
      pulse?: number;
      hit?: THREE.Vector4;
    }[],
    before?: (i: number, picture: boolean) => Ghost | null | void,
  ): void {
    this.fit(views.length);
    const gl = this.gl;
    const own = (v: (typeof views)[number], on: boolean) => {
      if (!v.time) return;
      if (on) v.time.enter();
      else v.time.leave();
      this.flat.sync();
      this.gfx.again();
    };
    prof.gpuBegin(gl.getContext() as WebGL2RenderingContext);
    this.mend();
    this.flat.sync();
    // (the target still has the last frame: what the reflections are coloured from)
    for (const { cam, rect } of views) {
      cam.aspect = rect.w / rect.h;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    }
    const cams = views.map((v) => v.cam);
    this.gfx.begin(this.target.texture, this.width, this.height, this.over, cams);
    if (!this.rehearsing) this.reflect();
    if (!this.rehearsing) this.inset?.(views);
    this.once.begin();
    this.own?.start();
    prof.mark("shadows");
    // The views' own passes, all before the first is drawn: the scene's target is then drawn into in one go, and not put
    // aside and taken up again (written out and read back) for each of them.
    const passes = this.gfx.screen.on;
    views.forEach((v, i) => {
      const r = v.rect;
      if (!passes) return;
      own(v, true);
      before?.(i, false);
      this.view = i;
      this.cull.view(i, v.cam, true);
      prof.mark("cull");
      const at = { cam: v.cam, x: r.x, y: this.height - r.y - r.h, w: r.w, h: r.h };
      this.gfx.view(i, at, this.width, this.height);
      this.cull.end();
      own(v, false);
      prof.mark("screen");
    });
    gl.setRenderTarget(this.target);
    // (three.js would resolve all of a multisampled target after every view: resolve() does it once, after the last)
    this.target.samples = 0;
    const U = this.post.u;
    // (its level stays what it was until it has moved: the rehearsal is not to be where it starts from)
    if (!this.rehearsing) this.packed?.begin(0.18 * this.unit);
    // (all of it in one go, which a graphics card does without touching the pixels; to black, which it need not even
    // write out later: no pixel stays that way, the sky is a whole sphere)
    gl.setScissorTest(false);
    this.wipe(BLACK);
    gl.setScissorTest(true);
    views.forEach((v, i) => {
      const r = v.rect;
      const y = this.height - r.y - r.h;
      // (a number that is none would leave its view black: each has something to fall back on)
      (U.flash.value as THREE.Vector4[])[i].w = v.flash || 0;
      (U.pulse.value as THREE.Vector4).setComponent(i, v.pulse || 0);
      const hit = (U.hit.value as THREE.Vector4[])[i];
      if (v.hit && Number.isFinite(v.hit.x + v.hit.y + v.hit.z + v.hit.w)) hit.copy(v.hit);
      else hit.set(0.5, 0.5, 0, 0);
      own(v, true);
      this.sky.position.copy(v.cam.position);
      syncMatrices(this.sky);
      const ghost = before?.(i, true);
      this.view = i;
      if (passes) this.cull.again(i);
      else this.cull.view(i, v.cam);
      prof.mark("cull");
      const G = this.ghost;
      const at = { x: r.x, y, w: r.w, h: r.h };
      const start = (clear?: THREE.Color) => {
        gl.setScissorTest(true);
        gl.setViewport(r.x, y, r.w, r.h);
        gl.setScissor(r.x, y, r.w, r.h);
        if (clear) this.wipe(clear);
      };
      let used = false;
      G.quad.visible = false;
      // (the ghost's picture holds distances, which only half floats can: its driver sees the car solid without them)
      if (ghost && !this.caps.float) ghost.car.visible = true;
      else if (ghost && G.frame(ghost, v.cam, at)) {
        start(BLACK);
        used = true;
        G.only(this.scene, ghost);
        // (the wheels' buffers are per view: this drawing has its own)
        this.view = i + 4;
        this.picture(v.cam);
        this.view = i;
        G.restore(ghost);
        this.resolve(at);
        G.take(gl, this.target, v.cam, ghost, this.theme.exposure);
        gl.setRenderTarget(this.target);
        this.target.samples = 0;
        G.quad.visible = true;
      }
      start(used ? BLACK : undefined);
      this.picture(v.cam);
      G.quad.visible = false;
      this.cull.end();
      own(v, false);
      (U.views.value as THREE.Vector4[])[i].set(r.x / this.width, y / this.height, r.w / this.width, r.h / this.height);
      const edge = (U.edge.value as THREE.Vector4[])[i];
      if (v.edge && Number.isFinite(v.edge.x + v.edge.y + v.edge.z + v.edge.w)) edge.copy(v.edge);
      else edge.w = 0;
      const warn = (U.warn.value as THREE.Vector4[])[i];
      if (v.warn) warn.copy(v.warn);
      else warn.z = 0;
      const e = v.cam.matrixWorld.elements;
      const ty = 1 / v.cam.projectionMatrix.elements[5],
        tx = 1 / v.cam.projectionMatrix.elements[0];
      (U.camP.value as THREE.Vector4[])[i].set(e[12], e[13], e[14], v.cam.near);
      (U.camR.value as THREE.Vector3[])[i].set(e[0] * tx, e[1] * tx, e[2] * tx);
      (U.camU.value as THREE.Vector3[])[i].set(e[4] * ty, e[5] * ty, e[6] * ty);
      (U.camF.value as THREE.Vector3[])[i].set(-e[8], -e[9], -e[10]);
      (U.camFar.value as number[])[i] = v.cam.far;
      const [ref, follow] = this.theme.adapt ?? [0.3, 0.18];
      const adapt = Number.isFinite(v.level)
        ? Math.min(1.8, Math.max(0.7, Math.pow(ref / (v.level! + 0.02), follow)))
        : 1;
      (U.expo.value as THREE.Vector4).setComponent(i, this.theme.exposure * adapt);
      prof.mark(VIEW_MARK[i] ?? "view");
    });
    U.nViews.value = views.length;
    gl.setScissorTest(false);
    this.resolve();
    if (!this.rehearsing) this.post.run(this.target, this.paper?.(this.out.w, this.out.h) ?? null);
    prof.gpuEnd();
    prof.mark("post");
  }

  private probeCam: ProbeCam | null = null;
  private turn = 0;
  private dayAt = -1;
  /** The arena's reflections, taken from the finished scene (src/view/probes.ts); `hide` stays out of them. */
  probes(size: number, hide: THREE.Object3D[]): ProbeSet | null {
    // (taken in half floats: without them the sky's colours stand in for the reflections)
    if (!this.caps.float) return null;
    this.probeCam?.set.dispose();
    const h = size / 2;
    const list = this.theme.probes ?? [{ p: [0, 6, 0], box: [-h, -1, -h, h, 45, h] }];
    this.flat.sync();
    this.once.begin();
    // (not the last battle's last view: this match may have fewer)
    this.view = 0;
    const cam = (this.probeCam = new ProbeCam(this.gl, this.scene, this.sky, list, hide, this.day ? this.cull : null));
    cam.all();
    if (!this.day) cam.done();
    return cam.set;
  }

  /** Where the light changes: the reflections again, a piece of them every few frames. */
  private reflect(): void {
    const every = this.day?.cost.probes ?? 0;
    if (!every || !this.probeCam) return;
    this.probeCam.poll();
    // (its small pieces follow each other closely)
    // (in step with the day, on odd frames: the still shadows are drawn again on even ones; where the day stands still,
    // photo mode, on by itself)
    const at = this.day!.frames;
    this.turn = at === this.dayAt ? this.turn + 1 : at;
    this.dayAt = at;
    const take = this.turn % (this.probeCam.light ? Math.ceil(every / 5) : every) === 1;
    if (!take && !this.probeCam.fading) return;
    // (no view of its own: nothing of the screen's in it, and the shaders' numbers sent again after it)
    this.gfx.screen.without(() => {
      this.once.begin();
      this.view = 0;
      this.probeCam!.fade();
      if (take) this.probeCam!.step();
    });
  }
}

const BLACK = new THREE.Color(0, 0, 0);
const ONES = [1, 1, 1, 1];
const VIEW_MARK = ["view0", "view1", "view2", "view3"];
