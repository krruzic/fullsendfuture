// Which of an arena's pieces are ordinary cars, and what each of them is (no three.js: the arena worker asks too).
// The arena's own triangles of them (models/hirise.ts, models/roadkill.ts SEDAN and VAN) still collide, take light map
// space and shade the bake as they always did; what is drawn in their place is src/view/parkedCars.ts.
import type { ArenaDef, Prim, Tri } from "../sim/arena.ts";
import { VAN as HI_VAN } from "../sim/arenas/models/hirise.ts";
import { VAN as RK_VAN } from "../sim/arenas/models/roadkill.ts";

const TAGS = new Set(["parked car", "crashed car"]);
/** A triangle of one (the burnt-out wrecks and the cars under covers are the shared props' and stay the arena's). */
export const isParked = (t: Tri): boolean => !!t.tex && t.tex.name !== "props" && TAGS.has(t.part?.[1] ?? "");

export type Body = "saloon" | "hatch" | "pickup" | "estate" | "suv" | "van";
export interface ParkedCar {
  p: [number, number, number];
  /** Radians, nose toward (sin, cos). */
  yaw: number;
  body: Body;
  /** Body paint, and the lettering's colour (linear). */
  paint: RGB;
  second: RGB;
  /** 0 washed .. 1 not moved for a year. */
  dirt: number;
  /** Which of the atlas's wheels, plates, firms. */
  wheel: number;
  plate: number;
  firm: number;
  /** What it has on it, a bit each (tools/parkedcars.py): taxi sign, roof rails, parking ticket, lettering, roof box. */
  has: number;
  /** Its lamps by night: 0 off, 0.35 sidelights, 1 left on. */
  lamps: number;
}
type RGB = [number, number, number];

const SIGN = 1,
  RAILS = 2,
  TICKET = 4,
  LETTERS = 8,
  BOX = 16;

/** Paints as they are met in the street: how often, linear colour. */
const PAINTS: [number, RGB][] = [
  [13, [0.52, 0.52, 0.5]],
  [15, [0.36, 0.37, 0.38]],
  [13, [0.13, 0.135, 0.145]],
  [10, [0.014, 0.015, 0.017]],
  [10, [0.018, 0.045, 0.14]],
  [9, [0.34, 0.018, 0.016]],
  [6, [0.045, 0.14, 0.3]],
  [5, [0.02, 0.075, 0.05]],
  [5, [0.33, 0.27, 0.18]],
  [4, [0.12, 0.014, 0.02]],
  [3, [0.55, 0.24, 0.025]],
  [3, [0.16, 0.3, 0.25]],
];
const TAXI: RGB = [0.68, 0.36, 0.015];
/** The firms' colours (brands.md), in the atlas's order. */
const FIRMS: RGB[] = [
  [0.42, 0.025, 0.02],
  [0.5, 0.2, 0.012],
  [0.02, 0.12, 0.42],
  [0.03, 0.16, 0.06],
];

const drawn = (p: Prim) =>
  p.t === "mesh" && p.part === "draw" && p.model.tex !== "props" && TAGS.has(p.tag ?? "") ? p : null;

export function parkedCars(def: ArenaDef): ParkedCar[] {
  let a = 0x5ca1ab1e ^ (def.name.length * 7919);
  const R = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: [number, T][], not: T[]): T => {
    const open = list.filter((l) => !not.includes(l[1]));
    let k = R() * open.reduce((s, l) => s + l[0], 0);
    for (const l of open) if ((k -= l[0]) < 0) return l[1];
    return open[0][1];
  };
  const left = def.name === "roadkill";
  const heads = (def.lights ?? []).filter((l) => l.tag === "head");
  // (every kind comes round, in an order of its own; never two alike side by side)
  const bags: Record<"low" | "tall", Body[]> = { low: [], tall: [] };
  let last: Body | undefined;
  const next = (k: "low" | "tall"): Body => {
    const bag = bags[k];
    if (!bag.length)
      bag.push(
        ...((k === "tall" ? ["suv", "estate", "van"] : ["saloon", "hatch", "pickup", "saloon", "hatch"]) as Body[]),
      );
    const open = bag.filter((b) => b !== last);
    const b = (open.length ? open : bag)[Math.floor(R() * (open.length || bag.length))];
    bag.splice(bag.indexOf(b), 1);
    return (last = b);
  };
  const lately: RGB[] = [];
  return def.prims
    .flatMap((q) => drawn(q) ?? [])
    .map((p, i): ParkedCar => {
      const tall = p.model === HI_VAN || p.model === RK_VAN;
      const body = next(tall ? "tall" : "low");
      const paint = pick(PAINTS, lately);
      lately.push(paint);
      if (lately.length > 4) lately.shift();
      const taxi = body === "saloon" && !left && R() < 0.22,
        firm = Math.floor(R() * 4);
      const own: RGB = taxi ? TAXI : body === "van" ? PAINTS[0][1] : paint;
      const rails = R() < { saloon: 0, hatch: 0, pickup: 0, estate: 0.75, suv: 0.6, van: 0.3 }[body];
      const lit = heads.some((l) => Math.hypot(l.p[0] - p.p[0], l.p[1] - p.p[1] - 0.7, l.p[2] - p.p[2]) < 2.6);
      const has =
        (taxi ? SIGN : 0) +
        (rails ? RAILS : 0) +
        (!left && !taxi && R() < 0.12 ? TICKET : 0) +
        (body === "van" ? LETTERS : 0) +
        (rails && body === "estate" && R() < 0.5 ? BOX : 0);
      const dusty = R() < 0.12;
      return {
        p: [p.p[0], p.p[1], p.p[2]],
        yaw: ((p.yaw ?? 0) * Math.PI) / 180,
        body,
        paint: own,
        second: FIRMS[firm],
        dirt: left ? 0.75 + R() * 0.25 : dusty ? 0.9 : 0.08 + R() * 0.3,
        wheel: taxi || body === "van" ? (R() < 0.5 ? 0 : 3) : Math.floor(R() * 4),
        plate: (i * 3 + def.name.length) % 8,
        firm,
        has,
        lamps: lit ? 1 : !left && i % 5 === 2 ? 0.4 : 0,
      };
    });
}
