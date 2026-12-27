// Baked arena lighting (pnpm bake -> public/light/<arena>.png + .json; WebP in the release build): the RGBM lightmap
// as a texture for the arena shader, its chart layout (recomputed on the client from the triangles, src/view/arenaGeo.ts),
// and a CPU copy so cars and props can pick up the light of the spot they are on (lightAt). A bake whose geometry hash doesn't match the arena
// is ignored (the shader falls back to flat ambient + contact shadows).
import * as THREE from "three";
import { upload } from "./images.ts";
import type { Arena } from "../sim/arena.ts";
import type { ArenaGeo } from "./arenaGeo.ts";
import { TEX, assetUrl, keep } from "./assets.ts";

export interface Lightmap {
  tex: THREE.Texture;
  range: number;
  exposure: number;
  /** The key light's direct part is not in it (src/view/gfx/shadows.ts adds it live). */
  base: boolean;
  /** Where the light comes from (world direction, rgb) and ambient occlusion (a), at half size; null: not baked. */
  dir: THREE.Texture | null;
  /** Baked light (linear rgb, before exposure) on the surface below p, or null off the map. */
  /** `dir`: set to where that light comes from (toward it, world), when the bake has it. */
  lightAt(p: { x: number; y: number; z: number }, out: THREE.Color, dir?: THREE.Vector3): THREE.Color | null;
}

interface Baked {
  meta: { hash: string; size: number; density: number; range: number; exposure?: number };
  /** On the GPU until another arena's bake replaces it (its cache's: a match's teardown leaves it). */
  tex: THREE.Texture;
  dir: { tex: THREE.Texture; px: Uint8ClampedArray } | null;
  /** CPU copy at half size (canvas data is premultiplied: dark texels lose precision, fine for a probe). */
  px: Uint8ClampedArray;
}
/** The last arena's bake: fetched, decoded and uploaded once however many matches are built on it (the boot game and
 * the title's battle, a rematch); another arena's replaces it. The decoded image (16 MB) is closed once it is on
 * the GPU. The MOBILE preset (TEX.lite) takes the build's half-size map. */
let baked: { name: string; key: string; data: Promise<Baked> }[] = [];

async function image(file: string): Promise<ImageBitmap> {
  const blob = await (await fetch(assetUrl(file))).blob();
  return createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
}

/** A texture of plain numbers (no colour space, no mips), its decoded image closed once it is on the GPU. */
function dataTex(bmp: ImageBitmap): THREE.Texture {
  const tex = keep(new THREE.Texture(bmp as unknown as HTMLImageElement));
  tex.flipY = false;
  tex.premultiplyAlpha = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.onUpdate = () => {
    bmp.close();
    tex.onUpdate = null as unknown as () => void;
  };
  return tex;
}

function bake(name: string, S: number, base: boolean): Promise<Baked> {
  const lite = TEX.lite && import.meta.env.PROD;
  const file0 = base ? `${name}.b` : name;
  const key = `${file0}${lite && !base ? ".m" : ""}`;
  const had = baked.find((b) => b.key === key);
  if (had) return had.data;
  // (both maps of one arena may be in use: the shadows switched on or off during a battle)
  for (const old of baked.filter((b) => b.name !== name))
    void old.data.then((b) => (b.tex.dispose(), b.dir?.tex.dispose())).catch(() => undefined);
  baked = baked.filter((b) => b.name === name);
  const data = (async () => {
    const dir = image(`light/${key}.d.${import.meta.env.PROD ? "webp" : "png"}`)
      .then(async (b) => {
        const cv = new OffscreenCanvas(S >> 1, S >> 1);
        const g = cv.getContext("2d")!;
        g.drawImage(b, 0, 0, S >> 1, S >> 1);
        const px = g.getImageData(0, 0, S >> 1, S >> 1).data;
        return { tex: await upload(dataTex(b)), px };
      })
      .catch(() => null);
    const meta = (await (await fetch(assetUrl(`light/${file0}.json`))).json()) as Baked["meta"];
    // the release build ships the bakes as lossless WebP (vite.config.ts), a third smaller than the PNGs
    const file = `light/${key}.${import.meta.env.PROD ? "webp" : "png"}`;
    const bmp = await image(file);
    const cv = new OffscreenCanvas(S, S);
    const g = cv.getContext("2d")!;
    g.drawImage(bmp, 0, 0, S, S);
    const tex = await upload(dataTex(bmp));
    return { meta, tex, dir: await dir, px: g.getImageData(0, 0, S, S).data };
  })();
  baked.push({ name, key, data });
  data.catch(() => {
    baked = baked.filter((b) => b.data !== data);
  });
  return data;
}

/** Starts fetching an arena's light map ahead of the match that uses it (the last arena's goes). */
export function fetchLightmap(name: string, size: number, base = false): void {
  void bake(name, size >> 1, base).catch(() => undefined);
}

/** `base`: the map without its key light's direct part; the whole one where there is none that fits. */
export async function loadLightmap(arena: Arena, geo: ArenaGeo, base = false): Promise<Lightmap | null> {
  const name = arena.def.name;
  try {
    const { layout, probe } = geo;
    const S = layout.size >> 1;
    const { meta, tex, dir, px } = await bake(name, S, base);
    if (meta.hash !== geo.hash || meta.size !== layout.size || Math.abs(meta.density - layout.density) > 1e-3) {
      console.warn(`lightmap for ${name}${base ? " without its key" : ""} is stale (pnpm bake ${name})`);
      return base ? loadLightmap(arena, geo) : null;
    }
    const { uv, xyz } = probe;
    const range = meta.range;
    return {
      tex,
      dir: dir?.tex ?? null,
      range,
      exposure: meta.exposure ?? 1,
      base,
      lightAt(p, out, dirOut) {
        const hit = arena.world.raycast({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 }, 30);
        if (!hit) return null;
        // the drawn face there: the hit one, or (z-fighting fixed: src/view/coplanar.ts) the one that shows it
        const bary = (t: number) => {
          const o = t * 9;
          const ax = xyz[o],
            az = xyz[o + 2];
          const v0x = xyz[o + 3] - ax,
            v0z = xyz[o + 5] - az,
            v1x = xyz[o + 6] - ax,
            v1z = xyz[o + 8] - az,
            v2x = hit.point.x - ax,
            v2z = hit.point.z - az;
          const den = v0x * v1z - v1x * v0z;
          if (Math.abs(den) < 1e-9) return null;
          const b1 = (v2x * v1z - v1x * v2z) / den,
            b2 = (v0x * v2z - v2x * v0z) / den;
          return [1 - b1 - b2, b1, b2];
        };
        let ti = hit.tri;
        let b: number[] | null = null;
        if (probe.hidden[ti]) {
          const from = probe.start[ti],
            to = probe.start[ti + 1];
          if (to === from) return null;
          ti = -1;
          for (let k = from; k < to; k++) {
            const bb = bary(probe.alias[k]);
            if (bb && bb.every((v) => v > -0.02)) ((ti = probe.alias[k]), (b = bb));
          }
          if (ti < 0) ((ti = probe.alias[from]), (b = bary(ti)));
        } else b = bary(ti);
        if (!b) return null;
        const [b0, b1, b2] = b;
        const i = ti * 6;
        const u = b0 * uv[i] + b1 * uv[i + 2] + b2 * uv[i + 4],
          v = b0 * uv[i + 1] + b1 * uv[i + 3] + b2 * uv[i + 5];
        const x = Math.min(S - 1, Math.max(0, Math.floor(u * S))),
          y = Math.min(S - 1, Math.max(0, Math.floor(v * S)));
        const k = (y * S + x) * 4;
        if (dirOut && dir) {
          const H = S >> 1;
          const j = (Math.min(H - 1, Math.floor(v * H)) * H + Math.min(H - 1, Math.floor(u * H))) * 4;
          dirOut.set(dir.px[j] / 127.5 - 1, dir.px[j + 1] / 127.5 - 1, dir.px[j + 2] / 127.5 - 1);
          if (dirOut.lengthSq() < 0.05) dirOut.set(0, 1, 0);
          dirOut.normalize();
        }
        // canvas data is unpremultiplied on read; rgb * m * range
        const m = (px[k + 3] / 255) * range;
        return out.setRGB((px[k] / 255) * m, (px[k + 1] / 255) * m, (px[k + 2] / 255) * m, THREE.LinearSRGBColorSpace);
      },
    };
  } catch (e) {
    console.warn(`no lightmap for ${name}`, e);
    return base ? loadLightmap(arena, geo) : null;
  }
}
