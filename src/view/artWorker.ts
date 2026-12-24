// Makes the generated textures' pixels off the main thread (src/view/art.ts).
import { atlasPixels } from "./fx/atlasPixels.ts";
import { noisePixels } from "./noisePixels.ts";

const atlas = atlasPixels(),
  noise = noisePixels();
(self as unknown as { postMessage(d: unknown, move: Transferable[]): void }).postMessage({ atlas, noise }, [
  atlas.buffer,
  noise.buffer,
]);
