// What the front end decides before a battle, as plain data with no DOM: each player's car (model, parts, three
// paint zones, livery, rims, team), the rules (arena, points to win, negative points, teams, wheel loss, which
// weapons are in the arena), the cheats, and the video / audio options. Saved to localStorage (versioned, every
// field validated on load, so an old or hand-edited save can't break the menus) and turned into the Game's URL
// params (src/app/game.ts) for a match.
import { CAR_IDS } from "../sim/cars.ts";
import { PARTS, PART_SLOTS, STOCK_PARTS, partsKey, type Parts } from "../sim/parts.ts";
import { PICKUP_WEAPONS, type WeaponKind } from "../sim/tuning.ts";
import { LIVERIES, PALETTE, RIMS, RIM_DESIGNS } from "../view/carModels.ts";
import { SPECIAL_LIVERIES } from "../view/liveries.ts";
import { CAR_DEFS } from "../sim/cars.ts";
import { ruleDef } from "../sim/rules.ts";
import { TEAM_NAMES } from "./names.ts";
import type { FpsLevel } from "../app/fps.ts";
import type { RumbleLevel } from "../app/rumble.ts";
import type { TouchOpts } from "../app/touchMap.ts";
import type { Gfx, Level } from "../view/gfx/settings.ts";
import { defaultShake } from "../app/reducedMotion.ts";

export const COLOURS = Object.keys(PALETTE);
/** URL params the setup itself writes: a mutator can't take these names. */
export const RESERVED = new Set([
  "players",
  "bots",
  "botskill",
  "arena",
  "cars",
  "parts",
  "paint",
  "livery",
  "rims",
  "team",
  "seed",
  "field",
  "menu",
  "rules",
  "kills",
  "neg",
  "teams",
  "weapons",
  // (the opening's length in ticks, online: src/ui/scenes.ts)
  "intro",
  "after",
]);
/** Team colours, in team order (red, blue, yellow, green: Rush's four). */
export const TEAMS = [
  { id: "blue", name: TEAM_NAMES[0], css: "#2a5cff" },
  { id: "red", name: TEAM_NAMES[1], css: "#ff2a2a" },
  { id: "yellow", name: TEAM_NAMES[2], css: "#ffc020" },
  { id: "green", name: TEAM_NAMES[3], css: "#30c040" },
];
/** The arenas in the menus' order. */
export const ARENA_IDS = [
  "stadium",
  "melee",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];
/** The stage list's last entry: `rules.arena` keeps this, and each battle rolls its own arena (rollArena). */
export const RANDOM = "random";
/** What the stage select offers: the ten arenas, then RANDOM. */
export const STAGE_IDS = [...ARENA_IDS, RANDOM];

/** An arena at random, never `last` (the one just played). */
export function rollArena(last: string, rnd: () => number = Math.random): string {
  const pool = ARENA_IDS.filter((id) => id !== last);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

/** A stage's number as the menus print it. */
export const stageNo = (id: string): string => (id === RANDOM ? "?" : String(ARENA_INFO[id].n).padStart(2, "0"));

/** `surface`: what the main floor is made of; `slick`: its word for a floor with no grip, where it has one (the card's
 * other chips come from the arena's data: src/ui/arenaCard.ts). */
export const ARENA_INFO: Record<string, { name: string; line: string; n: number; surface: string; slick?: string }> = {
  random: {
    name: "RANDOM",
    line: "A new arena every match, never the same one twice running.",
    n: 0,
    surface: "",
  },
  stadium: {
    n: 1,
    name: "STADIUM",
    line: "A clay track, eight kickers and a hoop to fly through. The crowd expects it.",
    surface: "CLAY",
  },
  melee: {
    n: 2,
    name: "MELEE",
    line: "A hangar on two floors. The bridge between them has lost its middle.",
    surface: "CONCRETE",
    slick: "THE POOL",
  },
  tundra: {
    n: 3,
    name: "TUNDRA",
    line: "A ski lodge snowed in to its eaves. Go over it or through it. Siren? Leave the north end.",
    surface: "SNOW",
  },
  atomic: {
    n: 4,
    name: "ATOMIC",
    line: "A reactor in a bowl. Ride the wall, jump the core, miss the shaft.",
    surface: "CONCRETE",
    slick: "THE OOZE",
  },
  downtown: {
    n: 5,
    name: "DOWNTOWN",
    line: "Steep streets, open roofs, and two ramps that clear Union Square.",
    surface: "ASPHALT",
  },
  plaza: {
    n: 6,
    name: "PLAZA",
    line: "A deck to cross flat out, a tunnel under it, a jump off the car park roof.",
    surface: "GRANITE",
  },
  roadkill: {
    n: 7,
    name: "ROAD KILL",
    line: "The big one: road over road over road. Mind the gaps.",
    surface: "ASPHALT",
  },
  dungeon: {
    n: 8,
    name: "DUNGEON",
    line: "A vault with a bottomless chasm. There is a bridge. It's broken.",
    surface: "FLAGSTONE",
  },
  hirise: {
    n: 9,
    name: "HIRISE",
    line: "Four decks of car park, a corkscrew, a car lift, and holes to drop through.",
    surface: "CONCRETE",
  },
  station: {
    n: 10,
    name: "STATION",
    line: "Marble and brass upstairs, live rails below. Jump the tracks. Mind the train.",
    surface: "MARBLE",
  },
};
export { WEAPON_NAMES } from "./names.ts";
export const LIVERY_OPTIONS: (string | null)[] = [null, ...LIVERIES, ...SPECIAL_LIVERIES];

export interface PlayerSetup {
  car: string;
  parts: Parts;
  zones: [string, string, string];
  livery: string | null;
  rim: string;
  /** Team colour index (TEAMS); only used with teams on. */
  team: number;
  /** The figure the number livery wears (the seat's; not saved). */
  number?: string;
}

export interface Rules {
  arena: string;
  kills: number;
  neg: boolean;
  teams: boolean;
  wheels: boolean;
  weapons: WeaponKind[];
  /** CPU cars filling the empty seats (0-3, or BOTS_FILL: every empty seat; never more than 4 cars). */
  bots: number;
  /** BOT_SKILL index. */
  botSkill: number;
  /** The GAMEPLAY mutators set away from their defaults (src/ui/mutators.ts), by URL param: `?<key>=<value>`. */
  mutators: Record<string, boolean | number | string>;
}

export interface Cheats {
  bigTyres: boolean;
  gravity: number;
  startWeapon: WeaponKind | "none";
}

export interface Settings {
  quality: "mobile" | "low" | "medium" | "high" | "ultra";
  fullscreen: boolean;
  /** Edge smoothing: the quality preset's own, or the player's pick (AA_MODES). */
  aa: AaMode;
  /** The scene passes (src/view/gfx/settings.ts): 0 off, 1 low, 2 high; QUALITY sets them to its own. */
  shadows: Level;
  ao: Level;
  refl: Level;
  /** Steps round the arenas' own brightness (BRIGHTNESS). */
  brightness: number;
  /** SHOW FPS (src/app/fps.ts). */
  fps: FpsLevel;
  /** CAMERA SHAKE (src/app/feel.ts): 0 off, 1 low, 2 full; -1: never touched, as the system's reduced motion says. */
  shake: -1 | 0 | 1 | 2;
  /** RUMBLE (src/app/rumble.ts): 0 off, 1 light, 2 full. */
  rumble: RumbleLevel;
  /** The opening before a battle (src/ui/scenes.ts). */
  intro: IntroMode;
  master: number;
  sfx: number;
  music: number;
  /** Which mix the volumes were set in (MIX_NOW). */
  mix: number;
  ambience: number;
  /** The announcer (src/app/announcer; `commentary` in the save: the hidden option's old key said off): how much he says, how loud, and
   * his words on screen. */
  commentary: AnnouncerMode;
  voice: number;
  subtitles: boolean;
  /** Touch controls (src/app/touchMap.ts): the separate GAS / BRAKE buttons, gas held by itself, mirrored, button size
   * and opacity in steps 0..10, and the first battle's hints already done (bits, src/app/touch.ts COACH). */
  touchClassic: boolean;
  touchAutoGas: boolean;
  touchLefty: boolean;
  touchSize: number;
  touchAlpha: number;
  touchCoach: number;
}

/** The settings' touch rows as the controls' options: size 0.8 .. 1.3 (4 = standard), opacity 0.2 .. 0.95. */
export function touchOpts(s: Settings): TouchOpts {
  return {
    classic: s.touchClassic,
    autoGas: s.touchAutoGas,
    lefty: s.touchLefty,
    size: 0.8 + 0.05 * s.touchSize,
    opacity: 0.2 + 0.075 * s.touchAlpha,
  };
}

export interface Save {
  /** 2: CPU CARS defaults to FILL (v1 saves with the old default 0 move to it once). */
  v: 3;
  players: PlayerSetup[];
  rules: Rules;
  cheats: Cheats;
  settings: Settings;
}

/** CPU CARS "FILL": CPU drivers in every empty seat, up to four cars. */
export const BOTS_FILL = 4;

const DEFAULT_CARS = ["vortex", "brawler", "glider", "inferno"];
const DEFAULT_ZONES: [string, string, string][] = [
  ["blue", "white", "gunmetal"],
  ["red", "black", "gunmetal"],
  ["yellow", "black", "gunmetal"],
  ["green", "white", "gunmetal"],
];
const DEFAULT_LIVERY = ["stripes", "flames", "chevrons", "lightning"];

export function defaultPlayer(seat: number): PlayerSetup {
  const car = DEFAULT_CARS[seat % 4];
  const def = CAR_DEFS.find((c) => c.id === car);
  return {
    car,
    parts: { ...STOCK_PARTS },
    zones: [...DEFAULT_ZONES[seat % 4]],
    livery: DEFAULT_LIVERY[seat % 4],
    rim: `${RIM_DESIGNS[def?.rim ?? 0]}-chrome`,
    team: seat % 2,
  };
}

export function defaultSave(): Save {
  return {
    v: 3,
    players: [0, 1, 2, 3].map(defaultPlayer),
    rules: {
      arena: "stadium",
      kills: 10,
      neg: false,
      teams: false,
      wheels: true,
      weapons: [...PICKUP_WEAPONS],
      bots: BOTS_FILL,
      botSkill: 1,
      mutators: {},
    },
    cheats: { bigTyres: false, gravity: 1, startWeapon: "none" },
    settings: {
      quality: "high",
      aa: "auto",
      fullscreen: false,
      ...passesOf("high"),
      brightness: 0,
      fps: 0,
      shake: -1,
      rumble: 2,
      intro: "on",
      master: 0.8,
      sfx: 0.8,
      music: 0.8,
      mix: MIX_NOW,
      ambience: 0.8,
      commentary: "full",
      voice: 0.9,
      subtitles: false,
      touchClassic: false,
      touchAutoGas: false,
      touchLefty: false,
      touchSize: 4,
      touchAlpha: 4,
      touchCoach: 0,
    },
  };
}

const pick = <T>(v: unknown, ok: (x: unknown) => boolean, d: T): T => (ok(v) ? (v as T) : d);
const isIn = (list: readonly unknown[]) => (x: unknown) => list.includes(x);
const isNum = (lo: number, hi: number) => (x: unknown) => typeof x === "number" && x >= lo && x <= hi;
const isBool = (x: unknown) => typeof x === "boolean";

/** 2: battle music raised, its default 6 -> 8. */
export const MIX_NOW = 2;

/** A save from anything (JSON of any age): every field checked, bad ones replaced by the default. */
export function cleanSave(raw: unknown): Save {
  const d = defaultSave();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<Save>;
  const players = d.players.map((dp, i) => {
    const p = (Array.isArray(r.players) ? r.players[i] : null) as Partial<PlayerSetup> | null;
    if (!p || typeof p !== "object") return dp;
    const parts = { ...dp.parts };
    for (const s of PART_SLOTS)
      if (p.parts && PARTS[s].some((x) => x.id === (p.parts as Record<string, unknown>)[s])) parts[s] = p.parts[s];
    const zones = dp.zones.map((z, k) => pick(Array.isArray(p.zones) ? p.zones[k] : null, isIn(COLOURS), z)) as [
      string,
      string,
      string,
    ];
    return {
      car: pick(p.car, isIn(CAR_IDS), dp.car),
      parts,
      zones,
      livery: pick(p.livery, isIn(LIVERY_OPTIONS), dp.livery),
      rim: pick(p.rim, isIn(RIMS), dp.rim),
      team: pick(p.team, isNum(0, 3), dp.team),
    };
  });
  const rr = (r.rules ?? {}) as Partial<Rules>;
  const rules: Rules = {
    arena: pick(rr.arena, isIn(STAGE_IDS), d.rules.arena),
    kills: pick(rr.kills, (x) => Number.isInteger(x) && isNum(0, 99)(x), d.rules.kills),
    neg: pick(rr.neg, isBool, d.rules.neg),
    teams: pick(rr.teams, isBool, d.rules.teams),
    wheels: pick(rr.wheels, isBool, d.rules.wheels),
    weapons: Array.isArray(rr.weapons)
      ? PICKUP_WEAPONS.filter((w) => (rr.weapons as unknown[]).includes(w))
      : d.rules.weapons,
    // v1 saves always wrote the old default 0 (owner: CPU cars on by default): FILL once, then 0 sticks
    bots:
      (r.v ?? 1) < 2 && rr.bots === 0
        ? BOTS_FILL
        : pick(rr.bots, (x) => Number.isInteger(x) && isNum(0, BOTS_FILL)(x), d.rules.bots),
    botSkill: pick(rr.botSkill, (x) => Number.isInteger(x) && isNum(0, BOT_SKILL.length - 1)(x), 1),
    mutators: Object.fromEntries(
      Object.entries(rr.mutators && typeof rr.mutators === "object" ? rr.mutators : {}).filter(
        ([k, v]) =>
          /^[A-Za-z][\w.-]*$/.test(k) &&
          !RESERVED.has(k) &&
          (typeof v === "boolean" || typeof v === "string" || (typeof v === "number" && Number.isFinite(v))),
      ),
    ),
  };
  // (MYSTERY pickups became RANDOM WEAPONS)
  if (rules.mutators.only === "random") {
    delete rules.mutators.only;
    rules.mutators.randomWeapons = true;
  }
  // (Gun Game was a switch of its own for a build)
  if (rules.mutators.gunGame === true) rules.mutators.mode ??= "gungame";
  delete rules.mutators.gunGame;
  // (the boost was a switch before RAPID, and a, b or c for a day before that)
  const M = rules.mutators;
  if (M.boost === false) M.boost = "off";
  else if (M.boost !== "rapid" && !(M.boost === "off" && (r.v ?? 1) >= 3)) delete M.boost;
  // (CLASSIC has had no boost since v3: whoever was on it still is)
  const classic =
    rules.kills === 10 &&
    rules.neg === d.rules.neg &&
    rules.wheels === d.rules.wheels &&
    rules.weapons.length === PICKUP_WEAPONS.length &&
    Object.keys(M).join() === "wings" &&
    M.wings === "off";
  if ((r.v ?? 1) < 3 && classic) M.boost = "off";
  const rc = (r.cheats ?? {}) as Partial<Cheats>;
  const cheats: Cheats = {
    bigTyres: pick(rc.bigTyres, isBool, false),
    gravity: pick(rc.gravity, isIn(GRAVITY.map((g) => g.v)), 1),
    startWeapon: pick(rc.startWeapon, isIn(["none", ...PICKUP_WEAPONS]), "none"),
  };
  const rs = (r.settings ?? {}) as Partial<Settings>;
  const quality = pick(rs.quality, isIn(QUALITY.map((q) => q.id)), d.settings.quality);
  const settings: Settings = {
    quality,
    aa: pick(rs.aa, isIn(AA_MODES.map((m) => m.id)), "auto"),
    fullscreen: pick(rs.fullscreen, isBool, false),
    ...passesOf(quality),
    ...Object.fromEntries(PASSES.filter((k) => [0, 1, 2].includes(rs[k] as number)).map((k) => [k, rs[k]])),
    brightness: pick(rs.brightness, (x) => Number.isInteger(x) && isNum(-BRIGHTNESS.max, BRIGHTNESS.max)(x), 0),
    fps: pick(rs.fps, isIn([0, 1, 2]), 0),
    shake: pick(rs.shake, isIn([-1, 0, 1, 2]), -1),
    rumble: pick(rs.rumble, isIn([0, 1, 2]), 2),
    intro: pick(rs.intro, isIn(INTRO_MODES.map((m) => m.id)), "on"),
    master: pick(rs.master, isNum(0, 1), d.settings.master),
    sfx: pick(rs.sfx, isNum(0, 1), d.settings.sfx),
    // (MUSIC left at the old default comes up with the new one, once)
    music: rs.mix !== MIX_NOW && rs.music === 0.6 ? d.settings.music : pick(rs.music, isNum(0, 1), d.settings.music),
    mix: MIX_NOW,
    ambience: pick(rs.ambience, isNum(0, 1), d.settings.ambience),
    commentary: pick(rs.commentary, isIn(ANNOUNCER_MODES.map((m) => m.id)), d.settings.commentary),
    voice: pick(rs.voice, isNum(0, 1), d.settings.voice),
    subtitles: pick(rs.subtitles, isBool, d.settings.subtitles),
    touchClassic: pick(rs.touchClassic, isBool, false),
    touchAutoGas: pick(rs.touchAutoGas, isBool, false),
    touchLefty: pick(rs.touchLefty, isBool, false),
    touchSize: pick(rs.touchSize, (x) => Number.isInteger(x) && isNum(0, 10)(x), d.settings.touchSize),
    touchAlpha: pick(rs.touchAlpha, (x) => Number.isInteger(x) && isNum(0, 10)(x), d.settings.touchAlpha),
    touchCoach: pick(rs.touchCoach, isIn([0, 1, 2, 3, 4, 5, 6, 7]), 0),
  };
  return { v: 3, players, rules, cheats, settings };
}

export const SAVE_KEY = "rushbattle.save.v1";

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export function loadSave(store: KeyStore | null): Save {
  try {
    const s = store?.getItem(SAVE_KEY);
    return cleanSave(s ? JSON.parse(s) : null);
  } catch {
    return defaultSave();
  }
}

export function writeSave(store: KeyStore | null, save: Save): void {
  try {
    store?.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // private mode / full storage: the menus work without saving
  }
}

/** The ANNOUNCER option. */
export const ANNOUNCER_MODES = [
  { id: "off", name: "OFF" },
  { id: "key", name: "KEY MOMENTS" },
  { id: "full", name: "FULL" },
] as const;
export type AnnouncerMode = (typeof ANNOUNCER_MODES)[number]["id"];
export const announcerName = (id: AnnouncerMode): string => ANNOUNCER_MODES.find((m) => m.id === id)!.name;
export const announcerStep = (id: AnnouncerMode, dx: number): AnnouncerMode => {
  const i = ANNOUNCER_MODES.findIndex((m) => m.id === id);
  return ANNOUNCER_MODES[Math.max(0, Math.min(ANNOUNCER_MODES.length - 1, i + dx))].id;
};

/** The MATCH INTRO option, and how long each is (s). */
export const INTRO_MODES = [
  { id: "off", name: "OFF", secs: 0 },
  { id: "short", name: "SHORT", secs: 2 },
  { id: "on", name: "ON", secs: 3.8 },
] as const;
export type IntroMode = (typeof INTRO_MODES)[number]["id"];

/** The SHOW FPS option, by level. */
export const FPS_MODES = ["OFF", "FPS", "FPS + TIME"] as const;
/** The CAMERA SHAKE and RUMBLE options, by level. */
export const SHAKE_MODES = ["OFF", "LOW", "FULL"] as const;
export const RUMBLE_MODES = ["OFF", "LIGHT", "FULL"] as const;
export const shakeLevel = (s: Pick<Settings, "shake">): Level => (s.shake < 0 ? defaultShake() : (s.shake as Level));
/** One step of either; false at the end of its range. */
export function feelStep(s: Settings, k: "shake" | "rumble", dx: number): boolean {
  const was = k === "shake" ? shakeLevel(s) : s.rumble;
  const v = Math.max(0, Math.min(2, was + dx)) as Level;
  s[k] = v;
  return v !== was;
}

/** The BRIGHTNESS option: -max .. max steps, each this many stops of the battle's picture. */
export const BRIGHTNESS = { max: 3, stops: 0.35 };
export const brightnessName = (n: number): string => (n === 0 ? "STANDARD" : n > 0 ? `+${n}` : `${n}`);

/** The ANTI-ALIASING option (Renderer.aa). */
export const AA_MODES = [
  { id: "auto", name: "AUTO" },
  { id: "off", name: "OFF" },
  { id: "fast", name: "FAST" },
  { id: "full", name: "FULL" },
] as const;
export type AaMode = (typeof AA_MODES)[number]["id"];
/** AUTO says what the quality preset picks. */
export const aaName = (s: Pick<Settings, "aa" | "quality">): string =>
  s.aa === "auto"
    ? `AUTO (${QUALITY.find((q) => q.id === s.quality)?.picture.aa.toUpperCase() ?? "OFF"})`
    : s.aa.toUpperCase();
export const aaStep = (s: Settings, dx: number): boolean => {
  const i = AA_MODES.findIndex((m) => m.id === s.aa);
  const j = Math.max(0, Math.min(AA_MODES.length - 1, i + dx));
  s.aa = AA_MODES[j].id;
  return i !== j;
};

// MOBILE (a phone's first pick): 1.5 device px per CSS px at most, small car textures, and the render scale steps
// down by itself while the frame rate stays low (src/app/game.ts pace). `dpr`: the most device pixels a CSS pixel gets
// (HIGH: the screen's own, a 4K screen at 200% is 4K). `picture` (Renderer.setPicture): edge smoothing; pixels rendered
// per screen pixel each way at most, [one or two views, split in four], at the least, and million pixels at most: the
// renderer moves between them to hold the frame rate.
export const QUALITY = [
  {
    id: "mobile",
    name: "MOBILE",
    scale: 1,
    dpr: 1.5,
    carTex: 1024,
    auto: true,
    picture: { aa: "off" },
    shadows: 0,
    ao: 0,
    refl: 0,
    note: "for phones",
  },
  {
    id: "low",
    name: "LOW",
    scale: 0.5,
    dpr: 1,
    carTex: 1024,
    shadows: 0,
    ao: 0,
    refl: 0,
    picture: { aa: "off" },
    note: "half the pixels",
  },
  {
    id: "medium",
    name: "MEDIUM",
    scale: 0.75,
    dpr: 1,
    carTex: 1536,
    shadows: 1,
    ao: 1,
    refl: 0,
    picture: { aa: "fast" },
    note: "three quarters of the pixels",
  },
  {
    id: "high",
    name: "HIGH",
    scale: 1,
    dpr: 3,
    carTex: 4096,
    shadows: 2,
    ao: 2,
    refl: 2,
    picture: { aa: "full", over: [1.25, 1.5], least: 0.625, cap: 8.3 },
    note: "every pixel of the screen",
  },
  {
    id: "ultra",
    name: "ULTRA",
    scale: 1,
    dpr: 3,
    carTex: 4096,
    shadows: 2,
    ao: 2,
    refl: 2,
    picture: { aa: "full", over: [1.5, 2], least: 1, cap: 14 },
    note: "more pixels than the screen has",
  },
] as const;

export const PASSES = ["shadows", "ao", "refl"] as const;
/** The scene passes a quality preset comes with. */
export function passesOf(id: string): Gfx {
  const q = QUALITY.find((x) => x.id === id)!;
  return { shadows: q.shadows, ao: q.ao, refl: q.refl };
}

export const BOT_SKILL = [
  { name: "EASY", skill: 0.35 },
  { name: "NORMAL", skill: 0.7 },
  { name: "HARD", skill: 0.95 },
];

export const GRAVITY = [
  { v: 1, name: "NORMAL" },
  { v: 0.6, name: "LOW" },
  { v: 0.35, name: "MOON" },
];

/** CPU cars' setups (seat `i` of the battle). */
export function botSetup(i: number, seed: number): PlayerSetup {
  const p = defaultPlayer(i);
  p.car = CAR_IDS[(seed + i * 5) % CAR_IDS.length];
  p.zones = [COLOURS[(seed + i * 3) % COLOURS.length], "black", "gunmetal"];
  // (about one in three comes in one of its car's special skins)
  p.livery =
    (seed * 5 + i * 7) % 3 === 0
      ? SPECIAL_LIVERIES[(((seed / 3) | 0) + i) % SPECIAL_LIVERIES.length]
      : LIVERIES[(seed + i) % LIVERIES.length];
  p.team = i % 2;
  return p;
}

/** What wins under these rules, in a few words (the loading card, the car select). */
export function goalText(r: Rules): string {
  const m = r.mutators;
  if (m.mode === "gungame") return "gun game";
  if (m.mode === "stock") {
    const lives = Number(m.lives ?? ruleDef("lives")?.default);
    return lives === 1 ? "one life each" : `${lives} lives each`;
  }
  const min = Number(m.time ?? 0);
  return r.kills ? `first to ${r.kills}` : `${min} minute${min === 1 ? "" : "s"} on the clock`;
}

/** The Game's params for a battle of `players` (seats in order) under these rules and cheats; CPU cars fill the
 * empty seats when the rules ask for them. */
export function matchParams(players: PlayerSetup[], rules: Rules, cheats: Cheats, seed = 7): URLSearchParams {
  const p = new URLSearchParams();
  p.set("players", String(players.length));
  const bots = Math.max(0, Math.min(rules.bots, 4 - players.length));
  const all = [...players];
  for (let k = 0; k < bots; k++) all.push(botSetup(players.length + k, seed));
  if (bots > 0) {
    p.set("bots", String(bots));
    p.set("botskill", String(BOT_SKILL[rules.botSkill]?.skill ?? 0.7));
  }
  p.set("arena", rules.arena);
  p.set("kills", String(rules.kills));
  p.set("neg", rules.neg ? "1" : "0");
  p.set("teams", rules.teams ? "1" : "0");
  p.set("wheels", rules.wheels ? "1" : "0");
  if (rules.weapons.length < PICKUP_WEAPONS.length) p.set("weapons", rules.weapons.join(",") || "none");
  p.set("cars", all.map((s) => s.car).join(","));
  p.set("parts", all.map((s) => partsKey(s.parts)).join(","));
  p.set("paint", all.map((s) => teamPaint(s, rules.teams).zones.join("-")).join(","));
  p.set("livery", all.map((s) => s.livery ?? "none").join(","));
  p.set("rims", all.map((s) => s.rim).join(","));
  if (rules.teams) p.set("team", all.map((s) => s.team).join(","));
  if (cheats.bigTyres) p.set("tyres", "1.5");
  if (cheats.gravity !== 1) p.set("gravity", String(cheats.gravity));
  if (cheats.startWeapon !== "none") p.set("weapon", cheats.startWeapon);
  for (const [k, v] of Object.entries(rules.mutators ?? {}))
    if (!RESERVED.has(k)) p.set(k, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  const asked = tryBoost();
  if (asked !== null) p.set("boost", asked);
  p.set("seed", String(seed));
  return p;
}

/** `?boost=rapid` (or `fast`), `?boost=0` or plain `?boost` on the game's address goes over the setup's BOOST (online the host's). */
const tryBoost = (): string | null =>
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("boost");

/** The params of a battle to watch: four CPU cars, a view each, everything else as four players' own; `extra` (the
 * URL's) goes over the saved rules. */
export function watchParams(rules: Rules, cheats: Cheats, seed: number, extra?: URLSearchParams): URLSearchParams {
  const p = matchParams(
    [0, 1, 2, 3].map((i) => botSetup(i, seed)),
    rules,
    cheats,
    seed,
  );
  p.set("botskill", String(BOT_SKILL[rules.botSkill]?.skill ?? 0.7));
  p.set("watch", "1");
  extra?.forEach((v, k) => p.set(k, v));
  return p;
}

/** With teams on, zone 1 follows the team colour (Rush: your team is your paint). */
export function teamPaint(s: PlayerSetup, teams: boolean): PlayerSetup {
  return teams ? { ...s, zones: [TEAMS[s.team].id, s.zones[1], s.zones[2]] } : s;
}

/** Whether the joined seats make a valid battle: at least one player; with teams on, at least two teams. */
export function canStart(players: PlayerSetup[], teams: boolean): boolean {
  if (!players.length) return false;
  if (!teams) return true;
  return players.length === 1 || new Set(players.map((p) => p.team)).size >= 2;
}
