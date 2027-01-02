// Who destroyed whom in a battle, read off the world's kill events (no DOM, and nothing is written back: the sim and
// its hash don't know about it, so it can't desync an online battle). The credit is the event's own, KNOCKOUTS
// included, so a car's row adds up to its `kills`. A death nobody is credited with is the arena's (it fell out, lava,
// the ring, a meteor, a stray bomb) or the car's own wreck (rolled over, stuck, a hard crash). Fed every tick, a
// rejoin's silent replay too, from the battle's first tick to the one that decides it: the cars go on fighting for a few
// seconds after that and the results leave it out.
import type { GameEvent } from "../sim/world.ts";

/** What the log reads of the World (the tests pass less). */
export interface KillWorld {
  cars: readonly { kills: number }[];
  over: unknown;
  spec: { arena: { killY?: number } };
  T: { sim: { killY: number } };
}

const ARENA_CAUSE: Record<string, string> = {
  lava: "lava",
  ring: "the ring",
  meteor: "meteors",
  bomb: "the bomb",
  chain: "chain blasts",
  ooze: "the ooze",
  train: "the trains",
  slide: "the avalanche",
  rail: "the tracks",
};

export class KillLog {
  /** grid[killer][victim]: credited kills (team-mates too); the diagonal is a car's own wrecks. */
  grid: number[][] = [];
  /** Deaths to the arena, by car, and what did it ("falls", "lava"...). */
  arena: number[] = [];
  causes = new Set<string>();
  /** When each pair's last kill was (a running count), to settle a tie for the nemesis. */
  private last: number[][] = [];
  private count = 0;
  private world: KillWorld | null = null;
  private done = false;

  private start(w: KillWorld): void {
    const n = w.cars.length;
    const table = () => Array.from({ length: n }, () => Array<number>(n).fill(0));
    this.world = w;
    this.grid = table();
    this.last = table();
    this.arena = Array<number>(n).fill(0);
    this.causes.clear();
    this.count = 0;
    this.done = false;
  }

  /** After each world step: its events. A new world starts a new log. */
  step(w: KillWorld, events: readonly GameEvent[]): void {
    if (w !== this.world) this.start(w);
    if (this.done) return;
    let y = Infinity;
    for (const e of events) {
      // (the car's own blast comes right before its kill: where it was)
      if (e.type === "explode" && e.kind === "car") y = e.pos.y;
      if (e.type !== "kill" || !this.grid[e.victim]) continue;
      const v = e.victim;
      const k = this.grid[e.killer] ? e.killer : v;
      if (k !== v) {
        // (a kill in the deciding tick but after the decision isn't in the car's total either)
        if (w.over && this.kills(k) >= w.cars[k].kills) continue;
        this.grid[k][v]++;
        this.last[k][v] = ++this.count;
        continue;
      }
      const cause = ARENA_CAUSE[e.weapon] ?? (y < (w.spec.arena.killY ?? w.T.sim.killY) ? "falls" : "");
      if (cause) {
        this.arena[v]++;
        this.causes.add(cause);
      } else this.grid[v][v]++;
    }
    if (w.over) this.done = true;
  }

  /** Whether this is the log of that battle. */
  of(w: unknown): boolean {
    return !!w && w === this.world;
  }

  kills(car: number): number {
    return this.grid[car].reduce((s, n, v) => s + (v === car ? 0 : n), 0);
  }

  deaths(car: number): number {
    return this.grid.reduce((s, row) => s + row[car], this.arena[car]);
  }

  /** The car that destroyed this one most (a tie: the one that did it last), or null. */
  nemesis(car: number): { car: number; n: number } | null {
    let best = -1;
    this.grid.forEach((row, k) => {
      if (k === car || !row[car]) return;
      const d = best < 0 ? 1 : row[car] - this.grid[best][car] || this.last[k][car] - this.last[best][car];
      if (d > 0) best = k;
    });
    return best < 0 ? null : { car: best, n: this.grid[best][car] };
  }
}
