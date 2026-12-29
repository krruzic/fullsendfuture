// Redraws the venue map's nine glyphs from the arenas (tools/lib/venueglyph.ts) into src/ui/venueGlyphs.ts. `pnpm build`
// runs it; after an arena change run it by hand and commit the file (test/venuemap.ts fails until it matches).
// Usage: pnpm glyphs [--sheet=<file.svg>]   (--sheet: the nine side by side, to look at)
import { writeFileSync } from "node:fs";
import { glyphFile, sheet } from "./lib/venueglyph.ts";

const to = process.argv.find((a) => a.startsWith("--sheet="))?.slice(8);
if (to) writeFileSync(to, sheet());
writeFileSync(new URL("../src/ui/venueGlyphs.ts", import.meta.url), glyphFile());
