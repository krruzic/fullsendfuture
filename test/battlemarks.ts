// The battle's marks (src/view/fx/marks.ts): cut from the arena's own faces, inside the blast, none past their caps
// however long the match, all gone in time; and the litter's cap.
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { Ground } from "../src/view/fx/ground.ts";
import { Litter } from "../src/view/fx/litter.ts";
import { BattleMarks, MARKS } from "../src/view/fx/marks.ts";
import { setFxTime } from "../src/view/fx/sprites.ts";
import { rnd, seedView } from "../src/view/rand.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const world = (arena: string) =>
  new World({ arena: BATTLE_ARENAS[arena], players: [{ team: 0 }, { team: 1 }], seed: 4, tuning: defaultTuning() });

export function battlemarksTests(test: Test, ok: Ok): void {
  test("battle marks: on the arena's faces, inside the blast, capped, gone in time", () => {
    for (const name of ["stadium", "tundra", "atomic", "hirise"]) {
      seedView(5);
      setFxTime(0);
      const w = world(name),
        W = w.arena.world,
        K = new BattleMarks(w, new Ground(w.arena)),
        size = w.arena.def.size;
      const pos = (K.root.children[0] as unknown as { geometry: { attributes: Record<string, { getX(i: number): number; getY(i: number): number; getZ(i: number): number }> } }).geometry.attributes; // prettier-ignore
      let t = 0,
        laid = 0;
      const bytes = K.count.bytes;
      for (let k = 0; k < 900; k++) {
        const x = (rnd() - 0.5) * size * 0.8,
          z = (rnd() - 0.5) * size * 0.8;
        const h = W.raycast({ x, y: 6, z }, { x: 0, y: -1, z: 0 }, 30);
        if (!h) continue;
        const before = K.count.big;
        const y = h.point.y + rnd();
        K.blast(MARKS.car, x, y, z);
        for (let j = 0; j < 4; j++) K.pock(MARKS.bullet, x + j, h.point.y, z, h.normal.x, h.normal.y, h.normal.z);
        setFxTime((t += 0.4));
        K.update();
        ok(K.count.big <= 140 && K.count.small <= 420, `${name}: over the cap`);
        if (k > 0 || K.count.big === before) continue;
        for (let i = 3600; i < 14400; i++) {
          if (pos.aLife.getX(i) + pos.aLife.getY(i) === 0) break;
          const [px, py, pz] = [pos.position.getX(i), pos.position.getY(i), pos.position.getZ(i)];
          ok(Math.hypot(px - x, py - y, pz - z) < MARKS.car.r * 1.5, `${name}: a corner outside the blast`);
          laid++;
        }
      }
      ok(laid > 0 && K.count.big > 40, `${name}: hardly any marks (${laid}, ${K.count.big})`);
      ok(K.count.bytes === bytes, `${name}: the buffer grew`);
      setFxTime(t + 400);
      K.update();
      ok(K.count.big === 0 && K.count.small === 0 && !K.root.children[0].visible, `${name}: marks that stay for ever`);
    }
  });

  test("battle marks: a blast by a ramp's side marks the side", () => {
    seedView(5);
    setFxTime(0);
    const w = world("stadium"),
      K = new BattleMarks(w, new Ground(w.arena));
    const h = w.arena.world.raycast({ x: 62, y: 1.6, z: -20 }, { x: 0.5, y: 0, z: -0.866 }, 30)!;
    const n = h.normal;
    ok(Math.abs(n.y) < 0.1, "no wall there any more");
    K.blast(MARKS.rocket, h.point.x + n.x * 0.25, h.point.y, h.point.z + n.z * 0.25);
    const marks = K["big"].marks.filter((m) => Math.hypot(m.x - h.point.x, m.y - h.point.y, m.z - h.point.z) < 0.05);
    ok(marks.length === 1 && marks[0].n >= 6, "no mark on the wall");
  });

  test("battle marks: a cut back in time takes away what is to be shown again", () => {
    seedView(5);
    setFxTime(1);
    const w = world("stadium"),
      K = new BattleMarks(w, new Ground(w.arena)),
      L = new Litter(w, { trail: () => undefined, sparks: () => undefined });
    for (const t of [10, 20]) {
      w.time = t;
      K.blast(MARKS.rocket, 62, 0.2, -20 + t);
      L.wreck(0, null, 62, 1, -20);
    }
    const all = K.count.big,
      pieces = L.count;
    K.back(15);
    L.back(15);
    L.update(0, () => undefined);
    ok(K.count.big > 0 && K.count.big < all, `marks ${all} -> ${K.count.big}`);
    ok(L.count === pieces / 2, `pieces ${pieces} -> ${L.count}`);
  });

  test("litter: comes to rest on the floor, capped, crumbles", () => {
    seedView(5);
    setFxTime(0);
    const w = world("stadium");
    const L = new Litter(w, { trail: () => undefined, sparks: () => undefined });
    let t = 0,
      most = 0,
      lying = 0;
    for (let k = 0; k < 12; k++) {
      L.wreck(0, null, 62, 1, -20);
      for (let i = 0; i < 300; i++) {
        setFxTime((t += 1 / 60));
        lying = 0;
        L.update(1 / 60, () => lying++);
        most = Math.max(most, L.count);
      }
    }
    ok(most <= 48 && most >= 30, `most at once: ${most}`);
    ok(lying > 20, `lying still: ${lying}`);
    setFxTime(t + 200);
    L.update(1 / 60, () => undefined);
    ok(L.count === 0, "litter that stays for ever");
  });
}
