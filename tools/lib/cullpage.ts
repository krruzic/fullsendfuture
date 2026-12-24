// Shared by tools/vis.ts and tools/culltest.ts: an arena's battle in a page that only steps when told, and camera
// poses to look at it from. `drive`: the four chase cameras of CPU drivers, sampled as they fight (ground, ramps,
// decks, air, wrecks, respawns). `free`: anywhere a camera could be: random points of the air inside the fence, from
// the floors up to well over the highest wing flight, any heading, not inside a solid. `orbit`: the arena-select
// and attract cameras' distances, outside and above the arena. `chase` and `glide` are moves, frame after frame, for
// what is kept from one frame to the next: the chase cameras tick by tick, and random flights (40 frames each, up to
// 60 m/s at 60 fps, turning, speeding up, stopping dead, now and then a jolt).
import type { Browser, Page } from "playwright-core";
import { BATTLE_ARENAS } from "../../src/sim/arenas/battle.ts";

export const ALL = Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");

/** Position, look-at point, vertical field of view, aspect, kind. */
export interface Pose {
  p: [number, number, number];
  to: [number, number, number];
  fov: number;
  aspect: number;
  kind: "drive" | "free" | "orbit" | "chase" | "glide";
}

export async function openArena(
  browser: Browser,
  base: string,
  arena: string,
  query = "",
  size = { width: 960, height: 540 },
): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/?players=4&watch&arena=${arena}&seed=7&cartex=1024${query}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 300000,
  });
  await page.evaluate(() => {
    const rb = (window as unknown as { rb: { clip: boolean; arenaLoaded: Promise<void> } }).rb;
    rb.clip = true;
    return rb.arenaLoaded;
  });
  await page.waitForLoadState("networkidle");
  return { page, errors };
}

/** Steps the battle and collects poses: n of each kind asked for. */
export function poses(
  page: Page,
  n: { drive: number; free: number; orbit: number; chase?: number; glide?: number },
  seed = 1,
): Promise<Pose[]> {
  return page.evaluate(
    ({ n, seed }) => {
      type P3 = [number, number, number];
      type V = { x: number; y: number; z: number };
      type Hit = { t: number; normal: V } | null;
      const rb = (
        window as unknown as {
          rb: {
            advance(s: number): void;
            cams: {
              cam: { position: V; matrixWorld: { elements: number[] }; fov: number; updateMatrixWorld(): void };
            }[];
            world: {
              arena: { world: { raycast(o: V, d: V, l: number, back?: boolean): Hit } };
              spec: { arena: { size: number } };
            };
          };
        }
      ).rb;
      let s = seed * 7919 + 17;
      const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const out: unknown[] = [];
      for (let i = 0; i < n.drive; i += 4) {
        rb.advance(0.9);
        for (let k = 0; k < 4; k++) {
          const c = rb.cams[k].cam;
          c.updateMatrixWorld();
          const e = c.matrixWorld.elements,
            p = c.position;
          out.push({
            p: [p.x, p.y, p.z] as P3,
            to: [p.x - e[8] * 10, p.y - e[9] * 10, p.z - e[10] * 10] as P3,
            fov: c.fov,
            aspect: 16 / 9,
            kind: "drive",
          });
        }
      }
      const W = rb.world.arena.world,
        S = rb.world.spec.arena.size;
      const inSolid = (p: V) => {
        // (a ray that first meets the inside of a face started in a solid)
        for (const d of [
          { x: 0, y: 1, z: 0 },
          { x: 0, y: -1, z: 0 },
          { x: 0.7071, y: 0, z: 0.7071 },
        ]) {
          const h = W.raycast(p, d, 400, true);
          if (h && h.normal.x * d.x + h.normal.y * d.y + h.normal.z * d.z > 0) return true;
        }
        return false;
      };
      for (let i = 0, tries = 0; i < n.free && tries < n.free * 50; tries++) {
        const x = (rnd() - 0.5) * S,
          z = (rnd() - 0.5) * S;
        // half of them low over a floor (any storey), half anywhere in the air
        const top = 70;
        let y = -12 + rnd() * (top + 12);
        if (i % 2) {
          const h = W.raycast({ x, y, z }, { x: 0, y: -1, z: 0 }, 200);
          if (!h) continue;
          y = y - h.t + 0.6 + rnd() * 5;
        }
        const p = { x, y, z };
        if (inSolid(p)) continue;
        const a = rnd() * Math.PI * 2,
          el = (rnd() - 0.55) * 1.4;
        out.push({
          p: [x, y, z] as P3,
          to: [x + Math.cos(a) * Math.cos(el) * 10, y + Math.sin(el) * 10, z + Math.sin(a) * Math.cos(el) * 10] as P3,
          fov: 50 + rnd() * 35,
          aspect: rnd() < 0.8 ? 16 / 9 : 32 / 9,
          kind: "free",
        });
        i++;
      }
      for (let i = 0; i < n.orbit; i++) {
        const a = (i / n.orbit) * Math.PI * 2,
          r = S * (0.35 + rnd() * 0.75);
        out.push({
          p: [Math.cos(a) * r, 8 + rnd() * S * 0.55, Math.sin(a) * r] as P3,
          to: [(rnd() - 0.5) * 20, rnd() * 8, (rnd() - 0.5) * 20] as P3,
          fov: 40 + rnd() * 25,
          aspect: 16 / 9,
          kind: "orbit",
        });
      }
      const T = Math.ceil((n.chase ?? 0) / 4);
      const runs: unknown[][] = [[], [], [], []];
      for (let i = 0; i < T; i++) {
        rb.advance(1 / 60);
        for (let k = 0; k < 4; k++) {
          const c = rb.cams[k].cam;
          c.updateMatrixWorld();
          const e = c.matrixWorld.elements,
            p = c.position;
          runs[k].push({
            p: [p.x, p.y, p.z] as P3,
            to: [p.x - e[8] * 10, p.y - e[9] * 10, p.z - e[10] * 10] as P3,
            fov: c.fov,
            aspect: 16 / 9,
            kind: "chase",
          });
        }
      }
      for (const r of runs) out.push(...r);
      for (let i = 0; i < (n.glide ?? 0);) {
        const p = { x: (rnd() - 0.5) * S, y: 1 + rnd() * rnd() * 45, z: (rnd() - 0.5) * S };
        if (inSolid(p)) continue;
        let yaw = rnd() * 6.283,
          pitch = (rnd() - 0.6) * 0.8,
          v = rnd() * rnd();
        const turn = (rnd() - 0.5) * 0.08,
          side = rnd() < 0.3 ? rnd() * 6.283 : 0,
          climb = (rnd() - 0.5) * 0.3;
        for (let f = 0; f < 40 && i < (n.glide ?? 0); f++, i++) {
          yaw += turn;
          pitch += (rnd() - 0.5) * 0.01;
          v = rnd() < 0.03 ? 0 : Math.min(1, Math.max(0, v + (rnd() - 0.48) * 0.08));
          p.x += Math.cos(yaw + side) * v + (rnd() < 0.05 ? (rnd() - 0.5) * 0.7 : 0);
          p.z += Math.sin(yaw + side) * v;
          p.y += climb * v;
          out.push({
            p: [p.x, p.y, p.z] as P3,
            to: [
              p.x + Math.cos(yaw) * Math.cos(pitch) * 10,
              p.y + Math.sin(pitch) * 10,
              p.z + Math.sin(yaw) * Math.cos(pitch) * 10,
            ] as P3,
            fov: 68,
            aspect: 16 / 9,
            kind: "glide",
          });
        }
      }
      return out as never;
    },
    { n, seed },
  );
}
