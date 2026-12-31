// Release guard (docs/deploy.md): every shader the game draws with, for every quality preset in every arena, linked on
// the browser backend that is strict about it (Chromium's ANGLE on OpenGL here: 1,024 fragment uniform vectors, as most
// Windows, Mac and phone browsers have, where the tools' usual Vulkan has 4,096). Fails on a program that does not
// link, a console error, or more uniforms than the preset's budget. One page a preset; the arenas change inside it the
// way the menus change them, so what one arena leaves behind is part of the test.
// Usage: node --experimental-transform-types tools/shadercheck.ts [--url=http://...] [--angle=gl|vulkan|swiftshader]
//   [--presets=high,low] [--arenas=stadium,...] [--times] (every compile cache off, the slowest programs listed)
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { FRAGMENT_BUDGET, VERTEX_BUDGET } from "../src/view/caps.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ARENAS = [
  "stadium",
  "melee",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];
const presets = opt("presets", "ultra,high,medium,low,mobile").split(",");
const arenas = opt("arenas", ARENAS.join(",")).split(",");
const angle = opt("angle", "gl");
const times = argv.includes("--times");
if (times) process.env.MESA_SHADER_CACHE_DISABLE = "true";

/** Watches every program of every context of the page. */
const WATCH = `(() => {
  const P = WebGL2RenderingContext.prototype, src = new WeakMap(), all = (window.__programs = []);
  const { shaderSource, attachShader, linkProgram } = P;
  P.shaderSource = function (s, t) { src.set(s, t); return shaderSource.call(this, s, t); };
  P.attachShader = function (p, s) { p[this.getShaderParameter(s, this.SHADER_TYPE) === this.FRAGMENT_SHADER ? "__f" : "__v"] = s; return attachShader.call(this, p, s); };
  P.linkProgram = function (p) { const t = performance.now(); linkProgram.call(this, p); const e = { gl: this, p, ms: 0 }; all.push(e);
    if (window.__times) { this.getProgramParameter(p, this.LINK_STATUS); e.ms = performance.now() - t; } };
  window.__report = () => {
    const WIDTH = { 0x8b5a: 2, 0x8b5b: 3, 0x8b5c: 4 }, out = [];
    for (const { gl, p, ms } of all.splice(0)) {
      if (!gl.isProgram(p) || gl.isContextLost()) continue;
      const ok = gl.getProgramParameter(p, gl.LINK_STATUS), f = src.get(p.__f) ?? "", v = src.get(p.__v) ?? "";
      const has = (t, n) => new RegExp("\\\\b" + n + "\\\\b").test(t.replace(/uniform[^;]*;/g, ""));
      let fs = 0, vs = 0, tex = 0; const big = [];
      if (ok) for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const u = gl.getActiveUniform(p, i), n = u.size * (WIDTH[u.type] ?? 1), name = u.name.replace(/\\[.*/, "").replace(/\\..*/, "");
        if (has(f, name)) { fs += n; big.push([n, u.name]); }
        if (has(v, name)) vs += n;
        if ([0x8b5e, 0x8b60, 0x8dc1, 0x8b62, 0x8dc4, 0x8dd2, 0x8dca, 0x8b5f, 0x8dd7, 0x8dcf].includes(u.type)) tex += u.size;
      }
      big.sort((a, b) => b[0] - a[0]);
      const name = /#define SHADER_NAME (\\S+)/.exec(f)?.[1] ?? "?", first = /void main[^{]*\\{\\s*([^\\n]{0,60})/.exec(f)?.[1] ?? "";
      out.push({ ok, name, first, fs, vs, tex, ms: Math.round(ms), len: f.length, log: ok ? "" : String(gl.getProgramInfoLog(p) || gl.getShaderInfoLog(p.__f)).slice(0, 300), big: big.slice(0, 5).map((b) => b[1] + "=" + b[0]).join(" ") });
    }
    return out;
  };
})();`;

interface Row {
  ok: boolean;
  name: string;
  first: string;
  fs: number;
  vs: number;
  tex: number;
  ms: number;
  len: number;
  log: string;
  big: string;
}
const base = opt("url", "") || (await captureUrl());
const software = angle === "swiftshader";
const browser = await launchBrowser({
  software,
  label: `shadercheck ${presets.join(",")}`,
  args: [
    ...(software
      ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
      : [
          `--use-angle=${angle}`,
          ...(angle === "vulkan" ? ["--enable-features=Vulkan"] : []),
          "--ignore-gpu-blocklist",
        ]),
    "--mute-audio",
    ...(times ? ["--disable-gpu-program-cache", "--disable-gpu-shader-disk-cache"] : []),
  ],
});
let bad = 0;
try {
  for (const preset of presets) {
    const phone = preset === "mobile";
    const context = await browser.newContext({
      viewport: phone ? { width: 844, height: 390 } : { width: 1280, height: 720 },
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
    });
    const page = await context.newPage();
    const errors = new Map<string, number>();
    const say = (t: string) => errors.set(t.replace(/\s+/g, " ").slice(0, 260), 1);
    page.on("pageerror", (e) => say(String(e)));
    page.on("console", (m) => {
      if (m.type() === "error" || /INVALID_|CONTEXT_LOST/.test(m.text())) say(m.text());
    });
    await page.addInitScript(WATCH);
    if (times) await page.addInitScript("window.__times = true");
    const q = `players=2&field=4&watch&seed=7&quality=${preset}${phone ? "&envlite&fxlite" : ""}`;
    let most = { fs: 0, vs: 0, tex: 0, what: "" };
    for (const [i, arena] of arenas.entries()) {
      if (i === 0) {
        await page.goto(`${base}/${opt("url", "") ? "play" : ""}?arena=${arena}&${q}`, { timeout: 120000 });
        await page.waitForFunction("window.rb?.world", null, { timeout: 180000 });
        await page.evaluate("window.rb.arenaLoaded");
      } else
        await page.evaluate(`(async () => { const rb = window.rb, p = new URLSearchParams(rb.params); p.set("arena", "${arena}");
          rb.mode = "idle"; await rb.prepare(p); rb.configure(p); rb.mode = "match"; await rb.arenaLoaded; })()`);
      await page.waitForTimeout(software ? 6000 : 1500);
      const { rows, lost, limit } = (await page.evaluate(`(() => { const gl = window.rb.renderer.gl.getContext();
        return { rows: window.__report(), lost: gl.isContextLost(), limit: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) }; })()`)) as {
        rows: Row[];
        lost: boolean;
        limit: number;
      };
      const name = (r: Row) => `${r.name} "${r.first.trim().slice(0, 40)}"`;
      const failed = rows.filter((r) => !r.ok);
      const over = rows.filter((r) => r.fs > FRAGMENT_BUDGET[preset] || r.vs > VERTEX_BUDGET[preset] || r.tex > 16);
      for (const r of rows) if (r.fs > most.fs) most = { ...most, fs: r.fs, what: `${arena}: ${name(r)} ${r.big}` };
      most.vs = Math.max(most.vs, ...rows.map((r) => r.vs));
      most.tex = Math.max(most.tex, ...rows.map((r) => r.tex));
      const wrong = failed.length + over.length + errors.size + (lost ? 1 : 0);
      bad += wrong;
      const peak = rows.reduce((a, r) => (r.fs > a.fs ? r : a), { fs: 0, vs: 0 } as Row);
      console.log(
        `${wrong ? "FAIL" : "ok  "} ${preset.padEnd(6)} ${arena.padEnd(9)} ${String(rows.length).padStart(3)} programs, most uniforms ${peak.fs} fragment (limit here ${limit})`,
      );
      for (const r of failed) console.log(`     does not link: ${name(r)}: ${r.log}`);
      for (const r of over)
        console.log(`     over budget: ${name(r)}: ${r.fs} fragment, ${r.vs} vertex, ${r.tex} textures: ${r.big}`);
      for (const e of errors.keys()) console.log(`     ${e}`);
      if (lost) console.log("     the WebGL context was lost");
      if (times) console.log(`     ${rows.reduce((n, r) => n + r.ms, 0)} ms to compile in all`);
      if (times)
        for (const r of rows.sort((a, b) => b.ms - a.ms).slice(0, 4))
          console.log(`     ${String(r.ms).padStart(6)} ms ${name(r)} ${r.len} chars`);
      errors.clear();
      if (lost) break;
    }
    console.log(
      `${preset}: at most ${most.fs} fragment (budget ${FRAGMENT_BUDGET[preset]}), ${most.vs} vertex (${VERTEX_BUDGET[preset]}), ${most.tex} textures (16); ${most.what}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(bad ? `SHADERS FAILED (${bad})` : `shaders ok on ${angle}`);
process.exitCode = bad ? 1 : 0;
