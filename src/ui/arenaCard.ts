// The arena card's chips (battle setup, step 1), the same five for every arena and in the same order, worked out from the
// arena's own data so they follow it:
//   SURFACE      what the main floor is made of (ARENA_INFO, src/ui/setup.ts: the one that is a word, not a number)
//   SIZE         inside the walls (the air fence)
//   LIGHT        the hour the TIME OF DAY rule gives it; an arena with no sky has its lamps
//   BOOST RAMPS  how many
//   WATCH FOR    slick floor (ARENA_INFO's word for it) and pits you don't come back from
import { fenceOf, type ArenaDef } from "../sim/arena.ts";
import { Surface } from "../sim/collide.ts";
import { ruleDef } from "../sim/rules.ts";
import { PLANS } from "../view/day/plan.ts";
import { ARENA_INFO } from "./setup.ts";

export type Fact = [label: string, value: string];

const surfs = (def: ArenaDef, s: Surface) => def.prims.filter((p) => (p as { surf?: Surface }).surf === s);
export const isSlick = (def: ArenaDef): boolean => surfs(def, Surface.Ice).length > 0;
export const hasPit = (def: ArenaDef): boolean => def.killY !== undefined;
/** (a boost ramp is a strip on the floor and a wedge) */
export const boostRamps = (def: ArenaDef): number => surfs(def, Surface.Launch).filter((p) => p.t === "hull").length;

function sizeOf(def: ArenaDef): string {
  const f = fenceOf(def);
  if (!f) return `${def.size} M`;
  return "r" in f ? `${Math.round(f.r * 2)} M ROUND` : `${Math.round(f.hx * 2)} × ${Math.round(f.hz * 2)} M`;
}

export function arenaFacts(id: string, def: ArenaDef | undefined, daytime = "cycle"): Fact[] {
  if (!def)
    return [
      ["ARENAS", "ALL TEN"],
      ["REVEALED", "ON THE LOADING CARD"],
    ];
  const info = ARENA_INFO[id];
  const hour = ruleDef("daytime")?.options?.find((o) => o.value === daytime)?.label;
  const watch = [
    ...(isSlick(def) ? [info.slick ?? "ICE"] : []),
    ...(hasPit(def) ? ["THE PIT"] : []),
    ...(def.trains ? ["THE TRAINS"] : []),
    ...(def.slide ? ["THE AVALANCHE"] : []),
  ];
  return [
    ["SURFACE", info.surface],
    ["SIZE", sizeOf(def)],
    ["LIGHT", !PLANS[id] ? "LAMPS ONLY" : daytime === "cycle" ? "ANY HOUR" : (hour ?? "ANY HOUR")],
    ["BOOST RAMPS", String(boostRamps(def))],
    ["WATCH FOR", watch.join(" + ") || "EACH OTHER"],
  ];
}
