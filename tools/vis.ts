// How much of the static scene a view really needs: per arena, over camera poses of CPU drivers (tools/lib/cullpage.ts;
// --kind=free|orbit for others), mean thousands of triangles per view:
//   total      every triangle of the culled meshes (src/view/cull.ts items: what one view drew before culling)
//   frustum    triangles touching the view frustum (tested one by one)
//   facing     of those, the ones facing the camera (front-sided materials)
//   submitted  what the culling hands to the GPU, and in how many meshes
//   clusters   triangles of the clusters that own at least one pixel: the least cluster-sized occlusion culling can draw
//   visible    triangles that own at least one pixel (an ID buffer at 960x540, discards honoured, other meshes left out)
// submitted - clusters is what occlusion culling could still save. --by=mesh lists them per mesh.
// Usage: node --experimental-transform-types tools/vis.ts [arena ...] [--n=80] [--kind=drive] [--by=mesh] [--query=..]
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { ALL, openArena, poses } from "./lib/cullpage.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const named = argv.filter((a) => !a.startsWith("--"));
const arenas = named.length ? named : ALL;
const count = Number(opt("n", "80"));
const kind = opt("kind", "drive") as "drive" | "free" | "orbit";
const base = await captureUrl();
const browser = await launchBrowser();
const COLS = ["total", "frustum", "facing", "submitted", "clusters", "visible"] as const;
const saved: Record<string, unknown> = {};
try {
  console.log(`k triangles per view, mean of ${count} ${kind} poses`);
  console.log(`${"arena".padEnd(22)}${COLS.map((c) => c.padStart(10)).join("")}  meshes  walk us`);
  for (const arena of arenas) {
    const { page, errors } = await openArena(browser, base, arena, opt("query", "") ? "&" + opt("query", "") : "");
    const list = await poses(page, { drive: 0, free: 0, orbit: 0, [kind]: count });
    const res = await page.evaluate(
      async ({ list, app, drawn }) => {
        // (the module the page itself runs: the same three.js)
        const { THREE } = (await import(/* @vite-ignore */ app)) as typeof import("../src/app/game.ts");
        type T = typeof import("three");
        const Three = THREE as unknown as T;
        const { drawnTris } = (await import(/* @vite-ignore */ drawn)) as typeof import("../src/view/coplanar.ts");
        const rb = (window as unknown as { rb: import("../src/app/game.ts").Game }).rb;
        const R = rb.renderer,
          gl = R.gl,
          cull = R.cull;
        const W = 960,
          H = 540;
        const rt = new Three.WebGLRenderTarget(W, H, { depthBuffer: true, generateMipmaps: false });
        const px = new Uint8Array(W * H * 4);
        const items = cull.items;
        const scene = new Three.Scene();
        scene.matrixWorldAutoUpdate = false;
        let baseId = 1;
        const ids = items.map((it) => {
          const n = it.tree.tris;
          const src = it.mesh.material as import("three").ShaderMaterial;
          const first = baseId;
          baseId += n;
          const vsMain = `flat varying int vTri;\n`;
          const patch = (vs: string, fs: string) => ({
            vs: vsMain + vs.replace(/void\s+main\s*\(\s*\)\s*\{/, "void main() { vTri = gl_VertexID / 3;"),
            fs:
              vsMain +
              "uniform int uBase;\n" +
              fs.replace(/void\s+main\s*\(\s*\)/, "void main0()") +
              "\nvoid main() { main0(); int i = uBase + vTri; gl_FragColor = vec4(float(i & 255), float((i >> 8) & 255), float((i >> 16) & 255), 255.0) / 255.0; }",
          });
          let mat: import("three").Material;
          if ((src as { isShaderMaterial?: boolean }).isShaderMaterial) {
            const p = patch(src.vertexShader, src.fragmentShader);
            mat = new Three.ShaderMaterial({
              uniforms: { ...src.uniforms, uBase: { value: first } },
              vertexShader: p.vs,
              fragmentShader: p.fs,
              vertexColors: src.vertexColors,
              side: src.side,
              defines: src.defines,
            });
          } else {
            const p = patch(
              "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
              "void main() {}",
            );
            mat = new Three.ShaderMaterial({
              uniforms: { uBase: { value: first } },
              vertexShader: p.vs,
              fragmentShader: p.fs,
              side: src.side,
            });
          }
          mat.blending = Three.NoBlending;
          const g = it.mesh.geometry.index ? it.mesh.geometry.toNonIndexed() : it.mesh.geometry;
          const m = new Three.Mesh(g, mat);
          m.matrixAutoUpdate = false;
          m.frustumCulled = false;
          scene.add(m);
          let pos = g.attributes.position.array as Float32Array;
          // (the arena's vertex arrays are freed once they are on the GPU)
          if (!pos.length) {
            const tris = drawnTris(rb.world.arena);
            pos = new Float32Array(n * 9);
            tris.forEach((t, i) => {
              if (t.hidden) return;
              const { a, b, c } = t;
              pos.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], i * 9);
            });
          }
          return { m, first, n, pos };
        });
        const seen = new Uint8Array(baseId + 1);
        const sum = items.map(() => ({ total: 0, frustum: 0, facing: 0, submitted: 0, clusters: 0, visible: 0 }));
        let meshes = 0,
          us = 0;
        const v = [new Three.Vector4(), new Three.Vector4(), new Three.Vector4()];
        const mvp = new Three.Matrix4();
        for (const q of list) {
          const cam = rb.cams[0].cam.clone();
          cam.fov = q.fov;
          cam.aspect = q.aspect;
          cam.position.set(...q.p);
          cam.up.set(0, 1, 0);
          cam.lookAt(...q.to);
          cam.updateProjectionMatrix();
          cam.updateMatrixWorld();
          cull.on = true;
          const t0 = performance.now();
          for (let k = 0; k < 20; k++) {
            (cull as unknown as { views: { ok: boolean }[] }).views.forEach((v) => (v.ok = false));
            cull.view(0, cam);
          }
          us += ((performance.now() - t0) / 20) * 1000;
          cull.end();
          items.forEach((it, i) => {
            ids[i].m.matrixWorld.copy(it.mesh.matrixWorld);
            sum[i].submitted += it.count / 3;
            sum[i].total += ids[i].n;

            meshes += it.count ? 1 : 0;
          });
          gl.setRenderTarget(rt);
          gl.setViewport(0, 0, W, H);
          gl.setScissorTest(false);
          gl.setClearColor(0, 0);
          gl.clear(true, true, false);
          gl.render(scene, cam);
          gl.readRenderTargetPixels(rt, 0, 0, W, H, px);
          seen.fill(0);
          for (let i = 0; i < px.length; i += 4) seen[px[i] | (px[i + 1] << 8) | (px[i + 2] << 16)] = 1;
          items.forEach((it, i) => {
            const d = ids[i],
              s = sum[i];
            const t = it.tree;
            for (let c = 0; c < t.n; c++) {
              if (!t.leaf[c]) continue;
              let any = 0;
              for (let k = t.first[c]; k < t.first[c] + t.count[c]; k++) any += seen[d.first + k];
              s.visible += any;
              if (any) s.clusters += t.count[c];
            }
            mvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(it.mesh.matrixWorld);
            const P = d.pos;
            for (let k = 0; k < d.n; k++) {
              const o = k * 9;
              for (let c = 0; c < 3; c++)
                v[c].set(P[o + c * 3], P[o + c * 3 + 1], P[o + c * 3 + 2], 1).applyMatrix4(mvp);
              const [a, b, c] = v;
              if (
                (a.x > a.w && b.x > b.w && c.x > c.w) ||
                (a.x < -a.w && b.x < -b.w && c.x < -c.w) ||
                (a.y > a.w && b.y > b.w && c.y > c.w) ||
                (a.y < -a.w && b.y < -b.w && c.y < -c.w) ||
                (a.z < -a.w && b.z < -b.w && c.z < -c.w) ||
                (a.z > a.w && b.z > b.w && c.z > c.w)
              )
                continue;
              s.frustum++;
              // (homogeneous signed area: valid across the near plane)
              const det = a.x * (b.y * c.w - c.y * b.w) - b.x * (a.y * c.w - c.y * a.w) + c.x * (a.y * b.w - b.y * a.w);
              if (!it.oneSided || det > 0) s.facing++;
            }
          });
        }
        gl.setRenderTarget(null);
        const N = list.length;
        return {
          rows: items.map((it, i) => ({
            name: `${it.mesh === rb.arenaFx?.mesh ? "arena mesh" : `mesh ${i}`} ${(it.mesh.material as { type: string }).type}`,
            arena: it.mesh === rb.arenaFx?.mesh,
            ...Object.fromEntries(Object.entries(sum[i]).map(([k, x]) => [k, x / N / 1000])),
          })) as unknown as ({ name: string; arena: boolean } & Record<string, number>)[],
          meshes: meshes / N,
          us: us / N,
        };
      },
      { list, app: "/src/app/game.ts", drawn: "/src/view/coplanar.ts" },
    );
    const show = (name: string, rows: Record<string, number>[], tail = "") =>
      console.log(
        `${name.padEnd(22)}${COLS.map((c) =>
          rows
            .reduce((s, r) => s + r[c], 0)
            .toFixed(1)
            .padStart(10),
        ).join("")}${tail}`,
      );
    show(
      arena,
      res.rows,
      `${res.meshes.toFixed(1).padStart(8)}${res.us.toFixed(0).padStart(9)}${errors.length ? ` ERRORS ${errors[0]}` : ""}`,
    );
    if (opt("by", "") === "mesh") for (const r of res.rows) show(`  ${r.name}`, [r]);
    else {
      show(
        "  arena mesh",
        res.rows.filter((r) => r.arena),
      );
      show(
        "  around it",
        res.rows.filter((r) => !r.arena),
      );
    }
    saved[arena] = res;
    await page.close();
  }
} finally {
  await browser.close();
}
mkdirSync("runs/vis", { recursive: true });
writeFileSync(`runs/vis/${opt("tag", "last")}.json`, JSON.stringify(saved, null, 1));
