// The order of the results screen (src/ui/screens/match.ts): the side the World says won, first, whatever the scores (Last
// Car Standing is won on lives, Gun Game by one car's ladder), then the other sides and their cars by what they scored.
import type { World } from "../sim/world.ts";

export interface Line {
  car: number;
  team: number;
  score: number;
  kills: number;
  deaths: number;
  acc: number;
}

export function standings(w: World, lines: Line[]): Line[] {
  const win = w.over?.team ?? -1;
  const side = (t: number) => (w.T.rules.teams ? w.mods.points(t) : 0);
  return [...lines].sort(
    (a, b) =>
      Number(b.team === win) - Number(a.team === win) ||
      side(b.team) - side(a.team) ||
      b.score - a.score ||
      b.kills - a.kills ||
      a.deaths - b.deaths,
  );
}

/** What a side won with: [how many, of what]. */
export function wonWith(w: World): [number, "weapon" | "life left" | "point"] {
  const t = w.over?.team ?? -1;
  if (w.match.gun) return [w.match.gun.ladder.length, "weapon"];
  const lives = w.cars.reduce((n, c) => n + (w.mods.side(c) === t ? (w.match.lives[c.id] ?? 0) : 0), 0);
  // (the last cars of both sides gone in one blast: their kills decide)
  if (w.rules.mode === "stock" && lives > 0) return [lives, "life left"];
  return [w.teamScore(t), "point"];
}
