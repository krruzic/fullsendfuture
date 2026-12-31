// What lies loose under a wheel, and its colour there: the arena's texture table (data/textures.json) says which layer a
// collision triangle is drawn with, so a floor that moves or is reshaped takes its spray along; Plaza's lawns come from
// their own plan (src/sim/arenas/plazaGreen.ts, which public/textures/lawn_plaza.webp is drawn from). The colour follows
// the arena shader's patches (arenaView.ts HAS_BLEND, macro, blot): the same noise, read on the processor.
import type { Color } from "three";
import cfg from "../../../data/textures.json" with { type: "json" };
import type { Arena } from "../../sim/arena.ts";
import { onGrass } from "../../sim/arenas/plazaGreen.ts";
import { art } from "../art.ts";
import { matOf, MATS, skinOf, type Skin } from "../matNames.ts";
import { N } from "../noisePixels.ts";

export const enum Loose {
  None = 0,
  Clay = 1,
  Snow = 2,
  Ice = 3,
  Grass = 4,
  /** A hard floor with dust and grit on it: tyre smoke as on asphalt, and a little of this. */
  Grit = 5,
  /** Liquid (Atomic's ooze): it splashes by itself, src/view/ooze.ts. */
  Water = 6,
}

const LAYERS: Record<string, Record<string, Loose>> = {
  stadium: { floor: Loose.Clay },
  tundra: { floor: Loose.Snow, snow: Loose.Snow, ice: Loose.Ice },
  atomic: { floor: Loose.Grit, coolant: Loose.Water },
  roadkill: { floor: Loose.Grit },
  station: { conc: Loose.Grit, ballast: Loose.Grit },
};

type Rgb = readonly [number, number, number];
/** Mean albedo as the arena shader draws it (linear: the layer's picture times its tint and gain). */
const CLAY: Rgb = [0.0443, 0.0224, 0.0124],
  CHURN: Rgb = [0.0557, 0.0273, 0.0128],
  MUD: Rgb = [0.0221, 0.0122, 0.0063],
  PACKED: Rgb = [0.164, 0.203, 0.266],
  SNOW: Rgb = [0.348, 0.382, 0.436],
  ICE: Rgb = [0.2, 0.31, 0.36],
  LAWN: Rgb = [0.0192, 0.0335, 0.0072],
  COOLANT: Rgb = [0.045, 0.15, 0.035],
  LOT: Rgb = [0.03, 0.03, 0.034];

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The shader's noise texture at (u, v), repeating, linear. */
function noise(px: Uint8Array, u: number, v: number, out: number[]): number[] {
  const x = u * N - 0.5,
    y = v * N - 0.5;
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    fx = x - x0,
    fy = y - y0,
    m = N - 1;
  const a = ((y0 & m) * N + (x0 & m)) * 4,
    b = ((y0 & m) * N + ((x0 + 1) & m)) * 4,
    c = (((y0 + 1) & m) * N + (x0 & m)) * 4,
    d = (((y0 + 1) & m) * N + ((x0 + 1) & m)) * 4;
  for (let k = 0; k < 4; k++) {
    const p = px[a + k] + (px[b + k] - px[a + k]) * fx,
      q = px[c + k] + (px[d + k] - px[c + k]) * fx;
    out[k] = (p + (q - p) * fy) / 255;
  }
  return out;
}

const n0 = [0, 0, 0, 0],
  n1 = [0, 0, 0, 0],
  n2 = [0, 0, 0, 0];

/** `base` with its other states in the shader's patches, `amount` of each, and the shader's slow light and dark. */
function patched(x: number, z: number, vary: number, base: Rgb, states: [Rgb, number][], out: Color): void {
  const px = art().noise;
  noise(px, x / 61, z / 61, n0);
  noise(px, x / 17 + 0.37, z / 17 + 0.37, n1);
  const fine = (noise(px, x / 5.3 + 0.11, z / 5.3 + 0.11, n2)[0] - 0.5) * 0.22;
  out.setRGB(base[0], base[1], base[2]);
  states.forEach(([c, k], i) => {
    const m = (i ? n1[3] * 0.45 + n0[2] * 0.55 : n1[0] * 0.45 + n0[1] * 0.55) + fine;
    const w = step(0, 0.07, m - (1 - k * 0.62));
    out.r += (c[0] - out.r) * w;
    out.g += (c[1] - out.g) * w;
    out.b += (c[2] - out.b) * w;
  });
  out.multiplyScalar(1 + vary * ((n0[0] - 0.5) * 1.3 + (n1[1] - 0.5) * 0.6));
}

export class Ground {
  private kinds: Uint8Array;
  private lawns: boolean;

  constructor(private arena: Arena) {
    const name = arena.def.name;
    this.lawns = name === "plaza";
    this.kinds = new Uint8Array(arena.col.length);
    const by = LAYERS[name];
    if (!by) return;
    const a = (cfg.arenas as unknown as Record<string, { mats: Record<string, { top?: string }>; skins?: object }>)[
      name
    ];
    const skins = Object.values(a.skins ?? {}) as Skin[];
    const names = new Map(Object.keys(a.skins ?? {}).map((n, i) => [n, i]));
    arena.col.forEach((t, i) => {
      if (arena.world.normals[i * 3 + 1] < 0.5) return;
      const s = skins[skinOf(names, t.part, t.mat)] as Skin | undefined;
      const layer = (typeof s === "string" ? s : s?.top) ?? matOf(a.mats, MATS[t.mat]).top;
      this.kinds[i] = (layer && by[layer]) || Loose.None;
    });
  }

  /** Whether anything here is loose at all. */
  get any(): boolean {
    return this.lawns || this.kinds.some((k) => k > 0);
  }

  /** What the floor of triangle `tri` is at a point of it. */
  kind(tri: number, x: number, y: number, z: number): Loose {
    if (this.lawns) return onGrass(x, y, z) ? Loose.Grass : Loose.None;
    return this.kinds[tri] as Loose;
  }

  /** What is loose at a wheel's contact on triangle `tri`; its colour (linear albedo) goes into `out`. */
  at(tri: number, x: number, y: number, z: number, out: Color): Loose {
    if (this.lawns) {
      if (!onGrass(x, y, z)) return Loose.None;
      out.setRGB(LAWN[0], LAWN[1], LAWN[2]);
      return Loose.Grass;
    }
    const kind = this.kinds[tri] as Loose;
    if (kind === Loose.Clay)
      patched(
        x,
        z,
        0.5,
        CLAY,
        [
          [CHURN, 0.55],
          [MUD, 0.45],
        ],
        out,
      );
    else if (kind === Loose.Snow) patched(x, z, 0.22, SNOW, [[PACKED, 0.4]], out);
    else if (kind)
      out.setRGB(...((kind === Loose.Ice ? ICE : kind === Loose.Water ? COOLANT : LOT) as [number, number, number]));
    return kind;
  }

  /** The triangle under a contact point, or -1. */
  tri(x: number, y: number, z: number): number {
    ro.x = x;
    ro.y = y + 0.5;
    ro.z = z;
    return this.arena.world.raycast(ro, DOWN, 1.2)?.tri ?? -1;
  }
}

const ro = { x: 0, y: 0, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };
