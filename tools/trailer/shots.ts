// The trailer's shots: where, who, what they do, where the camera is. Runs in the page (director.ts) and is read by
// shoot.ts. `drive` steers the cars and `cam` places the camera at every step; t is film time, T the battle's (they part
// in slow motion). Version 2: the shots the commentator calls (d_ racing, k_ carnage, j_ the jump, b_ the bomb, n_ the mine, u_
// the duel) run on two cars, the champion (88) and the crank's Pip. Names: c_ cold open, t_ title, s_ venues (stages), r_ roster, g_ gags, w_ weapons, m_ modes, z_ stinger.
import type { Cam, Ctx, Lane, P3 } from "./director.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export interface Shot {
  arena: string;
  /** The rest of the address: cars, liveries, rules. */
  q: string;
  /** Seconds of film. */
  secs: number;
  hour?: number | ((t: number) => number);
  /** The battle's speed by film time (1: as played). */
  rate?: (t: number) => number;
  /** Seconds of battle before it, and of the staged part before the film starts. */
  skip?: number;
  pre?: number;
  setup?: (c: Ctx) => void;
  drive?: (c: Ctx) => void;
  /** None: the game's own cameras. */
  cam?: (c: Ctx) => Cam;
  /** Rendered moments a frame; `lens`: the aperture's radius (m), for depth of field. */
  subs?: number;
  lens?: number;
  near?: number;
  /** Upright films: how much wider the lens is. */
  tall?: number;
  hud?: boolean;
  pickups?: boolean;
  bright?: number;
  over?: number;
  viewer?: number;
  /** The car whose engine is heard. */
  follow?: number;
  /** Looks through the battle for the best window. */
  find?: { from: number; until: number; score: (ev: Any[], states: Any[]) => number };
}

const cars = (...c: string[]) => {
  const x = c.map((s) => s.split(":"));
  return (
    `players=1&field=4&kills=999&seed=11&boost=0&cars=${x.map((s) => s[0]).join()}&livery=${x.map((s) => s[1] ?? "special").join()}` +
    `&paint=${x.map((s) => s[2] ?? "").join()}`
  );
};
const L = (x: number, y: number, z: number, yaw: number): Lane => ({ x, y, z, yaw });

/** The story: the champion, and the one who should not be here. */
const CHAMP = "vortex:special",
  PIP = "pip:special4";

// clear lanes (tools/trailer/lanes.ts)
const LANE = {
  stadium: L(-70, 0, -40, 75),
  open: L(-46, 0, -112, 45),
  union: L(-66, 8, 0, 90),
  street: L(-60, 0, -90, 90),
  terrace: L(-72, 16, 66, 90),
  roof: L(-62, 24, 28, 90),
  dungeon: L(-70, 0, -46, 90),
  tundra: L(-75, 0, 75, 90),
  melee: L(-102, 0, 12, 75),
  mezz: L(-96, 6, 60, 90),
  plaza: L(-84, 0, -60, 0),
  atomic: L(-31, 0, -73, 0),
  road: L(-121, 0, 83, 90),
  road2: L(-85, 0, -109, 0),
};
/** The Stadium's lane from its other end. */
const BACK: Lane = L(-46 + Math.SQRT1_2 * 176, 0, -112 + Math.SQRT1_2 * 176, 225);
const ramp = (x: number, y: number, z: number, yaw: number): Lane => {
  const a = (yaw * Math.PI) / 180;
  return L(x - Math.sin(a) * 12, y, z - Math.cos(a) * 12, yaw);
};

/** Full speed, then down to `low` between a and b, held, and back up between c and d. */
const dip =
  (a: number, b: number, low: number, c = 99, d = 100) =>
  (t: number) => {
    const s = (p: number, q: number) => {
      const x = Math.max(0, Math.min(1, (t - p) / (q - p)));
      return x * x * (3 - 2 * x);
    };
    return 1 + (low - 1) * (s(a, b) - s(c, d));
  };
/** A hand on the camera. */
const hand = (c: Ctx, k = 1): P3 => {
  const t = c.t;
  return [
    k * (0.05 * Math.sin(t * 2.3) + 0.03 * Math.sin(t * 5.1 + 1)),
    k * (0.04 * Math.sin(t * 2.9 + 2) + 0.025 * Math.sin(t * 6.3)),
    k * (0.05 * Math.sin(t * 1.9 + 4) + 0.03 * Math.sin(t * 4.7 + 3)),
  ];
};
const plus = (a: { x: number; y: number; z: number }, b: P3): P3 => [a.x + b[0], a.y + b[1], a.z + b[2]];
const xyz = (x: number, y: number, z: number) => ({ x, y, z });

/** One car over a boost ramp, wings out; the camera beside it on a ring that turns. */
const flight = (o: {
  arena: string;
  lane: Lane;
  car: string;
  hour?: number;
  pre: number;
  secs?: number;
  ring: [number, number, number, number];
  up: [number, number];
  fov: number;
  bright?: number;
  rate?: (t: number) => number;
  drive?: "bank";
  v?: number;
}): Shot => ({
  arena: o.arena,
  q: cars(o.car, "vortex:stripes:orange-black-gunmetal", "brawler:special3", "glider:special3"),
  secs: o.secs ?? 3.4,
  hour: o.hour,
  pre: o.pre,
  bright: o.bright,
  rate: o.rate,
  subs: 6,
  setup: (c) => {
    c.away(1, 2, 3);
    c.put(0, o.lane, 0, 0, o.v ?? 22);
  },
  drive: (c) => (o.drive === "bank" ? c.bank(0) : c.fly(0)),
  cam: (c) => {
    const k = c.t / 2.6;
    const [a0, a1, r0, r1] = o.ring;
    const p = c.at(0);
    const a = ((o.lane.yaw + a0 + (a1 - a0) * k) * Math.PI) / 180,
      r = r0 + (r1 - r0) * k;
    const yaw = o.drive === "bank" ? c.yaw(0) - (o.lane.yaw * Math.PI) / 180 : 0;
    return {
      pos: plus(
        {
          x: p.x + Math.sin(a + yaw) * r,
          y: Math.max(0.6, p.y + o.up[0] + (o.up[1] - o.up[0]) * k),
          z: p.z + Math.cos(a + yaw) * r,
        },
        hand(c),
      ),
      look: [p.x, p.y + 0.2, p.z],
      fov: o.fov,
      roll: Math.sin(c.t * 1.3) * 1.5,
    };
  },
});

// ── the roll-call: one slow orbit that never stops, a different car (and place) under it each time
/** car:livery, beats it gets, lane, metres along it, hour, team underglow. */
export const ROSTER: [string, number, keyof typeof LANE, number, number][] = [
  ["vortex:special", 2, "union", 40, 17.75],
  ["brawler:special3", 2, "stadium", 60, 18.5],
  ["apex:special4", 2, "roof", 60, 18.2],
  ["stomper:special", 2, "road", 90, 6.55],
  ["interceptor:special", 2, "street", 50, 18.4],
  ["inferno:special4", 1, "tundra", 90, 17.4],
  ["glider:special4", 1, "plaza", 70, 5.6],
  ["hauler:special4", 1, "road2", 90, 17.6],
  ["monarch:special", 1, "street", 70, 17.6],
  ["sandstorm:special3", 1, "atomic", 60, 6.6],
  ["freighter:special", 1, "dungeon", 60, 0],
  ["cabbie:special3", 1, "stadium", 60, 20],
  [PIP, 1, "melee", 60, 17],
];
/** Degrees the orbit turns a beat, and where it starts. */
export const ORBIT = { from: 24, turn: 18.3 };
const roster = (): Record<string, Shot> => {
  const all: Record<string, Shot> = {};
  let beat = 0;
  for (const [car, beats, lane, s, hour] of ROSTER) {
    const at = beat;
    beat += beats;
    const id = car.split(":")[0];
    const big = { stomper: 1.22, freighter: 1.15, monarch: 1.18, hauler: 1.12, pip: 0.85, sandstorm: 0.9 }[id] ?? 1;
    all[`r_${id}`] = {
      arena:
        {
          union: "downtown",
          street: "downtown",
          terrace: "downtown",
          roof: "hirise",
          road: "roadkill",
          road2: "roadkill",
          mezz: "melee",
        }[lane as string] ?? lane,
      q: `${cars(car, "vortex:none", "vortex:none", "vortex:none")}&teams=1&team=${[1, 0, 2, 3][at % 4]},0,1,2`,
      // (half a beat of handle either side)
      secs: beats * 0.4 + 0.4,
      hour,
      pre: 0.8,
      subs: 10,
      lens: 0.045,
      tall: 1.75,
      bright: 0.55,
      setup: (c) => {
        c.away(1, 2, 3);
        c.put(0, LANE[lane], s, 0, 5);
      },
      drive: (c) => c.hold(0, LANE[lane], 0, 5),
      cam: (c) => {
        const b = at + (c.t - 0.2) / 0.4;
        const p = c.round(0, ORBIT.from + ORBIT.turn * b, 5.7 * big, 0.55 + 0.45 * Math.sin(b * 0.5));
        const q = c.at(0);
        return { pos: p, look: [q.x, q.y + 0.12, q.z], fov: 40, focus: 4.1 * big };
      },
    };
  }
  return all;
};

/** A line of cars past a long lens. */
const parade = (list: string[], secs: number): Shot => ({
  arena: "downtown",
  q: cars(...list),
  secs,
  hour: 17.5,
  pre: 0.6,
  subs: 13,
  bright: 0.55,
  setup: (c) => list.forEach((_, i) => c.put(i, LANE.street, 20 - i * 7.6, i % 2 ? 0.7 : -0.7, 15)),
  drive: (c) => list.forEach((_, i) => c.hold(i, LANE.street, i % 2 ? 0.7 : -0.7, 15)),
  cam: (c) => {
    // (a dolly that goes with them, slower than they do)
    const s = 33 + c.t * 4;
    return {
      pos: plus(c.on(LANE.street, s + 5, 6.4, 0.85), hand(c, 0.5)),
      look: plus(c.on(LANE.street, s - 3, 0, 0.9), [0, 0, 0]),
      fov: 44,
    };
  },
});

/** Two cars or more down a lane, one shooting. */
const chase = (o: {
  arena: string;
  lane: Lane;
  list: string[];
  hour?: number;
  weapon: string;
  secs: number;
  v?: number;
  /** [metres along, off] of each car. */
  grid: [number, number][];
  fire: (c: Ctx) => boolean;
  hp?: number;
  drive?: (c: Ctx) => void;
  cam: (c: Ctx) => Cam;
  rate?: (t: number) => number;
  bright?: number;
  pre?: number;
  subs?: number;
  weave?: number;
}): Shot => ({
  arena: o.arena,
  q: cars(...o.list),
  secs: o.secs,
  hour: o.hour,
  rate: o.rate,
  bright: o.bright ?? 0.5,
  pre: o.pre ?? 0.5,
  subs: o.subs ?? 6,
  setup: (c) => {
    o.list.forEach((_, i) => {
      const g = o.grid[i];
      if (g) c.put(i, o.lane, g[0], g[1], o.v ?? 24);
      else c.away(i);
    });
    c.arm(0, o.weapon);
    if (o.hp) c.car(1).hp = o.hp;
  },
  drive: (c) => {
    o.list.forEach((_, i) => {
      const g = o.grid[i];
      if (!g || !c.car(i).alive) return;
      const off = g[1] + (i === 1 ? (o.weave ?? 0) * Math.sin(c.T * 3) : 0);
      c.hold(i, o.lane, off, o.v ?? 24, i === 0 ? { fire: o.fire(c) } : {});
    });
    o.drive?.(c);
  },
  cam: o.cam,
});

const lamps = (
  car: string,
  lane: keyof typeof LANE,
  arena: string,
  s: number,
  hour: number,
  a: [number, number],
): Shot => ({
  arena,
  q: cars(car, "vortex:none", "vortex:none", "vortex:none"),
  secs: 1.6,
  hour,
  pre: 0.8,
  subs: 14,
  lens: 0.013,
  tall: 1.5,
  near: 0.05,
  bright: 0.4,
  setup: (c) => {
    c.away(1, 2, 3);
    c.put(0, LANE[lane], s, 0, 2.5);
  },
  drive: (c) => c.hold(0, LANE[lane], 0, 2.5),
  cam: (c) => {
    const k = c.t / 1.6;
    const p = c.by(0, a[0] + (a[1] - a[0]) * k, 0.18, 3.7 - 0.35 * k);
    const q = c.by(0, 0.62, 0.02, 1.9);
    return { pos: p, look: q, fov: 27 };
  },
});

/** Four cars that have no business together, two by two and nose to tail; `end`: it goes wrong all at once. */
const racing = (secs: number, pre: number, cam: (c: Ctx) => Cam, end = false): Shot => ({
  arena: "roadkill",
  q: cars("vortex:special4", "interceptor:special", "freighter:special3", "freighter:special2"),
  secs,
  hour: 18.05,
  pre,
  subs: 7,
  bright: 0.45,
  rate: end ? dip(0.75, 1.1, 0.4, 3, 3.6) : undefined,
  setup: (c) =>
    [
      [37, 1.75],
      [32.5, -1.75],
      [26, 1.75],
      [22.5, -1.75],
    ].forEach(([s, o], i) => c.put(i, LANE.road, s, o, 24)),
  drive: (c) => {
    [1.75, -1.75, 1.75, -1.75].forEach((o, i) => c.car(i).alive && c.hold(i, LANE.road, o, 24));
    if (!end) return;
    // the police car leans on the getaway car; the vans have nowhere to go
    if (c.t > 0.1 && c.car(1).alive) c.hold(1, LANE.road, 2.6, 27);
    c.once("spin", c.t > 0.42, () => {
      const b = c.car(0).body;
      b.w = { x: 0, y: 5, z: 0 };
      b.vel.x *= 0.45;
      b.knockT = 1.5;
    });
    c.once("k0", c.t > 0.5, () => c.kill(0, 1, "crash"));
    c.once("k1", c.t > 0.62, () => {
      Object.assign(c.car(1).body, { knockT: 2, w: { x: 5, y: 1, z: -5 } });
      c.car(1).body.vel.y = 7;
      c.kill(1, 2, "crash");
    });
    c.once("k2", c.t > 0.85, () => {
      Object.assign(c.car(2).body, { knockT: 2, w: { x: -3, y: 2, z: -4 } });
      c.car(2).body.vel.y = 9;
      c.kill(2, 3, "crash");
    });
    c.once("k3", c.t > 1.25, () => {
      Object.assign(c.car(3).body, { knockT: 2, w: { x: 4, y: -2, z: 5 } });
      c.car(3).body.vel.y = 8;
      c.kill(3, 2, "crash");
    });
  },
  cam,
});
/** The Pip over Union Square, roof to roof, no wings: 3.3 s in the air and down on its wheels. */
const jump = (secs: number, pre: number, rate: (t: number) => number, cam: (c: Ctx) => Cam): Shot => ({
  arena: "downtown",
  q: cars(PIP, "vortex:none", "vortex:none", "vortex:none"),
  secs,
  hour: 17.5,
  pre,
  subs: 7,
  bright: 0.6,
  rate,
  setup: (c) => {
    c.away(1, 2, 3);
    c.put(0, L(-60.6, 16, -12, 90), 0, 0, 22);
  },
  drive: (c) => (c.at(0).x > 45 ? c.aim(0, 90, 12) : c.cmd(0, { throttle: 1 })),
  cam,
});
/** The Pip leaves one at `at` metres on HIRISE's roof; the newlyweds find it. */
const mine = (secs: number, pre: number, at: number, rate: (t: number) => number, cam: (c: Ctx) => Cam): Shot => ({
  arena: "hirise",
  q: cars(PIP, "monarch:special4", "vortex:none", "vortex:none"),
  secs,
  hour: 18.12,
  pre,
  subs: 7,
  bright: 0.65,
  rate,
  setup: (c) => {
    c.away(2, 3);
    c.put(0, LANE.roof, at - 1, 0, 9);
    c.put(1, LANE.roof, at - 57, 0, 20);
    c.arm(0, "mine", 1);
    c.mem.t0 = c.w.time;
  },
  drive: (c) => {
    const t = c.w.time - c.mem.t0;
    c.hold(0, LANE.roof, t > 0.9 ? 6 : 0, 26, { fire: t > 0.3 && t < 0.45 });
    if (!c.car(1).alive) return;
    c.hold(1, LANE.roof, 0, 26);
    const m = c.w.mines[0];
    if (!m || c.at(1).x < m.pos.x - 6.5) return;
    // (the mine's own blast, but the wreck is thrown clear of the smoke, end over end: it flies as it was going when it died)
    const b = c.car(1).body;
    b.vel = { x: 15, y: 9.5, z: 3 };
    b.w = { x: 1.5, y: 1, z: -7 };
    c.w.mines.length = 0;
    c.boom(c.on({ ...LANE.roof, x: m.pos.x, z: m.pos.z }, 0, 0, 0.2), "mine", 7);
    c.kill(1, 0, "mine");
  },
  cam,
});
/** Down the middle of the Stadium at each other: the champion, and the Pip with the ram on. */
const duel = (secs: number, pre: number, rate: (t: number) => number, cam: (c: Ctx) => Cam): Shot => ({
  arena: "stadium",
  q: cars(PIP, CHAMP, "vortex:none", "vortex:none"),
  secs,
  hour: 18.45,
  pre,
  subs: 8,
  bright: 0.35,
  rate,
  setup: (c) => {
    c.away(2, 3);
    c.put(0, LANE.open, 24, 0, 32);
    c.put(1, BACK, 24, 0, 32);
    c.arm(0, "ram");
  },
  drive: (c) => {
    c.hold(0, LANE.open, 0, c.car(1).alive ? 34 : 24);
    if (c.car(1).alive) ((c.car(1).hp = 1), c.hold(1, BACK, 0, 34));
    else
      c.once("through", true, () => {
        // (the Pip comes out of the other side, the champion goes over it)
        const a = LANE.open.yaw * (Math.PI / 180);
        c.car(0).body.vel = { x: Math.sin(a) * 22, y: 0, z: Math.cos(a) * 22 };
        c.car(0).body.w = { x: 0, y: 0, z: 0 };
        c.car(1).body.vel = { x: -Math.sin(a) * 4 + 3, y: 11, z: -Math.cos(a) * 4 - 3 };
        c.car(1).body.w = { x: 5, y: 2, z: 5 };
      });
  },
  cam,
});

const ALL = "&weapons=gatling,grenade,missile,mine,plasma,rocket,ram,sonic";
const kills = (ev: Any[]) => ev.filter((e) => e.type === "kill").length;
/** All four in the fight: nobody a wreck for long, everybody moving, one or two going off. */
const four = (ev: Any[], st: Any[]) =>
  [0, 6, 9, 6, 0, -8][Math.min(5, kills(ev))] +
  Math.min(14, ev.filter((e) => e.type === "fire").length) * 0.7 +
  Math.min(8, ev.filter((e) => e.type === "explode").length) -
  st.reduce(
    (a, s) => a + s.cars.filter((x: Any) => !x.alive).length * 2 + s.cars.filter((x: Any) => x.alive && x.v < 8).length,
    0,
  ) *
    (9 / Math.max(1, st.length));
const busy = (ev: Any[], st: Any[], views: number) =>
  Math.min(4, kills(ev)) * 6 +
  Math.min(12, ev.filter((e) => e.type === "fire").length) * 0.6 +
  Math.min(8, ev.filter((e) => e.type === "explode").length) * 1.5 +
  Math.min(6, ev.filter((e) => e.type === "crash" && e.speed > 8).length) -
  st.reduce((a, s) => a + s.cars.slice(0, views).filter((x: Any) => x.v < 6 || !x.alive).length, 0) *
    (6 / Math.max(1, st.length));

export const SHOTS: Record<string, Shot> = {
  // ── cold open
  c_downtown: {
    arena: "downtown",
    q: cars("cabbie:special", "monarch:special", "vortex:special2", "brawler:special2") + "&watch",
    secs: 4,
    skip: 4,
    hour: (t) => 17.0 + t * 0.42,
    subs: 4,
    bright: 0.8,
    cam: (c) => {
      const k = c.ease(-1, 5);
      return { pos: c.mix([-38, 34, 104], [-14, 25, 84], k), look: c.mix([-2, 25, 0], [4, 21, 0], k), fov: 50 };
    },
  },
  c_tundra: {
    arena: "tundra",
    q: cars("sandstorm:special3", "hauler:special2", "stomper:special4", "pip:special3") + "&watch",
    secs: 4,
    skip: 4,
    hour: 0.4,
    subs: 4,
    bright: 1,
    cam: (c) => {
      const k = c.ease(-0.5, 4.6);
      return { pos: c.mix([-46, 1.6, -20], [-40, 13, -34], k), look: c.mix([-12, 7, 30], [2, 26, 40], k), fov: 62 };
    },
  },
  c_stadium: {
    arena: "stadium",
    q: cars(PIP, CHAMP, "inferno:special4", "apex:special4"),
    secs: 4,
    hour: (t) => 17.9 + t * 0.16,
    subs: 6,
    bright: 0.05,
    setup: (c) => [-6, -2, 2, 6].forEach((o, i) => c.put(i, LANE.stadium, 32 + Math.abs(o) * 0.5, o, 0)),
    drive: (c) => [0, 1, 2, 3].forEach((i) => c.cmd(i, { handbrake: true })),
    cam: (c) => {
      const k = c.ease(-0.5, 4.4);
      return {
        pos: c.on(LANE.stadium, 45 - k * 2.5, 7 - 9 * k, 0.55 + 0.9 * k),
        look: c.on(LANE.stadium, 30, 0, 3.2 + k),
        fov: 50,
      };
    },
  },
  c_lamp1: lamps(CHAMP, "union", "downtown", 40, 18.6, [1.0, 2.1]),
  c_lamp2: lamps(PIP, "street", "downtown", 50, 18.8, [0.2, 1.6]),
  c_lamp3: lamps("inferno:special2", "stadium", "stadium", 60, 20, [1.7, 0.5]),
  c_wheel: {
    arena: "stadium",
    q: cars(PIP, "vortex:none", "vortex:none", "vortex:none"),
    secs: 1.8,
    hour: 18.6,
    pre: 0.4,
    subs: 8,
    near: 0.05,
    bright: 0.5,
    setup: (c) => {
      c.away(1, 2, 3);
      c.put(0, LANE.stadium, 40, 0, 0);
    },
    drive: (c) => c.cmd(0, c.t > 0.35 ? { throttle: 1 } : { throttle: 1, handbrake: true, brake: 1 }),
    cam: (c) => ({
      pos: c.on(LANE.stadium, 36.6, 2.6, 0.38),
      look: c.on(LANE.stadium, 39.4 + c.ease(0.3, 1.8) * 6, 0.9, 0.55),
      fov: 42,
    }),
  },

  // ── title: four abreast at the lens, the Stadium going up behind them
  t_charge: {
    arena: "stadium",
    q: cars(CHAMP, PIP, "inferno:special4", "stomper:special4"),
    secs: 4.2,
    hour: 18.2,
    pre: 0.8,
    subs: 9,
    bright: -0.55,
    rate: dip(0.62, 0.98, 0.17, 3.0, 3.3),
    setup: (c) => [-1.7, 1.7, -5.2, 5.2].forEach((o, i) => c.put(i, LANE.stadium, i > 1 ? 4 : 8, o, 26)),
    drive: (c) => {
      [-1.7, 1.7, -5.2, 5.2].forEach((o, i) => c.hold(i, LANE.stadium, o, 30));
      [0.02, 0.22, 0.42, 0.62, 0.85].forEach((t, k) =>
        c.once(`b${k}`, c.t > t, () =>
          c.boom(c.on(LANE.stadium, 2 + k * 9, (k % 2 ? 1 : -1) * (7.5 + (k % 3)), 0.6), "car", 9),
        ),
      );
    },
    cam: (c) => ({
      pos: plus(c.on(LANE.stadium, 69 - c.t * 0.5, 0.1, 0.6), hand(c, 0.6)),
      look: c.on(LANE.stadium, 40, 0, 3.4),
      fov: 46,
    }),
  },

  // ── venues
  s_hirise: flight({
    arena: "hirise",
    lane: ramp(32, 24, 7, -90),
    car: "cabbie:special4",
    hour: 17.75,
    pre: 2.3,
    ring: [70, 20, 8.5, 10.5],
    up: [-1, 2.4],
    fov: 62,
    bright: 0.6,
  }),
  s_hirise2: {
    arena: "hirise",
    q: cars("vortex:special2", "cabbie:special", "apex:special2", "pip:special") + "&watch",
    secs: 3,
    skip: 6,
    hour: (t) => 17.6 + t * 0.35,
    subs: 4,
    bright: 0.5,
    cam: (c) => {
      const a = 3.35 + c.t * 0.12;
      return { pos: [Math.sin(a) * 96, 41 - c.t * 1.5, Math.cos(a) * 96], look: [0, 17, 0], fov: 50 };
    },
  },
  s_roadkill: flight({
    arena: "roadkill",
    lane: ramp(-76, 0, 34, 180),
    car: "hauler:special4",
    hour: 6.75,
    pre: 2.2,
    ring: [-60, -15, 9, 11],
    up: [-1.6, 1.2],
    fov: 60,
    bright: 0.4,
  }),
  s_atomic: flight({
    arena: "atomic",
    lane: L(104, 0.3, -30, 14),
    car: CHAMP,
    hour: 17.9,
    pre: 1.7,
    ring: [-165, -115, 6.5, 8],
    up: [0.6, -0.6],
    fov: 66,
    bright: 0.6,
    drive: "bank",
    v: 36,
  }),
  // (over the lawn, under the vines)
  s_plaza: chase({
    arena: "plaza",
    lane: L(-52, 5, -22, 90),
    list: [PIP, "monarch:special4", "sandstorm:special2", "cabbie:special4"],
    hour: 16.9,
    weapon: "pea",
    secs: 3.2,
    v: 26,
    grid: [
      [2, 2],
      [13, -2],
      [23, 2],
      [33, -1],
    ],
    fire: () => false,
    pre: 0.6,
    bright: 0.35,
    cam: (c) => ({ pos: plus(xyz(18.5 + c.t * 2.5, 6.1, -36), hand(c, 1)), look: [38, 6.5, -14], fov: 54 }),
  }),
  s_melee: flight({
    arena: "melee",
    lane: ramp(-17, 0, 24, 90),
    car: "brawler:special4",
    hour: 6.8,
    pre: 2.1,
    ring: [60, 15, 9, 10],
    up: [-0.4, 1.8],
    fov: 62,
    bright: 0.5,
  }),
  s_dungeon: flight({
    arena: "dungeon",
    lane: ramp(22, 0, 31, 180),
    car: "hauler:special2",
    pre: 1.6,
    ring: [55, 10, 8, 9],
    up: [-2.4, 0],
    fov: 62,
    bright: 1,
  }),
  s_downtown: flight({
    arena: "downtown",
    lane: ramp(-48.6, 16, -12, 90),
    car: "cabbie:special",
    hour: 17.45,
    pre: 2.2,
    ring: [-120, -170, 10, 8.5],
    up: [-1.5, 1.8],
    fov: 62,
    bright: 0.5,
  }),
  s_tundra: flight({
    arena: "tundra",
    lane: ramp(-36, 0, -44, 0),
    car: "sandstorm:special3",
    hour: 7.4,
    pre: 2.2,
    ring: [-80, -30, 9, 10.5],
    up: [-1.5, 1.5],
    fov: 62,
    bright: 0.2,
  }),

  // ── the hang
  m_hoop: {
    arena: "stadium",
    q: cars("vortex:special4", "brawler:special3", "glider:special3", "inferno:special2"),
    secs: 5.4,
    hour: 19,
    pre: 0.75,
    subs: 7,
    bright: 0.6,
    rate: dip(0.15, 0.7, 0.16, 4.3, 4.8),
    pickups: true,
    setup: (c) => {
      c.away(1, 2, 3);
      c.put(0, L(0, 2.5, -32, 0), 0, 0, 28);
      c.car(0).body.vel.y = 3.4;
    },
    drive: (c) => {
      const air = c.car(0).body.airTime > 0.25;
      c.cmd(0, { throttle: 1, wings: air });
    },
    cam: (c) => {
      const p = c.at(0);
      const k = c.ease(0, 5);
      return {
        pos: plus({ x: 6.5 - 4.2 * k, y: p.y - 0.5 - 1.1 * k, z: p.z + 9.5 - 4 * k }, hand(c, 0.4)),
        look: [p.x, p.y + 0.4, p.z + 1],
        fov: 46,
        roll: -4 + 8 * k,
      };
    },
  },
  m_bomb: {
    arena: "melee",
    q: cars("pip:special4", "stomper:special3", "vortex:special", "cabbie:special4") + "&bomb=1",
    secs: 3.6,
    skip: 5.3,
    hour: 17.2,
    pre: 1,
    subs: 10,
    lens: 0.04,
    bright: 0.5,
    setup: (c) => {
      c.away(1, 2, 3);
      c.put(0, LANE.melee, 60, 0, 0);
      const B = c.w.match.bomb;
      if (B) ((B.car = 0), (B.fuseAt = c.w.time + 4.2));
    },
    drive: (c) => c.cmd(0, { handbrake: true }),
    cam: (c) => {
      const k = c.ease(0, 3.6);
      return { pos: c.round(0, 28 - 20 * k, 6.4 - 2.6 * k, 0.9 + 0.5 * k), look: c.by(0, 0, 0.75, 0.2), fov: 36 };
    },
  },

  // ── weapons
  w_gatling: chase({
    arena: "downtown",
    lane: LANE.terrace,
    list: ["interceptor:special", "vortex:special4"],
    hour: 17.45,
    weapon: "gatling",
    secs: 2.6,
    v: 27,
    grid: [
      [0, 0],
      [17, 0.5],
    ],
    weave: 2.4,
    fire: () => true,
    pre: 0.9,
    cam: (c) => ({ pos: plus(c.by(0, 2.1, 0.55, 4.6, 90), hand(c, 1.4)), look: c.by(0, -0.6, 0.75, -2, 90), fov: 58 }),
  }),
  w_gatling2: chase({
    arena: "downtown",
    lane: LANE.terrace,
    list: ["interceptor:special", "vortex:special4"],
    hour: 17.45,
    weapon: "gatling",
    secs: 2.6,
    v: 27,
    grid: [
      [0, 0],
      [15, 0.5],
    ],
    weave: 2.4,
    fire: () => true,
    pre: 0.9,
    cam: (c) => ({
      pos: plus(c.by(0, -1.7, 1.25, -3.6, 90), hand(c, 1.4)),
      look: c.damp("l", c.by(1, 0, 0.3, 0), 8),
      fov: 50,
    }),
  }),
  w_rocket: chase({
    arena: "roadkill",
    lane: LANE.road,
    list: [CHAMP, "monarch:special2"],
    hour: 17.5,
    weapon: "rocket",
    secs: 5,
    v: 24,
    grid: [
      [0, 0],
      [46, 0],
    ],
    fire: (c) => c.t > 0.35 && c.t < 0.5,
    hp: 1,
    subs: 7,
    rate: dip(0.45, 0.6, 0.5, 9, 10),
    cam: (c) => {
      const r = c.round1(0);
      const m = c.mem;
      if (r) {
        const v = Math.hypot(r.vel.x, r.vel.y, r.vel.z) || 1;
        m.d = [r.vel.x / v, r.vel.y / v, r.vel.z / v];
        m.eye = [r.pos.x - m.d[0] * 2.6 + m.d[2] * 0.55, r.pos.y + 0.42, r.pos.z - m.d[2] * 2.6 - m.d[0] * 0.55];
      }
      const V = c.at(1).constructor as Any;
      const want = m.eye ? new V(...m.eye) : c.by(0, 0.8, 1.7, -4.2);
      const p = m.eye && !r ? c.damp("p", want, 3) : c.damp("p", want, m.eye ? 26 : 30);
      return {
        pos: plus(p, hand(c, r ? 0.6 : 1)),
        look: c.damp("l", c.at(1), 16),
        fov: m.eye ? 62 : 54,
        roll: r ? Math.sin(c.t * 9) * 2 : 0,
      };
    },
  }),
  w_missile: chase({
    arena: "tundra",
    lane: LANE.tundra,
    list: [CHAMP, "sandstorm:special4", "apex:special4"],
    hour: 17.35,
    weapon: "missile",
    secs: 3.6,
    v: 31,
    grid: [
      [0, 0],
      [38, 1],
      [4, -4],
    ],
    weave: 2.5,
    fire: (c) => c.t < 1.6,
    hp: 80,
    subs: 7,
    drive: (c) => {
      c.once("arm2", true, () => c.arm(2, "missile"));
      c.hold(2, LANE.tundra, -4, 31, { fire: c.t < 1.6 });
      if (c.t > 0.7) c.once("hp", true, () => (c.car(1).hp = 30));
    },
    rate: dip(0.9, 1.15, 0.3, 9, 10),
    cam: (c) => ({
      pos: plus(c.damp("p", c.by(1, 2.6, 0.7, 7.5, 90), 9), hand(c, 1)),
      look: c.damp("l", c.by(1, 0, 0.7, -5, 90), 9),
      fov: 46,
    }),
  }),
  w_plasma: chase({
    arena: "dungeon",
    lane: LANE.dungeon,
    list: ["glider:special2", "monarch:special3"],
    weapon: "plasma",
    secs: 3,
    v: 24,
    grid: [
      [0, 0],
      [24, 0.4],
    ],
    fire: (c) => c.t > 0.25,
    hp: 90,
    weave: 1.6,
    bright: 0.7,
    rate: dip(0.6, 0.8, 0.4, 9, 10),
    cam: (c) => ({ pos: plus(c.by(1, 5.4, 0.6, 5, 90), hand(c, 1)), look: c.by(0, 0, 0.6, 12, 90), fov: 50 }),
  }),
  w_grenade: chase({
    arena: "plaza",
    lane: LANE.plaza,
    list: [PIP, "freighter:special4", "inferno:special3", "cabbie:special3"],
    hour: 6.2,
    weapon: "grenade",
    secs: 3.2,
    v: 20,
    grid: [
      [0, 0],
      [34, -2],
      [41, 3],
      [48, -1],
    ],
    fire: (c) => c.t < 2,
    hp: 40,
    subs: 6,
    rate: dip(1.1, 1.4, 0.4, 9, 10),
    drive: (c) => c.once("hp", true, () => [2, 3].forEach((i) => (c.car(i).hp = 60))),
    cam: (c) => ({
      pos: plus(c.on(LANE.plaza, 62 + c.t * 9, 7, 0.7), hand(c, 1.2)),
      look: c.damp("l", c.by(1, 0, 1, 0), 7),
      fov: 48,
    }),
  }),
  w_sonic: {
    arena: "stadium",
    q: cars("stomper:special", "cabbie:special", "pip:special", "sandstorm:special"),
    secs: 3.2,
    hour: 18.7,
    pre: 0.5,
    subs: 6,
    bright: 0.05,
    rate: dip(0.5, 0.75, 0.28, 2.6, 3),
    setup: (c) => {
      const l = LANE.stadium;
      c.put(0, l, 32, 0, 8);
      c.put(1, l, 40, 4, 14, 200);
      c.put(2, l, 25, -4.5, 16, 30);
      c.put(3, l, 35, -7, 14, 90);
      c.arm(0, "sonic");
    },
    drive: (c) => {
      c.hold(0, LANE.stadium, 0, 10, { fire: c.t > 0.45 });
      [1, 2, 3].forEach((i) => c.cmd(i, { throttle: 0.4 }));
    },
    cam: (c) => ({
      pos: plus(c.on(LANE.stadium, 54 - c.t * 0.6, 3.5, 1.2 + c.t * 0.9), hand(c, 1)),
      look: c.on(LANE.stadium, 34, 0, 3),
      fov: 56,
    }),
  },
  w_mine: chase({
    arena: "hirise",
    lane: LANE.roof,
    list: ["pip:special4", "interceptor:special2"],
    hour: 18.1,
    weapon: "mine",
    secs: 3.2,
    v: 24,
    grid: [
      [30, 0],
      [4, 0],
    ],
    fire: (c) => c.t > 0.02 && c.t < 0.2,
    hp: 1,
    pre: 0.35,
    subs: 7,
    bright: 0.65,
    rate: dip(0.8, 0.98, 0.2, 2.6, 3),
    cam: (c) => ({
      pos: plus(c.on(LANE.roof, 45, -1.9, 0.42), hand(c, 0.5)),
      look: c.on(LANE.roof, 34, 0.4, 0.7 + c.ease(0.85, 2) * 2.2),
      fov: 60,
    }),
  }),
  w_ram: {
    arena: "downtown",
    q: cars("brawler:special", "cabbie:special2", "vortex:none", "vortex:none"),
    secs: 3,
    hour: 17.5,
    pre: 0.35,
    subs: 7,
    bright: 0.5,
    rate: dip(0.72, 0.86, 0.14, 2.2, 2.7),
    setup: (c) => {
      c.away(2, 3);
      // (they meet at 40 m, 1.2 s after they are put down)
      c.put(1, LANE.union, 40 - 15 * 1.2, 0, 15);
      c.put(0, LANE.union, 40, 34 * 1.2 - 2.6 - 12, 24, -90);
      c.arm(0, "ram");
      c.car(1).hp = 1;
    },
    drive: (c) => {
      c.aim(0, LANE.union.yaw - 90, 40);
      if (c.car(1).alive) c.hold(1, LANE.union, 0, 15);
    },
    cam: (c) => ({
      pos: plus(c.on(LANE.union, 50.5 - c.t * 0.5, -3.4, 0.6), hand(c, 1)),
      look: c.on(LANE.union, 40, 1.5, 1),
      fov: 50,
    }),
  },
  w_wreck: chase({
    arena: "stadium",
    lane: LANE.stadium,
    list: ["brawler:special2", "inferno:special3"],
    hour: 18.6,
    weapon: "rocket",
    secs: 3.4,
    v: 20,
    grid: [
      [-4, 2],
      [20, 0],
    ],
    fire: (c) => c.t < 0.2,
    hp: 1,
    subs: 7,
    rate: dip(0.62, 0.8, 0.2, 2.8, 3.2),
    cam: (c) => {
      const a = 1.0 + c.t * 0.22;
      const p = c.damp("p", c.at(1), c.car(1).alive ? 40 : 5);
      return {
        pos: plus({ x: p.x + Math.cos(a) * 8, y: 0.9, z: p.z - Math.sin(a) * 8 }, hand(c, 0.8)),
        look: [p.x, p.y + 0.9, p.z],
        fov: 52,
      };
    },
  }),
  w_respawn: {
    arena: "roadkill",
    q: cars("vortex:special", "hauler:special", "stomper:special", "apex:special") + "&watch",
    secs: 5,
    skip: 9,
    hour: 17.4,
    subs: 5,
    bright: 0.45,
    drive: (c) => c.once("k", c.t > 0.5, () => c.kill(0, 1, "rocket")),
  },
  w_pack: chase({
    arena: "roadkill",
    lane: LANE.road2,
    list: ["stomper:special", "vortex:special", "hauler:special4", "apex:special"],
    hour: 17.55,
    weapon: "gatling",
    secs: 2.6,
    v: 30,
    grid: [
      [0, -3],
      [9, 2],
      [16, -1.5],
      [23, 3],
    ],
    fire: () => true,
    subs: 7,
    drive: (c) => {
      c.once("a", true, () => (c.arm(1, "rocket"), c.arm(2, "mine")));
      if (c.t > 0.8) c.hold(1, LANE.road2, 2, 30, { fire: true });
    },
    cam: (c) => ({ pos: plus(c.on(LANE.road2, 74, 3.4, 0.5), hand(c, 1.5)), look: c.damp("l", c.at(3), 14), fov: 34 }),
  }),
  w_bumper: chase({
    arena: "dungeon",
    lane: LANE.dungeon,
    list: ["hauler:special2", "freighter:special3"],
    weapon: "ram",
    secs: 2.4,
    v: 34,
    grid: [
      [0, 0],
      [22, 0],
    ],
    fire: () => false,
    hp: 1,
    bright: 0.7,
    drive: (c) => {
      if (c.car(1).alive) c.hold(1, LANE.dungeon, 0, 13);
      c.hold(0, LANE.dungeon, 0, 40);
    },
    rate: dip(0.85, 0.95, 0.3, 9, 10),
    cam: (c) => ({ pos: plus(c.by(0, 3.1, 0.45, 0.6, 90), hand(c, 0.8)), look: c.by(0, -0.6, 0.7, 6.5, 90), fov: 62 }),
  }),

  // ── rules and couch: the game as it is played
  m_lava: {
    arena: "tundra",
    q: cars("inferno:special", "brawler:special3", "freighter:special2", "vortex:special") + "&rules=lava&watch",
    secs: 3,
    skip: 30.4,
    hour: 17.7,
    subs: 5,
    bright: 0.5,
    setup: (c) => {
      const l = ramp(-36, 0, -44, 0);
      c.put(0, l, 0, 0, 22);
    },
    pre: 1.1,
    drive: (c) => c.fly(0),
    cam: (c) => {
      const p = c.at(0);
      return {
        pos: plus({ x: p.x + 8 - c.t * 2, y: p.y + 2.6, z: p.z - 7 + c.t }, hand(c)),
        look: [p.x, p.y - 0.6, p.z + 3],
        fov: 64,
      };
    },
  },
  m_ring: {
    arena: "stadium",
    q:
      cars("vortex:special", "brawler:special3", "glider:special3", "inferno:special2") +
      "&rules=survivor&time=1&lives=9&watch",
    secs: 3,
    skip: 42,
    hour: 18.5,
    subs: 5,
    bright: 0.5,
    cam: (c) => ({ pos: [70 - c.t * 3, 26 - c.t * 2, 62], look: [0, 4, 0], fov: 52 }),
  },
  m_gun: {
    arena: "downtown",
    q:
      cars("vortex:special2", "stomper:special3", "freighter:special2", "interceptor:special4") +
      "&rules=gungame&watch",
    secs: 3,
    hour: 17.4,
    subs: 4,
    hud: true,
    pickups: true,
    bright: 0.5,
    find: {
      from: 6,
      until: 60,
      score: (ev, st) =>
        busy(ev, st, 1) + ev.filter((e) => e.type === "kill" && e.killer === 0 && e.t > 0.6 && e.t < 2).length * 20,
    },
  },
  m_split1: {
    arena: "stadium",
    q:
      cars("vortex:stripes:orange-black-gunmetal", "brawler:special3", "glider:special3", "inferno:special2").replace(
        "players=1",
        "players=4",
      ) + `&watch&rules=chaos&bomb=0&meteors=off&roulette=0${ALL}`,
    secs: 4,
    hour: 17.8,
    subs: 4,
    hud: true,
    pickups: true,
    bright: 0.4,
    find: { from: 8, until: 110, score: four },
  },
  m_split2: {
    arena: "roadkill",
    q:
      cars("interceptor:special", "freighter:special2", "hauler:special2", "pip:special4").replace(
        "players=1",
        "players=4",
      ) + `&watch&rules=chaos&bomb=0&meteors=off&roulette=0${ALL}`,
    secs: 3,
    hour: 7,
    subs: 4,
    hud: true,
    pickups: true,
    bright: 0.4,
    find: { from: 8, until: 110, score: four },
  },

  // ── "Good clean racing, this." four cars two by two past the PULSE station, and then not
  d_front: {
    ...racing(3, 0.7, (c) => ({
      pos: plus(c.on(LANE.road, 104, 0.4, 1.1), hand(c, 0.5)),
      look: c.on(LANE.road, 40, 0, 1),
      fov: 17,
    })),
    bright: 0.05,
  },
  d_side: racing(3, 0.2, (c) => {
    const p = c.at(0).add(c.at(3)).multiplyScalar(0.5);
    return {
      pos: plus(xyz(p.x + 4, 1.5, LANE.road.z + 10), hand(c, 0.8)),
      look: [p.x - 0.5, 1.7, LANE.road.z],
      fov: 50,
    };
  }),
  d_over: racing(3, 0.9, (c) => {
    const p = c.at(2).add(c.at(3)).multiplyScalar(0.5);
    return {
      pos: plus(xyz(p.x - 11 + c.t * 1.5, 5.4 - c.t * 0.7, LANE.road.z + 1.5), hand(c, 1)),
      look: [p.x + 12, 0.8, LANE.road.z],
      fov: 52,
    };
  }),
  k_side: racing(
    4,
    0.7,
    (c) => ({
      pos: plus(c.on(LANE.road, 62 + c.t * 3, -8.5, 1), hand(c, 1)),
      look: c.on(LANE.road, 52 + c.t * 6, 0, 1.6),
      fov: 58,
    }),
    true,
  ),
  k_front: racing(
    4,
    0.7,
    (c) => ({ pos: plus(c.on(LANE.road, 88, 1.5, 0.7), hand(c, 1.2)), look: c.on(LANE.road, 55, 0, 1.6), fov: 34 }),
    true,
  ),

  // ── "That's not enough speed." roof to roof over Union Square
  j_run: jump(
    2.6,
    0.02,
    () => 0.62,
    (c) => ({
      pos: plus(c.by(0, 1.5, 1.9 - c.t * 0.2, -5.6, 90), hand(c, 0.8)),
      look: c.by(0, -0.6, 0.9, 16, 90),
      fov: 58,
    }),
  ),
  j_wide: jump(4.6, 1.0, dip(0.2, 0.7, 0.42), (c) => ({
    pos: plus(xyz(14, 22 + c.t * 0.4, 30), hand(c, 0.6)),
    look: c.damp("l", c.at(0), 9),
    fov: 23,
  })),
  j_land: jump(4.8, 2.7, dip(0.5, 0.95, 0.34, 2.9, 3.4), (c) => {
    const p = c.at(0);
    return {
      pos: plus(xyz(Math.max(74, p.x + 6), 17.05, -9.6), hand(c, 0.7)),
      look: c.damp("l", c.by(0, 0, 0.3, 0), 14),
      fov: 44,
    };
  }),

  // ── "Loads of time." the champion has it, and nobody left to give it to
  b_bomb: {
    arena: "melee",
    q: cars(CHAMP, PIP, "brawler:special3", "cabbie:special4") + "&bomb=1",
    secs: 5.6,
    skip: 5.3,
    hour: 17.2,
    pre: 0.5,
    subs: 8,
    lens: 0.02,
    bright: 0.55,
    setup: (c) => {
      c.away(2, 3);
      c.put(0, LANE.melee, 22, 0, 14);
      c.put(1, LANE.melee, 23.5, 3, 14);
      const B = c.w.match.bomb;
      if (B) ((B.car = 0), (B.fuseAt = c.w.time + 5.3), (B.passAt = 1e9));
    },
    drive: (c) => {
      c.hold(0, LANE.melee, 0, c.t > 1.4 ? 19 : 14);
      c.hold(1, LANE.melee, c.t > 0.5 ? 5 : 3, c.t > 0.5 ? 34 : 14);
    },
    cam: (c) => {
      const k = c.ease(0.6, 4.6);
      return {
        pos: plus(c.by(0, 2.6 - 1.5 * k, 1.15, 6.6 - 2.3 * k, LANE.melee.yaw), hand(c, 0.8)),
        look: c.by(0, 0.2, 0.75, 0, LANE.melee.yaw),
        fov: 42,
        focus: 5.4 - 1.6 * k,
      };
    },
  },

  // ── "Watch out for" "mines."
  n_drop: mine(
    2,
    0.25,
    58,
    () => 0.6,
    (c) => ({
      pos: plus(c.on(LANE.roof, 52.6, -1.1, 0.42), hand(c, 0.3)),
      look: c.on(LANE.roof, 60, 0.4, 0.45),
      fov: 40,
    }),
  ),
  n_bear: mine(
    3,
    0.95,
    58,
    () => 0.6,
    (c) => ({
      pos: plus(c.on(LANE.roof, 62.5, -1.0, 0.5), hand(c, 0.8)),
      look: c.on(LANE.roof, 45, 0.3, 0.9),
      fov: 36,
    }),
  ),
  n_blast: mine(4.6, 1.6, 58, dip(0.45, 0.62, 0.24, 3.6, 4.2), (c) => {
    const p = c.damp("p", c.at(1), 7);
    return { pos: plus(xyz(p.x + 5, 25.0, LANE.roof.z + 12), hand(c, 0.8)), look: [p.x, p.y + 0.5, p.z], fov: 50 };
  }),

  // ── "This is for the title." nose to nose
  u_wide: duel(
    2.6,
    0.95,
    () => 0.4,
    (c) => ({
      pos: plus(c.on(LANE.open, 84 + c.t * 3, 17, 4.6 - c.t * 0.8), hand(c, 0.8)),
      look: c.on(LANE.open, 88, 0, 1),
      fov: 74,
    }),
  ),
  u_champ: duel(
    2,
    0.3,
    () => 0.7,
    (c) => ({
      pos: plus(c.by(1, 0.9 - c.t * 0.5, -0.1, 5.4 - c.t * 0.4, BACK.yaw), hand(c, 1.2)),
      look: c.by(1, 0, 0.15, 0, BACK.yaw),
      fov: 40,
    }),
  ),
  u_pip: duel(
    2,
    0.3,
    () => 0.7,
    (c) => ({
      pos: plus(c.by(0, -1.6 + c.t * 0.5, 0.45, 5 - c.t * 0.4, LANE.open.yaw), hand(c, 1.2)),
      look: c.by(0, 0, 0.3, 0, LANE.open.yaw),
      fov: 42,
    }),
  ),
  u_hit: duel(6.5, 1.1, dip(0.72, 0.9, 0.22, 4.6, 5.4), (c) => ({
    pos: plus(c.on(LANE.open, 110, 1.9, 0.6), hand(c, 0.7)),
    look: c.on(LANE.open, 90, 0.2 * c.ease(1.5, 4), 1.9 - 0.9 * c.ease(1.4, 3.4)),
    fov: 44,
  })),

  // ── gags
  g_parade1: parade(["vortex:special4", "freighter:special3", "interceptor:special", "freighter:special2"], 3.4),
  g_parade2: parade(["hauler:special2", "interceptor:special4", "pip:special4", "stomper:special3"], 3.4),
  z_van: {
    arena: "downtown",
    q: cars("freighter:special2", "vortex:none", "vortex:none", "vortex:none"),
    secs: 4.5,
    hour: 18.7,
    pre: 0.6,
    subs: 5,
    bright: 0.7,
    setup: (c) => {
      c.away(2, 3);
      c.put(0, LANE.street, 34, 0, 5);
      c.put(1, LANE.street, -4, 5, 0);
      c.car(0).hp = 1;
      c.arm(1, "missile");
    },
    drive: (c) => {
      if (c.car(0).alive) c.hold(0, LANE.street, 0, 5);
      const b = c.car(1).body;
      c.cmd(1, { brake: 1, fire: c.t > 1.75 && b.pos.y < 50 });
    },
    cam: (c) => ({ pos: c.on(LANE.street, 46, 13, 1.5), look: c.on(LANE.street, 45, 0, 1.7), fov: 48 }),
  },
  ...roster(),
};
