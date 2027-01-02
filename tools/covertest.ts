// What stands in front of what on the Lodge's walls: every door, window, shop front, picture and sign of the boundary and of the house is
// looked at straight on, a grid of points each, and whatever lies over it is named. A bank of snow across a sign, a post through a
// window, a shutter under a roof: all show here. Snow on sills and a beam's width along an edge are let pass (--most).
//   node --experimental-transform-types tools/covertest.ts [arena=tundra] [--most=0.12] [--all]
// Exit code 1 when something is covered. Run by test/surround.ts too.
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { covered } from "./lib/cover.ts";

const args = process.argv.slice(2);
const arena = args.find((a) => !a.startsWith("--")) ?? "tundra";
const most = Number(args.find((a) => a.startsWith("--most="))?.slice(7) ?? 0.12);
const { seen, bad } = covered(BATTLE_ARENAS[arena], most);
console.log(
  `${arena}: ${seen} doors, windows, signs and pictures looked at, ${bad.length} of them more than ${(most * 100).toFixed(0)}% covered`,
);
for (const b of bad)
  console.log(
    `  ${(b.share * 100).toFixed(0).padStart(3)}%  ${b.what.padEnd(22)} at (${b.at.map((v) => v.toFixed(1)).join(", ")})  by ${b.by}`,
  );
process.exit(bad.length ? 1 : 0);
