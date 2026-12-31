// The day over one match (docs/handoff/daynight.md): the hour from the world's clock, and everything that follows it
// brought up to date a little every frame: the light map's mix, the live key and its shadows, the sky, the fog, the
// surroundings, the grade, the reflections. It only reads the world's time; nothing here goes back into the battle.
import * as THREE from "three";
import type { ArenaDef } from "../../sim/arena.ts";
import type { Lightmap } from "../lightmap.ts";
import type { Theme } from "../themes.ts";
import type { Shadows } from "../gfx/shadows.ts";
import { matchHour, pathOf, PLANS, type DayRule } from "./plan.ts";
import { relit } from "./relight.ts";
import { DayState, envScale, keysAt, roundScale, stateAt } from "./state.ts";
import { SkyDome } from "./sky.ts";

export const hasDay = (def: ArenaDef): boolean => def.name in PLANS;

/** How often things are done, by what the machine is for: the cloud map's size, strips of the light a frame, frames
 * between two drawings of the still shadows, frames between two pieces of a reflection, frames between two looks at the
 * hour (the sky's own light is drawn anew with every one, on a phone with every other one). */
export interface DayCost {
  clouds: number;
  strips: number;
  shadows: number;
  probes: number;
  hour: number;
}
export const DAY_COST: Record<string, DayCost> = {
  mobile: { clouds: 512, strips: 1, shadows: 14, probes: 30, hour: 3 },
  low: { clouds: 512, strips: 1, shadows: 10, probes: 24, hour: 3 },
  medium: { clouds: 768, strips: 1, shadows: 6, probes: 16, hour: 2 },
  high: { clouds: 1280, strips: 1, shadows: 4, probes: 10, hour: 2 },
  ultra: { clouds: 1280, strips: 1, shadows: 3, probes: 8, hour: 1 },
};

export class Day {
  readonly S = new DayState();
  readonly sky: SkyDome;
  private last = -1e9;
  private frame = 0;
  /** Frames of this match so far. */
  get frames(): number {
    return this.frame;
  }
  private keyAt = new THREE.Vector3();
  private floods = -1;
  private lamps = -1;
  private scale: number;
  private round: number;
  /** An hour set by hand (tools: `rb.day.hold = 18`), or null. */
  hold: number | null = null;

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly def: ArenaDef,
    readonly th: Theme,
    readonly rule: DayRule,
    /** The world's: where on the clock a CYCLE match starts. */
    readonly seed: number,
    readonly cost: DayCost,
    float: boolean,
  ) {
    // (?hour=17.5, or ?hour=own: the hour of the designed look)
    const at = new URLSearchParams(typeof location === "undefined" ? "" : location.search).get("hour");
    const q = at === "own" ? PLANS[def.name].own : Number(at ?? NaN);
    if (Number.isFinite(q)) this.hold = q;
    this.scale = envScale(def, th);
    this.round = roundScale(def);
    this.sky = new SkyDome(gl, th, pathOf(def.name), cost.clouds, float, cost.hour * (cost.hour > 2 ? 2 : 1));
    stateAt(def, th, this.hour(0), this.S);
    relit(this.S, this.scale * this.round);
    this.sky.update(this.S, 0, true);
  }

  hour(t: number): number {
    return this.hold ?? matchHour(this.def.name, this.rule, this.seed, t);
  }

  /** The shadows are set up for another match or other settings: the key goes in anew. */
  rekey(shadows: Shadows): void {
    this.floods = -1;
    this.key(shadows, true);
  }

  private key(shadows: Shadows, now = false): void {
    if (!shadows.keyed) return;
    const S = this.S;
    const moved = this.keyAt.angleTo(S.key.dir) > 0.0004 || S.floods > 0 !== this.floods > 0;
    if (now || (moved && (this.floods > 0 || S.floods > 0 || this.frame % this.cost.shadows === 0))) {
      // (floodlights stand still: their maps are drawn once)
      if (now || !(S.floods > 0 && this.floods > 0)) {
        shadows.setKeys(keysAt(this.def, S));
        this.keyAt.copy(S.key.dir);
      } else shadows.colour(keysAt(this.def, S));
      this.floods = S.floods;
    } else shadows.colour(keysAt(this.def, S));
  }

  /** Before the frame's views. True: the light has just jumped (a new match, an hour set by hand). */
  update(t: number, lm: Lightmap | null, shadows: Shadows, paused = false): boolean {
    const S = this.S,
      h = this.hour(t);
    let gap = Math.abs(h - S.hour);
    gap = Math.min(gap, 24 - gap);
    const jump = gap > 0.12 || Math.abs(t - this.last) > 2;
    this.frame++;
    if (paused && !jump) return false;
    this.last = t;
    if (jump || this.frame % this.cost.hour === 0) {
      stateAt(this.def, this.th, h, S);
      relit(S, this.scale * this.round);
    }
    if (jump) {
      lm?.mix?.whole(this.gl, S);
      this.key(shadows, true);
    } else {
      // (lamps coming on: the light runs over the map quicker than strip by strip)
      const quick = Math.abs(S.lamps - this.lamps) > 1e-5;
      lm?.mix?.step(this.gl, S, quick ? 4 : this.cost.strips);
      this.key(shadows);
    }
    this.lamps = S.lamps;
    this.sky.update(S, t, jump);
    return jump;
  }

  /** The light on a thing out in the open, in the scene's own numbers (smoke, dust). */
  get open(): THREE.Color {
    const { sky, key, fill } = this.S;
    return this.tmp
      .copy(key.color)
      .multiplyScalar(0.3)
      .add(sky)
      .multiplyScalar(this.scale * 0.55)
      .add(fill);
  }
  private tmp = new THREE.Color();

  dispose(): void {
    this.sky.dispose();
  }
}
