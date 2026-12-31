// Asset fetching shared by the views: one GLTF + Draco loader for every model (the Draco decoder is fetched and
// compiled once, its workers let go when nothing has needed them for a few seconds), one fetch per file, and the
// build's content versions on the URLs: vite.config.ts hashes everything under public/ into __ASSETS__, the URL gets
// `?v=<hash>` and tools/server.ts answers those with a year's cache (a deploy changes the hash of what changed, so
// nothing stale and nothing downloaded twice). The dev server has no versions.
import * as THREE from "three";
import {
  GLTFLoader,
  type GLTF,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { limit, twice } from "./limit.ts";

const VERSIONS: Record<string, string> = typeof __ASSETS__ === "undefined" ? {} : __ASSETS__;

/**
 * A public/ file's URL with its content version (relative paths as the game writes them: "light/melee.webp"). On
 * the MOBILE preset a file the build made a smaller copy of (<dir>/m/...: a KTX2 one mip down, an image or a model's
 * images at 1024 px) is taken from there.
 */
export function assetUrl(url: string): string {
  if (TEX.lite) {
    const i = url.indexOf("/");
    const m = `${url.slice(0, i)}/m/${url.slice(i + 1)}`;
    if (VERSIONS[m]) return `${m}?v=${VERSIONS[m]}`;
  }
  const v = VERSIONS[url];
  return v ? `${url}?v=${v}` : url;
}

// every three.js loader (textures, KTX2 and its transcoder, GLB, Draco's decoder) asks the manager for its URL
THREE.DefaultLoadingManager.setURLModifier(assetUrl);

/**
 * Texture memory for the quality preset (Game.setQuality): `lite` is the MOBILE preset, which takes the compressed
 * arrays one mip down (the build's textures/m/: a third of the download, a quarter of the memory) and the light map
 * at half size. Read when an arena loads.
 */
export const TEX = {
  lite: false,
  /** LOW and MOBILE: flat pictures behind the windows (src/view/interiors.ts). */ flat: false,
};

/** Marks a texture as owned by a loader's cache: a match's teardown leaves it on the GPU (src/app/game.ts
 * disposeTree), its cache disposes it when another arena needs the room. */
export function keep<T extends THREE.Texture>(t: T): T {
  t.userData.cached = true;
  return t;
}

const late = new Set<Promise<unknown>>();
/** Something of the arena's picture that comes in after its match is built (a dressing's texture, lettering painted
 * again in its own font): the arena counts as loaded, and its reflections are taken, once every one of them is in. */
export function dressing<T>(p: Promise<T>): Promise<T> {
  late.add(p);
  const done = () => late.delete(p);
  // (one that never comes is not waited for again in every later match)
  limit(p, 20000, "a piece of dressing").then(done, done);
  return p;
}
/** Resolves when nothing `dressing` was told of is on its way. */
export async function dressed(): Promise<void> {
  while (late.size) {
    await Promise.allSettled([...late]);
    // (what waits on them runs first)
    await new Promise((r) => setTimeout(r));
  }
}

const files = new Map<string, Promise<THREE.Texture>>();
/** An image file several GLBs name (the debris pieces' palette) is fetched, and put on the GPU, once. */
function sharedImages(parser: GLTFParser): GLTFLoaderPlugin {
  return {
    name: "rush-shared-images",
    loadTexture(i) {
      const json = parser.json as { textures: { source: number }[]; images?: { uri?: string }[] };
      const { source } = json.textures[i];
      const uri = json.images?.[source]?.uri;
      if (!uri || uri.startsWith("data:")) return null as unknown as Promise<THREE.Texture>;
      const key = `${(parser.options as { path: string }).path}${uri}`;
      let t = files.get(key);
      if (!t) {
        const loader = (parser as unknown as { textureLoader: THREE.Loader }).textureLoader;
        files.set(key, (t = parser.loadTextureImage(i, source, loader)));
        t.catch(() => files.delete(key));
      }
      return t;
    },
  };
}

let draco: DRACOLoader | null = null;
let users = 0;
let idle: ReturnType<typeof setTimeout> | undefined;
const glbs = new Map<string, Promise<GLTF>>();

/** A GLB, fetched and decoded once per preset's file (callers clone what they change). */
export function loadGlb(url: string): Promise<GLTF> {
  const key = assetUrl(url);
  let p = glbs.get(key);
  if (!p) {
    clearTimeout(idle);
    const decoder = (draco ??= new DRACOLoader().setDecoderPath("draco/"));
    users++;
    p = twice(() => new GLTFLoader().setDRACOLoader(decoder).register(sharedImages).loadAsync(url));
    glbs.set(key, p);
    const done = () => {
      if (--users > 0) return;
      idle = setTimeout(() => {
        draco?.dispose();
        draco = null;
      }, 4000);
    };
    p.then(done, () => {
      glbs.delete(key);
      done();
    });
  }
  return p;
}

/** Forgets a loaded GLB (the next loadGlb reads it again, from the browser's cache). */
export function dropGlb(url: string): void {
  glbs.delete(assetUrl(url));
}
