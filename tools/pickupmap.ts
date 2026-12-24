// Pickup placement audit: where every weapon pickup, power-up spot and spawn sits, how far apart they are by road and
// which drivable floor is far from all of them. Per arena it writes runs/pickups/<tag>/<arena>.json (the drive graph's
// floor samples with the path distance to the nearest item, the items, the spawns, the item-to-item and
// spawn-to-weapon path distances); tools/pickupsheet.py draws the plans from it (zones in tools/pickupzones.json).
// Path distances are metres along the drive graph (src/sim/nav.ts: drops and launches included, either direction's
// shorter one between two items); a wing-only item has no node and is measured in a straight line.
//   node --experimental-transform-types tools/pickupmap.ts [arena ...|all] [--tag=after] [--defs=<module>]
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArena, type ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS as CURRENT } from "../src/sim/arenas/battle.ts";
import { navFor, type NavGrid } from "../src/sim/nav.ts";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const TAG = flags.find((f) => f.startsWith("--tag="))?.slice(6) ?? "after";
const defsArg = flags.find((f) => f.startsWith("--defs="))?.slice(7);
const DEFS: Record<string, ArenaDef> = defsArg
  ? (await import(new URL(defsArg, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : CURRENT;
const list = !names.length || names[0] === "all" ? Object.keys(DEFS) : names;

/** Metres from every node to the nearest of `goals` (forward = driving toward them), over the drive graph. */
function distTo(nav: NavGrid, goals: number[], reverse: boolean): Float64Array {
  const n = nav.count;
  // adjacency to relax: toward a goal we walk the edges backwards
  const start = new Int32Array(n + 1),
    other = new Int32Array(nav.fTo.length);
  if (reverse) {
    for (let a = 0; a < n; a++) for (let k = nav.fStart[a]; k < nav.fStart[a + 1]; k++) start[nav.fTo[k] + 1]++;
    for (let i = 0; i < n; i++) start[i + 1] += start[i];
    const fill = start.slice(0, n);
    for (let a = 0; a < n; a++) for (let k = nav.fStart[a]; k < nav.fStart[a + 1]; k++) other[fill[nav.fTo[k]]++] = a;
  } else {
    start.set(nav.fStart);
    other.set(nav.fTo);
  }
  const d = new Float64Array(n).fill(Infinity);
  // a plain binary heap of [dist, node]
  const heap: [number, number][] = [];
  const push = (e: [number, number]) => {
    let i = heap.push(e) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1,
          r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const g of goals) if (g >= 0) ((d[g] = 0), push([0, g]));
  while (heap.length) {
    const [da, a] = pop();
    if (da > d[a]) continue;
    for (let k = start[a]; k < start[a + 1]; k++) {
      const b = other[k];
      const nd = da + Math.hypot(nav.x[b] - nav.x[a], nav.y[b] - nav.y[a], nav.z[b] - nav.z[a]);
      if (nd < d[b]) ((d[b] = nd), push([nd, b]));
    }
  }
  return d;
}

mkdirSync(`runs/pickups/${TAG}`, { recursive: true });
for (const name of list) {
  const def = DEFS[name];
  const nav = navFor(buildArena(def).world, def.size);
  const node = (p: readonly number[]) => nav.nearest({ x: p[0], y: p[1], z: p[2] }, 1.6, 1);
  const items = [
    ...def.weapons.map((w) => ({ kind: w.kind as string, p: w.p as number[] })),
    ...def.powerSpots.map((p, i) => ({ kind: `power${i}`, p: p as number[] })),
  ].map((it) => {
    let n = node(it.p);
    // hung in the air over a floor far below (a tower top, a beam, a hoop): wing only, no node
    if (n >= 0 && it.p[1] - 1.2 - nav.y[n] > 1.5) n = -1;
    // the floor under it and whether that sample is against a wall / prop (nav flag 1)
    return { ...it, node: n, floor: n < 0 ? null : +nav.y[n].toFixed(2), wall: n < 0 ? 0 : nav.flags[n] & 1 };
  });
  const spawnNodes = def.spawns.map((s) => node(s.p));
  // floor a car can get to on wheels from the spawns
  const reach = distTo(nav, spawnNodes, false);
  const near = distTo(
    nav,
    items.map((i) => i.node),
    true,
  );
  const from = items.map((i) => (i.node < 0 ? null : distTo(nav, [i.node], false)));
  const pair = items.map((a, i) =>
    items.map((b, j) => {
      const air = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]);
      if (a.node < 0 || b.node < 0) return +air.toFixed(1);
      return +Math.min(from[i]![b.node], from[j]![a.node], 999).toFixed(1);
    }),
  );
  const toWeapon = distTo(
    nav,
    items.filter((i) => !i.kind.startsWith("power")).map((i) => i.node),
    true,
  );
  const toItem = items.map((i) => (i.node < 0 ? null : distTo(nav, [i.node], true)));
  const spawns = def.spawns.map((s, k) => {
    const each = items.map((_, i) => (toItem[i] && spawnNodes[k] >= 0 ? toItem[i]![spawnNodes[k]] : Infinity));
    const best = each.indexOf(Math.min(...each));
    return {
      p: s.p,
      yaw: s.yaw,
      weapon: +toWeapon[spawnNodes[k]].toFixed(1),
      nearest: items[best].kind,
      nearestD: +each[best].toFixed(1),
    };
  });
  const nodes: number[][] = [];
  for (let i = 0; i < nav.count; i++)
    if (reach[i] < Infinity)
      nodes.push([nav.x[i], +nav.y[i].toFixed(2), nav.z[i], +Math.min(near[i], 999).toFixed(1), nav.flags[i]]);
  const ds = nodes.map((n) => n[3]).sort((a, b) => a - b);
  const q = (f: number) => ds[Math.floor((ds.length - 1) * f)];
  let closest = { d: Infinity, a: "", b: "" };
  items.forEach((a, i) =>
    items.forEach((b, j) => {
      if (j > i && pair[i][j] < closest.d) closest = { d: pair[i][j], a: a.kind, b: b.kind };
    }),
  );
  writeFileSync(
    `runs/pickups/${TAG}/${name}.json`,
    JSON.stringify({
      name,
      cell: nav.cell,
      size: def.size,
      // air: no way there on wheels or off a lip (wings only)
      items: items.map((i) => ({ ...i, air: i.node < 0 || reach[i.node] === Infinity })),
      spawns,
      pair,
      nodes,
    }),
  );
  const sw = spawns.map((s) => s.weapon);
  console.log(
    `${name.padEnd(9)} floor ${(nodes.length * 9) / 1000}k m2  nearest item p50 ${q(0.5)} p90 ${q(0.9)} max ${q(1)}  ` +
      `closest pair ${closest.a}-${closest.b} ${closest.d}  spawn->weapon ${Math.min(...sw)}..${Math.max(...sw)}  ` +
      `spawn->item min ${Math.min(...spawns.map((s) => s.nearestD))}`,
  );
}
