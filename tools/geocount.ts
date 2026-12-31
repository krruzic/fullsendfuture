// What a frame draws, counted (docs/handoff/perf4-geo.md): the same frozen frames on any machine, so before and after
// compare exactly. Per arena and per pass (moving shadows, the views' depth pass, the views' picture, the rest): draws,
// thousands of triangles and of vertices, instances, and how much of it no pixel shows (each draw in an occlusion
// query: nothing of it passed the depth test where it was drawn). By kind of thing, and with --by=mesh by object. State:
// programs, vertex arrays, buffers, textures, uniforms a frame. Memory: textures, buffers, targets by what was asked of GL.
//   node --experimental-transform-types tools/geocount.ts [arena ...] [--players=4] [--views=quad-a,quad-b] [--tag=x]
//     [--by=mesh] [--top=40] [--query=...] [--vs=<tag>]
// Owner's settings (HIGH, reflections off, occlusion HIGH, shadows LOW, scale 0.625). Saved in runs/geocount/<tag>.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { goTo, openStill, type View } from "./lib/still.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const named = argv.filter((a) => !a.startsWith("--"));
const arenas = named.length ? named : Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");
const views = opt("views", "quad-a,quad-b").split(",") as View[];

const SPY = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const S = (window.__geo = { on: false, who: null, draws: [], n: {}, mem: new Map(), wait: [], ctx: null });
  const add = (k, v = 1) => { if (S.on) S.n[k] = (S.n[k] || 0) + v; };
  const tri = (m, n) => (m === 4 ? n / 3 : m === 5 || m === 6 ? n - 2 : 0);
  const draw = (k, get) => {
    const f = P[k];
    P[k] = function (...a) {
      if (!S.on || this !== S.ctx) return f.apply(this, a);
      const [mode, count, inst] = get(a);
      const q = this.createQuery();
      this.beginQuery(this.ANY_SAMPLES_PASSED, q);
      f.apply(this, a);
      this.endQuery(this.ANY_SAMPLES_PASSED);
      const w = S.who || { name: "(passes)", pass: "other", verts: count };
      S.wait.push([q, { ...w, tris: tri(mode, count) * inst, verts: Math.min(w.verts, count) * inst, inst, seen: true }]);
    };
  };
  draw("drawArrays", (a) => [a[0], a[2], 1]);
  draw("drawElements", (a) => [a[0], a[1], 1]);
  draw("drawArraysInstanced", (a) => [a[0], a[2], a[3]]);
  draw("drawElementsInstanced", (a) => [a[0], a[1], a[4]]);
  for (const [k, n] of [["useProgram", "programs"], ["bindVertexArray", "vaos"], ["bindBuffer", "buffers"], ["bindTexture", "textures"], ["bufferSubData", "uploads"], ["copyBufferSubData", "copies"]]) {
    const f = P[k];
    P[k] = function (...a) { if (S.ctx === this) { add(n); if (k === "bufferSubData") add("upKB", (a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2].byteLength) / 1024); } return f.apply(this, a); };
  }
  for (const k of Object.getOwnPropertyNames(P)) if (/^uniform(\\d|Matrix)/.test(k)) {
    const f = P[k];
    P[k] = function (...a) { if (S.ctx === this) add("uniforms"); return f.apply(this, a); };
  }
  // memory
  const per = { 0x8058: 32, 0x8c43: 32, 0x881a: 64, 0x8229: 8, 0x822b: 16, 0x8c3a: 32, 0x822d: 16, 0x822f: 32, 0x8814: 128, 0x822e: 32, 0x8230: 64,
    0x81a5: 16, 0x81a6: 32, 0x8cac: 32, 0x88f0: 32, 0x8051: 24, 0x8c41: 24, 0x8232: 8, 0x8d7c: 32, 0x8236: 32, 0x8d70: 128, 0x8d88: 64,
    0x8e8c: 8, 0x8e8d: 8, 0x8e8e: 8, 0x8e8f: 8, 0x83f0: 4, 0x83f1: 4, 0x83f2: 8, 0x83f3: 8, 0x8c4c: 4, 0x8c4d: 4, 0x8c4e: 8, 0x8c4f: 8,
    0x9274: 4, 0x9275: 4, 0x9278: 8, 0x9279: 8, 0x93b0: 8, 0x93d0: 8, 0x8dbb: 4, 0x8dbd: 8 };
  const st = new WeakMap(), of = (g) => { let s = st.get(g); if (!s) st.set(g, (s = { unit: 0, t: {}, b: {}, r: null })); return s; };
  const put = (o, kind, bytes, what) => { if (o) S.mem.set(o, { kind, bytes, what }); };
  const wrap = (k, before) => { const f = P[k]; P[k] = function (...a) { before.call(this, of(this), ...a); return f.apply(this, a); }; };
  wrap("activeTexture", (s, u) => { s.unit = u; });
  wrap("bindTexture", (s, t, o) => { s.t[s.unit + ":" + t] = o; });
  wrap("bindBuffer", (s, t, o) => { s.b[t] = o; });
  wrap("bindRenderbuffer", (s, t, o) => { s.r = o; });
  const cur = (s, t) => s.t[s.unit + ":" + (t >= 0x8515 && t <= 0x851a ? 0x8513 : t)];
  const chain = (levels, w, h, d, f, vol) => { let n = 0; for (let i = 0; i < levels; i++) { const W = Math.max(1, w >> i), H = Math.max(1, h >> i); const c = (per[f] || 32); n += (f >= 0x83f0 && f <= 0x93e0 && c <= 8 && (f >= 0x8e8c && f <= 0x8e8f || f < 0x8500 || (f >= 0x8c4c && f <= 0x8c4f) || f >= 0x9270 || f === 0x8dbb || f === 0x8dbd) ? Math.ceil(W / 4) * 4 * Math.ceil(H / 4) * 4 : W * H) * d * c / 8; } return n; };
  wrap("texStorage2D", (s, t, l, f, w, h) => put(cur(s, t), "texture", chain(l, w, h, t === 0x8513 ? 6 : 1, f), [w, h, 1, l, f.toString(16)].join(" ")));
  wrap("texStorage3D", (s, t, l, f, w, h, d) => put(cur(s, t), "texture", chain(l, w, h, d, f), [w, h, d, l, f.toString(16)].join(" ")));
  const grow = (s, t, l, f, w, h, d) => { const o = cur(s, t); if (!o) return; const e = S.mem.get(o) || { kind: "texture", lv: {}, what: [w, h, d, f.toString(16)].join(" ") }; if (!e.lv) return; e.lv[t + ":" + l] = chain(1, w, h, d, f); e.bytes = Object.values(e.lv).reduce((x, y) => x + y, 0); S.mem.set(o, e); };
  wrap("texImage2D", (s, t, l, f, ...r) => grow(s, t, l, f, r.length > 3 ? r[0] : r[2].width || r[2].videoWidth || 1, r.length > 3 ? r[1] : r[2].height || r[2].videoHeight || 1, 1));
  wrap("texImage3D", (s, t, l, f, w, h, d) => grow(s, t, l, f, w, h, d));
  wrap("bufferData", (s, t, d) => put(s.b[t], t === 0x8893 ? "index" : "vertex", typeof d === "number" ? d : d ? d.byteLength : 0, ""));
  wrap("renderbufferStorageMultisample", (s, t, n, f, w, h) => put(s.r, "target", w * h * (per[f] || 32) / 8 * Math.max(1, n), [w, h, n, f.toString(16)].join(" ")));
  wrap("renderbufferStorage", (s, t, f, w, h) => put(s.r, "target", w * h * (per[f] || 32) / 8, [w, h, 1, f.toString(16)].join(" ")));
  for (const k of ["deleteTexture", "deleteBuffer", "deleteRenderbuffer"]) wrap(k, (s, o) => { S.mem.delete(o); });
})()`;

interface Draw {
  name: string;
  pass: string;
  cat: string;
  tris: number;
  verts: number;
  inst: number;
  seen: boolean;
}
interface Row {
  draws: number;
  tris: number;
  verts: number;
  blind: number;
  blindDraws: number;
}
interface Saved {
  frames: number;
  pass: Record<string, Row>;
  cat: Record<string, Row>;
  mesh: Record<string, Row>;
  state: Record<string, number>;
  mem: Record<string, number>;
  big: string[];
}

mkdirSync("runs/geocount", { recursive: true });
const browser = await launchBrowser();
const base = await captureUrl();
const saved: Record<string, Saved> = {};
const file = (t: string) => `runs/geocount/${t}.json`;
const was =
  opt("vs", "") && existsSync(file(opt("vs", ""))) ? JSON.parse(readFileSync(file(opt("vs", "")), "utf8")) : {};
try {
  for (const arena of arenas) {
    const new0 = browser.newPage.bind(browser);
    browser.newPage = async (o) => {
      const p = await new0(o);
      await p.addInitScript(SPY);
      return p;
    };
    const open = openStill(browser, base, arena, {
      players: opt("players", "4"),
      query: `shadows=low&ao=high&refl=off&over=0.625${opt("query", "") ? "&" + opt("query", "") : ""}`,
    });
    const got0 = await open.catch((e: unknown) => String(e).split("\n")[0]);
    browser.newPage = new0;
    // (Station's trains never hold still)
    if (typeof got0 === "string") {
      console.log(`\n${arena}: not counted: ${got0}`);
      continue;
    }
    const { page, errors } = got0;
    const all: Draw[] = [];
    const state: Record<string, number> = {};
    for (const v of views) {
      await goTo(page, v);
      const got = await page.evaluate(async () => {
        type O = {
          name: string;
          type: string;
          id: number;
          parent: O | null;
          children: O[];
          userData: Record<string, unknown>;
          renderOrder: number;
        };
        type Mat = { type: string; name: string; transparent: boolean };
        type Geo = { index: { count: number } | null; attributes: Record<string, { count: number }> };
        const W = window as unknown as {
          __pump(ms: number): void;
          __geo: {
            on: boolean;
            who: unknown;
            ctx: unknown;
            n: Record<string, number>;
            wait: [WebGLQuery, Record<string, unknown>][];
          };
          rb: Record<string, unknown>;
        };
        const rb = W.rb as unknown as {
          renderer: {
            scene: O;
            gfx: { casters: { scene: O }; screen: { solids: O } };
            gl: {
              getContext(): WebGL2RenderingContext;
              renderBufferDirect(...a: unknown[]): void;
            };
          };
          arenaFx: { mesh: O };
          carViews: { root: O };
          fx: { root: O };
          rulesView: { root: O } | null;
          props: O;
          marks: { root: O } | null;
          trees: { root: O } | null;
          parked: { root: O } | null;
          trains: { root: O } | null;
          ooze: { root: O } | null;
        };
        const R = rb.renderer,
          G = W.__geo,
          gl = R.gl.getContext();
        const known: [O | null | undefined, string][] = [
          [rb.arenaFx?.mesh, "arena"],
          [rb.carViews?.root, "cars"],
          [rb.fx?.root, "effects"],
          [rb.rulesView?.root, "rules"],
          [rb.marks?.root, "edge lamps"],
          [rb.trees?.root, "trees"],
          [rb.parked?.root, "parked cars"],
          [rb.trains?.root, "trains"],
          [rb.ooze?.root, "ooze"],
        ];
        const of = (o: O): [string, string] => {
          const path: string[] = [];
          let cat = "";
          for (let p: O | null = o; p; p = p.parent) {
            const k = known.find(([r]) => r === p);
            if (k) {
              cat = k[1];
              break;
            }
            if (p.userData.env) cat ||= "surroundings";
            if (p === rb.props) cat ||= "dressing";
            path.unshift(`${p.name || p.type[0]}${p.parent ? p.parent.children.indexOf(p) : ""}`);
          }
          return [cat || "backdrop", path.join("/")];
        };
        // (counted where three.js draws: src/view/own.ts draws the same things)
        (R as unknown as { own: unknown }).own = null;
        const direct = R.gl.renderBufferDirect;
        R.gl.renderBufferDirect = (...a: unknown[]) => {
          const scene = a[1] as O | null,
            geo = a[2] as Geo,
            mat = a[3] as Mat,
            o = a[4] as O;
          const pass =
            scene === R.scene
              ? "views"
              : scene === R.gfx.casters.scene
                ? (a[0] as { isPerspectiveCamera?: boolean }).isPerspectiveCamera
                  ? "depth: cars"
                  : "shadow"
                : scene === R.gfx.screen.solids
                  ? "depth: arena"
                  : "other";
          const [cat, path] = scene === R.scene ? of(o) : ["", `${o.parent ? o.parent.children.indexOf(o) : ""}`];
          G.who = {
            pass,
            cat: pass === "views" ? cat : pass,
            name: `${pass}|${cat}|${path} ${mat.name || mat.type.replace("Material", "")}${mat.transparent ? " ~" : ""}`,
            verts: geo.attributes.position?.count ?? geo.index?.count ?? 0,
          };
          direct.apply(R.gl, a as never);
          G.who = null;
        };
        G.ctx = gl;
        G.n = {};
        G.wait = [];
        G.on = true;
        const N = 4;
        for (let i = 0; i < N; i++) W.__pump(1000 / 60);
        G.on = false;
        R.gl.renderBufferDirect = direct;
        gl.flush();
        const out: Record<string, unknown>[] = [];
        for (const [q, d] of G.wait) {
          while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise((r) => setTimeout(r, 5));
          out.push({ ...d, seen: !!gl.getQueryParameter(q, gl.QUERY_RESULT) });
          gl.deleteQuery(q);
        }
        for (const k in G.n) G.n[k] /= N;
        return { out: out as never, n: G.n, N };
      });
      for (const d of got.out as Draw[]) all.push({ ...d, cat: d.cat ?? "passes" });
      for (const [k, x] of Object.entries(got.n)) state[k] = (state[k] ?? 0) + x / views.length;
    }
    const frames = views.length * 4;
    const mem = await page.evaluate(() => {
      const G = (window as unknown as { __geo: { mem: Map<unknown, { kind: string; bytes: number; what: string }> } })
        .__geo;
      const sum: Record<string, number> = {};
      const list = [...G.mem.values()];
      for (const m of list) sum[m.kind] = (sum[m.kind] ?? 0) + (m.bytes || 0) / 2 ** 20;
      list.sort((a, b) => b.bytes - a.bytes);
      return { sum, big: list.slice(0, 40).map((m) => `${(m.bytes / 2 ** 20).toFixed(1)} MB ${m.kind} ${m.what}`) };
    });
    const by = (key: (d: Draw) => string) => {
      const t: Record<string, Row> = {};
      for (const d of all) {
        const r = (t[key(d)] ??= { draws: 0, tris: 0, verts: 0, blind: 0, blindDraws: 0 });
        r.draws += 1 / frames;
        r.tris += d.tris / frames / 1000;
        r.verts += d.verts / frames / 1000;
        if (!d.seen) ((r.blind += d.tris / frames / 1000), (r.blindDraws += 1 / frames));
      }
      return t;
    };
    const s: Saved = (saved[arena] = {
      frames,
      pass: by((d) => d.pass),
      cat: by((d) => d.cat),
      mesh: by((d) => d.name),
      state,
      mem: mem.sum,
      big: mem.big,
    });
    const old = was[arena] as Saved | undefined;
    const line = (name: string, r: Row, o?: Row) =>
      `${name.padEnd(34)}${r.draws.toFixed(1).padStart(7)}${r.tris.toFixed(1).padStart(9)}${r.verts.toFixed(1).padStart(9)}${r.blindDraws.toFixed(1).padStart(8)}${r.blind.toFixed(1).padStart(8)}${o ? `   was ${o.draws.toFixed(1)} / ${o.tris.toFixed(1)}` : ""}`;
    const total = (t: Record<string, Row>): Row =>
      Object.values(t).reduce(
        (a, r) => ({
          draws: a.draws + r.draws,
          tris: a.tris + r.tris,
          verts: a.verts + r.verts,
          blind: a.blind + r.blind,
          blindDraws: a.blindDraws + r.blindDraws,
        }),
        { draws: 0, tris: 0, verts: 0, blind: 0, blindDraws: 0 },
      );
    console.log(`\n${arena}${errors.length ? ` PAGE ERRORS ${errors[0]}` : ""}`);
    console.log(`${"".padEnd(34)}  draws    ktris   kverts  unseen   ktris`);
    console.log(line("all", total(s.pass), old && total(old.pass)));
    for (const [k, r] of Object.entries(s.pass)) console.log(line(` ${k}`, r, old?.pass[k]));
    for (const [k, r] of Object.entries(s.cat).sort((a, b) => b[1].tris - a[1].tris))
      if (!s.pass[k] && k !== "passes") console.log(line(`   ${k}`, r, old?.cat[k]));
    if (opt("by", "") === "mesh")
      for (const [k, r] of Object.entries(s.mesh)
        .sort((a, b) => b[1].tris - a[1].tris)
        .slice(0, Number(opt("top", "40"))))
        console.log(line(`     ${k}`, r, old?.mesh[k]));
    const nums = (o: Record<string, number>) =>
      Object.entries(o)
        .map(([k, v]) => `${k} ${v.toFixed(0)}`)
        .join(", ");
    console.log(`  state a frame: ${nums(s.state)}${old ? `\n            was: ${nums(old.state)}` : ""}`);
    console.log(`  memory, MB: ${nums(s.mem)}${old ? `\n         was: ${nums(old.mem)}` : ""}`);
    writeFileSync(file(opt("tag", "last")), JSON.stringify(saved, null, 1));
    await page.close();
  }
} finally {
  await browser.close();
}
