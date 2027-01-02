// Surroundings tests (src/view/surround.ts): every arena's world beyond the walls stays outside the play space (no
// vertex inside the air fence), is deterministic, and keeps to its draw budget.
import { createHash } from "node:crypto";
import * as THREE from "three";
import lawn from "../data/lawn.json" with { type: "json" };
import { lawnPixels } from "../src/view/lawn.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { fenceOf } from "../src/sim/arena.ts";
import { hasSurround, makeSurround, SURROUND_CLEAR } from "../src/view/surround.ts";
import { THEMES } from "../src/view/themes.ts";
import { buildArena } from "../src/sim/arena.ts";
import { covered } from "../tools/lib/cover.ts";
import { drawnTris, remaining } from "../src/view/coplanar.ts";
import { boardFits, layoutOf, type Board } from "../src/view/boardSpots.ts";
import { arenaGeo } from "../src/view/arenaPrep.ts";
import { shopBays } from "../src/view/shopBays.ts";
import { boostPieces } from "../src/sim/arenas/kit.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export function surroundTests(test: T, ok: Ok): void {
  test("billboards: none stands in the play space or on a drivable roof, none passes through geometry", () => {
    for (const [name, def] of Object.entries(BATTLE_ARENAS)) {
      const L = layoutOf(buildArena(def));
      const fence = fenceOf(def);
      for (const b of arenaGeo(def).boards) {
        ok(boardFits(b, L), `${name}: board at ${b.p.join(",")} does not fit`);
        const a = (b.yaw * Math.PI) / 180;
        const inside = [-1, 0, 1].some((s) => {
          const x = b.p[0] + Math.cos(a) * (b.w / 2) * s,
            z = b.p[2] - Math.sin(a) * (b.w / 2) * s;
          return (
            !!fence &&
            ("r" in fence
              ? Math.hypot(x, z) < fence.r - 0.1
              : Math.abs(x) < fence.hx - 0.1 && Math.abs(z) < fence.hz - 0.1)
          );
        });
        // (a blade banner stands off a wall on its bracket, above the cars: boardFits checks nothing crosses it)
        ok(
          !inside || b.blade || (!b.frame && !b.legs),
          `${name}: a framed / legged board in the play space at ${b.p.join(",")}`,
        );
      }
    }
    // the reported one: a roof frame across Downtown's rooftop run (z ~ -42), cars drove through it
    const run: Board = { p: [-57, 10, -42], yaw: 0, w: 18, h: 4.5, kind: "wide", lit: 0.7, frame: 0.5, legs: 8 };
    ok(!boardFits(run, layoutOf(buildArena(BATTLE_ARENAS.downtown))), "a frame on Downtown's rooftop run fits");
  });
  test("the Plaza's lawn map is of the layout as it is", () => {
    const now = createHash("sha1").update(lawnPixels(8)).digest("hex");
    ok(now === lawn.sha1, "stale: node --experimental-transform-types tools/lawnmap.ts");
  });
  test("shop fronts hang on buildings only: none on a boost ramp or another set piece", () => {
    const def = BATTLE_ARENAS.downtown;
    const ramps = boostPieces(def.prims).filter((q) => q.kind === "ramp");
    ok(ramps.length === 5, `${ramps.length} boost ramps`);
    for (const b of shopBays(buildArena(def)))
      for (const r of ramps)
        ok(
          Math.hypot(b.o[0] - r.p[0], b.o[2] - r.p[2]) > 4 || Math.abs(b.o[1] - r.p[1]) > 1,
          `a shop at a ramp: ${b.o}`,
        );
  });
  test("every shop front on Downtown's streets stands whole: nothing solid against it, from pier to pier", () => {
    const arena = buildArena(BATTLE_ARENAS.downtown);
    let n = 0;
    for (const b of shopBays(arena)) {
      const [x, , z] = b.o;
      // (the blocks' other faces are inside the street wall's buildings)
      if (Math.abs(x) > 69.9 && Math.abs(b.n[0]) > 0.5) continue;
      if (Math.abs(z) > 129.9 && Math.abs(b.n[2]) > 0.5) continue;
      n++;
      for (let u = 0.1; u < b.w; u += 0.2) {
        const p = { x: x + b.a[0] * u + b.n[0] * 0.15, y: b.o[1] + 9, z: z + b.a[2] * u + b.n[2] * 0.15 };
        const h = arena.world.raycast(p, { x: 0, y: -1, z: 0 }, 10);
        ok(!!h && Math.abs(h.point.y - b.o[1]) < 0.05, `a shop at ${b.o} is cut ${u.toFixed(1)} m along`);
      }
    }
    ok(n === 62, `${n} shop fronts`);
  });
  for (const [name, def] of Object.entries(BATTLE_ARENAS)) {
    if (!hasSurround(name)) continue;
    test(`surround ${name}: outside the play space, deterministic, a few draws`, () => {
      const th = THEMES[def.theme ?? name];
      const a = makeSurround(def, th)!;
      const fence = fenceOf(def)!;
      let n = 0,
        draws = 0,
        unseen = 0,
        sum = 0;
      a.root.updateMatrixWorld(true);
      a.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // (what a battle's cameras do not see is not drawn in one: airfield.ts `low`)
        let shown = true;
        for (let q: THREE.Object3D | null = m; q; q = q.parent) if (q.userData.low) shown = false;
        if (shown) draws++;
        else unseen++;
        // instanced sprites / puffs carry their positions in instance attributes, drawn outside by construction
        if ((m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || m.userData.air) return;
        const p = m.geometry.getAttribute("position");
        const v = new THREE.Vector3();
        // instanced meshes (parked aircraft): every instance placed
        const im = m as unknown as THREE.InstancedMesh;
        const mats = im.isInstancedMesh
          ? Array.from({ length: im.count }, (_, k) => {
              const t = new THREE.Matrix4();
              im.getMatrixAt(k, t);
              return t.premultiply(m.matrixWorld);
            })
          : [m.matrixWorld];
        for (const mw of mats)
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(mw);
            sum += v.x * 0.37 + v.y * 0.11 + v.z * 0.29;
            const inside =
              "r" in fence
                ? Math.hypot(v.x, v.z) < fence.r - 0.01
                : Math.abs(v.x) < fence.hx - 0.01 && Math.abs(v.z) < fence.hz - 0.01;
            // over the play space only above what a car can reach (Melee's roof: SURROUND_CLEAR)
            if (inside && v.y < (SURROUND_CLEAR[name] ?? Infinity)) n++;
          }
      });
      ok(n === 0, `${n} vertices inside the air fence`);
      // (the Station: its shops' rooms are a draw of their own, src/view/interiors.ts, instead of 19 thousand triangles)
      // (the Lodge: the lift's cabins in the yard are the model, those up the mountain a light one: src/view/env/lift.ts)
      ok(draws <= (name === "station" || name === "tundra" ? 17 : 16), `${draws} draws`);
      ok(unseen <= 22, `${unseen} draws outside the battle's view`);
      const b = makeSurround(def, th)!;
      let sum2 = 0;
      b.root.updateMatrixWorld(true);
      b.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || (m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return;
        const p = m.geometry.getAttribute("position");
        for (let i = 0; i < p.count; i++) sum2 += p.getX(i) * 0.37 + p.getY(i) * 0.11 + p.getZ(i) * 0.29;
      });
      let sum1 = 0;
      a.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || (m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return;
        const p = m.geometry.getAttribute("position");
        for (let i = 0; i < p.count; i++) sum1 += p.getX(i) * 0.37 + p.getY(i) * 0.11 + p.getZ(i) * 0.29;
      });
      void sum;
      ok(Math.abs(sum1 - sum2) < 1e-3, "not deterministic");
    });
  }
}

export function coverTests(test: T, ok: Ok): void {
  test("cover: nothing stands in front of a door, a window or a sign of the Lodge or its yard (tools/covertest.ts)", () => {
    const { seen, bad } = covered(BATTLE_ARENAS.tundra);
    ok(seen > 300, `only ${seen} looked at`);
    ok(
      !bad.length,
      bad
        .slice(0, 5)
        .map((b) => `${b.what} at ${b.at.map((v) => v.toFixed(0))} by ${b.by}`)
        .join("; "),
    );
  });
}

/** The Lodge's snow: each drift's outer edge is under what it lies on. */
export function driftTests(test: T, ok: Ok): void {
  test("drifts: none of the snow against the Lodge's yard wall floats", () => {
    const def = BATTLE_ARENAS.tundra,
      W = buildArena(def).world,
      bad: string[] = [];
    let seen = 0;
    for (const p of def.prims) {
      if (p.t !== "patch" || p.skin !== "drift" || p.tag !== "yard wall" || p.rows.length !== 6) continue;
      seen++;
      const a = ((p.yaw ?? 0) * Math.PI) / 180;
      for (const v of p.rows[p.rows.length - 1]) {
        const x = p.p[0] + v[0] * Math.cos(a) + v[2] * Math.sin(a),
          y = p.p[1] + v[1],
          z = p.p[2] - v[0] * Math.sin(a) + v[2] * Math.cos(a);
        const hit = W.down({ x, y: y + 3, z }, 12);
        if (hit && y > hit.point.y + 0.03) bad.push(`(${-x | 0}, ${z | 0}) ${(y - hit.point.y).toFixed(2)} m up`);
      }
    }
    ok(seen > 30, `only ${seen} looked at`);
    ok(!bad.length, bad.slice(0, 6).join("; "));
  });
}

export function coplanarTests(test: T, ok: Ok): void {
  test("coplanar: no drawn faces z-fight in any arena (src/view/coplanar.ts drawnTris), the sim's triangles untouched", () => {
    for (const [name, def] of Object.entries(BATTLE_ARENAS)) {
      if (name === "hirise") continue;
      const a = buildArena(def);
      const before = a.tris.map((t) => [t.hidden ?? false, t.a.x, t.a.y, t.a.z]);
      const left = remaining(drawnTris(a)).filter((r) => r.area > 0.05);
      ok(!left.length, `${name}: ${left.length} coplanar overlaps left (tools/coplanar.ts ${name})`);
      ok(
        a.tris.every(
          (t, i) => (t.hidden ?? false) === before[i][0] && t.a.x === before[i][1] && t.a.y === before[i][2],
        ),
        `${name}: drawnTris changed the arena's own triangles`,
      );
    }
  });
}
