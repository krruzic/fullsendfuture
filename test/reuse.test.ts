// src/view/reuse.ts: the same triangles, each still wound the way it was, and fewer vertices worked out for them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forReuse } from "../src/view/reuse.ts";

const worked = (ix: Uint32Array): number => {
  const at = new Map<number, number>();
  let c = 0;
  for (const v of ix) if (c - (at.get(v) ?? -99) >= 20) at.set(v, c++);
  return c;
};

test("forReuse keeps every triangle and its winding", () => {
  const S = 40,
    list: number[][] = [];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const a = y * 97 + x + 1000;
      list.push([a, a + 1, a + 98], [a, a + 98, a + 97]);
    }
  // (shuffled, one twice, one of no area)
  for (let i = list.length - 1, s = 7; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  list.push(list[3], [1000, 1000, 1001]);
  const ix = Uint32Array.from(list.flat()),
    was = ix.slice();
  forReuse(ix, 5, list.length);
  assert.deepEqual(ix.subarray(0, 15), was.subarray(0, 15));
  const key = (a: Uint32Array) =>
    Array.from({ length: a.length / 3 }, (_, t) => {
      const q = [...a.subarray(t * 3, t * 3 + 3)];
      const k = q.indexOf(Math.min(...q));
      return [q[k], q[(k + 1) % 3], q[(k + 2) % 3]].join();
    }).sort();
  assert.deepEqual(key(ix), key(was));
  assert.ok(worked(ix) < worked(was) * 0.4, `${worked(was)} -> ${worked(ix)}`);
});
