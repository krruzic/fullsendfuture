// Rewrites Tundra's lamps along the river, in the tunnel, the gallery and under the bridges in data/lights.json from the
// geometry's own lists (src/sim/arenas/tundraRiver.ts), so every baked lamp sits at its fitting. The rest (station,
// yard, tower, arch) stays as it is in the file: a lamp made here carries "auto": 1.
// Usage: node --experimental-transform-types tools/tundralamps.ts   (then pnpm bake tundra)
import { readFileSync, writeFileSync } from "node:fs";
import { HUMP, rimLights, RIVER, TUNNEL, TUNNEL_LAMPS, GALLERY } from "../src/sim/arenas/tundraRiver.ts";
import { DRESS_LAMPS } from "../src/sim/arenas/tundraDress.ts";
import { wallLamps } from "../src/sim/arenas/tundraWalls.ts";

const file = "data/lights.json";
const text = readFileSync(file, "utf8");
const all = JSON.parse(text);
type Lamp = { p: number[]; color: string; power: number; r: number; auto?: number };
const r2 = (v: number) => Math.round(v * 100) / 100;
const lamp = (x: number, y: number, z: number, color: string, power: number, r = 0.3): Lamp => ({
  p: [r2(x), r2(y), r2(z)],
  color,
  power,
  r,
  auto: 1,
});
const AMBER = "#ffa24a",
  WARM = "#ffd6a0";
const auto: Lamp[] = [
  ...rimLights().map(([x, z]) => lamp(x, 1, z, AMBER, 2300)),
  ...[-60, 60].flatMap((x) =>
    [-7, 0, 7].map((z) => lamp(x, HUMP * Math.cos((Math.PI * z) / (RIVER.tight * 2)) ** 2 - 0.95, z, AMBER, 2200)),
  ),
  ...TUNNEL_LAMPS.flatMap((x) => [-1, 1].map((s) => lamp(x, 3.8, TUNNEL.z + s * 5.3, WARM, 1800))),
  // the portals' light on the snow outside
  ...[-1, 1].map((s) => lamp(s * (TUNNEL.len + 1.4), 5.6, TUNNEL.z, WARM, 5200, 0.4)),
  ...[-3, 3].flatMap((x) => [21, 27].map((z) => lamp(x, GALLERY.y - GALLERY.th - 0.4, z, WARM, 2400))),
  ...[-1, 1].map((s) => lamp(s * (GALLERY.w + 0.8), 4.6, 24.5, AMBER, 2600)),
];
// the lit windows and the hooded lamps along the walls (tundraWalls.ts), the tower's, the booth's
auto.push(...[...wallLamps(120, 88), ...DRESS_LAMPS].map((l) => lamp(...l.p, l.color, l.power)));
const lamps = (all.tundra.lamps as Lamp[]).filter((l) => !l.auto);
all.tundra.lamps = [...lamps, ...auto];
writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
console.log(`tundra: ${lamps.length} lamps kept, ${auto.length} from the geometry`);
