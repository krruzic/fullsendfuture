// The vehicles that stand about Tundra: generated models (tools/tundraprops.ts, models/tundra.ts) on convex hulls of their own.
import { Mat, type MeshModel, type Prim } from "../arena.ts";
import { named } from "./kit.ts";
import { FUELTANK, SLEDGE, SNOWCAT } from "./models/tundra.ts";

const model = (m: MeshModel, tag: string): Prim[] =>
  named(tag, [
    { t: "mesh", p: [0, 0, 0], model: m, part: "col", ghost: true, mat: Mat.Prop },
    { t: "mesh", p: [0, 0, 0], model: m, part: "draw", deco: true, mat: Mat.Prop },
  ] as Prim[]);
/** A tracked snowcat, 3.1 x 3.2 x 6.3 m along z, the blade at +z. */
export const snowcat = (): Prim[] => model(SNOWCAT, "snowcat");
/** A cargo sledge under a net, 2.2 x 1.9 x 6 m along z, the tow bar at +z. */
export const sledge = (): Prim[] => model(SLEDGE, "sledge");
/** A fuel tank on a skid, 2.4 x 3 x 6 m along z. */
export const fuelTank = (): Prim[] => model(FUELTANK, "fuel tank");
