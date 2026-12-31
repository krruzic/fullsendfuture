// The winner's moment (src/ui/scenes.ts): paper in the winner's colours coming down round the car, fireworks behind it
// where there is a sky, a fountain of sparks where there is a roof; each arena its own mix. Drawn by the battle's own
// sprite systems (src/view/fx/sprites.ts).
import * as THREE from "three";
import { rnd } from "../rand.ts";
import { Tile } from "./atlas.ts";
import { hx, Mode, spec, type Sprites } from "./sprites.ts";

interface Kind {
  /** Paper, and how much of it. */
  paper: number;
  /** Fireworks: seconds between them (0: a roof overhead). */
  sky: number;
  /** Sparks from the ground either side of the car. */
  fountain: string | null;
  /** The colours beside the winner's. */
  with: string[];
}

const PARTY: Record<string, Kind> = {
  stadium: { paper: 1, sky: 0.3, fountain: null, with: ["#ffffff", "#ff6a00"] },
  melee: { paper: 1, sky: 0, fountain: "#ffd090", with: ["#ffffff", "#00c2a8"] },
  tundra: { paper: 0.4, sky: 0.36, fountain: null, with: ["#ffffff", "#7ccbff"] },
  atomic: { paper: 0.4, sky: 0.42, fountain: "#b6f000", with: ["#b6f000", "#ffffff"] },
  downtown: { paper: 1, sky: 0.36, fountain: null, with: ["#ff5fa2", "#ffffff"] },
  plaza: { paper: 1, sky: 0.36, fountain: null, with: ["#ffc400", "#ffffff"] },
  roadkill: { paper: 0.4, sky: 0.5, fountain: "#ffb050", with: ["#ffb050", "#ffffff"] },
  dungeon: { paper: 0, sky: 0, fountain: "#b48cff", with: ["#ffb050", "#9a7cff"] },
  hirise: { paper: 0.8, sky: 0.36, fountain: null, with: ["#2b78ff", "#ffffff"] },
  station: { paper: 1, sky: 0, fountain: "#ffc060", with: ["#e0a030", "#ffffff"] },
};
const PLAIN: Kind = { paper: 1, sky: 0, fountain: null, with: ["#ffffff"] };

const paper = spec({
  tile: Tile.Shard,
  life: [2.2, 3.4],
  size: [0.07, 0.15],
  speed: [0.4, 1.8],
  up: [-1.2, 0.4],
  gravity: 1.5,
  drag: 0.9,
  spin: 9,
  c0: "#ffffff",
  i0: 1.7,
  a0: 1,
  a1: 0.9,
  add: 0,
});
const star = spec({
  tile: Tile.Streak,
  mode: Mode.Streak,
  life: [0.9, 1.5],
  size: [0.3, 0.55],
  grow: 0.4,
  speed: [12, 17],
  gravity: 6,
  drag: 1.5,
  shutter: 0.05,
  c0: "#ffffff",
  i0: 5,
  i1: 1.4,
});
const spark = spec({
  tile: Tile.Streak,
  mode: Mode.Streak,
  life: [0.5, 1],
  size: [0.05, 0.1],
  speed: [7, 11],
  cone: 0.22,
  gravity: 12,
  shutter: 0.03,
  c0: "#ffffff",
  i0: 4,
  i1: 1.2,
});

export class Party {
  private kind: Kind;
  private cols: THREE.Color[];
  private t = 0;
  private next = 0.1;
  private acc = 0;
  private sparks = 0;

  constructor(
    private sys: { glow: Sprites; smoke: Sprites },
    arena: string,
    colour: string,
    /** Phones and LOW: a third of it. */
    private lite: boolean,
    /** A firework goes off (its sound). */
    private bang: () => void,
  ) {
    this.kind = PARTY[arena] ?? PLAIN;
    this.cols = [colour, colour, ...this.kind.with].map((c) => hx(c));
  }

  private colour(): THREE.Color {
    return this.cols[Math.floor(rnd() * this.cols.length)];
  }

  /** `at`: the car; `eye`: the camera; `away`: the way the camera looks, on the flat; `floor`: the ground there. */
  update(dt: number, at: THREE.Vector3, eye: THREE.Vector3, away: THREE.Vector3, floor: number): void {
    if (dt <= 0) return;
    const K = this.kind,
      { glow, smoke } = this.sys;
    this.t += dt;
    const k = this.lite ? 0.35 : 1;
    // (a burst to begin with, then it keeps falling)
    this.acc += dt * K.paper * k * (this.t < 0.25 ? 1100 : 260);
    for (; this.acc >= 1; this.acc--) {
      const a = rnd() * Math.PI * 2,
        r = Math.sqrt(rnd()) * 9;
      const x = at.x + Math.sin(a) * r,
        z = at.z + Math.cos(a) * r;
      // (none against the lens)
      if (Math.hypot(x - eye.x, z - eye.z) < 3.2) continue;
      const y = at.y + (this.t < 0.25 ? 1 + rnd() * 6 : 4.5 + rnd() * 2.5);
      smoke.burst(paper, 1, x, y, z, 0, 0, 0, 1, floor, 0, 0, 0, this.colour());
    }
    if (K.fountain) {
      this.sparks += dt * 150 * k;
      for (; this.sparks >= 1; this.sparks--) {
        const s = rnd() < 0.5 ? -1 : 1;
        const x = at.x + away.x * 2.5 + away.z * 4.2 * s,
          z = at.z + away.z * 2.5 - away.x * 4.2 * s;
        glow.burst(spark, 1, x, floor + 0.1, z, 0, 1, 0, 1, floor, 0, 0, 0, hx(K.fountain));
      }
    }
    if (K.sky && this.t > this.next) {
      this.next = this.t + K.sky * (0.7 + rnd() * 0.6) * (this.lite ? 2 : 1);
      const d = 36 + rnd() * 20,
        s = (rnd() - 0.4) * 44;
      const x = at.x + away.x * d + away.z * s,
        y = at.y + 9 + rnd() * 8,
        z = at.z + away.z * d - away.x * s;
      const c = this.colour();
      glow.burst(star, this.lite ? 26 : 70, x, y, z, 0, 0, 0, 0.8 + rnd() * 0.5, -1e5, 0, 0, 0, c);
      this.bang();
    }
  }
}
