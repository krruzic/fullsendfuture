// Whether our own way through the scene's draws (src/view/own.ts) tells the graphics card all that three.js would: in a
// running battle every draw is made ready our way and then handed to three.js, which sends whatever is still missing. What
// it sends is what our way forgot. Then the pictures: moments of the battle, each drawn by three.js, our way and by three.js
// again in one go; pixels that differ between the first two, beside those that differ between three.js and itself.
//   node --experimental-transform-types tools/owncheck.ts [arena,...|all] [--views=4] [--quality=high] [--frames=240]
//     [--draw=joined --angle=gles] (all views in one submission: src/view/joined.ts) [--eval="js"] (rb: the game; run before every look) [--control] (three.js in our place: how many moments differ by themselves) [--moments=24] [--q=<more query>]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "all";
const arenas = which === "all" ? Object.keys(BATTLE_ARENAS).filter((a) => a !== "test") : which.split(",");

const base = await captureUrl();
const browser = await launchBrowser(opt("angle", "") ? { args: [`--use-angle=${opt("angle", "")}`] } : {});
try {
  for (const arena of arenas) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(
      `${base}/?players=${opt("views", "4")}&watch&arena=${arena}&seed=7&quality=${opt("quality", "high")}&draw=${opt("draw", "own")}${opt("q", "") && `&${opt("q", "")}`}`,
    );
    type W = {
      rb?: {
        world?: { tick: number };
        renderer: {
          gl: { getContext(): WebGL2RenderingContext };
          own: { probe: unknown; drawn: number; left: number; who: Map<string, number> | null } | null;
        };
      };
    };
    await page.waitForFunction(() => ((window as unknown as W).rb?.world?.tick ?? 0) > 200, null, { timeout: 240000 });
    const said = await page.evaluate(
      async (frames) => {
        const R = (window as unknown as W).rb!.renderer;
        const own = R.own;
        if (!own) return null;
        const gl = R.gl.getContext() as unknown as Record<string, unknown>;
        const missed = new Map<string, number>();
        let now = "",
          cut = false,
          draws = 0;
        const names = [
          ...Object.getOwnPropertyNames(WebGL2RenderingContext.prototype).filter((k) =>
            /^uniform([1-4]u?[if]$|M)/.test(k),
          ),
          ...[
            "bindTexture",
            "bindVertexArray",
            "enable",
            "disable",
            "depthMask",
            "depthFunc",
            "colorMask",
            "frontFace",
          ],
          ...[
            "cullFace",
            "blendEquation",
            "blendFuncSeparate",
            "blendFunc",
            "polygonOffset",
            "useProgram",
            "bufferSubData",
          ],
          "bindBufferBase",
        ];
        const back = new Map<string, unknown>();
        for (const k of names) {
          const had = Object.hasOwn(gl, k) ? gl[k] : undefined,
            f = gl[k] as (...a: unknown[]) => unknown;
          back.set(k, had);
          gl[k] = (...a: unknown[]) => {
            // (what the culler cuts has a vertex array of ours)
            if (now && !(cut && k === "bindVertexArray"))
              missed.set(`${k} ${now}`, (missed.get(`${k} ${now}`) ?? 0) + 1);
            return f.apply(gl, a);
          };
        }
        type O = {
          id: number;
          name: string;
          material: { type: string; id: number };
          parent: { name: string } | null;
          __cull?: unknown;
        };
        // (lists of numbers have no memory in three.js: sent every time, whoever sent them last)
        own.probe = (o: O, draw: () => void) => {
          draws++;
          cut = !!o.__cull;
          now = `${o.material.type} m${o.material.id} ${o.name || o.parent?.name || ""}`;
          draw();
          now = "";
        };
        for (let i = 0; i < frames; i++) await new Promise((ok) => requestAnimationFrame(ok));
        own.probe = null;
        for (const [k, had] of back)
          if (had) gl[k] = had;
          else delete gl[k];
        const was = [own.drawn, own.left],
          who = (own.who = new Map<string, number>());
        for (let i = 0; i < 30; i++) await new Promise((ok) => requestAnimationFrame(ok));
        const J = own as unknown as { joints?: number; stoodFor?: number };
        const joints = J.joints === undefined ? null : [J.joints, J.stoodFor];
        const err = (gl as unknown as WebGL2RenderingContext).getError();
        own.who = null;
        return {
          joints,
          who: [...who],
          draws,
          missed: [...missed],
          own: own.drawn - was[0],
          left: own.left - was[1],
          err,
        };
      },
      Number(opt("frames", "240")),
    );
    if (!said) throw new Error("no own path in this build");
    if (said.joints) console.log(`  ${said.joints[0]} joint draws for ${said.joints[1]}`);
    console.log(
      `${arena}: ${said.draws} draws looked at, ${said.missed.reduce((n, m) => n + m[1], 0)} calls missed; ` +
        `then ${said.own} drawn our way, ${said.left} left to three.js${said.err ? `, GL error ${said.err}` : ""}`,
    );
    for (const [k, n] of said.missed.sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${n} ${k}`);
    for (const [k, n] of said.who.sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  three.js: ${n} ${k}`);
    for (const e of new Set(errors)) console.log(`  page: ${e.slice(0, 300)}`);
    const pics = await page.evaluate(
      async ([moments, control]) => {
        const R = (window as unknown as W).rb!.renderer as unknown as {
          own: unknown;
          reflect(): void;
          gfx: { begin(...a: unknown[]): void };
          render(...a: unknown[]): void;
          gl: { getContext(): WebGL2RenderingContext };
        };
        const gl = R.gl.getContext(),
          own = R.own,
          out: { n: number; most: number; noise: number; most0: number }[] = [],
          bytes: Uint8Array[] = [];
        const render = R.render;
        const grab = (k: number, way: unknown, a: unknown[]) => {
          R.own = way;
          render.apply(R, a);
          const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight;
          if (bytes[k]?.length !== w * h * 4) bytes[k] = new Uint8Array(w * h * 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes[k]);
        };
        const diff = (a: Uint8Array, b: Uint8Array) => {
          let n = 0,
            most = 0;
          for (let i = 0; i < a.length; i += 4) {
            const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
            if (d > 2) n++;
            if (d > most) most = d;
          }
          return [n, most] as const;
        };
        let left = -1;
        R.render = (...a) => {
          if (left < 0 || left-- > 0) return render.apply(R, a);
          // (the first settles what moves with every drawing)
          // (what is drawn a piece at a time or every few frames stays as the first has it)
          const { reflect } = R,
            { begin } = R.gfx;
          grab(0, null, a);
          R.reflect = () => {};
          R.gfx.begin = () => {};
          // (floors mirror the picture before: a mirror in a mirror, the Station's marble, takes a few drawings to come to
          // rest, whoever draws. Not before it has can one be told from the other)
          for (let i = 1; i < 12; i++) {
            grab(i % 2, null, a);
            if (!diff(bytes[0], bytes[1])[0]) break;
          }
          [null, null, own, null, null, null].forEach((way, k) => grab(k, control ? null : way, a));
          R.reflect = reflect;
          R.gfx.begin = begin;
          R.own = own;
          // (still shadows and reflections are drawn again every few frames: then a picture is like the one before it or the
          // one after it. One that is like neither is wrong)
          const least = (k: number) => {
            const a = diff(bytes[k - 1], bytes[k]),
              b = diff(bytes[k], bytes[k + 1]);
            return a[0] < b[0] ? a : b;
          };
          const [n, most] = least(2),
            [noise, most0] = least(4);
          out.push({ n, most, noise, most0 });
        };
        for (let i = 0; i < moments; i++) {
          left = 20;
          while (out.length === i) await new Promise((ok) => requestAnimationFrame(ok));
        }
        R.render = render;
        return out;
      },
      [Number(opt("moments", "24")), argv.includes("--control")] as const,
    );
    if (pics.length) {
      const worst = pics.reduce((a, b) => (b.n - b.noise > a.n - a.noise ? b : a));
      const sum = (k: "n" | "noise") => pics.reduce((s, p) => s + p[k], 0);
      const bad = pics.filter((p) => p.n > 2 * p.noise + 20).length;
      console.log(
        `  ${pics.length} moments, pixels over 2 levels: ${sum("n")} (three.js against itself ${sum("noise")}); ` +
          `worst ${worst.n} by ${worst.most} (${worst.noise} by ${worst.most0})${bad ? `; ${bad} MOMENTS DIFFER` : ""}`,
      );
      if (bad) process.exitCode = 1;
    }
    if (said.missed.length || errors.length || said.err) process.exitCode = 1;
    await page.close();
  }
} finally {
  await browser.close();
}
process.exit();
