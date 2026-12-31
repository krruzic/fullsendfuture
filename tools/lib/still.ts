// A battle that stands still: the deterministic page tools/pixdiff.ts and tools/shimmer.ts shoot. The page has no
// clock of its own (performance.now / Date.now are virtual, requestAnimationFrame fires only when the tool pumps a
// frame), Math.random is a seeded generator, and the battle is stepped with rb.advance() (clip mode).
import type { Browser, BrowserContextOptions, Page } from "playwright-core";

/** Runs before any page script: the virtual clock, the held frame callbacks, the seeded Math.random. */
const INIT = `(() => {
  let t = 1000;
  performance.now = () => t;
  Date.now = () => 1766000000000 + t;
  let s = 1;
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  // (a 2D canvas is rasterised on the GPU or the CPU as the browser's timing has it, and their antialiasing differs:
  // the painted decals' edges came out 1-4 levels apart from load to load; the CPU always)
  for (const C of [HTMLCanvasElement, OffscreenCanvas]) {
    const get = C.prototype.getContext;
    C.prototype.getContext = function (k, o) {
      return get.call(this, k, k === "2d" ? { ...o, willReadFrequently: true } : o);
    };
  }
  let q = [];
  window.requestAnimationFrame = (f) => (q.push(f), q.length);
  window.__seed = (n) => { s = n | 0; };
  window.__pump = (ms) => { t += ms; const c = q; q = []; for (const f of c) f(t); };
})()`;

type Rb = {
  world: {
    time: number;
    spec: { arena: { size: number; spawns: { p: [number, number, number]; yaw: number }[] } };
    cars: unknown[];
  };
  arenaLoaded: Promise<void>;
  clip: boolean;
  advance(secs: number): void;
  camera: unknown;
  cams: {
    cam: {
      clone(): {
        position: { set(x: number, y: number, z: number): void };
        lookAt(x: number, y: number, z: number): void;
        updateMatrixWorld(): void;
        fov: number;
      };
    };
  }[];
  renderer: { width: number; height: number };
};
type Win = { rb: Rb; __seed(n: number): void; __pump(ms: number): void };

export const VIEWS = ["quad-a", "quad-b", "cam0", "cam1", "cam2", "cam3", "cam4"] as const;
export type View = (typeof VIEWS)[number];

/** A page with the arena's battle built and everything it loads on the GPU, before the first tick. */
export async function openStill(
  browser: Browser,
  base: string,
  arena: string,
  o: {
    players?: string;
    query?: string;
    throttle?: number;
    quality?: string;
    /** Another screen than 1920 x 1080 (a phone's). */
    device?: BrowserContextOptions;
  } = {},
): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage(o.device ?? { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(INIT);
  if (o.throttle && o.throttle > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: o.throttle });
  }
  await page.goto(
    `${base}/?players=${o.players ?? "4"}&watch&arena=${arena}&seed=7${o.quality ? "" : "&cartex=4096"}&quality=${o.quality ?? "high"}${o.query ? "&" + o.query : ""}`,
  );
  await page.waitForFunction(() => (window as unknown as Win).rb?.world, null, { timeout: 300000, polling: 100 });
  await page.evaluate(() => {
    const rb = (window as unknown as Win).rb;
    rb.clip = true;
    return rb.arenaLoaded;
  });
  await settle(page);
  return { page, errors };
}

/**
 * Waits for everything that arrives by itself: the network quiet, then the scene's own signature (objects, textures
 * and their versions, programs, what the shaders are told is loaded) unchanged over ten rounds of frames and real
 * time: transcoded textures and decoded models land well after their last byte.
 */
async function settle(page: Page): Promise<void> {
  await pump(page, 3);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    const W = window as unknown as Win & {
      rb: {
        renderer: {
          scene: { traverse(f: (o: Record<string, unknown>) => void): void };
          gl: {
            info: { memory: { textures: number; geometries: number }; programs: unknown[] | null };
          };
        };
      };
    };
    const sig = () => {
      let n = 0,
        vis = 0,
        tex = 0,
        flags = 0;
      const seen = (v: unknown) => {
        const t = v as { isTexture?: boolean; version?: number } | null;
        if (t?.isTexture) tex += 1 + (t.version ?? 0);
        else if (typeof v === "number") flags += v;
      };
      W.rb.renderer.scene.traverse((o) => {
        n++;
        if (o.visible) vis++;
        for (const m of ([] as unknown[]).concat(o.material ?? []) as Record<string, unknown>[]) {
          seen(m.map);
          const u = m.uniforms as Record<string, { value: unknown }> | undefined;
          // (`blend`: the sky redraws its cloud map a strip per frame for ever, src/view/day/sky.ts; `tLight`: so does the
          // Station's train with its light, src/view/trains.ts)
          if (u) for (const k in u) if (!["time", "uTime", "blend", "tLight"].includes(k)) seen(u[k]?.value);
        }
      });
      const i = W.rb.renderer.gl.info;
      return [n, vis, tex, flags.toFixed(4), i.memory.textures, i.memory.geometries, i.programs?.length].join();
    };
    let last = "",
      same = 0;
    for (let k = 0; k < 600 && same < 10; k++) {
      W.__pump(1000 / 60);
      await new Promise((r) => setTimeout(r, 60));
      const s = sig();
      same = s === last ? same + 1 : 0;
      last = s;
    }
    if (same < 10) throw new Error(`the scene never settled: ${last}`);
    await document.fonts.ready;
  });
  await page.waitForLoadState("networkidle");
  await pump(page, 2);
}

/** n frames of 1/60 s on the page's clock (nothing stepped in clip mode). */
export const pump = (page: Page, n: number) =>
  page.evaluate((n) => {
    for (let i = 0; i < n; i++) (window as unknown as Win).__pump(1000 / 60);
  }, n);

export const advance = (page: Page, secs: number, seed: number) =>
  page.evaluate(
    ([secs, seed]) => {
      const W = window as unknown as Win;
      W.__seed(seed);
      W.rb.advance(secs);
    },
    [secs, seed],
  );

/**
 * Brings the page to one of the VIEWS (call in their order): the 4-way split after 4 s and after 10 s, then fixed
 * cameras on that moment (two high corners, two at spawn points at car height, one from the middle looking out).
 */
export async function goTo(page: Page, view: View): Promise<void> {
  if (view === "quad-a") await advance(page, 4, 11);
  else if (view === "quad-b") await advance(page, 6, 12);
  else
    await page.evaluate(
      (k) => {
        const W = window as unknown as Win;
        const rb = W.rb;
        W.__seed(20 + k);
        const A = rb.world.spec.arena;
        const S = A.size;
        const cam = rb.cams[0].cam.clone();
        cam.fov = 60;
        const eye = (i: number, back: number) => {
          const s = A.spawns[i % A.spawns.length];
          const yaw = (s.yaw * Math.PI) / 180;
          cam.position.set(s.p[0] - Math.sin(yaw) * back, s.p[1] + 2.5, s.p[2] - Math.cos(yaw) * back);
          cam.lookAt(s.p[0] + Math.sin(yaw) * 30, s.p[1] + 1, s.p[2] + Math.cos(yaw) * 30);
        };
        if (k === 0) (cam.position.set(S * 0.8, S * 0.55, S * 0.8), cam.lookAt(0, 0, 0));
        else if (k === 1) (cam.position.set(-S * 0.6, S * 0.3, -S * 0.45), cam.lookAt(S * 0.2, 0, 0));
        else if (k === 2) eye(0, 8);
        else if (k === 3) eye(Math.floor(A.spawns.length / 2), -4);
        else (cam.position.set(0, S * 0.25, 0), cam.lookAt(S, S * 0.3, S * 0.4));
        cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      },
      Number(view.slice(3)),
    );
  // (a few frames: what eases per rendered frame settles)
  await pump(page, 8);
}

/**
 * The canvas on `frames` more frames with nothing stepped: the pixels that did not stay the same (count, box, PNG as
 * base64), or null when every frame was the same picture.
 */
export const unstable = (page: Page, frames = 11) =>
  page.evaluate((frames) => {
    const W = window as unknown as Win & { rb: { renderer: { gl: { getContext(): WebGL2RenderingContext } } } };
    const gl = W.rb.renderer.gl.getContext();
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    const grab = (buf: Uint8Array) => {
      W.__pump(1000 / 60);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    };
    const A = new Uint8Array(w * h * 4),
      B = new Uint8Array(w * h * 4);
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const g = cv.getContext("2d")!;
    const img = g.createImageData(w, h);
    let n = 0,
      most = 0;
    const box = [w, h, 0, 0];
    grab(A);
    for (let k = 0; k < frames; k++) {
      grab(B);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
          if (!d) continue;
          most = Math.max(most, d);
          const yy = h - 1 - y;
          const o = (yy * w + x) * 4;
          if (!img.data[o]) n++;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], yy);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], yy);
        }
    }
    if (!n) return null;
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    g.putImageData(img, 0, 0);
    return { n, most, box, png: cv.toDataURL("image/png").split(",")[1] };
  }, frames);
