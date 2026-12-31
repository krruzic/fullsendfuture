// The culling torture test: hundreds of camera poses an arena (CPU drivers' chase cameras, random points anywhere in
// the air inside the fence, arena-select style orbits: tools/lib/cullpage.ts), each rendered in the same page at the
// same moment with culling on and off. The two pictures must be identical to the last bit. A pose that differs is
// rendered again several times each way: a pixel that also changes between two uncut renders is the build's own
// noise and not counted. The moves (chase, glide) are frame after frame, so that lists kept from an earlier frame
// are what is tested; the walks printed say how many were made for how many poses. Failing poses are saved as on | off | difference x16 in runs/culltest/.
// (Reflections off: they are made from the last picture, whatever that was.)
// --ids: the culled meshes' materials output a flat colour made from each triangle's own number and corner instead of
// their shading (discards kept) and every other mesh is hidden: which triangle owns each pixel, exact whatever the
// shaders do.
// Slivers: the uncut picture now and then has a wrong dot: a triangle seen edge-on, thousandths of a pixel wide, whose
// corners the GPU snaps so that it covers a pixel centre it never covered, with a depth thrown metres nearer: it shows
// through the wall in front of it. Culling what is behind the wall removes the dot. A pixel is put down to that (and
// counted apart, not a failure) only when such a triangle through that pixel is found among the culled meshes, and at
// most three pixels differ in the picture.
// Usage: node --experimental-transform-types tools/culltest.ts [arena ...] [--ids] [--drive=160] [--free=200] [--orbit=40]
//   [--chase=480] [--glide=800] [--seed=1] [--query=...] [--show=3: failing poses saved] [--most=20: stop after]. Exit code 1 on any difference.
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { ALL, openArena, poses } from "./lib/cullpage.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const named = argv.filter((a) => !a.startsWith("--"));
const arenas = named.length ? named : ALL;
const n = {
  drive: Number(opt("drive", "160")),
  free: Number(opt("free", "200")),
  orbit: Number(opt("orbit", "40")),
  chase: Number(opt("chase", "480")),
  glide: Number(opt("glide", "800")),
};
const show = Number(opt("show", "3")),
  most = Number(opt("most", "20"));
mkdirSync("runs/culltest", { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
let bad = 0;
try {
  for (const arena of arenas) {
    const t0 = Date.now();
    const q = opt("query", "");
    const { page, errors } = await openArena(browser, base, arena, `&refl=off${q ? "&" + q : ""}`);
    if (argv.includes("--ids"))
      await page.evaluate(() => {
        type M = { vertexShader?: string; fragmentShader?: string; needsUpdate: boolean };
        const rb = (window as unknown as { rb: { renderer: { cull: { items: { mesh: { material: M } }[] } } } }).rb;
        for (const m of new Set(rb.renderer.cull.items.map((i) => i.mesh.material))) {
          if (!m.vertexShader || !m.fragmentShader) continue;
          m.vertexShader =
            "flat varying vec4 vIdP;\n" +
            m.vertexShader.replace(
              /void\s+main\s*\(\s*\)\s*\{/,
              "void main() { vIdP = vec4(position, float(gl_VertexID / 3));",
            );
          m.fragmentShader =
            "flat varying vec4 vIdP;\n" +
            m.fragmentShader.replace(/void\s+main\s*\(\s*\)/, "void main0()") +
            `\nvoid main() { main0();
              vec4 q = fract(vIdP * vec4(0.1031, 0.1030, 0.0973, 0.0617)); q += dot(q, q.wzxy + 33.33);
              gl_FragColor = vec4(fract((q.xxy + q.yzz) * q.zyw), 1.0); }`;
          m.needsUpdate = true;
        }
        type O = { isMesh?: boolean; material: { visible: boolean }; children: O[] };
        const mine = new Set<unknown>(rb.renderer.cull.items.map((i) => i.mesh.material));
        const hide = (o: O) => {
          if (o.isMesh && !mine.has(o.material)) o.material.visible = false;
          o.children.forEach(hide);
        };
        hide((rb.renderer as unknown as { scene: O }).scene);
      });
    const list = await poses(page, n, Number(opt("seed", "1")));
    // (the game's own frames in between would move view 0's camera about)
    // (nor are the reflections to be taken anew between two pictures)
    await page.evaluate(() => {
      const rb = (window as unknown as { rb: { mode: string; renderer: { reflect(): void } } }).rb;
      rb.mode = "idle";
      rb.renderer.reflect = () => undefined;
    });
    let fails = 0,
      noisy = 0,
      worst = 0,
      cut = 0,
      whole = 0,
      slivers = 0,
      walks = 0,
      cuts = 0;
    // (a wreck is told after a few)
    for (let i = 0; i < list.length && fails < most; i += 20) {
      const res = await page.evaluate(
        async ({ batch, coplanar }) => {
          type Cam = {
            clone(): Cam;
            position: { set(x: number, y: number, z: number): void };
            lookAt(x: number, y: number, z: number): void;
            up: { set(x: number, y: number, z: number): void };
            fov: number;
          };
          const rb = (
            window as unknown as {
              rb: {
                cams: { cam: Cam }[];
                carViews: { setViewer(w: unknown, c: number): void };
                fx: { setViewer(c: number, cam: Cam, h: number, unit: number): void };
                world: unknown;
                renderer: {
                  width: number;
                  height: number;
                  unit: number;
                  cull: { on: boolean; walks: number; cuts: number };
                  render(v: unknown[], before?: () => void): void;
                  gl: { getContext(): WebGL2RenderingContext; info: { render: { triangles: number } } };
                };
              };
            }
          ).rb;
          const R = rb.renderer;
          const gl = R.gl.getContext();
          const w = R.width,
            h = R.height;
          let tri = 0;
          const { walks, cuts } = R.cull;
          const shoot = (cam: Cam, aspect: number, on: boolean, buf: Uint8Array) => {
            R.cull.on = on;
            const hh = Math.min(h, Math.round(w / aspect));
            R.render([{ cam, rect: { x: 0, y: 0, w, h: hh }, flash: 0 }], () => {
              rb.carViews.setViewer(rb.world, 0);
              rb.fx.setViewer(0, cam, hh, R.unit);
            });
            tri = R.gl.info.render.triangles;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          };
          const hhOf = (aspect: number) => Math.min(h, Math.round(w / aspect));
          type M4 = { elements: number[] };
          type Nums = ArrayLike<number>;
          type Tri = Record<"a" | "b" | "c", { x: number; y: number; z: number }>;
          type It = {
            mesh: { geometry: { index: { array: Nums } | null; attributes: { position: { array: Nums } } } };
            tree: { tris: number };
          };
          const { drawnTris } = (await import(/* @vite-ignore */ coplanar)) as { drawnTris(a: unknown): Tri[] };
          // whether a triangle of a culled mesh under 1/64 px wide and over 8 px long has a side through this pixel's
          // centre
          const sliverAt = (cam: Cam, h: number, px: number, py: number): boolean => {
            const c = cam as unknown as { projectionMatrix: M4; matrixWorldInverse: M4 };
            const P = c.projectionMatrix.elements,
              V = c.matrixWorldInverse.elements;
            const S = [0, 0, 0, 0, 0, 0];
            const put = (k: number, x: number, y: number, z: number) => {
              const vx = V[0] * x + V[4] * y + V[8] * z + V[12],
                vy = V[1] * x + V[5] * y + V[9] * z + V[13],
                vz = V[2] * x + V[6] * y + V[10] * z + V[14];
              if (vz > -0.05) return false;
              S[k * 2] = ((P[0] * vx) / -vz / 2 + 0.5) * w;
              S[k * 2 + 1] = ((P[5] * vy) / -vz / 2 + 0.5) * h;
              return true;
            };
            const near = (i: number, j: number) => {
              const dx = S[j] - S[i],
                dy = S[j + 1] - S[i + 1],
                x = px + 0.5 - S[i],
                y = py + 0.5 - S[i + 1];
              const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
              return Math.hypot(dx * t - x, dy * t - y) < 1 / 32;
            };
            const hit = () => {
              const [ax, ay, bx, by, cx, cy] = S;
              const len = Math.max(
                Math.hypot(bx - ax, by - ay),
                Math.hypot(cx - bx, cy - by),
                Math.hypot(ax - cx, ay - cy),
              );
              if (len < 8 || Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / len > 1 / 64) return false;
              return near(0, 2) || near(2, 4) || near(4, 0);
            };
            for (const it of (R.cull as unknown as { items: It[] }).items) {
              const pos = it.mesh.geometry.attributes.position.array,
                ix = it.mesh.geometry.index?.array;
              // (the arena's vertex arrays are freed once they are on the GPU)
              const tris = pos.length ? null : drawnTris((rb.world as { arena: unknown }).arena);
              for (let t = 0; t < it.tree.tris; t++) {
                let ok = true;
                if (tris) {
                  const { a, b, c } = tris[t];
                  ok = put(0, a.x, a.y, a.z) && put(1, b.x, b.y, b.z) && put(2, c.x, c.y, c.z);
                } else
                  for (let k = 0; k < 3 && ok; k++) {
                    const o = (ix ? ix[t * 3 + k] : t * 3 + k) * 3;
                    ok = put(k, pos[o], pos[o + 1], pos[o + 2]);
                  }
                if (ok && hit()) return true;
              }
            }
            return false;
          };
          const bufs = Array.from({ length: 12 }, () => new Uint8Array(w * h * 4));
          const u32 = bufs.map((b) => new Uint32Array(b.buffer));
          const one = (q: (typeof batch)[number]) => {
            const cam = rb.cams[0].cam.clone();
            cam.up.set(0, 1, 0);
            cam.fov = q.fov;
            cam.position.set(...q.p);
            cam.lookAt(...q.to);
            // (the first picture from a new place still has something of the last one's in it)
            shoot(cam, q.aspect, false, bufs[1]);
            shoot(cam, q.aspect, true, bufs[0]);
            shoot(cam, q.aspect, false, bufs[1]);
            let diff = 0,
              noise = 0,
              max = 0;
            for (let i = 0; i < u32[0].length; i++) if (u32[0][i] !== u32[1][i]) diff++;
            let png: string[] | null = null,
              sliver = 0;
            if (diff) {
              // the values each pixel takes over several renders each way
              for (let k = 2; k < 12; k++) shoot(cam, q.aspect, k % 2 === 0, bufs[k]);
              noise = diff;
              diff = 0;
              const mark: number[] = [];
              for (let i = 0; i < u32[0].length; i++) {
                if (u32[0][i] === u32[1][i]) continue;
                let still = true;
                for (let k = 3; k < 12 && still; k += 2) still = u32[k][i] === u32[1][i];
                if (!still) continue;
                diff++;
                mark.push(i);
                for (let c = 0; c < 3; c++) max = Math.max(max, Math.abs(bufs[0][i * 4 + c] - bufs[1][i * 4 + c]));
              }
              noise -= diff;
              const hh = hhOf(q.aspect);
              if (diff && diff <= 3 && mark.every((i) => sliverAt(cam, hh, i % w, Math.floor(i / w) - (h - hh)))) {
                sliver = diff;
                diff = 0;
              }
              if (diff) {
                const cv = document.createElement("canvas");
                cv.width = w;
                cv.height = h;
                const g = cv.getContext("2d")!;
                const pic = (f: (i: number, c: number) => number) => {
                  const im = g.createImageData(w, h);
                  for (let y = 0; y < h; y++)
                    for (let x = 0; x < w; x++) {
                      const i = (h - 1 - y) * w + x,
                        o = (y * w + x) * 4;
                      for (let c = 0; c < 3; c++) im.data[o + c] = f(i, c);
                      im.data[o + 3] = 255;
                    }
                  g.putImageData(im, 0, 0);
                  return cv.toDataURL("image/png").split(",")[1];
                };
                const hit = new Set(mark);
                png = [
                  pic((i, c) => bufs[0][i * 4 + c]),
                  pic((i, c) => bufs[1][i * 4 + c]),
                  pic((i, c) => (hit.has(i) ? 64 + Math.abs(bufs[0][i * 4 + c] - bufs[1][i * 4 + c]) * 16 : 0)),
                ];
              }
            }
            shoot(cam, q.aspect, true, bufs[0]);
            return { diff, sliver, noise, max, png, err: gl.getError() };
          };
          const out: ReturnType<typeof one>[] = [];
          for (const q of batch) {
            out.push(one(q));
            // (the worker's answers come in between frames)
            await new Promise((r) => setTimeout(r, 0));
          }
          R.cull.on = true;
          return { out, tri, walks: R.cull.walks - walks, cuts: R.cull.cuts - cuts };
        },
        { batch: list.slice(i, i + 20), coplanar: "/src/view/coplanar.ts" },
      );
      walks += res.walks;
      cuts += res.cuts;
      res.out.forEach((r, k) => {
        whole++;
        if (r.err) (errors.push(`GL error ${r.err}`), (cut = 1));
        if (r.noise) noisy++;
        slivers += r.sliver;
        if (!r.diff) return;
        fails++;
        worst = Math.max(worst, r.diff);
        const pose = list[i + k];
        if (fails <= show) {
          console.log(
            `  ${arena} pose ${i + k} (${pose.kind}): ${r.diff} px differ, up to ${r.max}/255: ${JSON.stringify(pose)}`,
          );
          r.png?.forEach((b, j) =>
            writeFileSync(`runs/culltest/${arena}-${i + k}-${["on", "off", "diff"][j]}.png`, Buffer.from(b, "base64")),
          );
        }
      });
    }
    // what was taken for standing still must not have moved in the battle played above
    const moved = await page.evaluate(() => {
      type It = { mesh: { matrixWorld: { elements: number[] }; parent: unknown }; passes: unknown[] };
      const c = (window as unknown as { rb: { renderer: { cull: { items: It[] } } } }).rb.renderer.cull;
      return c.items.flatMap((it, i) =>
        it.mesh.matrixWorld.elements.every((v, k) => v === (k % 5 ? 0 : 1)) ? [] : [i],
      );
    });
    if (moved.length) errors.push(`culled meshes ${moved.join(", ")} moved: mark them userData.moves`);
    bad += fails + (errors.length ? 1 : 0);
    console.log(
      `${arena}: ${whole} poses, ${fails} differ${fails ? ` (worst ${worst} px)` : ""}, ${slivers ? `${slivers} px slivers of the uncut picture, ` : ""}${noisy} with noise of the build itself, ${walks} answers from the worker, ${cuts} cuts, ${((Date.now() - t0) / 1000).toFixed(0)} s${errors.length ? `, ERRORS: ${errors.slice(0, 2).join("; ")}` : ""}`,
    );
    void cut;
    await page.close();
  }
} finally {
  await browser.close();
}
process.exitCode = bad ? 1 : 0;
