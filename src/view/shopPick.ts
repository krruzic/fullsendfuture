// Which shop of the atlas (data/shops.json) each bay of a shop wall shows. A wall face has a start offset hashed
// from its extent along the wall (u min, max: arenaView.ts sideSpans); walking along the face steps 7 fronts through
// the atlas (coprime with 16), so no two neighbours are alike. The offset is computed here, once, and handed to the
// arena shader as an attribute, so geometry that belongs to a shop (its sign, its awning: downtownFronts.ts) is
// built for exactly the front the shader draws.
const f = Math.fround;
const fract = (x: number) => f(x - Math.floor(x));

/** The shaders' h21 in single precision. */
export function h21(x: number, y: number): number {
  let qx = fract(f(f(x) * f(0.1031))),
    qy = fract(f(f(y) * f(0.1031))),
    qz = qx;
  const d = f(f(f(qx * f(qy + f(33.33))) + f(qy * f(qz + f(33.33)))) + f(qz * f(qx + f(33.33))));
  qx = f(qx + d);
  qy = f(qy + d);
  qz = f(qz + d);
  return fract(f(f(qx + qy) * qz));
}

/** The first bay's offset into the atlas for a wall face spanning u0..u1. */
export function shopOffset(u0: number, u1: number, shops: number): number {
  return Math.floor(h21(u0 * 0.37 + 3, u1 * 0.37 + 3) * shops);
}

/** The shop (atlas index) of bay i (counted from the face's high-u end, as the shader does) on storey j. */
export function shopAt(offset: number, i: number, shops: number, j = 0): number {
  return (((i * 7 + offset + j * 3) % shops) + shops) % shops;
}
