// Vite build plugin: the drawn meshes of the generated arena models (src/sim/arenas/models/*.ts, base64 in the source:
// 2.6 MB of the script) go into one binary asset per model, which the arena worker fetches for the arena it builds
// (src/view/arenaPrep.ts). The collision meshes stay in the script: they are all the sim needs, so a World is still
// built synchronously. Not on the dev server, in node or in the tests: there the source is used as it is.
import type { Plugin } from "vite";

/** The drawn arrays in the file's order (src/sim/arena.ts unpack reads them back). */
const PARTS = ["pos", "nrm", "uv", "lm", "isl", "idx"] as const;

export function meshSplit(): Plugin {
  return {
    name: "rush-mesh-split",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      const file = /\/src\/sim\/arenas\/models\/(\w+)\.ts$/.exec(id.split("?")[0])?.[1];
      if (!file) return null;
      const out = code.replace(
        /export const (\w+): MeshModel = \{([\s\S]*?)\n\};/g,
        (_all, name: string, body: string) => {
          const bytes: Buffer[] = [];
          for (const k of PARTS) {
            const m = new RegExp(`\\n  ${k}:\\s*"([^"]*)",`).exec(body);
            if (!m) throw new Error(`${file}.ts ${name}: no ${k}`);
            bytes.push(Buffer.from(m[1], "base64"));
            body = body.replace(m[0], `\n  ${k}: "",`);
          }
          const ref = this.emitFile({
            type: "asset",
            name: `${file}-${name.toLowerCase()}.bin`,
            source: Buffer.concat(bytes),
          });
          return `export const ${name}: MeshModel = {${body}\n  drawn: { url: import.meta.ROLLUP_FILE_URL_${ref}, sizes: [${bytes.map((b) => b.length).join(", ")}] },\n};`;
        },
      );
      if (/\n  pos:\s*"[^"]/.test(out)) throw new Error(`${file}.ts: a model was not split`);
      return { code: out, map: null };
    },
  };
}
