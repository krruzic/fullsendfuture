// In-page probes for the load / memory tools (tools/firstload.ts, tools/mobile.ts perf), installed as an init script
// before the game's own code:
// - GPU memory: every WebGL2 texture and renderbuffer allocation is tracked at the context (texStorage / texImage /
//   compressedTexImage / generateMipmap / renderbufferStorage, freed on delete), so the number is what the game
//   really asked the driver for, whatever three.js or a cache holds on to: `__probe.gpu()` -> { texMB, rbMB, textures,
//   top: [...] }, and `.raw()` lists them with their ids (texture.__id). Sizes are the formats' nominal ones (BC7 / ASTC 4x4 1 byte a texel, RGBA8 4, RGBA16F 8, ...).
// - Long main-thread tasks (PerformanceObserver "longtask"): `__probe.long` = [{ t, ms }].
// - CPU-side copies: `__probe.buffers()` sums the ArrayBuffers the scene's textures still hold (compressed mips kept
//   for a re-upload), which the JS heap figure doesn't include.
export const PROBE = `(() => {
  const P = (window.__probe = { long: [], t0: performance.now() });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push({ t: Math.round(e.startTime), ms: Math.round(e.duration) }); }).observe({ type: "longtask", buffered: true });
  } catch {}
  const G = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
  if (!G) return;
  const BPP = { 0x8058: 4, 0x8c43: 4, 0x8051: 4, 0x8c41: 4, 0x881a: 8, 0x8814: 16, 0x881b: 8, 0x8229: 1, 0x822b: 2, 0x822d: 2,
    0x822f: 4, 0x822e: 4, 0x8230: 8, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x81a5: 2, 0x8cad: 8, 0x1908: 4, 0x1907: 4, 0x1909: 1, 0x190a: 2,
    0x1906: 1, 0x1902: 4, 0x84f9: 4, 0x8c3a: 4, 0x8c3d: 4, 0x8056: 2, 0x8057: 2, 0x8d62: 2, 0x8d48: 1,
    0x83f0: 0.5, 0x83f1: 0.5, 0x83f2: 1, 0x83f3: 1, 0x8c4c: 0.5, 0x8c4d: 0.5, 0x8c4e: 1, 0x8c4f: 1, 0x8e8c: 1, 0x8e8d: 1, 0x8e8e: 1, 0x8e8f: 1,
    0x8dbb: 0.5, 0x8dbd: 1, 0x9274: 0.5, 0x9275: 0.5, 0x9278: 1, 0x9279: 1, 0x8d64: 0.5, 0x93b0: 1, 0x93d0: 1 };
  const bpp = (f) => BPP[f] ?? 4;
  const live = new Map();
  let nextId = 1;
  const state = new WeakMap();
  const st = (gl) => { let s = state.get(gl); if (!s) state.set(gl, (s = { unit: 0, bound: {}, rb: null })); return s; };
  const key = (target) => (target >= 0x8515 && target <= 0x851a ? 0x8513 : target);
  const cur = (gl, target) => st(gl).bound[st(gl).unit + ":" + key(target)];
  const wrap = (name, f) => { const o = G[name]; if (o) G[name] = function (...a) { try { f(this, a); } catch {} return o.apply(this, a); }; };
  const oc = G.createTexture;
  G.createTexture = function () { const t = oc.call(this); if (t) { t.__id = nextId++; live.set(t.__id, { levels: {}, mip: 1, w: 0, h: 0, d: 1, fmt: 0, kind: "tex" }); } return t; };
  wrap("deleteTexture", (gl, [t]) => t && live.delete(t.__id));
  wrap("activeTexture", (gl, [u]) => (st(gl).unit = u));
  wrap("bindTexture", (gl, [target, t]) => (st(gl).bound[st(gl).unit + ":" + key(target)] = t));
  const rec = (gl, target) => { const t = cur(gl, target); return t ? live.get(t.__id) : null; };
  const set = (r, target, level, bytes, w, h, d, fmt) => {
    if (!r) return;
    r.levels[target + ":" + level] = bytes;
    if (level === 0) { r.w = w; r.h = h; r.d = d; r.fmt = fmt; }
  };
  const chain = (levels, w, h, d, per, shrinkD) => { let s = 0; for (let i = 0; i < levels; i++) { s += Math.max(1, w >> i) * Math.max(1, h >> i) * (shrinkD ? Math.max(1, d >> i) : d) * per; } return s; };
  wrap("texStorage2D", (gl, [target, levels, f, w, h]) => { const r = rec(gl, target); if (r) { r.levels = { s: chain(levels, w, h, target === 0x8513 ? 6 : 1, bpp(f)) }; r.w = w; r.h = h; r.fmt = f; r.fixed = true; } });
  wrap("texStorage3D", (gl, [target, levels, f, w, h, d]) => { const r = rec(gl, target); if (r) { r.levels = { s: chain(levels, w, h, d, bpp(f), target === 0x806f) }; r.w = w; r.h = h; r.d = d; r.fmt = f; r.fixed = true; } });
  const dims = (a, i) => { if (typeof a[i] === "number" && typeof a[i + 1] === "number" && a.length >= i + 5) return [a[i], a[i + 1]]; const s = a[a.length - 1]; return s ? [s.videoWidth || s.naturalWidth || s.displayWidth || s.width || 0, s.videoHeight || s.naturalHeight || s.displayHeight || s.height || 0] : [0, 0]; };
  wrap("texImage2D", (gl, a) => { const r = rec(gl, a[0]); if (!r || r.fixed) return; const [w, h] = dims(a, 3); set(r, a[0], a[1], w * h * bpp(a[2]), w, h, 1, a[2]); });
  wrap("texImage3D", (gl, a) => { const r = rec(gl, a[0]); if (!r || r.fixed) return; set(r, a[0], a[1], a[3] * a[4] * a[5] * bpp(a[2]), a[3], a[4], a[5], a[2]); });
  wrap("compressedTexImage2D", (gl, a) => { const r = rec(gl, a[0]); if (!r || r.fixed) return; set(r, a[0], a[1], a[3] * a[4] * bpp(a[2]), a[3], a[4], 1, a[2]); });
  wrap("compressedTexImage3D", (gl, a) => { const r = rec(gl, a[0]); if (!r || r.fixed) return; set(r, a[0], a[1], a[3] * a[4] * a[5] * bpp(a[2]), a[3], a[4], a[5], a[2]); });
  wrap("generateMipmap", (gl, [target]) => { const r = rec(gl, target); if (r && !r.fixed) r.mip = 4 / 3; });
  // vertex / index buffers
  const vbufs = new Map();
  const ocb = G.createBuffer;
  G.createBuffer = function () { const b = ocb.call(this); if (b) b.__id = nextId++; return b; };
  wrap("bindBuffer", (gl, [target, b]) => (st(gl).bound["b" + target] = b));
  wrap("bufferData", (gl, [target, d]) => { const b = st(gl).bound["b" + target]; if (b) vbufs.set(b.__id, typeof d === "number" ? d : d ? d.byteLength : 0); });
  wrap("deleteBuffer", (gl, [b]) => b && vbufs.delete(b.__id));
  const orb = G.createRenderbuffer;
  G.createRenderbuffer = function () { const t = orb.call(this); if (t) { t.__id = nextId++; live.set(t.__id, { levels: {}, mip: 1, w: 0, h: 0, d: 1, fmt: 0, kind: "rb" }); } return t; };
  wrap("deleteRenderbuffer", (gl, [t]) => t && live.delete(t.__id));
  wrap("bindRenderbuffer", (gl, [, t]) => (st(gl).rb = t));
  const rbs = (gl, f, w, h, n) => { const t = st(gl).rb; const r = t && live.get(t.__id); if (r) { r.levels = { s: w * h * bpp(f) * Math.max(1, n) }; r.w = w; r.h = h; r.fmt = f; } };
  wrap("renderbufferStorage", (gl, [, f, w, h]) => rbs(gl, f, w, h, 1));
  wrap("renderbufferStorageMultisample", (gl, [, n, f, w, h]) => rbs(gl, f, w, h, n));
  const bytes = (r) => Object.values(r.levels).reduce((a, b) => a + b, 0) * r.mip;
  // who holds a texture: the material property / uniform and the image's source, found by walking the game's scene
  const labels = () => {
    const out = new Map();
    const rb = window.rb;
    if (!rb || !rb.renderer) return out;
    const props = rb.renderer.gl.properties;
    const visit = (v, k, o) => {
      if (!v || typeof v !== "object" || !v.isTexture) return;
      const w = props.get(v).__webglTexture;
      if (!w || out.has(w.__id)) return;
      const src = v.image && (v.image.currentSrc || v.image.src);
      out.set(w.__id, k + (src ? " " + String(src).split("/").pop() : v.isCanvasTexture ? " canvas" : v.isDataTexture ? " data" : "") + (o.name ? " @" + o.name : ""));
    };
    rb.renderer.scene.traverse((o) => { for (const m of [].concat(o.material ?? [])) { for (const k in m) visit(m[k], k, o); if (m.uniforms) for (const k in m.uniforms) visit(m.uniforms[k] && m.uniforms[k].value, k, o); } });
    return out;
  };
  P.gpu = (top = 0) => {
    let tex = 0, rb = 0, n = 0;
    const rows = [];
    const names = top ? labels() : new Map();
    for (const [id, r] of live) {
      const b = bytes(r);
      if (r.kind === "rb") rb += b; else { tex += b; n++; }
      rows.push([b, (b / 1e6).toFixed(1) + "MB " + r.kind + " " + r.w + "x" + r.h + (r.d > 1 ? "x" + r.d : "") + " 0x" + r.fmt.toString(16) + (names.has(id) ? " " + names.get(id) : "")]);
    }
    rows.sort((a, b) => b[0] - a[0]);
    return { texMB: Math.round(tex / 1e5) / 10, rbMB: Math.round(rb / 1e5) / 10, bufMB: Math.round([...vbufs.values()].reduce((a, b) => a + b, 0) / 1e5) / 10, textures: n, top: rows.slice(0, top).map((r) => r[1]) };
  };
  P.raw = () => [...live].map(([id, r]) => ({ id, mb: bytes(r) / 1e6, w: r.w, h: r.h, d: r.d, fmt: r.fmt, kind: r.kind })).sort((a, b) => b.mb - a.mb);
  P.buffers = () => {
    const rb = window.rb;
    if (!rb || !rb.renderer) return 0;
    const seen = new Set();
    let sum = 0;
    const visit = (v) => {
      if (!v || typeof v !== "object" || !v.isTexture || seen.has(v.uuid)) return;
      seen.add(v.uuid);
      for (const m of v.mipmaps ?? []) sum += m && m.data && m.data.byteLength ? m.data.byteLength : 0;
      const d = v.image && v.image.data;
      if (d && d.byteLength) sum += d.byteLength;
    };
    rb.renderer.scene.traverse((o) => { for (const m of [].concat(o.material ?? [])) { for (const k in m) visit(m[k]); if (m.uniforms) for (const k in m.uniforms) visit(m.uniforms[k] && m.uniforms[k].value); } });
    return Math.round(sum / 1e5) / 10;
  };
})();`;
