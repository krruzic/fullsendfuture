// Runs inside the game's page, before its own scripts (tools/perf3400.ts puts it there): the owner's settings into the
// save, the frame counter into the frame loop, and in the modes that ask for it the passes' names round the renderer's
// own methods. It needs no hook in the game but `Game.every`, so any commit since that can be measured.
// Modes: clean (frames, the profiler's sections, one GPU query a frame), cpu (self time per pass), gpu (a query per
// pass), fine (a query per kind of thing in the views' own drawing), deep (the same, per object of the surroundings and
// the dressing; what each is: `what` in the JSON), calls (GL calls per pass).
(() => {
  const C = window.__rigCfg;
  if (!C || window.__rig) return;
  const now = performance.now.bind(performance);
  localStorage.setItem("rushbattle.save.v1", JSON.stringify({ v: 2, settings: C.settings }));
  const rig = (window.__rig = { state: "loading", mode: C.mode });
  const tell = (what) => {
    rig.state = what;
    window.rigEvent?.(what);
  };

  // ── labels ──
  let label = "other";
  const labels = {};
  const at = (l) => (labels[l] ??= { ms: 0, gpu: 0, n: {} });
  let since = 0,
    counting = false;
  const cpu = C.mode === "cpu",
    gpu = C.mode === "gpu" || C.mode === "fine" || C.mode === "deep",
    calls = C.mode === "calls";
  let H = null; // the HUD's own context's
  let T = null; // the GPU's stopwatch of the game's context
  const to = (l) => {
    if (l === label) return l;
    const was = label;
    if (cpu && counting) {
      const t = now();
      at(was).ms += t - since;
      since = t;
    }
    label = l;
    T?.to(l);
    return was;
  };
  const wrap = (o, k, name) => {
    const f = o?.[k];
    if (typeof f !== "function") return void (rig.missing ??= []).push(k);
    o[k] = function (...a) {
      const l = typeof name === "function" ? name.call(this, ...a) : name;
      if (!l) return f.apply(this, a);
      const was = to(l);
      try {
        return f.apply(this, a);
      } finally {
        to(was);
      }
    };
  };

  class Watch {
    constructor(gl) {
      this.gl = gl;
      this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      this.free = [];
      this.wait = [];
      this.open = false;
      this.on = false;
    }
    to(l) {
      if (!this.ext) return;
      const { gl, ext } = this;
      if (this.open) gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.open = false;
      if (!l || !this.on) return;
      const q = this.free.pop() ?? gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      this.wait.push({ q, l, f: frame });
      this.open = true;
    }
    read(put) {
      if (!this.ext) return;
      const gl = this.gl;
      while (this.wait.length) {
        const w = this.wait[0];
        if (this.open && this.wait.length === 1) break;
        if (!gl.getQueryParameter(w.q, gl.QUERY_RESULT_AVAILABLE)) break;
        put(w.l, w.f, gl.getQueryParameter(w.q, gl.QUERY_RESULT) / 1e6);
        this.free.push(w.q);
        this.wait.shift();
      }
    }
  }

  // ── what GL is asked to do ──
  if (calls) {
    const P = WebGL2RenderingContext.prototype;
    const add = (k, n = 1) => {
      if (!counting) return;
      const c = at(label).n;
      c[k] = (c[k] ?? 0) + n;
    };
    const tri = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : 0);
    const spy = {
      drawArrays: (m, _f, n) => (add("draws"), add("tris", tri(m, n))),
      drawElements: (m, n) => (add("draws"), add("tris", tri(m, n))),
      drawArraysInstanced: (m, _f, n, i) => (add("draws"), add("tris", tri(m, n) * i)),
      drawElementsInstanced: (m, n, _t, _o, i) => (add("draws"), add("tris", tri(m, n) * i)),
      useProgram: () => add("programs"),
      bindTexture: () => add("textures"),
      bindVertexArray: () => add("vaos"),
      bindFramebuffer: () => add("targets"),
      clear: () => add("clears"),
      blitFramebuffer: () => add("blits"),
      bufferSubData: (_t, _o, d, _s, n) => (
        add("uploads"),
        add("upBytes", n ? n * (d.BYTES_PER_ELEMENT ?? 1) : (d?.byteLength ?? 0))
      ),
      bufferData: (_t, d) => (add("uploads"), add("upBytes", typeof d === "number" ? 0 : (d?.byteLength ?? 0))),
      copyBufferSubData: () => add("bufCopies"),
      texSubImage2D: () => add("texUploads"),
      texSubImage3D: () => add("texUploads"),
      texImage2D: () => add("texUploads"),
      compressedTexSubImage2D: () => add("texUploads"),
      linkProgram: () => add("links"),
    };
    for (const k of Object.getOwnPropertyNames(P)) {
      const d = Object.getOwnPropertyDescriptor(P, k);
      if (typeof d.value !== "function") continue;
      const f = d.value,
        s = spy[k] ?? (/^uniform/.test(k) ? () => add("uniforms") : null);
      P[k] = function (...a) {
        if (counting) {
          add("gl");
          s?.(...a);
        }
        return f.apply(this, a);
      };
    }
  }

  // ── frames ──
  let frame = 0;
  const N = C.frames,
    WARM = C.warm;
  const F = {
    t: new Float64Array(N + 1),
    js: new Float32Array(N),
    stamp: new Float64Array(N),
    gpu: new Float32Array(N).fill(-1),
    over: new Float32Array(N),
    tick: new Float32Array(N),
  };
  const sect = {};
  const long = [];
  const perGpu = {};

  const hook = () => {
    const rb = window.rb,
      R = rb.renderer,
      G = R.gfx,
      gl = R.gl.getContext();
    if (C.change) new Function("rb", "R", C.change)(rb, R);
    rig.renderer = (() => {
      const e = gl.getExtension("WEBGL_debug_renderer_info");
      return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    })();
    rig.timer = !!gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const vi = () => (R.view > 3 ? "ghost" : `v${R.view}`);
    if (cpu || gpu || calls) {
      wrap(rb.loop, "advance", "sim");
      wrap(rb, "views", "views");
      wrap(rb.fx, "update", "fx.update");
      wrap(rb.sound, "update", "sound");
      if (rb.day) {
        wrap(rb.day, "update", "day.light");
        wrap(rb.day.sky, "update", "day.sky");
        if (rb.arenaFx?.lightmap?.mix) wrap(rb.arenaFx.lightmap.mix, "step", "day.mix");
      }
      wrap(rb.lighting, "frame", "lighting");
      wrap(R, "daily", "day.light");
      wrap(R, "render", "render.other");
      wrap(R, "reflect", "probes");
      wrap(R, "resolve", "resolve");
      wrap(R, "mend", "render.other");
      wrap(G.shadows, "drawStill", "shadow.still");
      wrap(G.shadows, "update", "shadow.live");
      wrap(G.shadows, "moment", "shadow.head");
      wrap(G.casters, "sync", "casters.sync");
      wrap(R.cull, "view", () => `${vi()}.cull`);
      wrap(G.screen, "view", (i) => `v${i}.pre`);
      wrap(G.screen, "draw", function (m) {
        const v = label.slice(0, 2);
        return m === this.ao ? `${v}.ao` : m === this.aoBlur ? `${v}.aoblur` : `${v}.refl`;
      });
      if (R.ghost) wrap(R.ghost, "take", "ghost");
      wrap(R.gl, "render", (scene) => (scene === R.scene && label === "render.other" ? `${vi()}.main` : null));
      wrap(R.post, "pass", function (m) {
        return m === this.grade
          ? "post.grade"
          : m === this.edge
            ? "post.edge"
            : m === this.out
              ? "post.out"
              : "post.bloom";
      });
      wrap(rb.hud, "draw", "hud");
    }
    if (C.mode === "fine" || C.mode === "deep" || calls) {
      const deep = (o) => {
        const path = [];
        for (let p = o; p !== rb.props.parent; p = p.parent) path.unshift(p.name || p.parent.children.indexOf(p));
        const name = `props/${path.slice(1).join("/")}`,
          m = o.material,
          g = o.geometry;
        (rig.what ??= {})[name] = {
          tris: (g.index?.count ?? g.attributes.position.count) / 3,
          n: o.isInstancedMesh ? o.count : (g.instanceCount ?? 1),
          mat: m.type,
          blend: m.transparent ? m.blending : 0,
          side: m.side,
          order: o.renderOrder,
          data: JSON.stringify(o.userData).slice(0, 80),
          u: Object.keys(m.uniforms ?? {}).join(" "),
        };
        return name;
      };
      const kind = (o) => {
        if (o === R.sky || o === rb.day?.sky?.mesh) return "sky";
        if (o === rb.arenaFx?.mesh) return "arena";
        let p = o;
        while (p.parent && p.parent !== R.scene) {
          if (p === rb.arenaFx?.mesh) return o.geometry === p.geometry ? "arena.pre" : "arena.fx";
          if (p === rb.props) return C.mode === "deep" ? deep(o) : "props";
          p = p.parent;
        }
        if (p === rb.arenaFx?.mesh) return o.geometry === p.geometry ? "arena.pre" : "arena.fx";
        if (p === rb.carViews?.root) return "cars";
        if (p === rb.fx?.root) return "fx";
        if (p === rb.rulesView?.root) return "rules";
        if (p === rb.marks?.root) return "marks";
        if (p === rb.props?.parent) return "boards";
        return p.name || "misc";
      };
      const kinds = new WeakMap();
      // (each draw is watched where three.js makes it: src/view/own.ts would not pass by here)
      R.own = null;
      const draw = R.gl.renderBufferDirect;
      R.gl.renderBufferDirect = function (cam, scene, geo, mat, obj, group) {
        if (!/\.main/.test(label)) return draw.call(this, cam, scene, geo, mat, obj, group);
        let k = kinds.get(obj);
        if (!k) kinds.set(obj, (k = kind(obj)));
        // (stays on until another kind is drawn: one query for a run of them)
        to(`${label.slice(0, 2)}.main:${k}${mat.transparent ? "~" : ""}`);
        return draw.call(this, cam, scene, geo, mat, obj, group);
      };
    }
    if (gpu) {
      T = new Watch(gl);
      const h = Object.values(rb.hud.gl ?? {}).find((x) => x instanceof WebGL2RenderingContext);
      if (h) {
        H = new Watch(h);
        const draw = rb.hud.draw;
        rb.hud.draw = function (...a) {
          H.on = counting;
          H.to("hud.gpu");
          draw.apply(this, a);
          H.to(null);
        };
      }
    }
    const P = rb.prof;
    P.on = !cpu && !gpu && !calls;
    let Q = null;
    if (P.on) {
      // (the profiler's own query, but each result back to its frame)
      Q = new Watch(gl);
      P.gpuBegin = () => Q.to("frame");
      P.gpuEnd = () => Q.to(null);
    }
    if (C.every) rb.every = C.every;
    const run = rb.frame.bind(rb);
    // (counted by the world's clock: the same frames of the same battle on every run)
    let n = Math.min(0, Math.round(rb.world.time * 60) - WARM);
    let lastT = 0;
    rb.frame = (stamp) => {
      const t0 = now();
      const live = n >= 0 && n < N;
      if (n === 0) {
        F.t0 = t0;
        rig.w0 = rb.world.time;
        rig.info = { ...R.gl.info.memory, programs: R.gl.info.programs.length };
        tell("begin");
        P.take();
      }
      if (live) ((F.t[n] = t0), (F.stamp[n] = stamp ?? t0));
      if (n === N) {
        F.t[N] = t0;
        rig.w1 = rb.world.time;
        rig.over = [R.over, R.width, R.height, R.gl.domElement.width, R.gl.domElement.height];
        rig.info1 = { ...R.gl.info.memory, programs: R.gl.info.programs.length };
        rig.cull = [R.cull.walks, R.cull.cuts];
        rig.heap = performance.memory?.usedJSHeapSize;
        tell("end");
      }
      frame = n;
      counting = live;
      if (T) T.on = live;
      // (a free scale is paced by it from the battle's first frame)
      if (Q) Q.on = live || !C.pin;
      since = t0;
      label = "other";
      T?.to(live ? "other" : null);
      run(stamp);
      T?.to(null);
      if (cpu && live) at(label).ms += now() - since;
      counting = false;
      const t1 = now();
      if (live) {
        F.js[n] = t1 - t0;
        F.over[n] = R.over;
        F.tick[n] = rb.loop.lastSteps;
        if (P.on) {
          const s = P.take().sections;
          for (const k in s) (sect[k] ??= new Float32Array(N))[n] = s[k];
        }
        if (t0 - lastT > 25)
          long.push({
            f: n,
            ms: +(t0 - lastT).toFixed(1),
            js: n ? +F.js[n - 1].toFixed(1) : 0,
            w: +rb.world.time.toFixed(2),
            ev: (rig.ev ?? []).slice(-6),
            programs: R.gl.info.programs.length,
            tex: R.gl.info.memory.textures,
            geo: R.gl.info.memory.geometries,
          });
      }
      lastT = t0;
      Q?.read((_l, f, ms) => {
        // (its query took the place of the game's own: a free scale is paced by this one)
        if (P.feed) P.feed(ms * 1e6);
        else ((P.paceNs += ms * 1e6), P.paceN++);
        if (f >= 0 && f < N) F.gpu[f] = ms;
      });
      const put = (l, f, ms) => {
        at(l).gpu += ms;
        const k = l.replace(/^v\d/, "v");
        (perGpu[k] ??= new Float32Array(N))[f] += ms;
      };
      T?.read(put);
      H?.read(put);
      n++;
      if (n === N + 20) tell("done");
    };
    const h = rb.onEvents;
    rb.onEvents = (w, ev) => {
      for (const e of ev)
        if (["explode", "kill", "respawn", "spawn", "pickup"].includes(e.type))
          ((rig.ev ??= []).push(`${w.time.toFixed(2)}:${e.type}`), rig.ev.length > 40 && rig.ev.shift());
      h?.(w, ev);
    };
  };

  rig.result = () => {
    const list = (a) => Array.from(a, (x) => +x.toFixed(3));
    const lab = {};
    for (const [k, v] of Object.entries(labels))
      lab[k] = {
        ms: v.ms / N,
        gpu: v.gpu / N,
        n: Object.fromEntries(Object.entries(v.n).map(([a, b]) => [a, b / N])),
      };
    return JSON.stringify({
      mode: C.mode,
      renderer: rig.renderer,
      timer: rig.timer,
      dpr: devicePixelRatio,
      size: rig.over,
      isolated: crossOriginIsolated,
      world: [rig.w0, rig.w1],
      info: [rig.info, rig.info1],
      cull: rig.cull,
      heap: rig.heap,
      missing: rig.missing,
      what: rig.what,
      t: list(F.t.map((x) => x - F.t[0])),
      js: list(F.js),
      stamp: list(F.stamp.map((x) => x - F.stamp[0])),
      gpu: list(F.gpu),
      over: [...new Set(F.over)].map((x) => +x.toFixed(3)),
      overT: C.pin ? undefined : list(F.over),
      ticks: list(F.tick),
      sect: Object.fromEntries(Object.entries(sect).map(([k, v]) => [k, list(v)])),
      labels: lab,
      perGpu: Object.fromEntries(Object.entries(perGpu).map(([k, v]) => [k, list(v)])),
      long,
    });
  };

  const wait = () => {
    const fe = window.fe,
      rb = window.rb;
    // (fewer views than four: a dev URL, which has no menus)
    const up = new URLSearchParams(location.search).has("players") ? rb?.world : fe?.current === "match";
    if (up && rb?.mode === "match") {
      try {
        hook();
        rig.state = "warm";
      } catch (e) {
        rig.error = String(e?.stack ?? e);
        tell("error");
      }
      return;
    }
    // (the battle's first frame already runs on the fixed step)
    if (rb && C.every) rb.every = C.every;
    setTimeout(wait, 1);
  };
  wait();
})();
