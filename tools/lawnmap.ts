// The Plaza's lawns as a picture (src/view/lawn.ts lawnPixels, from src/sim/arenas/plazaGreen.ts), lossless:
// public/textures/lawn_plaza.webp, and the sha1 of every 8th of its pixels in data/lawn.json, by which a test knows it is up to date.
// Usage: node --experimental-transform-types tools/lawnmap.ts   (after any change of the lawns, beds, trees or paths)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { LAWN_ROWS, LAWN_SIZE, lawnPixels } from "../src/view/lawn.ts";

const px = lawnPixels();
const out = "public/textures/lawn_plaza.webp";
execFileSync(
  "python3",
  [
    "-c",
    `import sys; from PIL import Image
Image.frombytes("RGB", (${LAWN_SIZE}, ${LAWN_ROWS}), sys.stdin.buffer.read()).save("${out}", lossless=True, quality=100, method=6)`,
  ],
  { input: px },
);
writeFileSync(
  "data/lawn.json",
  JSON.stringify({ sha1: createHash("sha1").update(lawnPixels(8)).digest("hex") }) + "\n",
);
console.log(out);
