// Arena dressing outside the play space (nothing here collides): the Stadium's bowl, crowd and floodlight towers
// (src/view/stadium.ts), Melee's hangar roof, Tundra's skylight banks, and every outdoor arena's surroundings
// (src/view/surround.ts).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Arena, ArenaDef } from "../sim/arena.ts";
import type { World } from "../sim/world.ts";
import { makeAtomicDress } from "./atomicDress.ts";
import { makeDowntownDress } from "./downtownDress.ts";
import { makeDowntownFronts } from "./downtownFronts.ts";
import { makeHiriseDress } from "./hiriseDress.ts";
import { makeHiriseMood } from "./hiriseMood.ts";
import { makePlazaDress } from "./plazaDress.ts";
import { makeFloorDecals } from "./floorDecals.ts";
import { makeMeleeDress } from "./env/meleeDress.ts";
import { makeRoadkillDress } from "./roadkillDress.ts";
import { makeStadium } from "./stadium.ts";
import { makeStadiumGround } from "./stadiumGround.ts";
import { makeSurround } from "./surround.ts";
import { THEMES } from "./themes.ts";
import { tundraLightBanks } from "./env/tundraBanks.ts";

export function makeProps(
  def: ArenaDef,
  fog: THREE.Color,
  fogDensity: number,
  arena?: Arena,
  /** Made ahead (Game.build: the two in separate slices); made here otherwise. */
  env = makeSurround(def, THEMES[def.theme ?? def.name] ?? THEMES.test),
): THREE.Group {
  const root = new THREE.Group();
  if (env) {
    root.add(env.root);
    // the game loop drives it like the Stadium's crowd (game.ts: props.userData.crowd.update(world))
    root.userData.crowd = env.hook;
  }
  if (def.name === "hirise" && arena) {
    // the lift, floor paint and hung signs (inside the play space: not part of the surroundings)
    const dress = makeHiriseDress(arena, fogDensity);
    root.add(dress.root);
    // the air: halos, light cones, the failing tubes (a phone gets the halos only)
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    const mood = makeHiriseMood(def, fogDensity, lite);
    if (!q?.has("nomood")) root.add(mood.root);
    const hook = root.userData.crowd as { handle(w: World, ev: unknown): void; update(w: World): void };
    root.userData.crowd = {
      handle: (w: World, ev: unknown) => hook.handle(w, ev),
      update(w: World) {
        hook.update(w);
        dress.update(w);
        mood.update(w.time);
      },
    };
  }
  if (def.name === "atomic" && arena) {
    // floor and wall paint, the shaft's coolant (inside the play space: not part of the surroundings)
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    const dress = makeAtomicDress(fogDensity, lite);
    root.add(dress.root);
    const hook = root.userData.crowd as { handle(w: World, ev: unknown): void; update(w: World): void };
    root.userData.crowd = {
      handle: (w: World, ev: unknown) => hook.handle(w, ev),
      update(w: World) {
        hook.update(w);
        dress.update(w);
      },
    };
  }
  // flush dressing inside the play space: the tower's curtain wall, wall packs, floor paint
  if (def.name === "plaza") {
    const dress = makePlazaDress(THEMES.plaza, fogDensity, def.lights ?? []);
    root.add(dress.root);
    const hook = root.userData.crowd as { handle(w: World, ev: unknown): void; update(w: World): void };
    root.userData.crowd = {
      handle: (w: World, ev: unknown) => hook.handle(w, ev),
      update(w: World) {
        hook.update(w);
        dress.update(w.time);
      },
    };
  }
  if (def.name === "tundra") root.add(tundraLightBanks(def));
  if (def.name === "melee") {
    // fittings, pipes, offices, shutters and signs inside the play space (flush / out of reach: nothing collides)
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    const dress = makeMeleeDress(THEMES.melee, lite);
    root.add(dress.root);
    const hook = root.userData.crowd as { handle(w: World, ev: unknown): void; update(w: World): void };
    root.userData.crowd = {
      handle: (w: World, ev: unknown) => hook.handle(w, ev),
      update(w: World) {
        hook.update(w);
        dress.update(w.time);
      },
    };
  }
  // street paint and the light fittings (inside the play space, drawn only)
  if (def.name === "downtown" && arena) {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    root.add(makeDowntownDress(arena, fog, fogDensity, lite));
    // the shops' signs and awnings, the billboard tower's screen
    const fronts = makeDowntownFronts(arena, fog, fogDensity, lite);
    root.add(fronts.root);
    const hook = root.userData.crowd as { handle(w: World, ev: unknown): void; update(w: World): void };
    root.userData.crowd = {
      handle: (w: World, ev: unknown) => hook.handle(w, ev),
      update(w: World) {
        hook.update(w);
        fronts.update(w.time);
      },
    };
  }
  // road markings, ground stamps and signs (inside the play space, flat on what is there)
  if (def.name === "roadkill" && arena) root.add(makeRoadkillDress(arena, fog, fogDensity));
  if (def.name === "stadium") {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    const bowl = makeStadium(fog, fogDensity, lite);
    root.add(bowl);
    root.userData.crowd = bowl.userData.crowd;
    if (arena) root.add(makeStadiumGround(arena, fogDensity, lite));
  }
  if (arena) {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const lite =
      !!q?.has("envlite") ||
      !!q?.has("fxlite") ||
      (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    const decals = makeFloorDecals(arena, def.name, fogDensity, lite);
    if (decals) root.add(decals);
  }
  return root;
}
