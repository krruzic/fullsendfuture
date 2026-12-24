// Tags: the stats model (a match log folded into lifetime stats, bots and guests left out, head-to-head), the tag
// book's save (validation, migrations, corrupt / future saves backed up, export / import) and the name entry.
import { IDLE, World } from "../src/sim/world.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { TAGS_KEY, TAGS_VERSION, TagBook, cleanData, cleanTagName, upgrade, type KeyStore } from "../src/tags/book.ts";
import { KEYS, KEY_COLS, TagEntry } from "../src/tags/entry.ts";
import { MatchLog, accuracy, favourite, favouriteWeapon, kd, type LogWorld, type MatchEnd } from "../src/tags/stats.ts";
import type { GameEvent } from "../src/sim/world.ts";
import { defaultPlayer, SAVE_KEY } from "../src/ui/setup.ts";
import { importMoved } from "../src/app/handoff.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

class Mem implements KeyStore {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

const car = (alive = true, speed = 0, air = 0, wings = 0) => ({
  alive,
  body: { vel: { x: speed, y: 0, z: 0 }, airTime: air, wingsOpen: wings },
});
const world = (cars: ReturnType<typeof car>[], dt = 0.5): LogWorld => ({ dt, cars });
const kill = (killer: number, victim: number, weapon: "missile" | "wreck" | "gatling" = "missile"): GameEvent => ({
  type: "kill",
  killer,
  victim,
  weapon,
});
const fire = (c: number, weapon: "missile" | "gatling" = "missile"): GameEvent => ({
  type: "fire",
  car: c,
  weapon,
  pos: { x: 0, y: 0, z: 0 },
  dir: { x: 0, y: 0, z: 1 },
});
const hit = (by: number, c: number, weapon: "missile" | "gatling" = "missile"): GameEvent => ({
  type: "hit",
  car: c,
  by,
  dmg: 10,
  pos: { x: 0, y: 0, z: 0 },
  weapon,
  shielded: false,
});

function book(store = new Mem()) {
  let n = 0,
    t = 1000;
  return new TagBook(store, { id: () => `id${++n}`, now: () => (t += 10) });
}

export function tagsTests(test: T, ok: Ok, eq: Eq): void {
  test("tags: match log counts kills, streaks, self-wrecks, weapons, air, glide and distance", () => {
    const L = new MatchLog(3);
    L.tick(world([car(true, 10), car(true, 4, 1), car(true, 2, 1, 1)]), [fire(0), fire(0), hit(0, 1), kill(0, 1)]);
    L.tick(world([car(true, 10), car(false), car()]), [kill(0, 2, "gatling"), kill(2, 2, "wreck")]);
    L.tick(world([car(true, 10), car(), car()]), [kill(1, 0), kill(0, 1)]);
    const a = L.cars[0];
    eq(a.kills, 3, "three kills");
    eq(a.best, 2, "longest streak 2 (died after two)");
    eq(a.deaths, 1, "one death");
    eq(a.weapons.missile.shots, 2, "two missiles fired");
    eq(a.weapons.missile.hits, 1, "one hit");
    eq(a.weapons.missile.kills, 2, "two missile kills");
    eq(a.weapons.gatling.kills, 1, "one gatling kill");
    eq(a.dist, 15, "10 m/s for 1.5 s");
    eq(L.cars[1].air, 0.5, "airborne half a second");
    eq(L.cars[1].time, 1, "dead tick not counted");
    eq(L.cars[2].glide, 0.5, "wings open in the air");
    eq(L.cars[2].suicides, 1, "a wreck is a self-wreck");
    eq(a.killed[1], 2, "killed car 1 twice");
  });

  test("tags: a finished match folds into the tags who played; bots and guests get nothing", () => {
    const b = book();
    const ann = b.add("ann")!;
    const bob = b.add("Bob")!;
    const L = new MatchLog(4);
    L.tick(world([car(), car(), car(), car()]), [kill(0, 1), kill(0, 3), kill(1, 0), kill(3, 1), fire(0), hit(0, 1)]);
    const end: MatchEnd = {
      arena: "stadium",
      winner: 0,
      at: 5000,
      cars: [
        { team: 0, model: "vortex", score: 2 },
        { team: 1, model: "brawler", score: 1 },
        { team: 2, model: "glider", score: 0 },
        { team: 3, model: "inferno", score: 1 },
      ],
    };
    ok(b.record(L, end, [ann, bob, null]), "counted (car 3 is a CPU, car 2 a guest)");
    const A = b.get(ann)!.stats;
    const B = b.get(bob)!.stats;
    eq(A.matches, 1, "ann played");
    eq(A.wins, 1, "ann won");
    eq(B.wins, 0, "bob lost");
    eq(A.kills, 2, "kills include the CPU");
    eq(A.cars.vortex, 1, "car counted");
    eq(A.arenas.stadium, 1, "arena counted");
    eq(A.vs[bob].kills, 1, "ann killed bob once");
    eq(A.vs[bob].deaths, 1, "bob killed ann once");
    eq(A.vs[bob].wins, 1, "a win over bob");
    eq(B.vs[ann].losses, 1, "a loss to ann");
    eq(A.best?.kills, 2, "best match");
    eq(Object.keys(b.data.tags).length, 2, "no tags for CPUs / guests");
    ok(!b.record(L, end, [null, null]), "guests only: not counted");
    eq(b.get(ann)!.stats.matches, 1, "still one match");
  });

  test("tags: a real world's match (CPU-free, two tags) round trips into stats", () => {
    const T0 = defaultTuning();
    T0.rules.killsToWin = 1;
    const w = new World({
      arena: TEST_ARENA,
      players: [
        { team: 0, car: "vortex" },
        { team: 1, car: "brawler" },
      ],
      seed: 3,
      tuning: T0,
    });
    const L = new MatchLog(2);
    for (let i = 0; i < 30; i++) {
      w.step([{ ...IDLE, throttle: 1 }, IDLE]);
      L.tick(w, w.events);
    }
    const at = w.events.length;
    w.kill(w.cars[1], 0, "missile");
    L.tick(w, w.events.slice(at));
    w.step([IDLE, IDLE]);
    L.tick(w, w.events);
    ok(w.over, "the match is over");
    const b = book();
    const ids = [b.add("A1")!, b.add("B2")!];
    b.record(L, { arena: "test", winner: w.over!.team, at: 1, cars: w.cars }, ids);
    const A = b.get(ids[0])!.stats;
    eq(A.wins, 1, "A1 won");
    eq(A.kills, 1, "one kill");
    eq(b.get(ids[1])!.stats.deaths, 1, "B2 died");
    ok(A.dist > 1, "drove somewhere");
  });

  test("tags: derived numbers (K/D, accuracy, favourites)", () => {
    eq(kd({ kills: 6, deaths: 3 }), 2, "K/D");
    eq(kd({ kills: 4, deaths: 0 }), 4, "no deaths: kills");
    eq(accuracy({ kills: 0, shots: 4, hits: 1 }), 0.25, "accuracy");
    eq(accuracy({ kills: 0, shots: 1, hits: 3 }), 1, "splash capped at 100%");
    eq(favourite({ a: 1, b: 3, c: 3 }), "b", "most, ties by key");
    eq(favourite({}), null, "none");
    const s = { weapons: { gatling: { kills: 2, shots: 9, hits: 5 }, missile: { kills: 2, shots: 2, hits: 2 } } };
    eq(favouriteWeapon(s as never), "gatling", "most kills, ties by hits");
  });

  test("tags: names are cleaned, unique, renamed by id and deleted with their records", () => {
    eq(cleanTagName("  kr  ruzic!! "), "KR RUZIC", "upper, keyboard letters, single spaces");
    eq(cleanTagName("abcdefghijklmnop"), "ABCDEFGHIJ", "ten letters");
    const b = book();
    const a = b.add("kris")!;
    eq(b.add("KRIS"), a, "same name, same tag");
    eq(b.add("!!"), null, "empty name");
    const c = b.add("max")!;
    ok(!b.rename(c, "kris"), "can't rename onto another tag");
    ok(b.rename(c, "maxine"), "renamed");
    eq(b.name(c), "MAXINE", "new name, same id");
    b.get(a)!.stats.vs[c] = { matches: 1, kills: 1, deaths: 0, wins: 1, losses: 0 };
    b.setSeats([c, a]);
    b.remove(c);
    ok(!b.get(c), "gone");
    ok(!b.get(a)!.stats.vs[c], "records against it gone");
    eq(b.data.seats[0], null, "its seat is a guest");
    eq(b.data.seats[1], a, "other seat kept");
  });

  test("tags save: survives reloads; bad fields cleaned, missing stats are zero", () => {
    const s = new Mem();
    const b = book(s);
    const id = b.add("ann", defaultPlayer(1))!;
    b.get(id)!.stats.kills = 7;
    b.write();
    const again = book(s);
    eq(again.get(id)?.stats.kills, 7, "kills kept");
    eq(again.get(id)?.setup?.car, defaultPlayer(1).car, "setup kept");
    const d = cleanData({
      tags: {
        x1: { name: "old", last: 5, stats: { kills: 3, weapons: { gatling: { kills: 1 } } } },
        x2: { name: "old", last: 1 },
        "bad id!": { name: "zed" },
        x3: { name: 42 },
        x4: { name: "car", setup: { car: "nope", zones: ["blue"] }, stats: { kills: -4, air: "lots", vs: { zz: {} } } },
      },
      seats: ["x1", "x1", "nobody"],
    });
    eq(Object.keys(d.tags).join(), "x1,x4", "duplicate name, bad id and nameless dropped");
    eq(d.tags.x1.stats.deaths, 0, "missing stat is 0");
    eq(d.tags.x1.stats.weapons.gatling.shots, 0, "missing weapon field is 0");
    eq(d.tags.x4.stats.kills, 0, "negative -> 0");
    eq(d.tags.x4.stats.air, 0, "wrong type -> 0");
    ok(!d.tags.x4.stats.vs.zz, "record vs an unknown tag dropped");
    eq(d.tags.x4.setup?.car, defaultPlayer(0).car, "bad car -> default");
    eq(d.seats.join(), "x1,,,", "a tag sits in one seat; unknown seats are guests");
  });

  test("tags save: migrations run in order and the upgraded save is written back", () => {
    const s = new Mem();
    s.setItem(TAGS_KEY, JSON.stringify({ v: 1, data: { people: [{ who: "ann", k: 4 }] } }));
    const migrations = {
      2: (d: { people: { who: string; k: number }[] }) => ({
        tags: Object.fromEntries(d.people.map((p, i) => [`m${i}`, { name: p.who, kills: p.k }])),
      }),
      3: (d: { tags: Record<string, { name: string; kills: number }> }) => ({
        tags: Object.fromEntries(
          Object.entries(d.tags).map(([k, t]) => [k, { name: t.name, stats: { kills: t.kills } }]),
        ),
      }),
    };
    const b = new TagBook(s, { migrations, version: 3 });
    eq(b.from, 1, "found version 1");
    eq(b.get("m0")?.name, "ANN", "migrated name");
    eq(b.get("m0")?.stats.kills, 4, "migrated stat");
    eq(JSON.parse(s.getItem(TAGS_KEY)!).v, 3, "written back at version 3");
    eq(upgrade({ v: TAGS_VERSION, data: {} }).problem, null, "current version loads");
  });

  test("tags save: corrupt and newer saves are backed up, not lost", () => {
    const s = new Mem();
    s.setItem(TAGS_KEY, "{not json");
    const b = book(s);
    eq(b.problem, "corrupt", "corrupt");
    eq(s.getItem(`${TAGS_KEY}.bak`), "{not json", "backed up");
    eq(b.ids().length, 0, "starts empty");
    const f = new Mem();
    const future = JSON.stringify({
      v: TAGS_VERSION + 5,
      data: { tags: { a: { name: "future", stats: { wins: 2 } } } },
    });
    f.setItem(TAGS_KEY, future);
    const fb = book(f);
    eq(fb.problem, "future", "newer build's save");
    eq(f.getItem(`${TAGS_KEY}.bak`), future, "kept in .bak");
    eq(fb.get("a")?.stats.wins, 2, "loaded best-effort");
    eq(f.getItem(TAGS_KEY), future, "not overwritten on load");
    const broken = new Mem();
    broken.setItem(TAGS_KEY, JSON.stringify({ v: 1, data: { tags: { q: { name: "q" } } } }));
    const throws = new TagBook(broken, {
      migrations: {
        2: () => {
          throw new Error("x");
        },
      },
      version: 2,
    });
    eq(throws.problem, "corrupt", "a failing migration is corrupt, not a crash");
    ok(broken.getItem(`${TAGS_KEY}.bak`), "and backed up");
  });

  test("tags save: export / import round trip and merge", () => {
    const a = book();
    const id = a.add("ann")!;
    a.get(id)!.stats.wins = 3;
    const json = a.export();
    const b = new TagBook(new Mem(), { id: () => "other" });
    b.add("ann");
    const r = b.import(json);
    ok(r.ok, "imported");
    eq(r.added, 1, "one new tag");
    eq(b.get(id)?.stats.wins, 3, "stats came over");
    eq(b.get(id)?.name, "ANN2", "a different tag with the same name gets a number");
    eq(b.get("other")?.name, "ANN", "ours kept");
    eq(b.import("{x").ok, false, "not JSON");
    eq(b.import(JSON.stringify({ kind: "save", v: 1, data: {} })).ok, false, "not a tags file");
    eq(b.import(JSON.stringify({ v: "?" })).error, "BAD FILE", "bad file");
    b.import(json);
    eq(b.ids().length, 2, "importing again replaces by id");
  });

  test("tag entry: list, new tag on the keyboard, taken tags, rename", () => {
    const b = book();
    const ann = b.add("ann")!;
    const bob = b.add("bob")!;
    const e = new TagEntry(b, null, new Set([bob]));
    eq(e.row.id, null, "a guest seat starts on GUEST");
    e.focus = e.rows.findIndex((r) => r.id === bob);
    eq(e.update({ dx: 0, dy: 0, confirm: true, back: false }), null, "bob is taken");
    e.focus = e.rows.findIndex((r) => r.id === ann);
    eq((e.update({ dx: 0, dy: 0, confirm: true, back: false }) as { id: string }).id, ann, "picks ann");
    const n = new TagEntry(b, null, new Set());
    n.focus = n.rows.findIndex((r) => r.id === "+");
    n.update({ dx: 0, dy: 0, confirm: true, back: false });
    eq(n.mode, "type", "NEW TAG opens the keyboard");
    const tap = (k: string) => n.press(KEYS.indexOf(k));
    tap("Z");
    tap("O");
    tap("E");
    eq(n.text, "ZOE", "typed");
    n.update({ dx: 0, dy: 0, confirm: false, back: true });
    eq(n.text, "ZO", "B deletes");
    n.key = 0;
    n.update({ dx: -1, dy: 0, confirm: false, back: false });
    eq(n.key, KEY_COLS - 1, "left wraps");
    n.key = KEYS.indexOf("DEL");
    n.update({ dx: 1, dy: 0, confirm: false, back: false });
    eq(KEYS[n.key], "OK", "steps over the wide DEL");
    const r = n.update({ dx: 0, dy: 0, confirm: false, back: false, start: true }) as { id: string };
    eq(b.name(r.id), "ZO", "Start finishes: a new tag");
    const rn = new TagEntry(b, null, new Set(), { rename: ann });
    eq(rn.text, "ANN", "rename starts from the name");
    rn.text = "BOB";
    eq(rn.update({ dx: 0, dy: 0, confirm: false, back: false, start: true }), null, "can't take bob's name");
    eq(rn.error, "TAKEN", "says why");
    rn.text = "ANNA";
    ok(rn.update({ dx: 0, dy: 0, confirm: false, back: false, start: true }), "renamed");
    eq(b.name(ann), "ANNA", "same id, new name");
  });

  test("handoff: the old host's keys are taken in only where the new host has none", () => {
    const m = new Mem();
    m.setItem(SAVE_KEY, '{"mine":1}');
    const moved = JSON.stringify({ [SAVE_KEY]: '{"old":1}', [TAGS_KEY]: '{"v":1}', other: "x" });
    eq(importMoved(m, moved).join(), TAGS_KEY, "only the tag book is taken");
    eq(m.getItem(SAVE_KEY), '{"mine":1}', "the new host's own save is kept");
    eq(m.getItem(TAGS_KEY), '{"v":1}', "tags moved");
    eq(m.getItem("other"), null, "unknown keys ignored");
    eq(importMoved(new Mem(), "not json").length, 0, "junk ignored");
    eq(importMoved(new Mem(), JSON.stringify({ [TAGS_KEY]: "{broken" })).length, 0, "a broken value ignored");
  });
}
