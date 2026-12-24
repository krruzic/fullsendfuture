// Every mesh in an arena's scene: triangles, instances, material, whether its vertex shader moves vertices (reads the
// clock or the camera), whether three.js may frustum cull it. The list the culling (src/view/cull.ts) is set up from.
// Usage: node --experimental-transform-types tools/meshlist.ts [arena ...] [--min=0] (triangles)
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const min = Number(argv.find((a) => a.startsWith("--min="))?.slice(6) ?? 0);
const named = argv.filter((a) => !a.startsWith("--"));
const arenas = named.length ? named : Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");
const base = await captureUrl();
const browser = await launchBrowser();
try {
  for (const arena of arenas) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${base}/?players=4&watch&arena=${arena}&seed=7`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    const rows = await page.evaluate(() => {
      type Attr = { count: number };
      type O = {
        children: O[];
        parent: O | null;
        type: string;
        name: string;
        isMesh?: boolean;
        isInstancedMesh?: boolean;
        count?: number;
        frustumCulled: boolean;
        renderOrder: number;
        matrixAutoUpdate: boolean;
        userData: Record<string, unknown>;
        geometry: {
          index: Attr | null;
          attributes: Record<string, Attr>;
          isInstancedBufferGeometry?: boolean;
          instanceCount?: number;
        };
        material: {
          type: string;
          transparent: boolean;
          side: number;
          depthWrite: boolean;
          vertexShader?: string;
          fragmentShader?: string;
        };
      };
      const out: string[][] = [];
      const walk = (o: O, path: string) => {
        if (o.isMesh) {
          const g = o.geometry,
            m = Array.isArray(o.material) ? o.material[0] : o.material;
          const t = (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
          const inst = o.isInstancedMesh ? o.count! : g.isInstancedBufferGeometry ? g.instanceCount! : 1;
          const vs = m.vertexShader ?? "";
          const body = vs.slice(vs.indexOf("void main"));
          out.push([
            String(Math.round(t * inst)),
            path,
            String(inst),
            g.index ? "idx" : "soup",
            m.type.replace("Material", ""),
            (m.transparent ? "T" : "o") +
              ["F", "B", "D"][m.side] +
              (m.depthWrite ? "w" : "-") +
              (m.fragmentShader?.includes("discard") ? "d" : "-"),
            `ro${o.renderOrder}`,
            o.frustumCulled ? "fc" : "--",
            /\btime\b/.test(body) ? "TIME" : "",
            /cameraPosition|viewMatrix/.test(body) && !/projectionMatrix \* viewMatrix \* w/.test(body) ? "CAM" : "",
            body.replace(/\s+/g, " ").slice(0, 150),
          ]);
        }
        o.children.forEach((c, i) => walk(c, `${path}.${i}`));
      };
      const scene = (window as unknown as { rb: { renderer: { scene: O } } }).rb.renderer.scene;
      scene.children.forEach((c, i) => walk(c, String(i)));
      return out;
    });
    console.log(`\n${arena}: ${rows.length} meshes, ${rows.reduce((s, r) => s + Number(r[0]), 0)} triangles`);
    for (const r of rows.filter((r) => Number(r[0]) >= min).sort((a, b) => Number(b[0]) - Number(a[0])))
      console.log(`  ${r[0].padStart(7)} ${r[1].padEnd(12)} x${r.slice(2).join(" ")}`);
    await page.close();
  }
} finally {
  await browser.close();
}
