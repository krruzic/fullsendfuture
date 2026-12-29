// The arena's derived geometry (src/view/arenaGeo.ts) and the release build's split of the models' drawn meshes
// (tools/lib/meshsplit.ts): what the worker sends back is all there is, and the split files hold the same arrays.
import { readdirSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { buildArena, giveDrawn, meshArrays, type MeshModel } from "../src/sim/arena.ts";
import { NavGrid, giveNav, navFor } from "../src/sim/nav.ts";
import { buffersOf } from "../src/view/arenaGeo.ts";
import { arenaGeo } from "../src/view/arenaPrep.ts";
import { isParked, parkedCars } from "../src/view/parkedAt.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import { meshSplit } from "../tools/lib/meshsplit.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export async function arenaGeoTests(test: Test, ok: Ok): Promise<void> {
  test("arena geometry: survives the trip from the worker, collision triangles as the sim's", () => {
    const def = BATTLE_ARENAS.downtown;
    const g = structuredClone(arenaGeo(def));
    const a = buildArena(def);
    ok(g.attrs.position.array.length === g.count * 3, "positions");
    ok(new Set(buffersOf(g)).size === buffersOf(g).length, "a buffer listed twice cannot be transferred");
    for (let i = 0; i < a.nCol; i++)
      ok(a.tris[i].a.x === a.col[i].a.x && a.tris[i].hidden === a.col[i].hidden, `collision face ${i} differs`);
    // the bounds are three.js's own (a rematch has no vertex arrays left to work them out from)
    const three = new THREE.BufferGeometry();
    three.setAttribute("position", new THREE.BufferAttribute(g.attrs.position.array, 3));
    three.computeBoundingBox();
    three.computeBoundingSphere();
    const { min, max } = three.boundingBox!,
      ball = three.boundingSphere!;
    ok([...min.toArray(), ...max.toArray()].join() === g.box.join(), "bounding box");
    ok([...ball.center.toArray(), ball.radius].join() === g.sphere.join(), "bounding sphere");
    // the nav grid handed over is the one navFor would build
    const mine = new NavGrid(a.world, def.size);
    giveNav(a.world, g.nav);
    const theirs = navFor(a.world, def.size);
    const goal = mine.nearest(a.col[0].a, 100, 4);
    const f0 = mine.field(goal),
      f1 = theirs.field(goal);
    ok(f0.length === f1.length && f0.every((v, i) => v === f1[i]), "distance fields differ");
    ok(JSON.stringify([mine.lips, mine.ramps]) === JSON.stringify([theirs.lips, theirs.ramps]), "lips / ramps differ");
  });
  test("ordinary cars: each has a body of its own, the arena's triangles of it are not drawn", () => {
    for (const [name, n] of [
      ["hirise", 32],
      ["plaza", 8],
      ["roadkill", 4],
    ] as const) {
      const def = BATTLE_ARENAS[name];
      ok(parkedCars(def).length === n, `${name}: ${parkedCars(def).length} cars`);
      const tris = drawnTris(buildArena(def)),
        { array } = arenaGeo(def).attrs.position;
      const old = tris.flatMap((t, i) => (isParked(t) ? [i] : []));
      ok(old.length === n * 900, `${name}: ${old.length} triangles`);
      ok(
        old.every((i) => array.subarray(i * 9, i * 9 + 9).every((v) => v === 0)),
        `${name}: still drawn by the arena`,
      );
    }
  });
  // (test() is synchronous: everything that has to be awaited is done before it)
  const dir = new URL("../src/sim/arenas/models/", import.meta.url);
  const transform = meshSplit().transform as unknown as (
    this: { emitFile(f: { source: Uint8Array }): string },
    code: string,
    id: string,
  ) => { code: string };
  const models: { f: string; files: number; source: Record<string, MeshModel>; split: Record<string, MeshModel> }[] =
    [];
  for (const f of readdirSync(dir)) {
    const files: Uint8Array[] = [];
    const ctx = { emitFile: (e: { source: Uint8Array }) => String(files.push(e.source) - 1) };
    const { code } = transform.call(ctx, readFileSync(new URL(f, dir), "utf8"), `/x/src/sim/arenas/models/${f}`);
    const js = code
      .replace(/import type[^\n]*\n/, "")
      .replace(/: MeshModel/g, "")
      .replace(/import\.meta\.ROLLUP_FILE_URL_(\d+)/g, (_, i) => `"${f}/${i}"`);
    files.forEach((b, i) => giveDrawn(`${f}/${i}`, Uint8Array.from(b).buffer));
    models.push({
      f,
      files: files.length,
      source: (await import(new URL(f, dir).href)) as Record<string, MeshModel>,
      split: (await import(`data:text/javascript,${encodeURIComponent(js)}`)) as Record<string, MeshModel>,
    });
  }
  test("the release build's model files hold the arrays of the source", () => {
    ok(models.length >= 7, `${models.length} model sources`);
    for (const { f, files, source, split } of models) {
      ok(files > 0 && files === Object.keys(source).length, `${f}: ${files} files`);
      for (const [name, m] of Object.entries(source)) {
        ok(split[name].pos === "" && split[name].colPos === m.colPos, `${f} ${name}: not split`);
        const a = meshArrays(m),
          b = meshArrays(split[name]);
        for (const k of ["pos", "nrm", "uv", "idx"] as const)
          ok(a[k].length > 0 && a[k].length === b[k].length && a[k].every((v, i) => v === b[k][i]), `${name}.${k}`);
      }
    }
  });
}
