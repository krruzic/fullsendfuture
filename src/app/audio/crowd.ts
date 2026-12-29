// The Stadium's crowd, as a sound: how worked up it is (0..1, the cheering bed's level) and what it shouts. Reads the
// world and its events, never writes. No WebAudio in here (test/audio.ts plays matches through it).
import type { GameEvent, World } from "../../sim/world.ts";
import { HOOP } from "../../sim/arenas/battle.ts";

export type CrowdCall = "cheer" | "roar" | "groan" | "horn";
export interface Shout {
  id: CrowdCall;
  gain: number;
  /** Seconds from now: a crowd takes a moment. */
  at: number;
  /** Where in the arena it is about (it leans that way); none: all round. */
  pos?: { x: number; y: number; z: number };
}

/** Shortest time between two of the same (s). */
const GAP: Record<CrowdCall, number> = { cheer: 1.2, roar: 3, groan: 3, horn: 0.4 };

export class Crowd {
  /** How worked up it is, 0..1. */
  energy = 0;
  private floor = 0;
  private wonAt = -1;
  private last = new Map<CrowdCall, number>();
  private kills: number[] = [];
  private prevZ: number[] = [];
  private out: Shout[] = [];

  /** One reaction (the hook for others: Sound.crowd). `k`: how big, 0..1. */
  call(id: CrowdCall, k: number, now: number, pos?: Shout["pos"], at = 0.12): void {
    if (now - (this.last.get(id) ?? -99) < GAP[id]) return;
    this.last.set(id, now);
    this.out.push({ id, gain: k, at, pos });
    if (id !== "horn") this.energy = Math.min(1, this.energy + { cheer: 0.45, roar: 0.9, groan: 0.12 }[id] * k);
  }

  handle(w: World, events: readonly GameEvent[]): void {
    const won = events.some((e) => e.type === "win");
    for (const e of events) {
      if (e.type === "win" && this.wonAt < 0) {
        this.wonAt = w.time;
        this.last.delete("roar");
        this.call("roar", 1, w.time);
        for (const at of [0.9, 2.1, 3.8]) this.out.push({ id: "horn", gain: 0.8, at });
      }
      if (e.type !== "kill" || won || w.over) continue;
      const pos = w.cars[e.victim]?.body.pos;
      if (e.killer < 0 || e.killer === e.victim) {
        this.call("groan", 0.8, w.time, pos);
        continue;
      }
      // two in five seconds: they are on their feet
      this.kills = this.kills.filter((t) => w.time - t < 5);
      this.kills.push(w.time);
      if (this.kills.length > 1) this.call("roar", 0.65, w.time, pos);
      else this.call("cheer", 0.8, w.time, pos);
    }
  }

  /** Every frame or so; hands out what was shouted since. */
  update(w: World, dt: number): Shout[] {
    w.cars.forEach((c, i) => {
      const p = c.body.pos;
      const z0 = this.prevZ[i];
      this.prevZ[i] = p.z;
      if (z0 === undefined || !c.alive || (z0 - HOOP.z) * (p.z - HOOP.z) > 0 || Math.abs(p.z - z0) > 12) return;
      if (Math.hypot(p.x - HOOP.x, p.y - HOOP.y) < HOOP.ri) this.call("roar", 0.85, w.time, p, 0.05);
    });
    // on match point they don't sit down; after the win they sing on for a while
    const T = w.T.rules.killsToWin;
    let best = 0;
    if (T > 1) for (const c of w.cars) best = Math.max(best, w.mods.points(c.team));
    const tense = T > 1 && best / T >= Math.min(0.9, (T - 1) / T);
    this.floor = this.wonAt >= 0 ? (w.time - this.wonAt < 7 ? 0.8 : 0.35) : tense ? 0.3 : 0;
    const to = this.floor;
    this.energy = to + (this.energy - to) * Math.exp(-dt / (this.energy > to ? 4 : 1.5));
    const o = this.out;
    this.out = [];
    return o;
  }
}
