// Entry: build the game and start the frame loop (src/app/game.ts says what the URL can ask for). With no match
// params in the URL the front end (src/ui) runs: title, menus, car select. Dev: ?players=2&arena=... skips it
// (as before); ?watch shows four CPU cars in four views; ?menu=cars (or title, main, options, credits, setup, results) opens the front end on that screen.
import * as THREE from "three";
import { Game } from "./app/game.ts";
import { FrontEnd } from "./ui/frontend.ts";
import type { ScreenName } from "./ui/screen.ts";
import { ARENA_IDS } from "./ui/setup.ts";
import { takeHandoff } from "./app/handoff.ts";
import { CAR_IDS } from "./sim/cars.ts";
import { prepareArt } from "./view/art.ts";
import { padTest } from "./app/padtest.ts";
import { noGraphics, recoverFrom } from "./app/recover.ts";

const params = new URLSearchParams(location.search);

// a save handed over from the old address (rushbattle.couchbox.games -> fsf.couchbox.games; src/app/handoff.ts)
await takeHandoff().catch(() => undefined);

// the loading screen in index.html: progress over what the loaders fetch, gone once the first screen is up
const boot = document.getElementById("boot");
const bar = boot?.querySelector("i");
THREE.DefaultLoadingManager.onProgress = (_url, done, total) => {
  if (bar) bar.style.width = `${Math.round((100 * done) / Math.max(1, total))}%`;
};
const booted = () => {
  if (!boot) return;
  // (behind the Couchbox ident's slab: nothing to fade)
  if (document.getElementById("splash")) return boot.remove();
  boot.classList.add("done");
  setTimeout(() => boot.remove(), 500);
};
/** The Couchbox ident (index.html): resolves as it hands over, undefined when it isn't shown. */
const splashOver = (window as unknown as { splashOver?: Promise<void> }).splashOver;
const DEV = [
  "players",
  "arena",
  "cars",
  "weapon",
  "paint",
  "livery",
  "rims",
  "tyres",
  "teams",
  "neg",
  "kills",
  "seed",
  "bots",
];
/** `?watch` (&arena=, &seed=, any rule): straight to four CPU cars in four views, as the setup's WATCH row does (`?watchmenu`). */
const watch = params.has("watch") && !params.has("players");
const direct = !watch && !params.has("menu") && DEV.some((k) => params.has(k));

/** The game, or the card that says why there is none. */
const makeGame = (p: URLSearchParams): Game => {
  try {
    return new Game(p);
  } catch (e) {
    if (!document.createElement("canvas").getContext("webgl2")) noGraphics();
    throw e;
  }
};
if (params.has("padtest")) padTest();
else if (direct) {
  const game = makeGame(params);
  recoverFrom(game.renderer.gl.domElement, () => false);
  void game.start().then(() => {
    game.sound.begin();
    boot?.remove();
  });
} else {
  // (&attract=<arena>: the title's arena, for the load measurements; random otherwise)
  const asked = params.get("attract") ?? "";
  const arena = ARENA_IDS.includes(asked) ? asked : ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];
  // four random cars for the title's first battle: the only bodies the boot downloads (src/view/carModels.ts)
  const cars = [0, 1, 2, 3].map(() => CAR_IDS[Math.floor(Math.random() * CAR_IDS.length)]).join(",");
  const game = makeGame(new URLSearchParams({ players: "1", field: "4", arena, kills: "999", cars }));
  const fe = new FrontEnd(game);
  recoverFrom(game.renderer.gl.domElement, () => fe.online.active);
  // (the arena's geometry is built while the car bodies come in; its textures, which the title does not wait for,
  // are asked for after them)
  if (!watch) void game.prepareGeometry(game.params);
  void prepareArt();
  void game
    .start(false)
    .then(() => game.sound.begin())
    .then(() =>
      watch
        ? fe.bootWatch(params)
        : fe.boot((params.get("menu") as ScreenName | null) ?? "title", undefined, splashOver),
    )
    .then(booted);
}
