// The world beyond the walls of the outdoor arenas (docs/decisions.md "Surroundings"): Tundra's mountains, lake and
// ski lift, Atomic's power plant, Downtown's hillside blocks and El, Plaza's civic centre, Road Kill's interchange
// and refinery, the airfield outside Melee's hangar. Deco only (outside the collision and the air fence), built from
// src/view/env/kit.ts; the Stadium's bowl is src/view/stadium.ts, what it stands in src/view/env/stadiumOut.ts; the Dungeon has no outside, its
// entry is the bottom of the chasm (src/view/env/dungeon.ts).
import * as THREE from "three";
import type { ArenaDef } from "../sim/arena.ts";
import type { World } from "../sim/world.ts";
import type { Theme } from "./themes.ts";
import type { Board } from "./billboards.ts";
import { SKY_TIME } from "./backdrop.ts";
import { lin, type Air, type V3 } from "./env/kit.ts";
import { tundra } from "./env/tundra.ts";
import { ATOMIC_BOWL } from "../sim/arenas/battle.ts";
import { atomic } from "./env/atomic.ts";
import { downtown, downtownBoards } from "./env/downtown.ts";
import { plaza } from "./env/plaza.ts";
import { roadkill } from "./env/roadkill.ts";
import { melee } from "./env/melee.ts";
import { dungeon } from "./env/dungeon.ts";
import { hirise, hiriseBoards } from "./env/hirise.ts";
import { stationOut } from "./env/stationOut.ts";
import { stadiumOut, stadiumOutBoards } from "./env/stadiumOut.ts";

export interface EnvCtx {
  def: ArenaDef;
  th: Theme;
  air: Air;
  time: { value: number };
  /** Phones (coarse pointer, ?fxlite / ?envlite): a lighter LOD. */
  lite: boolean;
}
export interface Surround {
  root: THREE.Group;
  /** Per frame, on the world clock (deterministic for the arena-select loops). */
  update?(t: number): void;
}
const BUILD: Record<string, (c: EnvCtx) => Surround> = {
  tundra,
  atomic,
  downtown,
  plaza,
  roadkill,
  melee,
  hirise,
  dungeon,
  stadium: stadiumOut,
  station: stationOut,
};

/** Heights above which surroundings may hang over the play space (Melee's hangar roof: wing flights top out ~18 m;
 * its lowest fixture is at 23.5 m). Elsewhere nothing goes over it. */
export const SURROUND_CLEAR: Record<string, number> = {
  // (the gondola's wheel, its beam and the ropes' first metres, over the deck: env/lift.ts)
  tundra: 13.5,
  melee: 23,
  station: 29,
};

export function hasSurround(name: string): boolean {
  return name in BUILD;
}

/** The arena's surroundings, or null. Its `crowd`-style hook (props.userData.crowd) drives the clock. */
export function makeSurround(def: ArenaDef, th: Theme): { root: THREE.Group; hook: object } | null {
  const b = BUILD[def.name];
  if (!b) return null;
  const hor = lin(th.skyHorizon),
    glow = lin(th.glow);
  const haze: V3 = [hor[0] + glow[0] * 0.5, hor[1] + glow[1] * 0.5, hor[2] + glow[2] * 0.5];
  const time = { value: 0 };
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
  const lite =
    !!q?.has("envlite") ||
    !!q?.has("fxlite") ||
    (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
  const s = b({ def, th, air: { fog: lin(th.fog), haze, density: th.fogDensity }, time, lite });
  s.root.userData.env = true;
  const hook = {
    handle() {},
    update(w: World) {
      time.value = w.time;
      SKY_TIME.value = w.time;
      s.update?.(w.time);
    },
  };
  return { root: s.root, hook };
}

/** Sponsor boards out in the surroundings (drawn with the arena's billboards, one draw). */
export function surroundBoards(name: string): Board[] {
  const B: Record<string, Board[]> = {
    roadkill: [
      // on poles beside the freeways, facing the arena
      { p: [-150, 34, 238], yaw: 180, w: 22, h: 8, kind: "wide", lit: 0.8, frame: 0.6, legs: 34 },
      { p: [120, 34, -232], yaw: 0, w: 22, h: 8, kind: "wide", lit: 0.8, frame: 0.6, legs: 34 },
      { p: [233, 46, 90], yaw: 270, w: 22, h: 8, kind: "wide", lit: 0.8, frame: 0.6, legs: 46 },
      { p: [-238, 46, -100], yaw: 90, w: 22, h: 8, kind: "wide", lit: 0.8, frame: 0.6, legs: 46 },
    ],
    // on two roofs across the avenues, facing the arena
    downtown: downtownBoards(),
    plaza: [{ p: [-60, 34, 160], yaw: 180, w: 20, h: 8, kind: "wide", lit: 0.9, frame: 0.5, legs: 2 }],
    // rooftop frames on the neighbours, facing the decks
    hirise: hiriseBoards(),
    stadium: stadiumOutBoards(),
    // (the gate, and three on the bowl's cap between the lamp masts)
    atomic: [
      { p: [30, 3, -196], yaw: 0, w: 14, h: 5, kind: "wide", lit: 0.5, frame: 0.4, legs: 3 },
      ...[35, 155, 275].map((a): Board => {
        const r = ATOMIC_BOWL.back + 0.2;
        return {
          p: [Math.sin((a * Math.PI) / 180) * r, ATOMIC_BOWL.h + 1.7, Math.cos((a * Math.PI) / 180) * r],
          yaw: a + 180,
          w: 13,
          h: 3.4,
          kind: "wide",
          lit: 0.2,
          frame: 0.4,
        };
      }),
    ],
  };
  return B[name] ?? [];
}
