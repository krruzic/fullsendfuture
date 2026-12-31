// The WRECKED card (src/app/hud.ts), drawn by the real HUD on a canvas that only takes notes: up in every view of every
// layout, inside its view and clear of the scorebug, the score tile and the plate, whatever wrecked the car.
import { registerHooks } from "node:module";
import * as THREE from "three";
import type { Hud as HudType } from "../src/app/hud.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import type { Rules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { splitRects } from "../src/view/renderer.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const win = { innerWidth: 1920, innerHeight: 1080 };
function element(): unknown {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (o, k: string) =>
      k in o ? o[k] : k === "measureText" ? (s: string) => ({ width: s.length * 10 }) : () => undefined,
    set: (o, k: string, v) => ((o[k] = v), true),
  });
  const e = { style: {}, width: 1, height: 1, appendChild: () => 0, replaceChildren: () => 0 };
  return { ...e, getContext: (kind: string) => (kind === "2d" ? ctx : null) };
}
/** What of a browser the HUD touches; there only while it is used (other tests look whether there is one). */
const PAGE: Record<string, unknown> = {
  window: win,
  document: { createElement: element, body: { appendChild: () => 0 }, fonts: { add: () => 0 } },
  location: { search: "?hud2d" },
  devicePixelRatio: 1,
  Image: class {
    naturalWidth = 720;
    naturalHeight = 480;
    src = "";
  },
  FontFace: class {
    load = () => Promise.resolve(this);
  },
};
function inPage<V>(f: () => V): V {
  const was = Object.keys(PAGE).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  for (const [k, value] of Object.entries(PAGE))
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const back = () => {
    for (const [k, d] of was)
      if (d) Object.defineProperty(globalThis, k, d);
      else delete (globalThis as Record<string, unknown>)[k];
  };
  let out: V;
  try {
    out = f();
  } catch (e) {
    back();
    throw e;
  }
  if (out instanceof Promise) return out.finally(back) as V;
  back();
  return out;
}

/** The seats of a screen: who sits where, of how many cars. */
const LAYOUTS: { name: string; cars: number[]; of: number; touch?: "right" | "left" }[] = [
  { name: "one view", cars: [0], of: 2 },
  { name: "two views", cars: [0, 1], of: 2 },
  { name: "two views and two CPU cars", cars: [0, 1], of: 4 },
  { name: "three views", cars: [0, 1, 2], of: 3 },
  { name: "four views", cars: [0, 1, 2, 3], of: 4 },
  { name: "online, the third car", cars: [2], of: 4 },
  { name: "online, two on this screen", cars: [1, 3], of: 4 },
  { name: "a phone", cars: [0], of: 4, touch: "right" },
  { name: "a phone, left-handed, online", cars: [3], of: 4, touch: "left" },
];
const SIZES = [
  [1920, 1080],
  [1281, 721],
  [3840, 2160],
  [1024, 768],
];

export async function hudTests(test: T, ok: Ok): Promise<void> {
  registerHooks({
    resolve: (s, c, next) =>
      s.endsWith("?url") ? { url: "data:text/javascript,export default ''", shortCircuit: true } : next(s, c),
  });
  const { Hud } = await inPage(() => import("../src/app/hud.ts"));
  const { RulesHud } = await import("../src/app/rulesHud.ts");

  const battle = (of: number, rules?: Partial<Rules>) =>
    new World({
      arena: TEST_ARENA,
      players: Array.from({ length: of }, (_, team) => ({ team })),
      seed: 3,
      tuning: defaultTuning(),
      rules,
    });
  type Box = NonNullable<HudType["boxes"]>[number];
  /** The panels drawn `secs` after `blow`. */
  const shoot = (w: World, L: (typeof LAYOUTS)[number], [W, H]: number[], secs: number, blow: () => void): Box[] =>
    inPage(() => {
      [win.innerWidth, win.innerHeight] = L.touch ? [844, 390] : [W, H];
      const hud = new Hud(w.T, ["#2a62ff", "#ff2a2a", "#ffc400", "#1fa34a"]);
      hud.cardAfter = [0.9, 0.9, 0.9, 0.9];
      if (L.touch) hud.touch = { l: 47, r: 47, t: 0, b: 21, corner: 60, lefty: L.touch === "left", discs: [] };
      const rects = splitRects(L.cars.length, win.innerWidth, win.innerHeight);
      const views = L.cars.map((car, i) => ({ car, rect: rects[i], cam: new THREE.PerspectiveCamera(), flash: 0 }));
      w.step(w.cars.map(() => IDLE));
      blow();
      hud.handle(w, w.events);
      for (let t = 0; t < secs; t += w.dt) {
        w.step(w.cars.map(() => IDLE));
        hud.handle(w, w.events);
      }
      hud.boxes = [];
      hud.draw(w, views, w.dt, new RulesHud());
      return hud.boxes;
    });
  const over = (a: Box, b: Box) => a[2] < b[2] + b[4] && b[2] < a[2] + a[4] && a[3] < b[3] + b[5] && b[3] < a[3] + a[5];
  const check = (boxes: Box[], views: number, what: string) => {
    for (let i = 0; i < views; i++) {
      const of = (name: string) => boxes.find((b) => b[0] === name && b[1] === i);
      const card = of("wrecked"),
        v = of("view")!;
      ok(card, `${what}: view ${i} has no card`);
      const [, , x, y, cw, ch] = card!;
      ok(
        x >= v[2] && y >= v[3] && x + cw <= v[2] + v[4] && y + ch <= v[3] + v[5],
        `${what}: view ${i}'s card at ${card!.slice(2)} is cut off by the view ${v.slice(2)}`,
      );
      for (const b of [of("plate"), of("score"), boxes.find((b) => b[0] === "bug")])
        ok(!b || !over(card!, b), `${what}: view ${i}'s card lies on the ${b?.[0]}`);
    }
  };

  test("hud: every view gets its WRECKED card in every layout and size", () => {
    for (const L of LAYOUTS)
      for (const size of L.touch ? [SIZES[0]] : SIZES) {
        const w = battle(L.of);
        const all = () => w.cars.forEach((c) => w.kill(c, (c.id + 1) % L.of, "rocket"));
        check(shoot(w, L, size, 1.3, all), L.cars.length, `${L.name}, ${size.join("x")}`);
      }
  });

  test("hud: the card comes whatever wrecked the car, by itself, by a rival or knocked into it", () => {
    const ways =
      "pea gatling grenade missile sonic mine plasma rocket ram chain meteor crash wreck lava ring bomb ooze train rail";
    for (const how of ways.split(" ") as Parameters<World["kill"]>[2][])
      for (const by of ["itself", "a rival", "knocked"])
        for (const L of [LAYOUTS[2], LAYOUTS[4]]) {
          const w = battle(L.of);
          const blow = () => {
            for (const c of w.cars) {
              if (by === "knocked") w.markHit(c, (c.id + 1) % L.of, "sonic");
              w.kill(c, by === "a rival" ? (c.id + 1) % L.of : c.id, how);
            }
          };
          check(shoot(w, L, SIZES[0], 1.3, blow), L.cars.length, `${how}, ${by}, ${L.name}`);
        }
  });

  test("hud: out of lives: the card says so for a while, then only the strap", () => {
    const L = LAYOUTS[2];
    const run = (secs: number) => {
      const w = battle(4, { mode: "stock", lives: 1 });
      return shoot(w, L, SIZES[0], secs, () => [0, 1].forEach((i) => w.kill(w.cars[i], 2, "rocket")));
    };
    check(run(1.5), 2, "out of lives");
    ok(!run(8).some((b) => b[0] === "wrecked"), "gone after a while");
  });

  test("hud: a strap over the top view of two is inside it", () => {
    const w = battle(4, { mode: "koth" });
    const boxes = shoot(w, LAYOUTS[2], SIZES[0], 1.3, () => w.kill(w.cars[0], 2, "rocket"));
    for (const b of boxes.filter((x) => x[0] === "strap" && x[1] === 0)) ok(b[3] + b[5] < 540, `strap at ${b[3]}`);
    check(
      boxes.map((b) => (b[1] === 1 ? (["", ...b.slice(1)] as unknown as Box) : b)),
      1,
      "king of the hill",
    );
  });
}
