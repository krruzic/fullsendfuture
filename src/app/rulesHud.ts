// The rules' part of the HUD (drawn by src/app/hud.ts into its canvas): the scorebug's mode, target and clock, each
// view's mode strap (hill, IT, juggernaut, bomb fuse, lava, the ring, the roulette's spell) with its progress, the
// hill as an off-screen target, and the world markers: rings on the floor (the hill, the closing ring, meteor
// landings) and chips over the IT / Juggernaut / bomb cars. Reads the World (src/sim/mutators.ts MatchState).
import * as THREE from "three";
import { ruleSummary } from "../sim/rules.ts";
import type { GameEvent, World } from "../sim/world.ts";
import { SLAB, blit, capH, labelW, type SpriteCache } from "./hudKit.ts";

type Rect = { x: number; y: number; w: number; h: number };
export interface Strap {
  text: string;
  color: string;
  /** Progress 0..1 drawn as a bar under the strap. */
  k?: number;
  flash?: boolean;
  /** A changing number shown on its own block after the text (so the text stays one cached sprite). */
  value?: string;
}
export interface BugInfo {
  /** The game's name (kicker) and the target line under it. */
  mode: string;
  target: string;
  /** The big slab: the clock, or the points target when there is no clock. */
  big: string;
  hot: boolean;
  extras: { text: string; color: string }[];
}
export interface Target {
  x: number;
  y: number;
  z: number;
  color: string;
  text: string;
}

const HILL = { free: "#ffe14a", contested: "#ff4a3a", held: "#4aff7a" };
const IT = "#ff5af0";
const JUGG = "#ffb020";
const BOMB = "#ff4a20";
const SPELL = "#7fe8ff";
const MODE: Record<string, string> = {
  frag: "BATTLE",
  stock: "LAST CAR STANDING",
  koth: "KING OF THE HILL",
  juggernaut: "JUGGERNAUT",
  tag: "TAG",
};

export class RulesHud {
  summary: string[] = [];
  private world: World | null = null;
  private v = new THREE.Vector3();

  handle(world: World, events: readonly GameEvent[]): void {
    void events;
    if (world !== this.world) {
      this.world = world;
      this.summary = ruleSummary(world.rules);
    }
  }

  bug(world: World, name: (i: number) => string): BugInfo {
    const M = world.match;
    const R = world.rules;
    const kills = world.T.rules.killsToWin;
    const stock = R.mode === "stock";
    const target = stock ? `${R.lives} LIVES EACH` : kills > 0 ? `FIRST TO ${kills}` : "PLAY TO THE CLOCK";
    let big = "";
    let hot = false;
    if (M.overtime) {
      big = R.suddenDeath ? "SUDDEN DEATH" : "OVERTIME";
      hot = true;
    } else if (M.clock !== Infinity) {
      const s = Math.max(0, Math.ceil(M.clock));
      big = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      hot = s <= 10;
    } else if (!stock && kills > 0) big = String(kills);
    const extras: BugInfo["extras"] = [];
    if (M.spell)
      extras.push({ text: `ROULETTE: ${M.spell.label} ${Math.ceil(M.spell.until - world.time)}`, color: SPELL });
    const team = R.teams ? "TEAM " : "";
    return {
      mode: team + (MODE[R.mode] ?? "BATTLE"),
      target: big === String(kills) ? "FIRST TO" : target,
      big,
      hot,
      extras,
    };
  }

  /** The view's own mode lines, most urgent first. */
  straps(world: World, me: number, name: (i: number) => string): Strap[] {
    const M = world.match;
    const R = world.rules;
    const T = world.T.modes;
    const t = world.time;
    const car = world.cars[me];
    const out: Strap[] = [];
    const B = M.bomb;
    if (B && B.car === me) {
      const left = Math.max(0, B.fuseAt - t);
      out.push({
        text: "YOU HAVE THE BOMB · BUMP SOMEONE",
        value: left.toFixed(1),
        color: left < 4 ? "#ff3030" : BOMB,
        k: left / T.bombFuse,
        flash: left < 4,
      });
    }
    if (R.mode === "stock" && M.out[me]) out.push({ text: "OUT · SPECTATING", color: "#ff5050" });
    const G = M.ring;
    if (G && car.alive && Math.hypot(car.body.pos.x, car.body.pos.z) > G.r)
      out.push({ text: "GET BACK IN THE RING", color: "#ff3c6e", flash: true });
    const L = M.lava;
    if (L && L.phase !== "calm")
      out.push({
        text: L.phase === "warn" ? "LAVA RISING" : "THE FLOOR IS LAVA",
        value: String(Math.ceil(L.until - t)),
        color: "#ff6a20",
      });
    const H = M.hill;
    if (H) {
      if (H.holder === me) out.push({ text: "YOU HOLD THE HILL", color: HILL.held, k: H.acc / T.hillPoint });
      else if (H.holder === -2) out.push({ text: "HILL CONTESTED", color: HILL.contested });
      else if (H.holder >= 0) out.push({ text: `${name(H.holder)} HOLDS THE HILL`, color: HILL.contested });
      else out.push({ text: "THE HILL IS FREE", color: HILL.free });
    }
    if (M.it >= 0)
      out.push(
        M.it === me
          ? { text: "YOU'RE IT · RUN", color: IT, k: M.itAcc / T.tagPoint }
          : { text: `CHASE ${name(M.it)}`, color: IT },
      );
    if (M.jugg >= 0 && R.mode === "juggernaut")
      out.push(
        M.jugg === me ? { text: "YOU'RE THE JUGGERNAUT", color: JUGG } : { text: `HUNT ${name(M.jugg)}`, color: JUGG },
      );
    if (R.ghosts) out.push({ text: "GHOSTS: FIRE AND THEY SEE YOU", color: "#c8d0ff" });
    return out;
  }

  /** Chips over a rival: IT, JUGGERNAUT, the bomb's fuse. */
  carTags(world: World, id: number): { text: string; color: string }[] {
    const M = world.match;
    const out: { text: string; color: string }[] = [];
    if (M.it === id) out.push({ text: "IT", color: IT });
    if (M.jugg === id && world.rules.mode === "juggernaut") out.push({ text: "JUGGERNAUT", color: JUGG });
    if (M.bomb?.car === id)
      out.push({ text: `BOMB ${Math.max(0, M.bomb.fuseAt - world.time).toFixed(0)}`, color: BOMB });
    return out;
  }

  targets(world: World, me: number): Target[] {
    const H = world.match.hill;
    if (!H || H.holder === me) return [];
    return [
      { x: H.pos.x, y: H.pos.y + 2, z: H.pos.z, color: H.holder === -1 ? HILL.free : HILL.contested, text: "HILL" },
    ];
  }

  private project(cam: THREE.PerspectiveCamera, r: Rect, x: number, y: number, z: number) {
    const p = this.v.set(x, y, z).project(cam);
    if (p.z > 1) return null;
    return { x: r.x + (p.x * 0.5 + 0.5) * r.w, y: r.y + (-p.y * 0.5 + 0.5) * r.h };
  }

  /** A circle on the ground, projected (segments behind the camera skipped). */
  private ring(
    g: CanvasRenderingContext2D,
    cam: THREE.PerspectiveCamera,
    r: Rect,
    cx: number,
    cy: number,
    cz: number,
    rad: number,
    col: string,
    width: number,
  ): void {
    const n = Math.max(32, Math.min(120, Math.round(rad * 2)));
    g.strokeStyle = col;
    g.lineWidth = width;
    g.beginPath();
    let pen = false;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = this.project(cam, r, cx + Math.cos(a) * rad, cy + 0.15, cz + Math.sin(a) * rad);
      if (!p) {
        pen = false;
        continue;
      }
      if (pen) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
      pen = true;
    }
    g.stroke();
  }

  /** A small slab with coloured text over a point (cached). */
  chip(g: CanvasRenderingContext2D, kit: SpriteCache, text: string, color: string, x: number, y: number, k: number) {
    const px = Math.round(k * 2.6);
    const h = Math.ceil(k * 4.4);
    const key = `rc|${text}|${color}|${px}`;
    const w = kit.get(key)?.w ?? Math.ceil(labelW(kit, "jb", px, text) + k * 2.4);
    const s = kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = color;
      c.fillRect(0, h - Math.max(2, k * 0.5), w, Math.max(2, k * 0.5));
      c.font = `700 ${px}px HudJB, monospace`;
      c.fillStyle = color;
      c.fillText(text, k * 1.2, h / 2 + capH("jb", px) / 2 - k * 0.2);
    });
    blit(g, s, x - w / 2, y - h);
  }

  drawWorld(
    g: CanvasRenderingContext2D,
    kit: SpriteCache,
    world: World,
    me: number,
    cam: THREE.PerspectiveCamera,
    r: Rect,
    k: number,
  ): void {
    const M = world.match;
    const t = world.time;
    const lw = Math.max(2, k * 0.45);
    const H = M.hill;
    if (H) {
      const col = H.holder === -1 ? HILL.free : H.holder === -2 ? HILL.contested : HILL.held;
      this.ring(g, cam, r, H.pos.x, H.pos.y, H.pos.z, H.r, col, lw);
      const p = this.project(cam, r, H.pos.x, H.pos.y + 6, H.pos.z);
      if (p) this.chip(g, kit, "HILL", col, p.x, p.y, k);
    }
    if (M.ring) this.ring(g, cam, r, 0, world.mods.floorY, 0, M.ring.r, "rgba(255,60,110,0.85)", lw);
    for (const m of M.warns) {
      const a = Math.max(0, Math.min(1, (m.at - t) / world.T.modes.meteorWarn));
      this.ring(g, cam, r, m.pos.x, m.pos.y, m.pos.z, m.r * (0.4 + 0.6 * a), `rgba(255,40,30,${0.95 - a * 0.5})`, lw);
    }
  }
}
