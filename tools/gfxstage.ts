// Stills for the scene passes (src/view/gfx, docs/handoff/gfx-scene.md): cars parked where they matter, found from the
// arena itself: `edge` two cars either side of the key light's shadow line, `lamp` under a lamp, `floor` a low look
// across the floor at a car and a blast, `split` four of them. One browser for the list.
// `blast` that with an
// explosion beside the nearest car.
// Usage: node --experimental-transform-types tools/gfxstage.ts <tag> <arena[,arena]|all> [edge lamp floor blast split]
//   [--q=shadows=off&ao=off&refl=off] [--dir=runs/gfx-scene]
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const args = process.argv.slice(2);
const [tag = "now", which = "all", ...rest] = args.filter((a) => !a.startsWith("--"));
const opt = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ALL = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"];
const shots = rest.length ? rest : ["edge", "lamp", "floor"];
const base = await captureUrl();
const browser = await launchBrowser();
const errors = new Set<string>();
for (const arena of which === "all" ? ALL : which.split(",")) {
  const dir = `${opt("dir", "runs/gfx-scene")}/${arena}`;
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.add(`${arena}: ${e}`));
  page.on("console", (m) => m.type() === "error" && errors.add(`${arena}: ${m.text().slice(0, 1500)}`));
  await page.goto(`${base}/?players=4&arena=${arena}&cars=vortex,brawler,glider,inferno&${opt("q", "")}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  for (const shot of shots) {
    const said = await page.evaluate(
      async ({ shot, arena }) => {
        const rb = (window as any).rb;
        const { keysOf, lampsOf, lampAt } = await import(/* @vite-ignore */ "/src/view/gfx/keys.ts" as string);
        const V = rb.cams[0].cam.position.constructor;
        rb.clip = true;
        rb.hud.canvas.style.display = "none";
        const w = rb.world,
          W = w.arena.world,
          def = w.arena.def;
        const idle = {
          steer: 0,
          throttle: 0,
          brake: 0,
          pitch: 0,
          handbrake: true,
          wings: false,
          fire: false,
          drop: false,
        };
        for (let i = 0; i < 4; i++) rb.override[i] = idle;
        const DOWN = { x: 0, y: -1, z: 0 };
        const key = keysOf(def)[0],
          lamps = lampsOf(def);
        const toKey = (p: any) => (key.dir ? key.dir.clone() : key.pos.clone().sub(p).normalize());
        const lit = (p: any) => !W.raycast(p, toKey(p), 200);
        const flat = (x: number, z: number, y: number) => {
          let y0 = NaN;
          for (const [a, b] of [
            [0, 0],
            [4, 0],
            [-4, 0],
            [0, 4],
            [0, -4],
          ]) {
            const h = W.raycast({ x: x + a, y, z: z + b }, DOWN, 60);
            if (!h || h.normal.y < 0.99) return null;
            if (Number.isNaN(y0)) y0 = h.point.y;
            if (Math.abs(h.point.y - y0) > 0.05) return null;
          }
          return new V(x, y0, z);
        };
        const free = (p: any, r: number) =>
          [0, 1, 2, 3, 4, 5, 6, 7].every(
            (k) =>
              !W.raycast({ x: p.x, y: p.y + 0.8, z: p.z }, { x: Math.sin(k * 0.785), y: 0, z: Math.cos(k * 0.785) }, r),
          );
        const spots: any[] = [];
        const B = rb.arenaFx.mesh.geometry.boundingBox;
        for (const top of arena === "dungeon" ? [5, 11] : [6, 45])
          for (let x = B.min.x * 0.85; x < B.max.x * 0.85; x += 5)
            for (let z = B.min.z * 0.85; z < B.max.z * 0.85; z += 5) {
              const p = flat(x, z, top);
              if (p && free(p, 6)) spots.push(p);
            }
        const put = (i: number, p: any, yaw: number) => {
          const b = w.cars[i].body;
          b.pos = { x: p.x, y: p.y + 0.75, z: p.z };
          b.q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
          b.vel = { x: 0, y: 0, z: 0 };
        };
        const far = new V(0, -200, 0);
        let look: any,
          eye: any,
          yaw = 0.5,
          side: any;
        if ((shot === "edge" || shot === "split") && key) {
          // lit here, in shade 7 m further on, on open floor
          let best: any = null,
            score = 1e9;
          for (const p of spots) {
            const a = p.clone();
            a.y += 0.8;
            if (!lit(a)) continue;
            const L = toKey(a);
            for (const s of [-1, 1]) {
              const q = new V(p.x - L.z * s * 0, p.y, p.z).add(new V(L.x, 0, L.z).normalize().multiplyScalar(s * 9));
              const qa = q.clone();
              qa.y += 0.8;
              if (lit(qa) || !flat(q.x, q.z, p.y + 3)) continue;
              const e = Math.hypot(p.x, p.z);
              if (e < score) ((score = e), (best = { p, q, L }));
            }
          }
          if (!best) return "no edge";
          side = new V(-best.L.z, 0, best.L.x).normalize();
          yaw = Math.atan2(side.x, side.z) + 0.6;
          put(0, best.p, yaw);
          put(1, best.q, yaw + 0.5);
          put(2, best.p.clone().addScaledVector(side, 9), yaw - 0.7);
          put(3, best.q.clone().addScaledVector(side, 9), yaw + 1.2);
          look = best.p.clone().add(best.q).multiplyScalar(0.5);
          look.y += 0.8;
          eye = look.clone().addScaledVector(side, -13);
          eye.y += 3.6;
          if (W.raycast(look, eye.clone().sub(look).normalize(), 13)) {
            eye = look.clone().addScaledVector(side, 14);
            eye.y += 3.6;
          }
        } else if (shot === "lamp") {
          let best: any = null,
            score = 0;
          for (const p of spots) {
            const a = p.clone();
            a.y += 0.7;
            if (key && lit(a)) continue;
            for (const l of lamps) {
              const e = lampAt(l, a);
              const d = l.pos.clone().sub(a),
                n = d.length();
              if (
                n < 4 ||
                e < score ||
                l.pos.y < a.y + 2.5 ||
                d.y / n < 0.45 ||
                W.raycast(a, d.divideScalar(n), n - 1.6)
              )
                continue;
              ((score = e), (best = { p, l }));
            }
          }
          if (!best) return "no lamp";
          put(0, best.p, 0.6);
          for (const i of [1, 2, 3]) put(i, spots[(i * 7) % spots.length], 0);
          look = best.p.clone();
          look.y += 0.7;
          for (let k = 0; k < 12 && !eye; k++) {
            const d = new V(Math.sin(k * 0.52 + 0.8), 0.42, Math.cos(k * 0.52 + 0.8)).normalize();
            if (!W.raycast(look, d, 10) && !W.raycast(look.clone().addScaledVector(d, 10), d.clone().negate(), 9))
              eye = look.clone().addScaledVector(d, 9);
          }
          eye ??= look.clone().add(new V(5, 3, 5));
        } else {
          // a long clear look over the floor
          let best: any = null,
            score = 0;
          for (const p of spots)
            for (let k = 0; k < 8; k++) {
              const d = { x: Math.sin(k * 0.785), y: 0, z: Math.cos(k * 0.785) };
              const h = W.raycast({ x: p.x, y: p.y + 0.6, z: p.z }, d, 90);
              const n = h ? h.t : 90;
              const e = Math.min(n, 60) - Math.hypot(p.x, p.z) * 0.1;
              if (n > 25 && e > score && flat(p.x + d.x * 14, p.z + d.z * 14, p.y + 3))
                ((score = e), (best = { p, d }));
            }
          if (!best) return "no floor";
          const D = new V(best.d.x, 0, best.d.z),
            S = new V(-D.z, 0, D.x);
          yaw = Math.atan2(D.x, D.z);
          const c = best.p.clone().addScaledVector(D, 11);
          put(0, c, yaw + 0.6);
          put(1, c.clone().addScaledVector(D, 8).addScaledVector(S, 5), yaw - 0.9);
          put(2, c.clone().addScaledVector(D, 14).addScaledVector(S, -5), yaw + 1.3);
          put(3, c.clone().addScaledVector(D, 40), yaw);
          eye = best.p.clone();
          eye.y += 1.7;
          look = c.clone();
          look.y += 0.5;
        }
        void far;
        void arena;
        const cars = w.cars.map((c: any) => ({ pos: { ...c.body.pos }, q: { ...c.body.q } }));
        for (let k = 0; k < 50; k++) {
          w.cars.forEach((c: any, i: number) => {
            c.body.pos.x = cars[i].pos.x;
            c.body.pos.z = cars[i].pos.z;
            c.body.q = { ...cars[i].q };
            c.body.vel.x = c.body.vel.z = 0;
          });
          rb.advance(1 / 60);
        }
        if (shot !== "split") {
          const cam = rb.cams[0].cam.clone();
          cam.fov = 55;
          cam.near = 0.3;
          cam.far = 2400;
          cam.aspect = 16 / 9;
          cam.updateProjectionMatrix();
          cam.position.copy(eye);
          cam.lookAt(look);
          cam.updateMatrixWorld();
          rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
          rb.advance(1 / 60);
          if (shot === "blast") {
            const p = look.clone().add(new V(-3, 1, 3));
            const ev = [{ type: "explode", pos: { x: p.x, y: p.y, z: p.z }, kind: "car", owner: -1 }];
            rb.lighting.handle(ev, w.time);
            rb.fx.handle(ev);
            rb.advance(3 / 60);
          }
        } else rb.camera = null;
        return [
          eye?.toArray?.().map(Math.round),
          look?.toArray?.().map(Math.round),
          rb.renderer.gfx.shadows.slots.map((s: any) => (s.lamp ? 1 : 0)).join(""),
        ].join(" ");
      },
      { shot, arena },
    );
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dir}/${tag}-${shot}.jpg`, type: "jpeg", quality: 91 });
    console.log(arena, shot, said);
  }
  await page.close();
}
await browser.close();
for (const e of [...errors].slice(0, 6)) console.log("ERR", e);
