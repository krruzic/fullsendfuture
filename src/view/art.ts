// The pixels of the textures made in code (the effects atlas, the battle marks', the tileable noise): prepareArt() has them made in a
// worker while the first models load; without it, or without workers, art() makes them where it is asked. The same
// functions, the same bytes.
import type * as THREE from "three";
import { keep } from "./assets.ts";
import { settled } from "./limit.ts";
import { atlasPixels } from "./fx/atlasPixels.ts";
import { marksPixels } from "./fx/marksPixels.ts";
import { noisePixels } from "./noisePixels.ts";

interface Art {
  atlas: Uint8Array;
  noise: Uint8Array;
  marks: Uint8Array;
}
let made: Art | null = null;
let coming: Promise<void> | null = null;
let waited: Promise<void> | null = null;

export function prepareArt(): Promise<void> {
  if (made || typeof Worker === "undefined") return Promise.resolve();
  coming ??= new Promise<void>((done) => {
    const w = new Worker(new URL("./artWorker.ts", import.meta.url), { type: "module" });
    const end = () => (w.terminate(), done());
    w.onmessage = (e: MessageEvent<Art>) => {
      made = e.data;
      end();
    };
    w.onerror = end;
  });
  return (waited ??= settled(coming, 10000, "the texture worker"));
}

export function art(): Art {
  return (made ??= { atlas: atlasPixels(), noise: noisePixels(), marks: marksPixels() });
}

/** A texture made once for the whole visit: no match takes it down, and its pixels leave RAM once they are on the GPU. */
export function uploadOnce(t: THREE.DataTexture): void {
  keep(t);
  if (typeof document === "undefined") return;
  t.onUpdate = () => {
    (t.image as { data: unknown }).data = null;
    t.onUpdate = null as unknown as () => void;
  };
}
