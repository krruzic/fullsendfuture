// Front-end state tests (no DOM): menu cursor navigation, the car select (join, rows, values, ready, back, the
// all-ready countdown, teams), saved setups (validation, round trip, corrupt saves) and the match params; parts.
import { CAR_IDS } from "../src/sim/cars.ts";
import { layoutOf, SPECIAL_LIVERIES } from "../src/view/liveries.ts";
import { SPECIALS, STOCK, skinOf } from "../src/view/specials.ts";
import { PARTS, applyParts, carStats, parseParts, partsKey, STOCK_PARTS } from "../src/sim/parts.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { CarSelectState, COUNTDOWN } from "../src/ui/carSelect.ts";
import { HOLD_S, HoldBack } from "../src/ui/holdBack.ts";
import { ListCursor } from "../src/ui/cursor.ts";
import { ARENA_ACCENT, BRANDS, PCOL, SIGNAL } from "../src/ui/identity.ts";
import { existsSync } from "node:fs";
import { SetupFlow } from "../src/ui/setupFlow.ts";
import { CONFIRM, PauseGate, pauseRows } from "../src/ui/pauseGate.ts";
import { buttonFace, type PadFamily } from "@kindling/input";
import { PAD_BINDINGS } from "../src/app/padBindings.ts";
import { Book, formatValue, normalizeSchema, normalizePresets, stepEntry } from "../src/ui/mutators.ts";
import {
  ARENA_IDS,
  ARENA_INFO,
  cleanSave,
  defaultPlayer,
  BOTS_FILL,
  defaultSave,
  loadSave,
  matchParams,
  watchParams,
  RANDOM,
  rollArena,
  STAGE_IDS,
  SAVE_KEY,
  writeSave,
  type KeyStore,
} from "../src/ui/setup.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

export function uiTests(test: T, ok: Ok, eq: Eq): void {
  test("menu cursor: wraps and skips hidden / greyed rows", () => {
    let hide = true;
    const c = new ListCursor([
      { label: "A" },
      { label: "B", hidden: () => hide },
      { label: "C", off: () => true },
      { label: "D" },
    ]);
    ok(c.move(1), "moves");
    eq(c.index, 3, "skips B (hidden) and C (off)");
    c.move(1);
    eq(c.index, 0, "wraps to the top");
    c.move(-1);
    eq(c.index, 3, "wraps to the bottom");
    hide = false;
    c.index = 0;
    c.move(1);
    eq(c.index, 1, "B shows again");
    c.index = 2;
    c.settle();
    eq(c.index, 3, "settle leaves a greyed row");
  });

  const fresh = (teams = false) => new CarSelectState([0, 1, 2, 3].map(defaultPlayer), teams);

  test("car select: join, rows, values, ready, back, leave", () => {
    const s = fresh();
    eq(s.joined().length, 0, "nobody yet");
    s.join(0);
    s.join(2);
    eq(s.joined().join(), "0,2", "seats 0 and 2");
    eq(s.row(0), "car", "starts on CAR");
    const car = s.seats[0].setup.car;
    ok(s.change(0, 1), "car changes");
    eq(s.seats[0].setup.car, CAR_IDS[(CAR_IDS.indexOf(car) + 1) % CAR_IDS.length], "next car");
    s.change(0, -1);
    eq(s.seats[0].setup.car, car, "back to the first");
    s.move(0, 1);
    eq(s.row(0), "engine", "down to ENGINE");
    s.change(0, 1);
    eq(s.seats[0].setup.parts.engine, PARTS.engine[1].id, "engine steps");
    s.move(0, -2);
    eq(s.row(0), "ready", "up from the top wraps to READY");
    ok(!s.rows().includes("team"), "no TEAM row without teams");
    eq(s.confirm(0), "ready", "OK on READY readies");
    ok(!s.change(0, 1), "a ready seat can't change");
    eq(s.back(0), "unready", "BACK unreadies");
    eq(s.back(0), "top", "then jumps to the top row");
    eq(s.back(0), "leave", "then leaves");
    eq(s.joined().join(), "2", "seat 0 left");
    s.move(2, 5);
    s.change(2, 1);
    ok(s.seats[2].setup.zones[0] !== defaultPlayer(2).zones[0], "BODY colour steps");
  });

  test("car select: everyone ready -> countdown; a change of heart cancels it", () => {
    const s = fresh();
    s.join(0);
    s.join(1);
    for (const i of [0, 1]) {
      s.seats[i].row = s.rows().length - 1;
      s.confirm(i);
    }
    ok(s.allReady(), "all ready");
    ok(!s.tick(0.1), "counting");
    ok(s.countdown !== null && s.countdown < COUNTDOWN, "countdown running");
    s.back(1);
    eq(s.countdown, null, "unready cancels");
    s.confirm(1);
    let done = false;
    for (let k = 0; k < 100 && !done; k++) done = s.tick(0.05);
    ok(done, "countdown runs out");
    s.join(3);
    ok(!s.allReady(), "a new joiner isn't ready");
  });

  test("car select: teams need two colours; TEAM row only with teams", () => {
    const s = fresh(true);
    ok(s.rows().includes("team"), "TEAM row");
    s.join(0);
    s.join(1);
    s.seats[0].setup.team = 0;
    s.seats[1].setup.team = 0;
    for (const i of [0, 1]) {
      s.seats[i].row = s.rows().length - 1;
      s.confirm(i);
    }
    ok(!s.allReady(), "one team can't start");
    s.back(1);
    s.seats[1].row = s.rows().indexOf("team");
    s.change(1, 1);
    s.seats[1].row = s.rows().length - 1;
    s.confirm(1);
    ok(s.allReady(), "two teams start");
  });

  test("liveries: every car has a layout and its specials with their sheets", () => {
    for (const id of CAR_IDS) {
      ok(id === "cabbie" || layoutOf(id) !== layoutOf("cabbie"), `${id}: its own layout`);
      for (const livery of SPECIAL_LIVERIES) {
        const skin = skinOf(id, livery);
        ok(skin && existsSync(`public/models/cars/special/${skin}.webp`), `${id}: ${livery}`);
      }
      eq(skinOf(id, "special9"), null, "a livery from a newer build is no skin");
    }
    for (const skin of [...Object.keys(SPECIALS).filter((k) => SPECIALS[k].model), ...Object.values(STOCK)])
      for (const f of [".glb", "_a.webp", "_n.webp", "_m.webp"])
        ok(existsSync(`public/models/cars/props/${skin}${f}`), `${skin}: its extras' ${f}`);
  });

  test("saved setups: validated, round trip, corrupt saves fall back", () => {
    const d = defaultSave();
    eq(JSON.stringify(cleanSave(null)), JSON.stringify(d), "nothing -> defaults");
    const bad = cleanSave({
      players: [{ car: "nope", zones: ["red", "zzz"], parts: { engine: "v10", trans: "bad" }, rim: "x", team: 9 }],
      rules: { arena: "melee", kills: 120, neg: true, weapons: ["missile", "laser"], bots: 7 },
      settings: { quality: "low", master: 3, brightness: 9 },
    });
    eq(bad.players[0].car, d.players[0].car, "unknown car -> default");
    eq(bad.players[0].zones[0], "red", "good colour kept");
    eq(bad.players[0].zones[1], d.players[0].zones[1], "bad colour -> default");
    eq(bad.players[0].parts.engine, "v10", "good part kept");
    eq(bad.players[0].parts.trans, "auto", "bad part -> stock");
    eq(bad.players[0].team, d.players[0].team, "bad team -> default");
    eq(cleanSave({ players: [{ livery: "special" }] }).players[0].livery, "special", "a special livery is kept");
    eq(cleanSave({ players: [{ livery: "special2" }] }).players[0].livery, "special2", "the second special is kept");
    eq(cleanSave({ players: [{ livery: "special9" }] }).players[0].livery, d.players[0].livery, "unknown -> default");
    eq(bad.rules.arena, "melee", "arena kept");
    const music = (o: object) => cleanSave({ settings: o as never }).settings.music;
    eq(music({ music: 0.6 }), d.settings.music, "MUSIC at the old default comes up with the new one");
    eq(music({ music: 0.4 }), 0.4, "MUSIC somebody chose is kept");
    eq(music({ music: 0.6, mix: d.settings.mix }), 0.6, "and so is 6 once it is a choice");
    eq(bad.rules.kills, 10, "points must be a whole number 0..99");
    eq(bad.rules.neg, true, "neg kept");
    eq(bad.rules.weapons.join(), "missile", "unknown weapons dropped");
    eq(bad.rules.bots, BOTS_FILL, "bots out of range -> the default (FILL)");
    eq(cleanSave({ v: 1, rules: { bots: 0 } }).rules.bots, BOTS_FILL, "v1 save with the old default 0 -> FILL");
    eq(cleanSave({ v: 1, rules: { bots: 2 } }).rules.bots, 2, "v1 save with CPU cars picked: kept");
    eq(cleanSave({ v: 2, rules: { bots: 0 } }).rules.bots, 0, "v2 save: 0 is a choice, kept");
    eq(cleanSave({ rules: { bots: 0 } }).v, 3, "written back at the version now");
    eq(bad.settings.quality, "low", "quality kept");
    eq(bad.settings.master, d.settings.master, "volume out of range -> default");
    eq(bad.settings.brightness, 0, "brightness out of range -> standard");
    eq(cleanSave({ settings: { fps: 2 } as never }).settings.fps, 2, "SHOW FPS kept");
    eq(cleanSave({ settings: {} as never }).settings.fps, 0, "and off by default");
    eq(cleanSave({ settings: { intro: "short" } as never }).settings.intro, "short", "MATCH INTRO kept");
    eq(cleanSave({ settings: { intro: "never" } as never }).settings.intro, "on", "and on by default");
    eq(cleanSave({ settings: { brightness: -2 } }).settings.brightness, -2, "brightness kept");
    const mem = new Map<string, string>();
    const store: KeyStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
    const s = defaultSave();
    s.players[1].car = "stomper";
    s.players[1].parts = { ...STOCK_PARTS, frame: "heavy" };
    s.rules.kills = 25;
    writeSave(store, s);
    const back = loadSave(store);
    eq(back.players[1].car, "stomper", "car saved");
    eq(back.players[1].parts.frame, "heavy", "parts saved");
    eq(back.rules.kills, 25, "rules saved");
    mem.set(SAVE_KEY, "{not json");
    eq(loadSave(store).rules.kills, 10, "corrupt save -> defaults");
    eq(loadSave(null).rules.kills, 10, "no storage -> defaults");
  });

  test("watch params: four CPU cars in four views, the URL's rules over the saved ones", () => {
    const s = defaultSave();
    s.rules.bots = 0;
    const p = watchParams(s.rules, s.cheats, 3, new URLSearchParams("watch&kills=2&daytime=night"));
    eq(p.get("players"), "4", "a view each");
    eq(p.get("bots"), null, "none beside them");
    ok(p.has("watch"), "the CPU has the players' cars");
    eq(p.get("botskill"), "0.7", "at the card's skill");
    eq(p.get("cars")?.split(",").length, 4, "four cars");
    eq([p.get("kills"), p.get("daytime")].join(), "2,night", "the URL's rules");
  });

  test("match params: players, CPU cars, teams paint, weapons", () => {
    const s = defaultSave();
    const players = [defaultPlayer(0), defaultPlayer(1)];
    players[0].parts = { engine: "v8", trans: "autopro", tyres: "slicks", frame: "light" };
    let p = matchParams(players, s.rules, s.cheats, 3);
    eq(p.get("players"), "2", "two players");
    eq(p.get("bots"), "2", "CPU cars fill the empty seats by default");
    s.rules.bots = 0;
    eq(matchParams(players, s.rules, s.cheats, 3).get("bots"), null, "CPU CARS 0: none");
    eq(p.get("cars")?.split(",").length, 4, "a car each, CPU cars too");
    eq(parseParts(p.get("parts")?.split(",")[0]).engine, "v8", "parts go through");
    s.rules.bots = 3;
    s.rules.teams = true;
    s.rules.weapons = ["missile", "sonic"];
    p = matchParams(players, s.rules, { bigTyres: true, gravity: 0.6, startWeapon: "none" }, 3);
    eq(p.get("bots"), "2", "CPU cars fill up to four cars");
    eq(p.get("cars")?.split(",").length, 4, "four cars");
    eq(p.get("team")?.split(",").length, 4, "a team each");
    eq(p.get("paint")?.split(",")[0].split("-")[0], "blue", "team colour on zone 1");
    eq(p.get("weapons"), "missile,sonic", "weapon filter");
    eq(p.get("tyres"), "1.5", "big tyres");
    eq(p.get("gravity"), "0.6", "gravity");
  });

  test("parts: multipliers, keys, stats in range", () => {
    const T = defaultTuning();
    const c = applyParts(T.car, { engine: "v10", trans: "auto", tyres: "stock", frame: "stock" });
    ok(c.driveForce > T.car.driveForce && c.topSpeed > T.car.topSpeed && c.hp < T.car.hp, "V10: faster, fragile");
    const f = applyParts(T.car, { ...STOCK_PARTS, frame: "heavy" });
    ok(f.mass > T.car.mass && f.hp > T.car.hp, "heavy frame is heavier and tougher");
    eq(applyParts(T.car).mass, T.car.mass, "no parts: unchanged");
    const k = { engine: "t500", trans: "manualpro", tyres: "offroad", frame: "light" };
    eq(JSON.stringify(parseParts(partsKey(k))), JSON.stringify(k), "key round trip");
    eq(parseParts("junk").engine, "stock", "bad key -> stock");
    const all = [T.car];
    const st = carStats(T.car, STOCK_PARTS, all);
    for (const v of Object.values(st)) ok(v >= 0.12 && v <= 1.0001, "stat in range");
    ok(carStats(T.car, { ...STOCK_PARTS, engine: "v10" }, all).speed > st.speed, "bigger engine, faster bar");
  });

  test("broadcast identity: every arena has an accent, info and facts; sponsors have logos", () => {
    const hex = /^#[0-9a-f]{6}$/;
    ok(hex.test(SIGNAL), "network colour");
    eq(PCOL.length, 4, "four player colours");
    for (const id of ARENA_IDS) {
      ok(hex.test(ARENA_ACCENT[id] ?? ""), `${id}: accent`);
      ok(ARENA_INFO[id]?.name && ARENA_INFO[id].line, `${id}: name and line`);
      ok(ARENA_INFO[id].surface, `${id}: surface`);
    }
    eq(new Set(ARENA_IDS.map((id) => ARENA_ACCENT[id])).size, ARENA_IDS.length, "accents are distinct");
    eq(new Set(ARENA_IDS.map((id) => ARENA_INFO[id].n)).size, ARENA_IDS.length, "arena numbers are distinct");
    const root = new URL("../public/ui2/", import.meta.url).pathname;
    for (const [id] of BRANDS) ok(existsSync(`${root}brands/${id}.webp`), `${id}: logo`);
    for (const f of ["logo.svg", "mark.svg", "plans.png", "liveries.png"]) ok(existsSync(root + f), `public/ui2/${f}`);
  });

  test("menu cursor: a hidden first row (the options' section) never holds the cursor", () => {
    const c = new ListCursor([{ label: "SECTION", hidden: () => true }, { label: "A" }, { label: "B" }]);
    c.settle();
    eq(c.index, 1, "settles past the hidden row");
    c.move(1);
    c.move(1);
    eq(c.index, 1, "wraps past it too");
  });

  test("rulebook: reads any shape of rules schema", () => {
    const arr = normalizeSchema([
      { id: "unlimitedAmmo", name: "Unlimited ammo", group: "weapons", type: "bool", default: false, desc: "x" },
      { key: "damage", label: "Damage", category: "Chaos", type: "float", def: 1, min: 0.5, max: 3, step: 0.25 },
      {
        id: "respawn",
        name: "Respawn",
        type: "enum",
        options: ["slow", { value: "fast", label: "Fast" }],
        default: "fast",
      },
      { id: "weapons", type: "set", options: [{ value: "a", label: "A" }, "b"], default: ["a", "b"] },
      { id: "handicap", type: "perPlayer", default: [100, 100, 100, 100], min: 25, max: 400, step: 25, unit: "%" },
      { id: "bad id!", type: "bool" },
      { name: "no id", type: "bool" },
    ]);
    eq(arr.map((e) => e.id).join(), "unlimitedAmmo,damage,respawn,weapons,handicap", "readable entries");
    eq(arr[0].group, "WEAPONS", "group normalised");
    eq(arr[1].type, "number", "float -> number");
    eq(arr[2].choices?.[1].name, "FAST", "choice labels");
    eq(arr[3].type, "set", "set");
    eq(arr[4].type, "perPlayer", "per player");
    eq(normalizeSchema({ RULE_DEFS: [{ id: "x", type: "int", default: 2 }] })[0]?.type, "number", "RULE_DEFS");
    eq(
      normalizeSchema({ rules: { lowGrav: { type: "boolean", default: true, group: "physics" } } })[0]?.group,
      "PHYSICS",
      "map form",
    );
    eq(normalizeSchema({ helper: { x: 1 }, other: 3 }).length, 0, "a module's other exports aren't rules");
    eq(normalizeSchema(null).length, 0, "nothing");
    eq(
      normalizePresets({ PRESETS: [{ id: "c", label: "Chaos", rules: { ammo: "infinite" } }] })[0]?.name,
      "CHAOS",
      "presets",
    );
  });

  const SCHEMA = {
    rules: [
      { id: "kills", group: "match", type: "int", default: 10, min: 0, max: 50, step: 1, label: "First to" },
      { id: "teams", group: "match", type: "bool", default: false, label: "Teams" },
      {
        id: "weapons",
        group: "weapons",
        type: "set",
        default: ["gatling", "missile", "rocket"],
        options: ["gatling", "missile", "rocket"],
      },
      {
        id: "ammo",
        group: "weapons",
        type: "enum",
        default: "normal",
        options: ["normal", "double", "infinite"],
        label: "Ammo",
      },
      { id: "only", group: "weapons", type: "enum", default: "off", options: ["off", "rocket"], label: "One weapon" },
      { id: "homing", group: "weapons", type: "bool", default: false, needs: { rule: "only", is: "rocket" } },
      { id: "gravity", group: "physics", type: "float", default: 1, min: 0.15, max: 2.5, step: 0.05, unit: "x" },
      {
        id: "handicap",
        group: "match",
        type: "perPlayer",
        default: [100, 100, 100, 100],
        min: 25,
        max: 400,
        step: 25,
        unit: "%",
      },
      {
        id: "lava",
        group: "chaos",
        type: "bool",
        default: false,
        conflicts: [{ rule: "gravity", is: 0.15, why: "Lava needs some gravity" }],
      },
    ],
    presets: [
      { id: "standard", label: "Standard", desc: "", rules: {} },
      {
        id: "rockets",
        label: "Rocket arena",
        desc: "",
        rules: { only: "rocket", ammo: "infinite", weapons: ["rocket"] },
      },
    ],
  };

  test("rulebook: a schema's rules bind to the save, step, grey out, clash and reach the match params", () => {
    const save = defaultSave();
    save.cheats.gravity = 0.6;
    const book = new Book(() => save, [SCHEMA]);
    eq(save.cheats.gravity, 1, "the old gravity cheat steps aside for the gravity rule");
    const e = (id: string) => book.entries.find((x) => x.id === id)!;
    ok(e("bots") && e("botSkill"), "CPU rows are always the setup's");
    eq(formatValue(e("bots"), e("bots").get()), "FILL", "CPU CARS: FILL by default");
    stepEntry(e("bots"), 1);
    eq(save.rules.bots, 0, "FILL -> 0");
    stepEntry(e("bots"), -1);
    eq(save.rules.bots, BOTS_FILL, "and back");
    ok(!book.entries.some((x) => x.id === "bigTyres"), "no built-in cheats with a schema");
    stepEntry(e("kills"), 1);
    eq(save.rules.kills, 11, "kills lives in the save's own field");
    stepEntry(e("ammo"), 2);
    eq(save.rules.mutators.ammo, "infinite", "a mutator is saved by id");
    eq(formatValue(e("gravity"), 1.5), "×1.5", "multiplier unit");
    stepEntry(e("weapons:missile"), 1);
    eq(save.rules.weapons.join(), "gatling,rocket", "set option off -> the save's weapons");
    stepEntry(e("handicap:1"), 2);
    eq(save.rules.mutators.handicap, "100,150,100,100", "per player");
    ok(!book.active(e("homing")), "homing greys out without one weapon = rocket");
    stepEntry(e("only"), 1);
    ok(book.active(e("homing")), "and comes back with it");
    eq(book.problems().length, 0, "no clash");
    stepEntry(e("lava"), 1);
    for (let k = 0; k < 40; k++) stepEntry(e("gravity"), -1);
    eq(book.problems()[0]?.why, "Lava needs some gravity", "a clash");
    const p = matchParams([defaultPlayer(0)], save.rules, save.cheats, 1);
    eq(p.get("ammo"), "infinite", "mutator param");
    eq(p.get("handicap"), "100,150,100,100", "list param");
    eq(p.get("lava"), "1", "bool param");
    eq(p.get("kills"), "11", "kills param");
    eq(p.get("weapons"), "gatling,rocket", "weapons param");
    const back = cleanSave(JSON.parse(JSON.stringify(save)));
    eq(back.rules.mutators.ammo, "infinite", "mutators survive a save");
    eq(
      Object.keys(cleanSave({ rules: { mutators: { arena: "x", bad: {} } } }).rules.mutators).length,
      0,
      "bad dropped",
    );
  });

  test("rulebook: presets apply, are recognised and leave the players alone", () => {
    const save = defaultSave();
    save.rules.weapons = ["gatling", "missile", "rocket"];
    const book = new Book(() => save, [SCHEMA]);
    eq(book.current()?.id, "standard", "defaults = standard");
    save.rules.teams = true;
    save.rules.bots = 2;
    book.applyPreset(book.presets[1]);
    eq(save.rules.mutators.only, "rocket", "only rocket");
    eq(save.rules.weapons.join(), "rocket", "the set");
    eq(save.rules.teams, true, "teams kept");
    eq(save.rules.bots, 2, "CPU cars kept");
    eq(book.current()?.id, "rockets", "recognised");
    ok(book.presetChanges(book.presets[1]).length === 3, "three changes listed");
    book.applyPreset(book.presets[0]);
    eq(Object.keys(save.rules.mutators).length, 0, "standard clears the mutators");
    const own = new Book(() => save, []);
    ok(
      own.entries.some((x) => x.id === "bigTyres"),
      "no schema: the setup's own rules",
    );
    own.applyPreset(own.presets.find((x) => x.id === "snipers")!);
    eq(save.rules.weapons.join(), "missile,plasma", "own preset: snipers");
  });

  test("RANDOM stage: remembered as RANDOM, rolls one of the ten, never the one just played", () => {
    eq(cleanSave({ rules: { arena: RANDOM } }).rules.arena, RANDOM, "the save keeps RANDOM");
    ok(!ARENA_IDS.includes(RANDOM) && STAGE_IDS.includes(RANDOM), "offered, but not an arena");
    const seen = new Set<string>();
    for (const last of ["", ...ARENA_IDS])
      for (let k = 0; k <= 100; k++) {
        const id = rollArena(last, () => k / 100);
        ok(ARENA_IDS.includes(id) && id !== last, `${id} after ${last}`);
        seen.add(id);
      }
    eq(seen.size, ARENA_IDS.length, "every arena comes up");
  });

  test("battle setup: stage then rules; A forward, B back; the arena only changes on the stage", () => {
    const f = new SetupFlow(["stadium", "melee", "tundra"], "stadium");
    eq(f.step, "stage", "starts on the stage");
    ok(f.move(1), "down picks the next arena");
    eq(f.arena, "melee", "melee");
    f.move(-1);
    f.move(-1);
    eq(f.arena, "tundra", "wraps");
    ok(!f.pick("melee"), "a click on another arena selects it");
    ok(f.pick("melee"), "a click on the chosen arena confirms it");
    eq(f.forward(false), "rules", "A: the match card");
    ok(!f.move(1), "no arena changes on the rules step");
    ok(!f.pick("stadium") && f.arena === "melee", "nor clicks");
    eq(f.forward(true), "blocked", "a clash blocks the start");
    eq(f.forward(false), "cars", "A again: the car select");
    eq(f.back(), "stage", "B: back to the stage");
    eq(f.back(), "main", "B again: the rundown");
  });

  test("menu buttons: the button printed A confirms and the one printed B goes back on every pad family", () => {
    const want: [Exclude<PadFamily, "keyboard">, string, string][] = [
      ["xbox", "A", "B"],
      ["switch", "A", "B"],
      ["gc", "A", "B"],
      ["playstation", "CROSS", "CIRCLE"],
    ];
    for (const [fam, yes, back] of want) {
      const b = { ...PAD_BINDINGS.default, ...(PAD_BINDINGS[fam] ?? {}) };
      eq(buttonFace(fam, b.ok![0]).label, yes, `${fam}: OK shows and is ${yes}`);
      eq(buttonFace(fam, b.back![0]).label, back, `${fam}: BACK shows and is ${back}`);
      ok(b.ok![0] !== b.back![0], `${fam}: different buttons`);
    }
    eq(buttonFace("switch", "east").label, "A", "Switch: east is printed A (the canonical buttons are positions)");
  });

  test("pause: the press that opens the menu doesn't close it; then Start resumes, B backs out, A picks", () => {
    const g = new PauseGate();
    const none = { back: false, confirm: false, dy: 0, pause: false };
    const start = { ...none, pause: true };
    ok(g.open(2), "seat 3 pauses");
    eq(g.seat, 2, "it's seat 3's menu");
    ok(!g.open(0), "a second pauser doesn't take it over");
    eq(g.input(start), null, "the opening Start (Plus) press, seen again by the menu the same frame, is ignored");
    eq(g.input(none), null, "nothing pressed");
    eq(g.input({ ...none, dy: 1 }), "down", "down");
    eq(g.input({ ...none, confirm: true }), "select", "A picks");
    eq(g.input({ ...none, back: true }), "back", "B backs out (the screen resumes from the main panel)");
    eq(g.input({ ...none, dx: -1 }), "left", "left changes a value");
    eq(g.input({ ...none, pause: true, confirm: true }), "select", "one key that pauses and confirms confirms");
    eq(g.input(start), "resume", "Start resumes");
    eq(g.input(undefined), null, "a seat with no input");
    g.close();
    eq(g.input(start), null, "closed: nothing");
    ok(g.open(0), "opens again");
    eq(g.input(start), null, "and again ignores its own press");
  });

  test("hold B: a tap is a tap, a hold let go early is nothing, a whole one goes back once", () => {
    const run = (secs: number, tap: boolean) => {
      const b = new HoldBack();
      b.press(2, tap);
      let out = "";
      for (let t = 0; t < 2; t += 1 / 60) {
        const r = b.frame(1 / 60, () => t < secs);
        if (r.done) out += "back ";
        if (r.taps.length) out += `tap${r.taps.join()} `;
      }
      return out.trim();
    };
    eq(run(0.1, true), "tap2", "a tap leaves the seat");
    eq(run(0.1, false), "", "one whose press did its work already does no more");
    eq(run(0.6, true), "", "let go early: nothing");
    eq(run(1.5, true), "back", "held: back, once, and no tap");
    const two = new HoldBack();
    two.press(0, true);
    two.press(1);
    two.frame(HOLD_S / 2, () => true);
    ok(Math.abs(two.progress() - 0.5) < 0.01 && two.progress(3) === 0, "the bar, of whoever holds");
    eq(two.frame(0.01, (i) => i === 1).done, false, "one lets go");
    eq(two.frame(HOLD_S / 2, () => true).done, true, "the other goes on");
  });

  test("pause rows: offline everything; online nothing that would end the room's match but QUIT", () => {
    eq(pauseRows(false).join(), "resume,photo,restart,cars,arena,options,howto,quit", "offline");
    eq(pauseRows(true).join(), "resume,photo,options,howto,quit", "online");
    for (const r of ["restart", "cars", "arena", "quit"] as const) ok(CONFIRM.has(r), `${r} asks twice`);
    ok(!CONFIRM.has("resume") && !CONFIRM.has("options"), "resume / options don't ask");
  });
}
