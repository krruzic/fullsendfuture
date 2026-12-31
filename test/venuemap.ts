// The venue map (src/ui/venueMap.ts): its glyphs are the arenas' own plans as they are now, every arena has a place on
// it, and the camera gets there.
import { readFileSync } from "node:fs";
import { ARENA_IDS } from "../src/ui/setup.ts";
import meta from "../assets/map/calgary.json" with { type: "json" };
import { readStreets, SHEETS } from "../src/ui/venueSheets.ts";
import { drift, flight, LAYERS, PLACES, viewOf } from "../src/ui/venues.ts";
import { VENUE_GLYPHS } from "../src/ui/venueGlyphs.ts";
import { glyphFile } from "../tools/lib/venueglyph.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export function venueMapTests(test: T, ok: Ok): void {
  test("venue map: the glyphs are the arenas' plans", () => {
    const now = readFileSync(new URL("../src/ui/venueGlyphs.ts", import.meta.url), "utf8");
    ok(now === glyphFile(), "an arena changed since src/ui/venueGlyphs.ts was drawn: run `pnpm glyphs` and commit it");
    for (const id of ARENA_IDS) ok(VENUE_GLYPHS[id]?.solid, `${id} has nothing in its walls`);
  });

  test("venue map: every arena has its place, on sheets that show its view whole", () => {
    ok(Object.keys(PLACES).join() === ARENA_IDS.join(), "the map's arenas are not the list's");
    for (const id of ARENA_IDS) {
      const v = viewOf(id);
      const [hx, hy] = [490 / v.z, 262 / v.z];
      ok(
        SHEETS.some(
          ({ box: [w, s, e, n], km }) =>
            Math.abs(km - v.z) < 1 && v.x - hx > w && v.x + hx < e && v.y - hy > s && v.y + hy < n,
        ),
        `${id}: no sheet drawn for its scale covers it`,
      );
    }
  });

  test("venue map: a flight starts and ends where it should, and backs off for the far ones", () => {
    const a = viewOf("downtown");
    for (const id of ARENA_IDS) {
      const b = viewOf(id);
      const f = flight(a, b, 840);
      for (const [t, want] of [
        [0, a],
        [0.0001, a],
        [0.9999, b],
        [1, b],
      ] as const) {
        // prettier-ignore
        const c = f.at(t);
        ok(
          Math.hypot(c.x - want.x, c.y - want.y) < 0.2 && Math.abs(c.z / want.z - 1) < 0.02,
          `${id} at ${t}: ${JSON.stringify(c)}`,
        );
      }
      ok(f.secs >= 0.4 && f.secs <= 0.7, `${id} takes ${f.secs} s`);
    }
    ok(flight(a, viewOf("tundra"), 840).at(0.5).z < 25, "the way to Tundra does not show the distance");
    const next = { ...a, x: a.x + 1 };
    ok(flight(a, next, 840).at(0.5).z > 120, "the way next door backs off");
    let last = drift(0);
    for (let km = 0.1; km < 90; km += 0.1) {
      const c = drift(km);
      ok(Math.hypot(c.x - last.x, c.y - last.y) < 0.25, `the drift jumps at ${km} km`);
      last = c;
    }
  });

  test("venue map: the baked streets read back, and carry their licence", () => {
    const f = readFileSync(new URL("../assets/map/calgary.bin", import.meta.url));
    const L = readStreets(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
    for (const k of LAYERS) ok(L[k].length && L[k].every((l) => l.length > 1), `${k} is empty or broken`);
    ok(L.street.length > 3000 && L.contour.length > 100, "streets or contours are missing");
    ok(meta.osm.credit === "© OpenStreetMap contributors" && /ODbL/.test(meta.osm.licence), "the credit is gone");
  });
}
