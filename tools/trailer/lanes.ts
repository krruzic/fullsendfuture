// Long flat clear lanes in an arena, for staging a shot: node --experimental-transform-types tools/trailer/lanes.ts [arena...]
// Prints from (x, y, z), heading (deg, 0 = +z), length and how far it is clear to the left and right.
import { BATTLE_ARENAS } from "../../src/sim/arenas/battle.ts";
import { buildArena } from "../../src/sim/arena.ts";

const ids = process.argv.slice(2);
for (const [id, def] of Object.entries(BATTLE_ARENAS)) {
  if (ids.length && !ids.includes(id)) continue;
  const W = buildArena(def).world;
  const R = def.size / 2 + 10;
  const floor = (x: number, y: number, z: number) => {
    const h = W.raycast({ x, y: y + 1, z }, { x: 0, y: -1, z: 0 }, 1.6);
    return h ? y + 1 - h.t : null;
  };
  const ray = (x: number, y: number, z: number, dx: number, dz: number, far: number) =>
    W.raycast({ x, y, z }, { x: dx, y: 0, z: dz }, far)?.t ?? far;
  type Lane = { x: number; y: number; z: number; yaw: number; len: number; l: number; r: number };
  const out: Lane[] = [];
  const levels = [...new Set(def.spawns.map((s) => Math.round((s.p[1] - 1.2) * 10) / 10))];
  if (id === "roadkill") levels.push(8, 14);
  if (id === "stadium") levels.push(6);
  for (const lv of levels)
    for (let x = -R; x <= R; x += 6)
      for (let z = -R; z <= R; z += 6)
        for (let yaw = 0; yaw < 180; yaw += 15) {
          const a = (yaw * Math.PI) / 180,
            dx = Math.sin(a),
            dz = Math.cos(a);
          let len = 0,
            l = 30,
            r = 30;
          for (let s = 0; s < 220; s += 4) {
            const px = x + dx * s,
              pz = z + dz * s;
            const ok = [-3, 0, 3].every((o) => {
              const fx = px + dz * o,
                fz = pz - dx * o;
              const f = floor(fx, lv, fz);
              return f !== null && Math.abs(f - lv) < 0.12 && ray(fx, lv + 0.6, fz, dx, dz, 4.5) >= 4.4;
            });
            if (!ok) break;
            l = Math.min(l, ray(px, lv + 1, pz, dz, -dx, 30));
            r = Math.min(r, ray(px, lv + 1, pz, -dz, dx, 30));
            len = s;
          }
          if (len >= 60) out.push({ x, y: lv, z, yaw, len, l, r });
        }
  out.sort((a, b) => b.len + Math.min(b.l, b.r) * 2 - a.len - Math.min(a.l, a.r) * 2);
  const kept: Lane[] = [];
  for (const o of out) {
    const mid = (q: Lane) => [
      q.x + (Math.sin((q.yaw * Math.PI) / 180) * q.len) / 2,
      q.z + (Math.cos((q.yaw * Math.PI) / 180) * q.len) / 2,
    ];
    const [mx, mz] = mid(o);
    if (kept.every((k) => Math.hypot(mid(k)[0] - mx, mid(k)[1] - mz) > 22 || Math.abs(k.y - o.y) > 2)) kept.push(o);
    if (kept.length >= 7) break;
  }
  console.log(`${id} (size ${def.size})`);
  for (const k of kept)
    console.log(
      `  from ${k.x},${k.y},${k.z} heading ${k.yaw}: ${k.len} m, clear left ${k.l.toFixed(0)} right ${k.r.toFixed(0)}`,
    );
}
