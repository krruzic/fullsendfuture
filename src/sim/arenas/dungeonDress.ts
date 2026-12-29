// The Dungeon's dressing (docs/arenas.md "Dungeon", docs/handoff/polish-dungeon.md): everything here is deco (drawn
// and baked, no collision) and every baked lamp of the hall hangs in a fixture built here: the coffered ceiling's
// stone beams and corbels, wheel chandeliers and violet lanterns on chains under them, amber lanterns under the
// galleries, on wall brackets and under the arches, the guardian statues holding crystals, bedrock and ledges down
// the chasm, banners and doors on the walls. Generated props: models/dungeon.ts (tools/dunprops.ts).
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { rect } from "./kit.ts";
import { CHANDELIER, GUARDIAN, LANTERN, LANTERN_BIG } from "./models/dungeon.ts";
import { rng } from "./props.ts";

type Light = NonNullable<ArenaDef["lights"]>[number];
type P3 = [number, number, number];

const AMBER = "#ffac62",
  GOLD = "#ffc98a",
  VIOLET = "#9a50ff",
  CRYSTAL = "#b070ff",
  SLIME = "#40ff70";
const LANTERN_H = 1.38;

export function dungeonDress(HX: number, HZ: number, CEIL: number, CX: number, CZ: number) {
  const prims: Prim[] = [];
  const lights: Light[] = [];
  const iron = (p: P3, s: P3, yaw = 0): Prim => ({ t: "box", p, s, yaw, mat: Mat.Rail, deco: true });
  const mesh = (model: typeof LANTERN, p: P3, yaw = 0): Prim => ({
    t: "mesh",
    p,
    model,
    part: "draw",
    yaw,
    deco: true,
    mat: Mat.Prop,
  });

  // ── the ceiling: main beams across the hall under the roof, lighter ones along it, corbels at the walls ──
  const MAIN = [-60, -40, -20, 0, 20, 40, 60],
    CROSS = [-50, -30, -10, 10, 30, 50];
  const mainY = CEIL - 1.6,
    crossY = CEIL - 1;
  for (const x of MAIN) {
    prims.push({ t: "box", p: [x, CEIL - 0.55, 0], s: [1.8, 2.1, HZ * 2], mat: Mat.Struct, deco: true, skin: "beam" });
    for (const sz of [-1, 1]) {
      prims.push({ t: "box", p: [x, mainY - 0.5, sz * (HZ - 0.6)], s: [1.4, 1, 1.2], mat: Mat.Trim, deco: true });
      prims.push({ t: "box", p: [x, mainY - 1.4, sz * (HZ - 0.35)], s: [1.1, 0.8, 0.7], mat: Mat.Trim, deco: true });
    }
  }
  for (const z of CROSS) {
    prims.push({ t: "box", p: [0, CEIL - 0.25, z], s: [HX * 2, 1.5, 1.2], mat: Mat.Struct, deco: true, skin: "beam" });
    for (const sx of [-1, 1])
      prims.push({ t: "box", p: [sx * (HX - 0.45), crossY - 0.4, z], s: [0.9, 0.8, 1], mat: Mat.Trim, deco: true });
  }

  // ── fixtures ──
  /** A lantern hung by a link from y (a soffit, a bracket's arm, a chain's end), its lamp just under it. */
  const hang = (x: number, y: number, z: number, power: number) => {
    prims.push(iron([x, y - 0.1, z], [0.05, 0.2, 0.05]));
    prims.push(mesh(LANTERN, [x, y - 0.16 - LANTERN_H, z]));
    lights.push({ p: [x, y - 0.5 - LANTERN_H, z], color: AMBER, power, r: 0.3 });
  };
  /** A lantern on an iron bracket off a wall face at (x, y, z), the wall's normal (nx, nz). */
  const bracket = (x: number, y: number, z: number, nx: number, nz: number, power: number) => {
    const yaw = nx > 0 ? 90 : nx < 0 ? 270 : nz > 0 ? 0 : 180;
    prims.push(iron([x + nx * 0.03, y - 0.25, z + nz * 0.03], [0.34, 0.9, 0.06], yaw));
    prims.push(iron([x + nx * 0.6, y, z + nz * 0.6], [0.1, 0.1, 1.2], yaw));
    prims.push(iron([x + nx * 0.3, y - 0.35, z + nz * 0.3], [0.06, 0.06, 0.6], yaw));
    prims.push(iron([x + nx * 0.6, y - 0.18, z + nz * 0.6], [0.06, 0.3, 0.06], yaw));
    hang(x + nx * 1.08, y - 0.05, z + nz * 1.08, power);
  };
  // wheel chandeliers under the main beams: the hall's key, candle gold
  for (const x of [-40, 0, 40])
    for (const z of [-30, 20]) {
      // (pulled up under the beams: the wheel hung at 18 m in the open air, where a car on wings flew through it)
      const y = mainY - 3.05;
      prims.push(iron([x, y + 2.7 + 0.17, z], [0.09, 0.34, 0.09]));
      prims.push(iron([x, mainY - 0.04, z], [0.5, 0.08, 0.5]));
      prims.push(mesh(CHANDELIER, [x, y, z], (x + z) * 7));
      // (a wide spot down: pools on the floor with the walls' tops and the vault left in shade; a little at
      // the wheel itself for the beams over it)
      lights.push({ p: [x, y - 0.2, z], at: [x, 0, z], angle: 108, color: GOLD, power: 262000, r: 1.2 });
      lights.push({ p: [x, y + 1, z], color: GOLD, power: 9000, r: 1.2, tag: "big" });
    }
  // the violet lanterns: big, on a short chain under the beams (they hung at 15.6 m: in a flyer's way, and their
  // light turned the shade round them purple)
  for (const [x, z] of [
    [-50, -30],
    [50, -30],
    [0, 30],
  ]) {
    const top = z === 30 ? mainY : crossY;
    const hgt = LANTERN_H * 2.4;
    const y = top - 0.5 - hgt;
    prims.push(iron([x, (top + y + hgt) / 2, z], [0.1, top - y - hgt, 0.1]));
    prims.push(iron([x, top - 0.04, z], [0.5, 0.08, 0.5]));
    prims.push(mesh(LANTERN_BIG, [x, y, z], 30));
    lights.push({ p: [x, y - 0.6, z], color: VIOLET, power: 7000, r: 0.6, tag: "big" });
  }
  // amber lanterns under the gallery soffits (the colonnades and the north arcade)
  const soffit = 7 - 1.2;
  for (const sx of [-1, 1]) {
    for (const z of [-6, 10, 28]) hang(sx * 69, soffit, z, 13000);
    hang(sx * 70, soffit, 52, 8000);
  }
  for (const x of [-50, -25, 0, 25, 50]) hang(x, soffit, 49, 9000);
  for (const x of [-44, -19, 6, 31, 56]) hang(x, soffit, 57, 7000);
  // on brackets off the wall ribs: the south wall, the walls beside the wing ramps, over the galleries
  const rib = 0.32;
  for (const x of [-45, -15, 15, 45]) bracket(x, 7.4, -(HZ - rib), 0, 1, 7500);
  for (const x of [-65, 65]) bracket(x, 7.4, -(HZ - rib), 0, 1, 6000);
  for (const sx of [-1, 1]) {
    for (const z of [-45, -25]) bracket(sx * (HX - rib), 9.5, z, -sx, 0, 6500);
    // (off the inner side of the wing ramps, over the loop's south bends)
    for (const z of [-17, -25]) bracket(sx * 68, z < -20 ? 3.9 : 4.6, z, -sx, 0, 9000);
    for (const z of [5, 25]) bracket(sx * (HX - rib), 13, z, -sx, 0, 6000);
  }
  for (const x of [-55, -15, 15, 55]) bracket(x, 13, HZ - rib, 0, -1, 4500);
  // (the gallery's corners, by the rocket and the power-up: they were the hall's darkest floor)
  for (const x of [-65, 65]) bracket(x, 13, HZ - rib, 0, -1, 5500);
  // off the bridge's parapets, over the mouths of the passage under each head
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) bracket(sx * 5.8, 4.55, sz * 11, sx, 0, 5500);
  // under the crowns of the standing arches (soffit 11 m), on chains
  for (const [x, z] of [
    [-34, -17],
    [34, 17],
  ]) {
    prims.push(iron([x, 9.4, z], [0.07, 3.2, 0.07]));
    hang(x, 7.8, z, 7000);
  }

  // lanterns set down on the kerbs round the chasm, over the lanes either side of them
  for (const sz of [-1, 1])
    for (const x of [-52.4, -42, -12, 12, 42, 52.4]) {
      const z = sz * (CZ + 0.8);
      prims.push(iron([x, 0.84, z], [0.56, 0.08, 0.56]));
      prims.push(mesh(LANTERN, [x, 0.88, z], x * 11));
      lights.push({ p: [x, 0.88 + LANTERN_H + 0.34, z], color: AMBER, power: 6000, r: 0.3 });
    }
  // under the high beam, over the lanes it crosses
  for (const z of [-42, -26, 26, 40]) hang(-30, 10.8, z, 15000);
  // low on the south wall, between the high ones
  for (const x of [-35, -25, 25, 35]) bracket(x, 4.6, -(HZ - rib), 0, 1, 7000);
  // the violet lanterns' cold light picks out the arches and the columns from behind
  for (const [x, z, tx, tz] of [
    [-50, -30, -34, -17],
    [50, -30, 44, -19],
    [0, 30, 34, 17],
    [0, 30, -34, 17],
  ])
    lights.push({ p: [x, 16.4, z], at: [tx, 6, tz], angle: 34, color: "#8f9cff", power: 90000, r: 0.8 });

  // ── the guardians: carved figures on the bridge-head plinths, each holding a crystal (a lamp) ──
  for (const sz of [-1, 1])
    for (const sx of [-1, 1]) {
      const x = sx * 6.2,
        z = sz * 20.5,
        s = 0.6;
      prims.push(mesh(GUARDIAN, [x, 4 * s, z], sz > 0 ? 0 : 180));
      // (a crystal's glow on the figure and its plinth, not a purple floor: it was 7000)
      lights.push({ p: [x, 4 * s + 4.25, z + sz * 0.05], color: CRYSTAL, power: 2600, r: 0.3 });
    }

  // ── the chasm: the hall stands on bedrock; ledges and outcrops down both faces, slime light from far below ──
  const R = rng(88);
  // (dressed stone facing under the lip, the rock below it)
  for (const sz of [-1, 1])
    prims.push({ t: "box", p: [0, -5.4, sz * (CZ - 0.02)], s: [CX * 2, 6.8, 0.3], mat: Mat.Struct, deco: true });
  for (const sx of [-1, 1])
    prims.push({ t: "box", p: [sx * (CX - 0.02), -5.4, 0], s: [0.3, 6.8, CZ * 2], mat: Mat.Struct, deco: true });
  for (const sz of [-1, 1])
    for (const [top0, top1, d0, d1, h0, h1] of [
      [-6.4, -9.5, 0.5, 1.5, 3, 6],
      [-13, -21, 1.6, 3.6, 5, 10],
      [-26, -34, 2.5, 5, 6, 12],
    ]) {
      let x = -CX - 1 + R() * 3;
      while (x < CX) {
        const w = 5 + R() * 6,
          d = d0 + R() * (d1 - d0),
          h = h0 + R() * (h1 - h0),
          top = top0 + R() * (top1 - top0);
        const a = w * (0.1 + R() * 0.25),
          b = w * (0.1 + R() * 0.25);
        prims.push({
          t: "poly",
          p: [x + w / 2, top - h, sz * CZ],
          pts: [
            [-w / 2, 0.3 * sz],
            [w / 2, 0.3 * sz],
            [w / 2 - b, -sz * d],
            [-w / 2 + a, -sz * d * (0.6 + R() * 0.4)],
          ],
          h,
          inset: Math.min(0.45, d * 0.3),
          yaw: (R() - 0.5) * 16,
          tilt: [(R() - 0.5) * 14, (R() - 0.5) * 18],
          mat: Mat.Ice,
          topMat: Mat.Ice,
          deco: true,
        });
        x += w * (0.75 + R() * 0.5);
      }
    }
  // rock footings round the stepping columns
  for (const x of [-30, 30, -42])
    prims.push({
      t: "lathe",
      p: [x, -46, 0],
      prof: [
        [6.4, 0],
        [5.2, 10],
        [3.9, 17],
        [3.25, 22],
      ],
      seg: 9,
      mat: Mat.Ice,
      deco: true,
    });
  // drains in the faces (the slime running out of them is the view's: src/view/env/dungeon.ts DRAINS)
  for (const [x, sz, y] of [
    [-9, -1, -9.5],
    [21, 1, -10.5],
    [-41, 1, -9],
  ]) {
    const z = sz * (CZ - 0.6);
    prims.push({ t: "box", p: [x, y - 0.25, z], s: [1.7, 0.3, 1.5], mat: Mat.Trim, deco: true });
    prims.push({ t: "box", p: [x, y + 1.15, z], s: [2.1, 0.4, 1.3], mat: Mat.Trim, deco: true });
    for (const s of [-1, 1])
      prims.push({ t: "box", p: [x + s * 0.8, y + 0.4, z], s: [0.3, 1.1, 1.4], mat: Mat.Trim, deco: true });
    prims.push(iron([x, y + 0.4, sz * (CZ - 0.2)], [1.3, 1.1, 0.1]));
  }
  for (const x of [-40, -14, 14, 40]) lights.push({ p: [x, -40, 0], color: SLIME, power: 22000, r: 3 });
  // (the slime's light where it reaches the top: thrown across onto the faces under each lip, the kerbs' tops and the
  // bridge's broken ends, from below the kill height; spots, so the vault over the chasm stays dark)
  for (const x of [-46, -33, -20, -7, 7, 20, 33, 46])
    for (const sz of [-1, 1])
      lights.push({ p: [x, -10, sz * 6], at: [x, -1.5, -sz * CZ], angle: 75, color: SLIME, power: 9500, r: 1.5 });

  // ── the walls: banners on iron rods between the ribs, doors off the galleries ──
  const banner = (x: number, z: number, nx: number, nz: number, y0: number, h: number) => {
    const yaw = nx ? 90 : 0;
    prims.push({
      t: "box",
      p: [x + nx * 0.09, y0 + h / 2, z + nz * 0.09],
      s: [3, h, 0.1],
      yaw,
      mat: Mat.Prop,
      deco: true,
    });
    prims.push(iron([x + nx * 0.14, y0 + h + 0.02, z + nz * 0.14], [3.5, 0.12, 0.12], yaw));
  };
  for (const x of [-49.5, -31.5, -10.5, 10.5, 31.5, 49.5]) {
    const long = Math.abs(x) === 31.5;
    banner(x, -HZ, 0, 1, long ? 9.5 : 12.5, long ? 9 : 6);
    if (!long) banner(x, HZ, 0, -1, 14.5, 6);
  }
  for (const sx of [-1, 1])
    for (const z of [-49.5, -31.5, -10.5, 10.5, 31.5, 49.5]) {
      const long = Math.abs(z) === 10.5;
      banner(sx * HX, z, -sx, 0, long ? 11.5 : 14.5, long ? 9 : 6);
    }
  const door = (x: number, z: number, nx: number, nz: number, y: number) => {
    const yaw = nx ? 90 : 0;
    const at = (u: number, v: number, o: number): P3 => [x + (nx ? 0 : u) + nx * o, y + v, z + (nx ? u : 0) + nz * o];
    prims.push({ t: "box", p: at(0, 2.25, 0.1), s: [3, 4.5, 0.2], yaw, mat: Mat.Brick, deco: true });
    for (const s of [-1, 1])
      prims.push({ t: "box", p: at(s * 1.85, 2.4, 0.2), s: [0.7, 4.8, 0.4], yaw, mat: Mat.Trim, deco: true });
    prims.push({ t: "box", p: at(0, 5.0, 0.24), s: [5, 0.9, 0.48], yaw, mat: Mat.Trim, deco: true });
    prims.push({ t: "box", p: at(0, 5.7, 0.2), s: [3.4, 0.5, 0.4], yaw, mat: Mat.Trim, deco: true });
    prims.push({
      t: "poly",
      p: at(0, 0, 0.3),
      pts: rect(nx ? 0.6 : 4.4, nx ? 4.4 : 0.6),
      h: 0.18,
      mat: Mat.Trim,
      deco: true,
    });
  };
  for (const x of [-28.5, 28.5]) door(x, HZ, 0, -1, 7);
  for (const sx of [-1, 1]) door(sx * HX, 19.5, -sx, 0, 7);

  return { prims, lights };
}
