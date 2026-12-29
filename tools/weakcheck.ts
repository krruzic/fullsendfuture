// What a player sees where something is missing (docs/deploy.md, a release step; needs a served build): each case fails
// on a scene object whose shader does not link, a dark picture, or a page that does not go on.
//   slow     9 Mbit/s: the arena is there from the title's and the battle's first frame, textures or not
//   nofloat  no half-float render targets        nomsaa  no multisampling
//   frag256  a card with 256 fragment uniform vectors (reported only: tools/shadercheck.ts counts them)
//   broken   the arena's and the cars' shadow shaders do not compile: plainer ones take over
//   lost     the graphics context is taken away in a battle, twice: the page starts again, the second time lighter
//   lostload it is taken away on the loading card, while the arena is being put together: the page starts again by itself
// Usage: node --experimental-transform-types tools/weakcheck.ts <url> [case ...] [--angle=gl] [--quality=high] [--arena=downtown]
//   pictures in runs/weak/
import { mkdirSync } from "node:fs";
import type { Page } from "playwright-core";
import { launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [url = "http://127.0.0.1:8080", ...named] = argv.filter((a) => !a.startsWith("--"));
const cases = named.length ? named : ["slow", "nofloat", "nomsaa", "frag256", "broken", "lost", "lostload"];
const angle = opt("angle", "gl");
const quality = opt("quality", "high");
const arena = opt("arena", "downtown");
mkdirSync("runs/weak", { recursive: true });
const software = angle === "swiftshader";
const browser = await launchBrowser({
  software,
  label: `weakcheck ${cases.join(" ")}`,
  args: software
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"]
    : [`--use-angle=${angle}`, ...(angle === "vulkan" ? ["--enable-features=Vulkan"] : []), "--mute-audio"],
});

const HOOKS: Record<string, string> = {
  nofloat: `{ const P = WebGL2RenderingContext.prototype, g = P.getExtension, s = P.getSupportedExtensions, no = /EXT_color_buffer_(half_)?float/;
    P.getExtension = function (n) { return no.test(n) ? null : g.call(this, n); };
    P.getSupportedExtensions = function () { return s.call(this).filter((n) => !no.test(n)); }; }`,
  nomsaa: `{ const P = WebGL2RenderingContext.prototype, g = P.getInternalformatParameter; P.getInternalformatParameter = function (t, f, p) { return p === 0x80a9 ? new Int32Array(0) : g.call(this, t, f, p); }; }`,
  frag256: `{ const P = WebGL2RenderingContext.prototype, g = P.getParameter; P.getParameter = function (n) { return n === 0x8dfd ? 256 : g.call(this, n); }; }`,
  broken: `{ const P = WebGL2RenderingContext.prototype, s = P.shaderSource; P.shaderSource = function (sh, t) { return s.call(this, sh, /float keyVis\\(/.test(t) ? t + "\\n#error broken on purpose" : t); }; }`,
};
const SAVE = `try { const k = "rushbattle.save.v1", s = JSON.parse(localStorage.getItem(k) ?? "null") ?? { v: 2 };
  s.settings = { ...s.settings, quality: "${quality}" }; s.rules = { ...s.rules, arena: "${arena}", bots: 3 }; localStorage.setItem(k, JSON.stringify(s)); } catch {}`;

/** Scene objects whose shader does not link, and how bright the picture is (mean and spread, 0..255). */
const LOOK = `(() => { const R = rb.renderer, gl = R.gl.getContext(); let holes = 0;
  R.scene.traverseVisible((o) => { for (const m of [o.material].flat()) { const at = m && R.gl.properties.get(m), p = at && at.currentProgram;
    // (one that waits for its next drawing to get another shader is no hole)
    if (p && at.__version === m.version && !gl.getProgramParameter(p.program, gl.LINK_STATUS)) holes++; } });
  return { holes, folded: rb.arenaFx.mesh.material.fragmentShader.length > 30000, lost: gl.isContextLost() }; })()`;
async function light(p: Page): Promise<{ mean: number; spread: number }> {
  const b64 = (await p.screenshot({ type: "jpeg", quality: 80 })).toString("base64");
  // (the lower middle of the picture: the ground ahead of the car, no HUD)
  return p.evaluate(async (d) => {
    const im = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${d}`)).blob());
    const c = new OffscreenCanvas(im.width, im.height),
      g = c.getContext("2d")!;
    g.drawImage(im, 0, 0);
    const px = g.getImageData(im.width * 0.2, im.height * 0.45, im.width * 0.6, im.height * 0.3).data;
    let s = 0,
      q = 0;
    const n = px.length / 4;
    for (let i = 0; i < px.length; i += 4) {
      const l = 0.3 * px[i] + 0.6 * px[i + 1] + 0.1 * px[i + 2];
      s += l;
      q += l * l;
    }
    return { mean: s / n, spread: Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) };
  }, b64);
}

let bad = 0;
const say = (ok: boolean, what: string) => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
};

async function battle(p: Page): Promise<void> {
  await p.evaluate(() => {
    const fe = (window as any).fe; // eslint-disable-line @typescript-eslint/no-explicit-any
    fe.go("loading", fe.save.players.slice(0, 1));
  });
  await p.waitForFunction("fe.current === 'match'", null, { timeout: 240000 });
}

for (const name of cases) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  const errors = new Set<string>();
  p.on("pageerror", (e) => errors.add(String(e).slice(0, 200)));
  p.on("console", (m) => {
    const t = m.text().replace(/\s+/g, " ");
    if (m.type() === "error" || /INVALID_|incomplete/i.test(t)) errors.add(t.replace(/0x\w+/g, "").slice(0, 200));
    if (/graphics: |did not link/.test(t)) console.log(`     page: ${t.slice(0, 220)}`);
  });
  if (HOOKS[name]) await p.addInitScript(HOOKS[name]);
  await p.addInitScript(SAVE);
  if (name === "slow") {
    const c = await ctx.newCDPSession(p);
    await c.send("Network.enable");
    await c.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 60,
      downloadThroughput: 9 * 125000,
      uploadThroughput: 300000,
    });
  }
  try {
    await p.goto(new URL(`play?attract=stadium`, `${url}/`).href, { timeout: 240000 });
    await p.waitForFunction("window.fe && !document.getElementById('boot')", null, { timeout: 240000 });
    const watch = async (where: string, frames: number) => {
      let holes = 0,
        dark = 0,
        plain = 0;
      const seen: string[] = [];
      for (let k = 0; k < frames; k++) {
        const l = (await p.evaluate(LOOK)) as { holes: number; folded: boolean; lost: boolean };
        const b = await light(p);
        // (a broken shader is found when it is first drawn with: the frame after has the plainer one)
        const still =
          l.holes && (name !== "broken" || (await p.waitForTimeout(500), (await p.evaluate(LOOK)) as typeof l).holes);
        if (still) holes++;
        if (!l.folded) plain++;
        // (the wipe over the first moment is dark by design)
        if (k > 1 && (b.mean < 13 || b.spread < 2)) dark++;
        seen.push(b.mean.toFixed(0));
        if (k === 2 || k === frames - 1)
          await p.screenshot({ path: `runs/weak/${name}-${where}-${k === 2 ? "first" : "last"}.jpg`, type: "jpeg" });
        await p.waitForTimeout(400);
      }
      say(
        !holes && !dark,
        `${name}: ${where}: ${frames} looks, ${holes} with holes, ${dark} dark, ${plain} before the textures (light ${seen.join(" ")})`,
      );
    };
    await watch("title", name === "slow" ? 14 : 5);
    await battle(p);
    await watch("battle", name === "slow" ? 20 : 8);
    if (name === "lost")
      for (const n of [1, 2]) {
        await Promise.all([
          p.waitForNavigation({ timeout: 15000 }),
          p.evaluate("rb.renderer.gl.getContext().getExtension('WEBGL_lose_context').loseContext()"),
        ]);
        await p.waitForFunction("window.fe && !document.getElementById('boot')", null, { timeout: 90000 });
        await battle(p);
        await p.waitForTimeout(1500);
        const b = await light(p);
        const on = await p.evaluate("rb.renderer.gfx.shadows.on");
        say(
          b.mean > 6 && on === (n < 2 && quality !== "low"),
          `lost: battle again after loss ${n}, light ${b.mean.toFixed(0)}, live shadows ${on ? "on" : "off"}`,
        );
        await p.screenshot({ path: `runs/weak/lost-${n}.jpg`, type: "jpeg" });
      }
    if (name === "lostload") {
      const built = `fe.current === "loading" && rb.renderer.scene.children.length > 9`;
      await p.evaluate("fe.go('loading', fe.save.players.slice(0, 1))");
      await p.waitForFunction(built, null, { timeout: 60000, polling: 1 });
      await Promise.all([
        p.waitForNavigation({ timeout: 15000 }),
        p.evaluate("rb.renderer.gl.getContext().getExtension('WEBGL_lose_context').loseContext()"),
      ]);
      await p.waitForFunction("window.fe && !document.getElementById('boot')", null, { timeout: 90000 });
      await battle(p);
      await p.waitForTimeout(1500);
      const b = await light(p);
      say(b.mean > 6, `lostload: started again by itself, a battle after it, light ${b.mean.toFixed(0)}`);
    }
    // (a context taken away on purpose, and a shader broken on purpose, are allowed to be mentioned)
    // (nor is it a fault that a wait ends on a slow line: that is what the waits are for)
    const fine: Record<string, RegExp> = {
      lost: /context/i,
      lostload: /context|graphics|uniform|WebGL/i,
      slow: /going on without/,
      broken: /program not valid|missing fragment shader outputs/,
    };
    const told = [...errors].filter((e) => !fine[name]?.test(e));
    say(!told.length, `${name}: ${told.length} errors`);
    for (const e of told.slice(0, 5)) console.log(`     ${e}`);
  } catch (e) {
    say(false, `${name}: ${String((e as Error).message).slice(0, 300)}`);
    for (const x of [...errors].slice(0, 5)) console.log(`     ${x}`);
    await p.screenshot({ path: `runs/weak/${name}-stuck.jpg`, type: "jpeg" }).catch(() => undefined);
  }
  await ctx.close();
}
await browser.close();
console.log(bad ? `WEAK CHECK FAILED (${bad})` : `weak check ok on ${angle}`);
process.exitCode = bad ? 1 : 0;
