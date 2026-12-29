// Photo mode (docs/handoff/photomode.md): a paused battle photographed. The scene stands as it was last drawn and only this
// draws it: a free camera (photoCam.ts), a lens and film (src/view/develop.ts), another hour of the day, things shown or
// left out, frames over the picture (photoPaper.ts), and the picture itself, drawn larger than the screen and saved as a
// PNG. Nothing here is the battle's: a local one can be stepped on for the moment after, and is put back to the last bit
// (rewind.ts) before the pause menu has it again. Online the battle goes on underneath, and what stands here is the last
// view of it: nothing that moves since then reaches the scene or this. The menu over it: src/ui/screens/photo.ts.
import * as THREE from "three";
import { Develop, FILMS } from "../view/develop.ts";
import { seedView, viewSeed } from "../view/rand.ts";
import { flyCeil } from "../view/respawnCam.ts";
import { GFX, type Gfx } from "../view/gfx/settings.ts";
import { worldHash } from "../sim/netcode.ts";
import type { World } from "../sim/world.ts";
import type { Game } from "./game.ts";
import { PhotoCam, type CarAt, type Fly } from "./photoCam.ts";
import { drawPaper, loadPaper, type FrameId, type Paper, type TagAt } from "./photoPaper.ts";
import { Rewind } from "./rewind.ts";

/** The lens: how open (m from its middle: far more than a real one's, for cars this far off). */
export const STOPS: [string, number][] = [
  ["OFF", 0],
  ["F/11", 0.012],
  ["F/8", 0.022],
  ["F/5.6", 0.04],
  ["F/4", 0.065],
  ["F/2.8", 0.1],
  ["F/2", 0.15],
  ["F/1.4", 0.22],
];

export interface Look {
  stop: number;
  /** Metres to what is sharp; null: the car. */
  focus: number | null;
  ev: number;
  film: number;
  vignette: number;
  spin: boolean;
  over: "off" | "tags" | "hud";
  frame: FrameId;
  beams: boolean;
  me: boolean;
}
const fresh = (): Look => ({
  stop: 0,
  focus: null,
  ev: 0,
  film: 0,
  vignette: 0,
  spin: true,
  over: "off",
  frame: "off",
  beams: true,
  me: true,
});

export interface Print {
  blob: Blob;
  w: number;
  h: number;
  name: string;
}

/** Drawings the preview gathers while nothing moves, and those of a photograph: plain, with the lens open. */
const PREVIEW = 72;
const PRINT = { desk: [24, 128], phone: [12, 40] } as const;
/** How far a photographer gets from where they paused (m). Online it is no way to look round the arena. */
const REACH = { local: 170, online: 35 };
/** Seconds a paused battle may be stepped on: nobody drives in them. */
const AHEAD = 5;

const frac = (x: number) => x - Math.floor(x);
/** The i-th point of a sequence that fills four dimensions evenly, however many are taken. */
const spread = (i: number, k: 0 | 1 | 2 | 3) =>
  frac(0.5 + i * [0.8566748838, 0.7338918566, 0.628706721, 0.5385972572][k]);

interface Job {
  dev: Develop;
  w: number;
  h: number;
  want: number;
  /** Drawings thrown away first: the reflections are taken from the one before. */
  warm: number;
  since: number;
  done: (ok: boolean) => void;
}

export class PhotoMode {
  readonly cam: PhotoCam;
  look: Look = fresh();
  /** The hour of the shot (null: the battle's). */
  hour: number | null = null;
  /** Seconds stepped on from the pause. */
  ahead = 0;
  busy = false;
  /** 0..1 of the photograph under way. */
  progress = 0;
  private lens = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1400);
  private dev: Develop;
  private still!: World;
  private spins: { blur: number; k: number }[] = [];
  private level: number | undefined;
  private back: { rewind: Rewind; seed: number; hash: number } | null = null;
  private keys = { pose: "", lens: "", scene: "" };
  /** Frames for the reflections to catch up with another hour. */
  private settling = 0;
  private job: Job | null = null;
  private was: { hold: number | null; hud: string; passes: Gfx };
  private open = true;
  private overlay: CanvasRenderingContext2D;
  private at: CarAt[];
  private tmp = new THREE.Vector3();

  constructor(
    private game: Game,
    /** The car of the player who paused. */
    readonly car: number,
    private o: {
      online: boolean;
      phone: boolean;
      /** The player's own BRIGHTNESS, in stops. */
      brightness: number;
      names: (car: number) => string;
      arena: { name: string; accent: string };
      overlay: HTMLCanvasElement;
    },
  ) {
    const g = game;
    this.dev = new Develop(g.renderer.gl, g.renderer.caps.float);
    this.at = g.carViews.views.map((v) => ({ pos: v.root.position, q: v.root.quaternion }));
    this.was = { hold: g.day?.hold ?? null, hud: g.hud.canvas.style.visibility, passes: { ...GFX } };
    this.overlay = o.overlay.getContext("2d")!;
    this.freeze();
    this.level = g.lighting?.level(car);
    // (the hour stands too, while the battle's own clock may run on)
    if (g.day) g.day.hold = g.day.S.hour;
    const shown = () => this.at.filter((_, i) => i !== this.hidden && !this.still.invisible(this.still.cars[i]));
    this.cam = new PhotoCam(
      g.world,
      () => (this.cam?.round === null ? shown() : this.at),
      o.online ? REACH.online : REACH.local,
      flyCeil(g.world.spec.arena.name),
    );
    this.cam.take(g.cams[car].cam);
    g.renderer.paper = (w, h) => this.dev.paper(w, h);
    g.photo = this;
    loadPaper();
    // the scene's passes at their best, whatever the preset (a phone keeps its own: it has no room for them)
    if (!o.phone) {
      g.setPasses({ shadows: 2, ao: 2, refl: 2 });
      void g.repassed.then(() => (this.settling = Math.max(this.settling, 20)));
    }
  }

  private get hidden(): number {
    return this.look.me ? -1 : this.car;
  }

  /** What the pictures show, for whatever asks the battle while it goes on. */
  private freeze(): void {
    const w = this.game.world;
    const copy = <T extends object>(l: T[]) => l.map((x) => ({ ...x }));
    const cars = w.cars.map((c) => {
      const b = c.body;
      return { ...c, body: { ...b, pos: { ...b.pos }, vel: { ...b.vel }, q: { ...b.q } } };
    });
    const gone = new Set(w.cars.filter((c) => w.invisible(c)).map((c) => c.id));
    this.still = Object.create(w, {
      cars: { value: cars },
      time: { value: w.time },
      lifts: { value: copy(w.lifts) },
      pickups: { value: copy(w.pickups) },
      powers: { value: copy(w.powers) },
      over: { value: w.over },
      invisible: { value: (c: { id: number }) => gone.has(c.id) },
    }) as World;
    this.spins = this.game.carViews.views.map((v) => ({ ...v.spin }));
  }

  // ── the camera ──

  fly(f: Fly): void {
    if (!this.busy) this.cam.fly(f);
  }

  /** Cars the camera may go round, the photographer's own first. */
  targets(): number[] {
    const n = this.at.length;
    return Array.from({ length: n }, (_, k) => (this.car + k) % n).filter(
      (i) => (i === this.car || !this.still.invisible(this.still.cars[i])) && this.cam.near(i),
    );
  }

  /** Round the next car (dx), from free to the first. */
  target(dx: number): void {
    const list = this.targets();
    if (!list.length || this.busy) return;
    const i = this.cam.round === null ? -1 : list.indexOf(this.cam.round);
    this.cam.orbit(list[i < 0 ? 0 : (i + dx + list.length) % list.length]);
  }

  reset(): void {
    if (this.busy) return;
    this.look = fresh();
    this.setHour(null);
    this.cam.take(this.game.cams[this.car].cam);
  }

  // ── the lens ──

  /** The car it focuses on: the one it goes round, else the nearest to the middle of the picture. */
  private subject(): number {
    if (this.cam.round !== null) return this.cam.round;
    const dir = this.cam.ahead();
    let best = -1,
      most = 0.75;
    this.at.forEach((c, i) => {
      if (i === this.hidden || (i !== this.car && this.still.invisible(this.still.cars[i]))) return;
      const v = this.tmp.copy(c.pos).sub(this.cam.pos),
        d = v.length(),
        k = v.dot(dir) / Math.max(d, 0.01) - d * 0.0012;
      if (k > most) ((most = k), (best = i));
    });
    return best;
  }

  /** Metres along the view to what is sharp. */
  get focus(): number {
    if (this.look.focus !== null) return this.look.focus;
    const i = this.subject();
    if (i < 0) return 14;
    // (its near side: what stands before the plane that is sharp blurs sooner than what is behind)
    return Math.max(0.8, this.tmp.copy(this.at[i].pos).sub(this.cam.pos).dot(this.cam.ahead()) - 1.1);
  }

  /** Focuses on what is at a point of the screen (0..1); opens the lens if it was shut. */
  focusAt(x: number, y: number): void {
    this.aim(0, 0, 0, 0);
    const from = this.cam.pos;
    const dir = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(this.lens).sub(from).normalize();
    let t = this.game.world.arena.world.raycast(from, dir, 400)?.t ?? 400;
    const ray = new THREE.Ray(),
      box = new THREE.Box3(new THREE.Vector3(-1, -0.6, -2.2), new THREE.Vector3(1, 0.9, 2.2));
    this.at.forEach((c, i) => {
      if (i === this.hidden || (i !== this.car && this.still.invisible(this.still.cars[i]))) return;
      const inv = c.q.clone().invert();
      ray.origin.copy(from).sub(c.pos).applyQuaternion(inv);
      ray.direction.copy(dir).applyQuaternion(inv);
      const hit = ray.intersectBox(box, this.tmp);
      if (hit) t = Math.min(t, hit.distanceTo(ray.origin));
    });
    this.look.focus = Math.max(0.5, t * dir.dot(this.cam.ahead()));
    if (!this.look.stop) this.look.stop = 5;
  }

  // ── the scene ──

  get hasHours(): boolean {
    return !!this.game.day;
  }

  get hourNow(): number {
    return this.hour ?? this.game.day?.S.hour ?? 0;
  }

  setHour(h: number | null): void {
    const day = this.game.day;
    if (!day || this.busy || (h === null && this.hour === null)) return;
    this.start ??= day.S.hour;
    this.hour = h === null ? null : ((h % 24) + 24) % 24;
    day.hold = this.hour ?? this.start;
    this.game.lightStill(this.still);
    this.settling = 150;
  }
  private start: number | null = null;

  /** The battle can be stepped: it is this machine's alone. */
  get canStep(): boolean {
    return !this.o.online;
  }

  /** n ticks on from here. */
  step(n: number): void {
    if (!this.canStep || this.busy) return;
    const g = this.game;
    this.back ??= {
      rewind: new Rewind(g.rewindable.roots, g.rewindable.still),
      seed: viewSeed(),
      hash: worldHash(g.world),
    };
    g.hideStill(-1);
    for (let i = 0; i < n && this.ahead < AHEAD; i++) {
      g.stepStill();
      this.ahead += g.world.dt;
    }
    this.moved();
  }

  /** Back to the moment of the pause. */
  rewind(): void {
    const b = this.back;
    if (!b || !this.ahead) return;
    const g = this.game,
      w = g.world;
    g.hideStill(-1);
    b.rewind.restore();
    // (the decks' triangles are the arena's, which is not noted: where the lifts are now)
    w.lifts.forEach((L, i) => {
      const D = w.spec.arena.lifts![i],
        m = w.arena.movers.find((q) => q.id === D.id);
      if (m) w.arena.world.moveTris(m.first, m.count, L.y - D.stops[0], L.v);
    });
    seedView(b.seed);
    g.syncStill(0);
    seedView(b.seed);
    this.ahead = 0;
    if (worldHash(w) !== b.hash) console.error("photo mode: the battle is not what it was");
    this.moved();
  }

  private moved(): void {
    this.freeze();
    this.dev.n = 0;
    this.keys.scene = "";
    this.cam.fly({ right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, roll: 0 });
  }

  // ── drawing ──

  /** The camera through a point of the lens (lx, ly: m) and of the pixel (px, py). */
  private aim(lx: number, ly: number, px: number, py: number): void {
    const c = this.lens,
      { w, h } = this.game.renderer.still ?? this.game.renderer.out;
    c.fov = this.cam.fov;
    c.aspect = w / h;
    c.quaternion.copy(this.cam.quaternion);
    c.position.copy(this.cam.pos);
    if (lx || ly || px || py) {
      const y = 1 / Math.tan((c.fov * Math.PI) / 360),
        F = this.focus;
      c.position.addScaledVector(this.tmp.set(1, 0, 0).applyQuaternion(c.quaternion), lx);
      c.position.addScaledVector(this.tmp.set(0, 1, 0).applyQuaternion(c.quaternion), ly);
      // (the plane that is sharp stays where it is on the picture)
      const sx = (-lx * y * h) / (2 * F),
        sy = (ly * y * h) / (2 * F);
      c.setViewOffset(w, h, px + sx, py + sy, w, h);
    } else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /** Drawing i of however many. */
  private draw(i: number): void {
    const R = Math.min(STOPS[this.look.stop][1], this.focus * 0.06);
    if (i > 0) {
      const r = R * Math.sqrt(spread(i, 0)),
        a = spread(i, 1) * Math.PI * 2;
      this.aim(Math.cos(a) * r, Math.sin(a) * r, spread(i, 2) - 0.5, spread(i, 3) - 0.5);
    } else this.aim(0, 0, 0, 0);
    this.game.drawStill(this.still, this.lens, this.car, this.level, this.hidden);
  }

  private dress(): void {
    const g = this.game;
    g.fx.dress(this.look.beams, this.hidden);
    g.carViews.views.forEach((v, i) => Object.assign(v.spin, this.look.spin ? this.spins[i] : { blur: 0, k: 1 }));
    g.renderer.setBrightness(this.o.brightness + this.look.ev);
  }

  /** The game's frame while the mode is up. */
  frame(_dt: number): void {
    if (this.job) return this.develop(this.job);
    const r = this.game.renderer,
      L = this.look,
      c = this.cam;
    r.fit(1);
    this.dev.paper(r.out.w, r.out.h);
    const pose = [c.pos.x, c.pos.y, c.pos.z, c.yaw, c.pitch, c.roll, c.fov].map((x) => x.toFixed(4)).join();
    const lens = `${L.stop}|${this.focus.toFixed(3)}|${L.ev}`;
    const scene = `${this.hour}|${L.spin}|${L.beams}|${L.me}|${this.ahead}`;
    this.dev.open = L.stop > 0;
    const still = pose === this.keys.pose;
    if (!still || scene !== this.keys.scene) this.dev.n = 0;
    // (the new focus comes in over the old one: seen while it is being set)
    else if (lens !== this.keys.lens) this.dev.n = Math.min(this.dev.n, 10);
    this.keys = { pose, lens, scene };
    if (this.settling > 0) {
      this.settling--;
      this.dev.n = Math.min(this.dev.n, 24);
    }
    this.dress();
    for (let k = still && this.dev.many ? 2 : 1; k > 0 && this.dev.n < (this.dev.many ? PREVIEW : 1); k--) {
      // (its place in the row goes on when the mean is held: always other points of the lens)
      this.draw(this.dev.n ? ++this.turn : 0);
      this.dev.add();
    }
    this.dev.finish(FILMS[L.film].film, L.vignette, null);
    this.cover();
  }
  private turn = 0;

  /** The HUD and the paper over the screen. */
  private cover(): void {
    const g = this.game,
      hud = this.look.over === "hud";
    const vis = hud ? "visible" : "hidden";
    if (g.hud.canvas.style.visibility !== vis) g.hud.canvas.style.visibility = vis;
    if (hud) this.drawHud();
    const c = this.overlay.canvas,
      dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(innerWidth * dpr),
      h = Math.round(innerHeight * dpr);
    if (c.width !== w || c.height !== h) ((c.width = w), (c.height = h));
    this.overlay.clearRect(0, 0, w, h);
    drawPaper(this.overlay, w, h, this.paper());
  }

  private drawHud(): void {
    this.aim(0, 0, 0, 0);
    const { w, h } = this.game.renderer.out;
    this.game.hud.draw(
      this.still,
      [{ cam: this.lens, rect: { x: 0, y: 0, w, h }, flash: 0, car: this.car } as never],
      0,
      this.game.rulesHud,
    );
  }

  private paper(): Paper {
    const tags: TagAt[] = [];
    if (this.look.over === "tags") {
      this.aim(0, 0, 0, 0);
      const W = this.game.world.arena.world;
      this.still.cars.forEach((c, i) => {
        if (i === this.car || !c.alive || this.still.invisible(c)) return;
        const p = this.at[i].pos.clone();
        p.y += 1.5;
        const far = p.distanceTo(this.cam.pos);
        if (far > 120 || !W.clear(this.cam.pos, p)) return;
        p.project(this.lens);
        if (p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05)
          tags.push({ x: p.x / 2 + 0.5, y: 0.5 - p.y / 2, far, name: this.o.names(i), team: c.team });
      });
    }
    const { name, accent } = this.o.arena;
    return { tags, frame: this.look.frame, arena: name, line: "FSF LIVE · TONIGHT'S BATTLE", accent };
  }

  // ── the photograph ──

  /** The print's size: the screen's shape, at least 3840 x 2160 pixels' worth on a computer. */
  get size(): { w: number; h: number } {
    const gl = this.game.renderer.gl.getContext();
    const a = innerWidth / innerHeight,
      dpr = devicePixelRatio || 1;
    const base = this.o.phone ? [1920, 1080] : [3840, 2160];
    let w = Math.max(a >= base[0] / base[1] ? base[1] * a : base[0], this.o.phone ? 0 : innerWidth * dpr);
    const most = Math.min(
      gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
    );
    const cap = Math.sqrt((this.o.phone ? 3.7e6 : 34e6) * a);
    w = Math.min(w, most, most * a, cap);
    return { w: 2 * Math.round(w / 2), h: 2 * Math.round(w / a / 2) };
  }

  /** Takes the picture; null when it did not come out. */
  async shoot(): Promise<Print | null> {
    if (this.busy) return null;
    this.busy = true;
    this.progress = 0;
    try {
      let { w, h } = this.size;
      for (let k = 0; k < 3 && this.open; k++) {
        const c = await this.expose(w, h).catch((e: unknown) => (console.error("photo mode:", e), null));
        if (c) {
          const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
          if (blob) return { blob, w, h, name: this.name() };
        }
        // (no room for one that large: half of it)
        w = 2 * Math.round(w / 4);
        h = 2 * Math.round(h / 4);
      }
      return null;
    } finally {
      this.busy = false;
    }
  }

  private name(): string {
    const d = new Date(),
      p = (n: number) => String(n).padStart(2, "0");
    const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return `fsf-${this.game.world.spec.arena.name}-${day}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
  }

  private async expose(w: number, h: number): Promise<HTMLCanvasElement | null> {
    const g = this.game,
      r = g.renderer;
    // (the hour's reflections first)
    while (this.settling > 0 && this.open) await new Promise((f) => setTimeout(f, 50));
    if (!this.open) return null;
    const dev = new Develop(r.gl, r.caps.float, true);
    const print = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    try {
      dev.open = this.look.stop > 0;
      const want = dev.many ? PRINT[this.o.phone ? "phone" : "desk"][this.look.stop > 0 ? 1 : 0] : 1;
      const ok = await new Promise<boolean>((done) => {
        this.job = { dev, w, h, want, warm: 2, since: performance.now(), done };
      });
      if (!ok || !this.open) return null;
      dev.finish(FILMS[this.look.film].film, this.look.vignette, print);
      const px = new Uint8Array(w * h * 4);
      await r.gl.readRenderTargetPixelsAsync(print, 0, 0, w, h, px);
      if (!this.open) return null;
      let any = 0;
      for (let i = 0; i < px.length && !any; i += 4 * 997) any = px[i] | px[i + 1] | px[i + 2];
      if (!any) return null;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      const img = ctx.createImageData(w, h),
        row = w * 4;
      for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
      ctx.putImageData(img, 0, 0);
      if (this.look.over === "hud") {
        // (drawn and copied in one go: its canvas keeps nothing)
        this.drawHud();
        const hud = g.hud.canvas.querySelector("canvas");
        if (hud) ctx.drawImage(hud, 0, 0, w, h);
      }
      drawPaper(ctx, w, h, this.paper());
      return c;
    } finally {
      dev.dispose();
      print.dispose();
    }
  }

  /** A few drawings of the photograph a frame; the screen keeps the last preview meanwhile. */
  private develop(j: Job): void {
    const r = this.game.renderer;
    let ok = true;
    const preview = r.paper;
    r.still = { w: j.w, h: j.h };
    r.paper = (w, h) => j.dev.paper(w, h);
    try {
      this.dress();
      for (let k = 0; k < 2 && j.dev.n < j.want; k++) {
        this.draw(j.dev.n);
        if (j.warm-- > 0) continue;
        j.dev.add();
      }
      this.progress = j.dev.n / j.want;
    } catch (e) {
      console.error("photo mode:", e);
      ok = false;
    }
    r.paper = preview;
    const slow = performance.now() - j.since > 12000 && j.dev.n >= 12;
    if (ok && j.dev.n < j.want && !slow) return;
    this.finished(ok);
  }

  private finished(ok: boolean): void {
    const j = this.job;
    this.job = null;
    this.game.renderer.still = null;
    this.dev.n = 0;
    j?.done(ok);
  }

  // ── leaving ──

  /** The pause menu has the battle again, as it was. */
  close(): void {
    if (!this.open) return;
    const g = this.game,
      r = g.renderer;
    this.rewind();
    this.open = false;
    this.finished(false);
    g.hideStill(-1);
    g.carViews.views.forEach((v, i) => Object.assign(v.spin, this.spins[i]));
    if (g.day) g.day.hold = this.was.hold;
    r.paper = null;
    r.setBrightness(this.o.brightness);
    g.hud.canvas.style.visibility = this.was.hud;
    g.setPasses(this.was.passes);
    g.photo = null;
    this.dev.dispose();
    if (!this.o.online) return;
    // the battle has moved on: a car wrecked meanwhile breaks up where it is, the cameras are behind their cars at once
    g.world.cars.forEach((c, i) => {
      if (!c.alive && g.carViews.views[i].alive) this.at[i].pos.set(c.body.pos.x, c.body.pos.y, c.body.pos.z);
    });
    for (const c of g.cams) c.reset();
  }
}
