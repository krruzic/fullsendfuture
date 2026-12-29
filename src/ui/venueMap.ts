// The venue map in the arena card's lower panel: Calgary's streets (OpenStreetMap) on the arena's own colour, a little
// tilted, the chosen arena's plan standing on its spot. A change of arena slides the map there (src/ui/venues.ts
// flight()), the ground fading to the new colour on the way; a change on the way sets off from wherever the map is.
//   The streets are pictures drawn once (src/ui/venueSheets.ts): a moving frame is one to three blits and the nine
//   outlines on one canvas, tilted by CSS; a resting map does nothing at all. RANDOM drifts for as long as it is chosen.
//   Not on a phone: nothing here is made or downloaded there.
import mapUrl from "../../assets/map/calgary.bin?url";
import { h } from "./dom.ts";
import { ARENA_ACCENT } from "./identity.ts";
import { ARENA_IDS, ARENA_INFO, RANDOM, stageNo } from "./setup.ts";
import { VENUE_GLYPHS } from "./venueGlyphs.ts";
import type { SheetsAsk, SheetsReply } from "./venueMapWorker.ts";
import { drawSheet, readStreets, SHEETS, sheetSize, soften, softOf } from "./venueSheets.ts";
import { drift, flight, PLACES, viewOf, type Cam, type Flight } from "./venues.ts";

const INK = "#0a0b0f",
  PAPER = "#f2efe8";
/** RANDOM's ground: paper, dark enough for the rivers to show on. */
const NOWHERE = "#bdb6a6";
/** Tilt (degrees) and how far off the eye is (design px): the same in venueMap.css. */
const TILT = (16 * Math.PI) / 180,
  EYE = 1300;
/** The canvas reaches this far past the panel, for the tilt (design px). */
const OVER = [70, 50];
/** The outlines' size (design px across): chosen, the rest. */
const BIG = 150,
  SMALL = 74;
/** RANDOM's drift (km a second). */
const DRIFT = 0.5;

type Pic = CanvasImageSource & { width: number; height: number };
type RGB = [number, number, number];
const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const groundOf = (id: string) => rgb(id === RANDOM ? NOWHERE : ARENA_ACCENT[id]);

interface Plan {
  wall: Path2D;
  solid: Path2D;
  open: Path2D;
  /** half height, for the tags */
  half: [number, number];
}
function plans(): Record<string, Plan> {
  return Object.fromEntries(
    ARENA_IDS.map((id) => {
      const g = VENUE_GLYPHS[id];
      const [x, z = x] = g.wall;
      const wall = new Path2D();
      if (g.wall.length > 1) wall.rect(-x, -z, 2 * x, 2 * z);
      else wall.arc(0, 0, x, 0, Math.PI * 2);
      return [id, { wall, solid: new Path2D(g.solid), open: new Path2D(g.open), half: [x, z] }];
    }),
  );
}

export class VenueMap {
  readonly el = h("div", { class: "vmap", "aria-hidden": "true" });
  private cv = h("canvas");
  private c = this.cv.getContext("2d")!;
  private plans = plans();
  private tags = Object.fromEntries(
    ARENA_IDS.map((id) => [id, h("div", "vtag", h("i", "", stageNo(id)), ARENA_INFO[id].name)]),
  );
  private pics = new Map<string, Pic>();
  private masks = new Map<string, Pic>();
  private scale = 0;
  private size = "";
  private worker: Worker | null = null;
  /** The panel, in design px. */
  private w = 0;
  private h = 0;

  private id = "";
  private cam: Cam = viewOf("downtown");
  private ground: RGB = groundOf("downtown");
  /** 0 .. 1: how much each outline is the chosen one. */
  private lit: Record<string, number> = Object.fromEntries(ARENA_IDS.map((id) => [id, 0]));
  private going: { f: Flight; t0: number; soft: boolean; ground: RGB; lit: Record<string, number> } | null = null;
  private driftKm = 0;
  private last = 0;
  private dirty = true;
  private tagged = false;

  constructor() {
    this.el.append(
      h("div", "tilt", this.cv),
      ...ARENA_IDS.map((id) => this.tags[id]),
      h("div", "osm", "© OpenStreetMap contributors"),
    );
  }

  /** To this arena; `cut`: at once (the screen just opened). */
  set(id: string, cut = false): void {
    this.id = id;
    for (const t of Object.values(this.tags)) t.classList.remove("on", "show");
    this.tagged = false;
    this.dirty = true;
    if (id === RANDOM) this.driftKm = 0;
    const to = id === RANDOM ? drift(0) : viewOf(id);
    if (cut || !this.w || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.going = null;
      this.cam = to;
      this.ground = groundOf(id);
      for (const k of ARENA_IDS) this.lit[k] = k === id ? 1 : 0;
      return;
    }
    // (already on the way somewhere: no second run-up)
    const soft = !this.going;
    this.going = {
      f: flight(this.cam, to, this.w),
      t0: performance.now(),
      soft,
      ground: this.ground,
      lit: { ...this.lit },
    };
  }

  /** Every frame the screen is up; `zoom`: the stage's (design px to CSS px). */
  update(zoom: number): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.fit(Math.min(1.5, zoom * devicePixelRatio));
    const g = this.going;
    if (g) {
      const t = Math.min(1, (now - g.t0) / 1000 / g.f.secs);
      const e = g.soft ? step(0, 1, t ** 0.8) : 1 - (1 - t) ** 3;
      this.cam = g.f.at(e);
      const to = groundOf(this.id);
      this.ground = g.ground.map((v, i) => v + (to[i] - v) * e) as RGB;
      for (const k of ARENA_IDS)
        this.lit[k] = k === this.id ? g.lit[k] + (1 - g.lit[k]) * step(0.55, 1, t) : g.lit[k] * (1 - step(0, 0.4, t));
      if (t === 1) this.going = null;
      this.dirty = true;
    } else if (this.id === RANDOM && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.driftKm += dt * DRIFT * step(0, 0.6, this.driftKm + 0.1);
      this.cam = drift(this.driftKm);
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
    if (!this.going && !this.tagged) this.tag();
  }

  /** The panel's size, and the sheets for this screen's pixels (drawn anew when that changes). */
  private fit(scale: number): void {
    const size = `${innerWidth}x${innerHeight}`;
    if (scale === this.scale && size === this.size) return;
    const w = this.el.clientWidth,
      hh = this.el.clientHeight;
    if (!w) return;
    const same = scale === this.scale;
    this.size = size;
    this.w = w;
    this.h = hh;
    this.scale = scale;
    const [ox, oy] = OVER;
    this.cv.width = Math.round((w + 2 * ox) * scale);
    this.cv.height = Math.round((hh + 2 * oy) * scale);
    this.dirty = true;
    this.tagged = false;
    if (!same) this.load(scale);
  }

  private load(scale: number): void {
    this.worker?.terminate();
    const first = this.id === RANDOM ? "city" : (this.sheetFor(viewOf(this.id))?.id ?? "city");
    const order = [...new Set([first, "city", "far", ...SHEETS.map((s) => s.id)])];
    const url = new URL(mapUrl, location.href).href;
    const page = () => void this.onPage(url, scale, order).catch((e: unknown) => console.warn("venue map:", e));
    if (typeof OffscreenCanvas === "undefined") return page();
    const w = (this.worker = new Worker(new URL("./venueMapWorker.ts", import.meta.url), { type: "module" }));
    const end = () => {
      w.terminate();
      if (this.worker === w) this.worker = null;
    };
    w.onmessage = (e: MessageEvent<SheetsReply>) => {
      if (this.worker !== w) return;
      if ("pic" in e.data) return this.take(e.data.id, e.data.pic);
      end();
      if ("error" in e.data) page();
    };
    w.onerror = () => {
      end();
      page();
    };
    w.postMessage({ url, scale, order } satisfies SheetsAsk);
  }

  /** Without a worker: a sheet at a time, with a breath between them. */
  private async onPage(url: string, scale: number, order: string[]): Promise<void> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const L = readStreets(await r.arrayBuffer());
    for (const id of order) {
      await new Promise((go) => setTimeout(go, 30));
      if (this.scale !== scale) return;
      const d = SHEETS.find((s) => s.id === id)!;
      const [width, height] = sheetSize(d, scale);
      const cv = h("canvas", { width, height });
      drawSheet(cv.getContext("2d")!, L, d, scale);
      this.take(id, cv);
    }
  }

  private take(id: string, pic: Pic): void {
    const old = this.pics.get(id);
    if (old && "close" in old) old.close();
    this.pics.set(id, pic);
    if (!this.masks.has(id)) {
      // (the sheet's soft-edged shape, small: what it clears of the sheet below)
      const d = SHEETS.find((s) => s.id === id)!;
      const [width, height] = sheetSize(d, 0.125);
      const m = h("canvas", { width, height });
      const c = m.getContext("2d")!;
      c.fillRect(0, 0, width, height);
      soften(c, width, height, softOf(d) * d.km * 0.125);
      this.masks.set(id, m);
    }
    this.dirty = true;
  }

  /** The nearest sheet that shows the whole of this view by itself. */
  private sheetFor(cam: Cam): (typeof SHEETS)[number] | undefined {
    const hx = (this.w / 2 + OVER[0]) / cam.z,
      hy = (this.h / 2 + OVER[1]) / cam.z;
    return [...SHEETS].reverse().find((d) => {
      const s = softOf(d);
      const [x0, y0, x1, y1] = d.box;
      return (
        strength(d, cam.z) === 1 &&
        cam.x - hx >= x0 + s &&
        cam.x + hx <= x1 - s &&
        cam.y - hy >= y0 + s &&
        cam.y + hy <= y1 - s
      );
    });
  }

  private draw(): void {
    const { c, cam, scale } = this;
    const W = this.cv.width,
      H = this.cv.height;
    const k = cam.z * scale;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    const base = this.sheetFor(cam);
    const from = base && this.pics.has(base.id) ? SHEETS.indexOf(base) : 0;
    let any = false;
    for (const d of SHEETS.slice(from, base && from ? from + 1 : undefined)) {
      const pic = this.pics.get(d.id);
      const a = from ? 1 : strength(d, cam.z);
      if (!pic || !a) continue;
      let x = W / 2 + (d.box[0] - cam.x) * k,
        y = H / 2 - (d.box[3] - cam.y) * k;
      const w = (d.box[2] - d.box[0]) * k,
        hh = (d.box[3] - d.box[1]) * k;
      if (x > W || y > H || x + w < 0 || y + hh < 0) continue;
      // (at rest on whole pixels: as sharp as it was drawn)
      if (!this.going && this.id !== RANDOM) ((x = Math.round(x)), (y = Math.round(y)));
      c.globalAlpha = a;
      if (any) {
        c.globalCompositeOperation = "destination-out";
        c.drawImage(this.masks.get(d.id)!, x, y, w, hh);
        c.globalCompositeOperation = "lighter";
      }
      c.drawImage(pic, x, y, w, hh);
      any = true;
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "destination-over";
    const ground = `rgb(${this.ground.map(Math.round).join(" ")})`;
    c.fillStyle = ground;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "source-over";

    // the arenas, the chosen one last; from high up only that one is worth showing
    const near = step(38, 80, cam.z);
    const order = [...ARENA_IDS].sort((a, b) => this.lit[a] - this.lit[b]);
    for (const id of order) {
      const on = this.lit[id];
      const show = Math.max(near, on);
      const x = W / 2 + (PLACES[id][0] - cam.x) * k,
        y = H / 2 - (PLACES[id][1] - cam.y) * k;
      const size = ((SMALL + (BIG - SMALL) * on) * scale) / 100;
      if (show < 0.02 || x < -W * 0.1 || x > W * 1.1 || y < -H * 0.2 || y > H * 1.2) continue;
      const p = this.plans[id];
      const u = scale / size;
      c.setTransform(size, 0, 0, size, x, y);
      c.globalAlpha = show;
      c.lineJoin = "miter";
      const wide = 3 + 4 * on;
      c.strokeStyle = c.fillStyle = ground;
      c.lineWidth = (wide + 5 + 7 * on) * u;
      c.stroke(p.wall);
      c.fill(p.wall);
      c.globalAlpha = show * on;
      c.fillStyle = PAPER;
      c.fill(p.wall);
      c.fillStyle = INK;
      c.fill(p.solid, "evenodd");
      c.globalAlpha = show;
      c.strokeStyle = INK;
      c.lineWidth = 1.4 * u;
      c.stroke(p.solid);
      c.lineWidth = (1.4 + 1.2 * on) * u;
      c.stroke(p.open);
      // (the Dungeon is below ground: its wall is dashed)
      if (id === "dungeon") c.setLineDash([wide * 2.4 * u, wide * 1.4 * u]);
      c.lineWidth = wide * u;
      c.stroke(p.wall);
      c.setLineDash([]);
    }
    c.globalAlpha = 1;
  }

  /** A point of the map as it stands in the tilted panel, and how near it is. */
  private project([x, y]: [number, number], dx = 0, dy = 0): [number, number, number] {
    const u = (x - this.cam.x) * this.cam.z + dx,
      v = -(y - this.cam.y) * this.cam.z + dy;
    const f = 1 / (1 - (v * Math.sin(TILT)) / EYE);
    return [this.w / 2 + u * f, this.h / 2 + v * Math.cos(TILT) * f, f];
  }

  /** The name tags of what is in the picture, the chosen arena's first, each on the first side of its plan that is free. */
  private tag(): void {
    this.tagged = true;
    if (this.id === RANDOM) return;
    type Box = [number, number, number, number];
    const { w: W, h: H } = this;
    const hit = (a: Box, b: Box) =>
      Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
      Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    // (kept clear: the text band's slanted edge, the credit)
    const taken: Box[] = [
      [0, 0, 62, H],
      [W - 214, H - 20, W, H],
    ];
    const seen = [this.id, ...ARENA_IDS.filter((id) => id !== this.id)].flatMap((id) => {
      const [x, y, f] = this.project(PLACES[id]);
      const half = this.plans[id].half.map((v) => (v * f * (id === this.id ? BIG : SMALL)) / 100);
      if (x < 80 || x > W - 24 || y < 14 || y > H - 14) return [];
      taken.push([x - half[0], y - half[1], x + half[0], y + half[1]]);
      return [{ id, x, y, half }];
    });
    for (const { id, x, y, half } of seen) {
      const el = this.tags[id];
      el.classList.toggle("on", id === this.id);
      const w = el.offsetWidth / 2,
        t = el.offsetHeight / 2;
      const up = half[1] + t + 10,
        out = half[0] + w + 10;
      // (Road Kill's junctions are above it)
      const sides = id === "roadkill" ? [[0, up], [out, 0], [0, -up]] : [[0, -up], [out, 0], [-out, 0], [0, up]]; // prettier-ignore
      let best = [x, y],
        cost = Infinity;
      sides.forEach(([dx, dy], k) => {
        const px = Math.min(W - w - 6, Math.max(w + 6, x + dx)),
          py = Math.min(H - t - 6, Math.max(t + 6, y + dy));
        const c = taken.reduce((s, b) => s + hit([px - w, py - t, px + w, py + t], b), 0) + k * 10;
        if (c < cost) ((cost = c), (best = [px, py]));
      });
      // (no room for a small one: its number is in the list)
      if (id !== this.id && cost > 60) continue;
      el.style.left = `${best[0]}px`;
      el.style.top = `${best[1]}px`;
      el.classList.add("show");
      taken.push([best[0] - w, best[1] - t, best[0] + w, best[1] + t]);
    }
  }
}

/** How much of a sheet shows at this scale: all of it from a little below its own, none far out. */
function strength(d: (typeof SHEETS)[number], z: number): number {
  return d.id === "far" ? 1 : d.id === "city" ? step(18, 48, z) : step(d.km * 0.62, d.km * 0.95, z);
}
