// Triangles in an order that lets the graphics card use a vertex it has just worked out again (Sander, Nehab and
// Barczak's "tipsify": fans round one vertex after the other, the next one among those still at hand). Only for passes
// that write nothing but depth (the shadow maps), where the order of triangles cannot be seen. The picture's own keep theirs
// (cullTree.ts), and so does the depth pass before the occlusion: it writes normals, and shows the later of two at one depth.

/** Vertices a card is taken to keep. */
const KEEP = 20;

/** Reorders triangles `from`..`to` of `ix` in place. */
export function forReuse(ix: Uint32Array, from: number, to: number): void {
  const n = to - from;
  if (n < 3) return;
  const at = ix.subarray(from * 3, to * 3);
  // the range's own vertices, numbered from 0
  const own = Uint32Array.from(at).sort();
  let nv = 0;
  for (let i = 0; i < own.length; i++) if (!i || own[i] !== own[i - 1]) own[nv++] = own[i];
  const number = (v: number): number => {
    let lo = 0,
      hi = nv - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (own[m] < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const tri = new Uint32Array(n * 3),
    live = new Int32Array(nv),
    first = new Int32Array(nv + 1);
  for (let i = 0; i < n * 3; i++) live[(tri[i] = number(at[i]))]++;
  for (let v = 0; v < nv; v++) first[v + 1] = first[v] + live[v];
  const next = first.slice(0, nv),
    around = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) around[next[tri[i]]++] = (i / 3) | 0;
  const stamp = new Int32Array(nv).fill(-KEEP - 1),
    done = new Uint8Array(n),
    dead: number[] = [];
  let time = 0,
    cursor = 0,
    o = 0;
  for (let f = 0; f >= 0;) {
    const near: number[] = [];
    for (let k = first[f]; k < first[f + 1]; k++) {
      const t = around[k];
      if (done[t]) continue;
      done[t] = 1;
      for (let c = 0; c < 3; c++) {
        const v = tri[t * 3 + c];
        at[o++] = own[v];
        near.push(v);
        dead.push(v);
        live[v]--;
        if (time - stamp[v] > KEEP) stamp[v] = time++;
      }
    }
    let best = -1,
      most = -1;
    for (const v of near) {
      if (live[v] <= 0) continue;
      const age = time - stamp[v],
        p = age + 2 * live[v] <= KEEP ? age : 0;
      if (p > most) ((most = p), (best = v));
    }
    while (best < 0 && dead.length) {
      const v = dead.pop()!;
      if (live[v] > 0) best = v;
    }
    while (best < 0 && cursor < nv) {
      if (live[cursor] > 0) best = cursor;
      cursor++;
    }
    f = best;
  }
}
