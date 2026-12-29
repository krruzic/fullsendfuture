// Makes the generated textures' pixels off the main thread (src/view/art.ts).
import { atlasPixels } from "./fx/atlasPixels.ts";
import { marksPixels } from "./fx/marksPixels.ts";
import { noisePixels } from "./noisePixels.ts";

const atlas = atlasPixels(),
  noise = noisePixels(),
  marks = marksPixels();
(self as unknown as { postMessage(d: unknown, move: Transferable[]): void }).postMessage({ atlas, noise, marks }, [
  atlas.buffer,
  noise.buffer,
  marks.buffer,
]);
