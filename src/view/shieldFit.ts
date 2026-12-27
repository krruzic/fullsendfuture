// The shield bubble's size: the smallest ellipsoid (upright in the car's frame, its middle on the car's centre line)
// round what the car really is: body, wheels, the mounted weapon and, when they are out, the wings. The picture only:
// the shield itself has no shape in the sim, it scales the damage of whatever hits the car.
import * as THREE from "three";

export interface Fit {
  r: THREE.Vector3;
  y: number;
  z: number;
}
/** Air between the car and the bubble. */
const MARGIN = 1.04;

/** The outermost of a cloud of points (x y z ...): the furthest along each of some 200 directions, and with x taken
 * both ways (an ellipsoid on the centre line does not care which side a point is on). */
export function hull(points: ArrayLike<number>): number[] {
  const out = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const y = 1 - (2 * (i + 0.5)) / 200,
      a = i * 2.399963;
    const r = Math.sqrt(1 - y * y),
      dx = Math.abs(r * Math.cos(a)),
      dz = r * Math.sin(a);
    let best = -Infinity,
      at = 0;
    for (let k = 0; k < points.length; k += 3) {
      const d = Math.abs(points[k]) * dx + points[k + 1] * y + points[k + 2] * dz;
      if (d > best) ((best = d), (at = k));
    }
    out.add(at);
  }
  return [...out].flatMap((k) => [Math.abs(points[k]), points[k + 1], points[k + 2]]);
}

export function fitEllipsoid(P: readonly number[]): Fit {
  const box = new THREE.Box3().setFromArray(P as number[]);
  // for a middle and proportions the size follows; those four are searched, in ever smaller steps
  const v = [(box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2, 0, 0];
  const half = [box.max.x, (box.max.y - box.min.y) / 2, (box.max.z - box.min.z) / 2];
  v[2] = Math.log(half[1] / half[0]);
  v[3] = Math.log(half[2] / half[0]);
  const size = (q: number[]): number => {
    const b = Math.exp(-q[2]),
      c = Math.exp(-q[3]);
    let m = 0;
    for (let k = 0; k < P.length; k += 3) {
      const dy = (P[k + 1] - q[0]) * b,
        dz = (P[k + 2] - q[1]) * c;
      m = Math.max(m, P[k] * P[k] + dy * dy + dz * dz);
    }
    return Math.sqrt(m);
  };
  const cost = (q: number[]): number => 3 * Math.log(size(q)) + q[2] + q[3];
  let best = cost(v);
  for (let step = 0.3; step > 0.004;) {
    let better = false;
    // (along each, and along pairs: the least size sits in a crease that single steps get stuck in)
    for (let i = 0; i < 4; i++)
      for (let j = i; j < 4; j++)
        for (const [a, b] of j === i
          ? [
              [1, 0],
              [-1, 0],
            ]
          : [
              [1, 1],
              [1, -1],
              [-1, 1],
              [-1, -1],
            ]) {
          const q = v.slice();
          q[i] += a * step;
          q[j] += b * step;
          const c = cost(q);
          if (c < best - 1e-5) ((best = c), v.splice(0, 4, ...q), (better = true));
        }
    if (!better) step /= 2;
  }
  const a = size(v) * MARGIN;
  return { r: new THREE.Vector3(a, a * Math.exp(v[2]), a * Math.exp(v[3])), y: v[0], z: v[1] };
}

/** Appends a mesh's points, in the frame `m` takes it to. */
export function pushPoints(out: number[], g: THREE.BufferGeometry, m: THREE.Matrix4): void {
  const p = g.attributes.position,
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m);
    out.push(v.x, v.y, v.z);
  }
}
