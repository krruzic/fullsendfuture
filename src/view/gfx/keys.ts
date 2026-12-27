// The lights the live shadows come from (docs/handoff/gfx-scene.md), read from the same data the bake uses
// (data/lights.json, the arena's own `lights`) and in its units, so what is drawn live fits what is baked: an arena's
// key light (its sun or moon, or the Stadium's two floodlight towers), whose direct light the base bake leaves out and
// the shaders add; and its lamps, whose light stays in the bake and is only taken away where a car stands in it.
import * as THREE from "three";
import type { ArenaDef } from "../../sim/arena.ts";
import lights from "../../../data/lights.json" with { type: "json" };

/** A spot's cone: its axis, the cosine it ends at, 1 / (1 - cos) / blend, and its intensity in the bake's units. */
export interface Cone {
  axis: THREE.Vector3;
  cos: number;
  soft: number;
  power: number;
}

/** A key light. `dir`: toward it, far away; or `pos` with cones. `color`: the baked level (linear) of a face square on to
 * it (`pos`: at 1 m, times the cone's power). `size`: tangent of its half angle, or its radius in metres. Everything here
 * may change while a battle runs (a sun that moves): Shadows.setKeys takes it over. */
export interface KeyLight {
  dir: THREE.Vector3 | null;
  pos: THREE.Vector3 | null;
  color: THREE.Color;
  size: number;
  cones: Cone[];
}

/** A lamp, or a group of neighbouring ones as one. */
export interface Lamp {
  pos: THREE.Vector3;
  color: THREE.Color;
  r: number;
  cone: Cone | null;
}

type V3 = [number, number, number];
interface Raw {
  p: V3;
  color: string;
  power: number;
  r?: number;
  at?: V3;
  angle?: number;
}
interface Ring {
  r: number;
  y: number;
  n: number;
  color: string;
  power: number;
  r0?: number;
  off?: number;
  spot?: number;
  aim?: number;
}
interface Lights {
  key?: { spots: number[] };
  moon?: { dir: V3; color: string; strength: number; angle?: number };
  lamps?: Raw[];
  spots?: Raw[];
  rings?: Ring[];
  blockers?: { p: V3; s: V3 }[];
}

/** (THREE.Color reads "#rrggbb" as sRGB and holds it linear) */
const lin = (c: string) => new THREE.Color(c);
/** Blender's watts as the bake's level of a face square on at 1 m. */
const LAMP = 1 / (4 * Math.PI * Math.PI);
/** The bake's spot blend (tools/blender/bake_light.py). */
const BLEND = 0.6;

export function lightsOf(def: ArenaDef): Lights {
  const all = lights as unknown as Record<string, Lights>;
  return all[def.name] ?? all[def.theme ?? def.name] ?? {};
}

function coneOf(p: V3, at: V3, angle: number, power: number): Cone {
  const cos = Math.cos((angle * Math.PI) / 360);
  return {
    axis: new THREE.Vector3(at[0] - p[0], at[1] - p[1], at[2] - p[2]).normalize(),
    cos,
    soft: 1 / ((1 - cos) * BLEND),
    power: power * LAMP,
  };
}

/** An arena's own key lights: with a day and a night, those of its designed look (day/state.ts has the hour's). */
export function ownKeys(def: ArenaDef): KeyLight[] {
  const L = lightsOf(def);
  if (L.key) {
    const heads = new Map<string, KeyLight>();
    for (const i of L.key.spots) {
      const s = L.spots![i];
      let k = heads.get(s.p.join());
      if (!k) {
        k = { dir: null, pos: new THREE.Vector3(...s.p), color: lin(s.color), size: s.r ?? 1, cones: [] };
        heads.set(s.p.join(), k);
      }
      k.cones.push(coneOf(s.p, s.at!, s.angle ?? 40, s.power));
    }
    return [...heads.values()].slice(0, 2);
  }
  if (!L.moon) return [];
  return [
    {
      dir: new THREE.Vector3(...L.moon.dir).normalize(),
      pos: null,
      color: lin(L.moon.color).multiplyScalar(L.moon.strength / Math.PI),
      size: Math.tan(((L.moon.angle ?? 5) * Math.PI) / 360),
      cones: [],
    },
  ];
}

export function lampsOf(def: ArenaDef): Lamp[] {
  const L = lightsOf(def);
  const own = def.lights ?? [];
  const raw: Raw[] = [...(L.lamps ?? []), ...own];
  (L.spots ?? []).forEach((s, i) => {
    if (!L.key?.spots.includes(i)) raw.push(s);
  });
  for (const g of L.rings ?? [])
    for (let i = 0; i < g.n; i++) {
      const a = ((g.off ?? 0) * Math.PI) / 180 + (i / g.n) * Math.PI * 2;
      const p: V3 = [Math.sin(a) * g.r, g.y, Math.cos(a) * g.r];
      const k = (g.aim ?? 0) * g.r;
      raw.push({
        p,
        color: g.color,
        power: g.power,
        r: g.r0,
        ...(g.spot ? { at: [-Math.sin(a) * k, 0, -Math.cos(a) * k] as V3, angle: g.spot } : {}),
      });
    }
  // (a tube is baked as a row of lamps, a chandelier as a ring of them: one light, one shadow)
  const out: (Lamp & { n: number })[] = [];
  for (const l of raw) {
    const cone = l.at ? coneOf(l.p, l.at, l.angle ?? 40, l.power) : null;
    const color = lin(l.color).multiplyScalar(cone ? 1 : l.power * LAMP);
    const pos = new THREE.Vector3(...l.p);
    const near = out.find(
      (o) => !!o.cone === !!cone && o.pos.distanceTo(pos) < 6.5 && (!cone || o.cone!.axis.dot(cone.axis) > 0.97),
    );
    if (!near) {
      out.push({ pos, color, r: l.r ?? 0.5, cone, n: 1 });
      continue;
    }
    near.pos.multiplyScalar(near.n).add(pos).divideScalar(++near.n);
    near.r = Math.max(near.r, 0.5 * near.pos.distanceTo(pos));
    if (cone) near.cone!.power += cone.power;
    else near.color.add(color);
  }
  return out;
}

/** The level a lamp gives a face square on to it at `p` (luminance), nothing in its way. */
export function lampAt(l: Lamp, p: THREE.Vector3): number {
  const dx = p.x - l.pos.x,
    dy = p.y - l.pos.y,
    dz = p.z - l.pos.z;
  const d2 = dx * dx + dy * dy + dz * dz;
  let k = 1 / Math.max(d2, 0.5);
  if (l.cone) {
    const a = (dx * l.cone.axis.x + dy * l.cone.axis.y + dz * l.cone.axis.z) / Math.sqrt(d2);
    const t = Math.min(1, Math.max(0, (a - l.cone.cos) * l.cone.soft));
    k *= l.cone.power * t * t * (3 - 2 * t);
  }
  return (0.3 * l.color.r + 0.5 * l.color.g + 0.2 * l.color.b) * k;
}

/** Whether one of those boxes is in the way from `p` toward `d`. */
export function blockersIn(def: ArenaDef, p: { x: number; y: number; z: number }, d: THREE.Vector3): boolean {
  const o = [p.x, p.y, p.z],
    v = [d.x, d.y, d.z];
  return (lightsOf(def).blockers ?? []).some((b) => {
    let near = 0,
      far = Infinity;
    for (let k = 0; k < 3; k++) {
      const inv = 1 / (v[k] || 1e-9),
        a = (b.p[k] - b.s[k] / 2 - o[k]) * inv,
        z = (b.p[k] + b.s[k] / 2 - o[k]) * inv;
      near = Math.max(near, Math.min(a, z));
      far = Math.min(far, Math.max(a, z));
    }
    return near <= far;
  });
}

/** The bake's extra shadow casters (Melee's roof) as a mesh of boxes, or null. */
export function blockersOf(def: ArenaDef): THREE.BufferGeometry | null {
  const list = lightsOf(def).blockers;
  if (!list?.length) return null;
  const pos: number[] = [],
    idx: number[] = [];
  const box = new THREE.BoxGeometry(1, 1, 1);
  const p = box.attributes.position;
  for (const b of list) {
    const o = pos.length / 3;
    for (let i = 0; i < p.count; i++)
      pos.push(b.p[0] + p.getX(i) * b.s[0], b.p[1] + p.getY(i) * b.s[1], b.p[2] + p.getZ(i) * b.s[2]);
    for (const i of box.index!.array) idx.push(o + i);
  }
  box.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
