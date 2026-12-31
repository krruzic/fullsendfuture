// Image textures (.webp / .png), without the stall on their first use: decoded off the main thread
// (createImageBitmap; an <img> is decoded inside texSubImage2D, up to 0.2 s for a 4096 x 2048 atlas) and put on the
// GPU one a task (upload()), so nothing is left for the frame that first draws them. One texture per file however
// many things show it; the cache owns it (assets.ts keep). An arena's own images go when another arena's match is
// built (arenaImages).
import * as THREE from "three";
import { assetUrl, dressing, keep } from "./assets.ts";
import { twice } from "./limit.ts";
import { pieces } from "./loadSteps.ts";

export interface ImageOpts {
  srgb?: boolean;
  /** Row 0 of the image at v = 1 (three.js's default for images); generated models have it at v = 0. */
  flipY?: boolean;
  aniso?: number;
  wrapS?: THREE.Wrapping;
  /** Not put on the GPU here: what shows it does that (a car body's: thirteen load, four are driven). */
  later?: boolean;
  /** Belongs to the arena: dropped with it, and its decoded copy is let go once it is on the GPU. The others keep
   * their (compressed) image: the menus' car stage uploads them again to a context of its own. */
  arena?: boolean;
}

let gl: THREE.WebGLRenderer | null = null;
/** The game's renderer: what upload() uploads to (none in node). */
export function uploadsTo(r: THREE.WebGLRenderer): void {
  gl = r;
}

let queue: Promise<unknown> = Promise.resolve();
const task = () => new Promise<void>((r) => setTimeout(r));
/** Puts a texture on the GPU in a task of its own, in turn; resolves when it is there. Set it up (filters, wrapping,
 * colour space) before. */
export function upload<T extends THREE.Texture>(t: T): Promise<T> {
  const done = queue.then(async () => {
    if (gl && pending(t)) {
      gl.initTexture(t);
      await task();
    }
    return t;
  });
  queue = done.catch(() => undefined);
  return done;
}

const pending = (t: THREE.Texture) =>
  t.version > 0 && (gl!.properties.get(t) as { __version?: number }).__version !== t.version;

/** Uploads what a scene is about to draw with and has not uploaded yet (canvases mostly). */
export async function uploadAll(scene: THREE.Object3D): Promise<void> {
  const seen = new Set<THREE.Texture>();
  const add = (v: unknown) => {
    if (v instanceof THREE.Texture && !v.isRenderTargetTexture) seen.add(v);
  };
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
      for (const v of Object.values(mat)) add(v);
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const x of Object.values(u)) add(x?.value);
      // (a car body's: its masks and livery sheet, src/view/carModels.ts)
      if (mat.userData.u)
        for (const x of Object.values(mat.userData.u as Record<string, { value: unknown }>)) add(x?.value);
    }
  });
  // (one that will not go up is one missing picture, not a missing battle)
  let n = 0;
  for (const t of seen) {
    pieces("upload", n++, seen.size);
    await upload(t).catch((e: unknown) => console.error("texture not uploaded:", t.name, e));
  }
}

// (as three's GLTFLoader: where createImageBitmap ignores its options, the <img> way)
const bitmaps = (() => {
  if (typeof createImageBitmap === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const safari = /^((?!chrome|android).)*safari/i.test(ua) ? Number(/Version\/(\d+)/.exec(ua)?.[1] ?? -1) : 99;
  const firefox = /Firefox\/(\d+)/.exec(ua);
  return safari >= 17 && (!firefox || Number(firefox[1]) >= 98);
})();

const fetching = new Map<string, Promise<Blob>>();
/** A file, asked for once even when two textures want it at the same time (a jet's atlas both ways up). */
function bytes(url: string): Promise<Blob> {
  let p = fetching.get(url);
  if (!p) {
    const m = THREE.DefaultLoadingManager;
    m.itemStart(url);
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.blob();
    });
    fetching.set(url, p);
    const done = () => {
      fetching.delete(url);
      m.itemEnd(url);
    };
    p.then(done, done);
  }
  return p;
}

async function pixels(url: string, flipY: boolean, once: boolean): Promise<THREE.Texture> {
  if (!bitmaps || !once) {
    const t = await new THREE.TextureLoader().loadAsync(url);
    t.flipY = flipY;
    // (decoded now, off the main thread, rather than in the upload)
    await (t.image as HTMLImageElement).decode().catch(() => undefined);
    return t;
  }
  const image = await createImageBitmap(await bytes(assetUrl(url)), {
    imageOrientation: flipY ? "flipY" : "none",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const t = new THREE.Texture(image as unknown as HTMLImageElement);
  t.flipY = false;
  t.needsUpdate = true;
  t.onUpdate = () => {
    image.close();
    t.onUpdate = null as unknown as () => void;
  };
  return t;
}

const cache = new Map<string, { tex: Promise<THREE.Texture>; arena: boolean }>();

/** An image as a texture, on the GPU when this resolves. */
export function loadImage(url: string, o: ImageOpts = {}): Promise<THREE.Texture> {
  const key = [assetUrl(url), o.srgb, o.flipY, o.aniso, o.wrapS].join();
  let e = cache.get(key);
  if (!e) {
    const tex = twice(() => pixels(url, !!o.flipY, !!o.arena)).then((t) => {
      t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = o.aniso ?? 1;
      if (o.wrapS) t.wrapS = o.wrapS;
      return o.later ? keep(t) : upload(keep(t));
    });
    cache.set(key, (e = { tex, arena: !!o.arena }));
    tex.catch(() => cache.delete(key));
  }
  if (o.arena) dressing(e.tex).catch(() => undefined);
  return e.tex;
}

let arenaNow = "";
/** Another arena's match is being built (the last one's scene is gone): its images leave the GPU. */
export function arenaImages(name: string): void {
  if (name === arenaNow) return;
  arenaNow = name;
  for (const [k, e] of cache)
    if (e.arena) {
      cache.delete(k);
      void e.tex.then((t) => t.dispose()).catch(() => undefined);
    }
}
