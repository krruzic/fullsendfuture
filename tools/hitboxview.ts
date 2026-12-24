// Page side of tools/hitbox.ts --shots (loaded into the running game by URL): the set pieces' collision as
// wireframes over the scene, ghost proxies in red drawn through everything, drawn collision faces in yellow.
import * as THREE from "three";
import type { ArenaDef, Tri } from "../src/sim/arena.ts";
import { pieces } from "./hitboxlib.ts";

function edges(tris: Tri[]): number[] {
  const key = (p: { x: number; y: number; z: number }) =>
    `${Math.round(p.x * 200)},${Math.round(p.y * 200)},${Math.round(p.z * 200)}`;
  const seen = new Map<string, { n: THREE.Vector3; pts: number[]; twin: boolean }>();
  const out: number[] = [];
  for (const t of tris) {
    const n = new THREE.Vector3()
      .subVectors(new THREE.Vector3(t.b.x, t.b.y, t.b.z), new THREE.Vector3(t.a.x, t.a.y, t.a.z))
      .cross(new THREE.Vector3(t.c.x - t.a.x, t.c.y - t.a.y, t.c.z - t.a.z))
      .normalize();
    for (const [p, q] of [
      [t.a, t.b],
      [t.b, t.c],
      [t.c, t.a],
    ]) {
      const k = [key(p), key(q)].sort().join("|");
      const e = seen.get(k);
      // an edge between two coplanar faces is a quad's diagonal: not drawn
      if (e) e.twin = e.n.dot(n) > 0.999;
      else seen.set(k, { n, pts: [p.x, p.y, p.z, q.x, q.y, q.z], twin: false });
    }
  }
  for (const e of seen.values()) if (!e.twin) out.push(...e.pts);
  return out;
}

export function hitboxOverlay(def: ArenaDef): THREE.Group {
  const g = new THREE.Group();
  const ghost: Tri[] = [],
    solid: Tri[] = [];
  for (const pc of pieces(def)) {
    ghost.push(...pc.ghost);
    const gs = new Set(pc.ghost);
    solid.push(...pc.col.filter((t) => !gs.has(t)));
  }
  const lines = (tris: Tri[], color: string, through: boolean) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(edges(tris), 3));
    const m = new THREE.LineBasicMaterial({
      color,
      depthTest: !through,
      transparent: true,
      opacity: through ? 0.9 : 1,
    });
    const l = new THREE.LineSegments(geo, m);
    l.renderOrder = 10;
    l.frustumCulled = false;
    return l;
  };
  const skin = new THREE.BufferGeometry();
  skin.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      ghost.flatMap((t) => [t.a, t.b, t.c].flatMap((p) => [p.x, p.y, p.z])),
      3,
    ),
  );
  const fill = new THREE.Mesh(
    skin,
    new THREE.MeshBasicMaterial({
      color: "#ff2020",
      transparent: true,
      opacity: 0.22,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fill.renderOrder = 9;
  fill.frustumCulled = false;
  g.add(fill, lines(solid, "#ffd040", false), lines(ghost, "#ff3030", true));
  return g;
}
