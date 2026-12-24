// Baked arena lighting (pnpm bake -> public/light/<arena>.png + .json; WebP in the release build): the RGBM lightmap
// as a texture for the arena shader, its chart layout (recomputed here from the triangles, src/view/lightmapUV.ts),
// and a CPU copy so cars and props can pick up the light of the spot they are on (lightAt). A bake whose geometry hash doesn't match the arena
// is ignored (the shader falls back to flat ambient + contact shadows).
import * as THREE from "three";
import type { Arena, Tri } from "../sim/arena.ts";
import { arenaHash, layoutLightmap, THIN_CHARTS, type LmLayout } from "./lightmapUV.ts";
import { drawnAlias, drawnTris } from "./coplanar.ts";
import { TEX, assetUrl, keep } from "./assets.ts";
import hints from "../../data/lightmaps.json" with { type: "json" };

export interface Lightmap {
  tex: THREE.Texture;
  layout: LmLayout;
  range: number;
  exposure: number;
  /** Baked light (linear rgb, before exposure) on the surface below p, or null off the map. */
  lightAt(p: { x: number; y: number; z: number }, out: THREE.Color): THREE.Color | null;
}

const KNOWN = hints as Record<string, { hash: string; density: number; mode: number } | undefined>;
let last: { arena: string; hash: string; layout: LmLayout } | null = null;

/** The arena's charts. The search for the density is skipped when the bake left its answer for this geometry
 * (data/lightmaps.json: same uvs, a fortieth of the time), and a rematch in the same arena reuses the last one. */
export function lightmapLayout(arena: Arena): LmLayout {
  const name = arena.def.name;
  const tris = drawnTris(arena);
  const hash = arenaHash(tris);
  if (last && last.arena === name && last.hash === hash) return last.layout;
  const k = KNOWN[name];
  const layout = layoutLightmap(
    tris,
    arena.def.size / 2,
    2048,
    THIN_CHARTS.has(name),
    k && k.hash === hash ? k : undefined,
  );
  last = { arena: name, hash, layout };
  return layout;
}

interface Baked {
  meta: { hash: string; size: number; density: number; range: number; exposure?: number };
  /** On the GPU until another arena's bake replaces it (its cache's: a match's teardown leaves it). */
  tex: THREE.Texture;
  /** CPU copy at half size (canvas data is premultiplied: dark texels lose precision, fine for a probe). */
  px: Uint8ClampedArray;
}
/** The last arena's bake: fetched, decoded and uploaded once however many matches are built on it (the boot game and
 * the title's battle, a rematch); another arena's replaces it. The decoded image (16 MB) is closed once it is on
 * the GPU. The MOBILE preset (TEX.lite) takes the build's half-size map. */
let baked: { key: string; data: Promise<Baked> } | null = null;

function bake(name: string, S: number): Promise<Baked> {
  const lite = TEX.lite && import.meta.env.PROD;
  const key = `${name}${lite ? ".m" : ""}`;
  if (baked?.key === key) return baked.data;
  void baked?.data.then((b) => b.tex.dispose()).catch(() => undefined);
  const data = (async () => {
    const meta = (await (await fetch(assetUrl(`light/${name}.json`))).json()) as Baked["meta"];
    // the release build ships the bakes as lossless WebP (vite.config.ts), a third smaller than the PNGs
    const file = `light/${key}.${import.meta.env.PROD ? "webp" : "png"}`;
    const blob = await (await fetch(assetUrl(file))).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const cv = new OffscreenCanvas(S, S);
    const g = cv.getContext("2d")!;
    g.drawImage(bmp, 0, 0, S, S);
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
    return { meta, tex, px: g.getImageData(0, 0, S, S).data };
  })();
  baked = { key, data };
  data.catch(() => {
    if (baked?.data === data) baked = null;
  });
  return data;
}

export async function loadLightmap(arena: Arena, layout: LmLayout): Promise<Lightmap | null> {
  const name = arena.def.name;
  try {
    const S = layout.size >> 1;
    const { meta, tex, px } = await bake(name, S);
    if (
      meta.hash !== arenaHash(drawnTris(arena)) ||
      meta.size !== layout.size ||
      Math.abs(meta.density - layout.density) > 1e-3
    ) {
      console.warn(`lightmap for ${name} is stale (pnpm bake ${name})`);
      return null;
    }
    const uv = layout.uv;
    const drawn = drawnTris(arena),
      alias = drawnAlias(arena);
    const range = meta.range;
    return {
      tex,
      layout,
      range,
      exposure: meta.exposure ?? 1,
      lightAt(p, out) {
        const hit = arena.world.raycast({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 }, 30);
        if (!hit) return null;
        // the drawn face there: the hit one, or (z-fighting fixed: src/view/coplanar.ts) the one that shows it
        const bary = (t: Tri) => {
          const ax = t.a.x,
            az = t.a.z;
          const v0x = t.b.x - ax,
            v0z = t.b.z - az,
            v1x = t.c.x - ax,
            v1z = t.c.z - az,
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
        if (drawn[ti].hidden) {
          // (a cover that was itself moved shows through its copy)
          const al = (alias.get(ti) ?? []).flatMap((j) => (drawn[j].hidden ? (alias.get(j) ?? []) : [j]));
          ti = -1;
          for (const j of al) {
            const bb = bary(drawn[j]);
            if (bb && bb.every((v) => v > -0.02)) ((ti = j), (b = bb));
          }
          if (ti < 0 && al.length) ((ti = al[0]), (b = bary(drawn[ti])));
          if (ti < 0) return null;
        } else b = bary(drawn[ti]);
        if (!b) return null;
        const [b0, b1, b2] = b;
        const i = ti * 6;
        const u = b0 * uv[i] + b1 * uv[i + 2] + b2 * uv[i + 4],
          v = b0 * uv[i + 1] + b1 * uv[i + 3] + b2 * uv[i + 5];
        const x = Math.min(S - 1, Math.max(0, Math.floor(u * S))),
          y = Math.min(S - 1, Math.max(0, Math.floor(v * S)));
        const k = (y * S + x) * 4;
        // canvas data is unpremultiplied on read; rgb * m * range
        const m = (px[k + 3] / 255) * range;
        return out.setRGB((px[k] / 255) * m, (px[k + 1] / 255) * m, (px[k + 2] / 255) * m, THREE.LinearSRGBColorSpace);
      },
    };
  } catch (e) {
    console.warn(`no lightmap for ${name}`, e);
    return null;
  }
}
