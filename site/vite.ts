// The landing page (site/) next to the game, as in QUICKLORE and Grudge: in production the page is the front door at /
// and the game lives at /play (tools/server.ts routes them); everything the page needs is served from /site/*.
//   - dev / preview: /play is the game too (rewritten to /), so the page's PLAY button works; / stays the game here,
//     so the dev tools (shots, soak clips, the online test) keep their URLs. The page itself is at /site/.
//   - build: the page's files are copied as they are into <outDir>/site (static: no bundling, the clips' versions filled in), with a .gz
//     beside the text ones like the rest of the build.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/** What ships: the page, its stylesheet, the art, the fonts. Not site/tools. */
const FILES = ["index.html", "site.css", "img", "fonts"];

type Next = () => void;
const playPath = (req: IncomingMessage, _res: ServerResponse, next: Next): void => {
  if (req.url && /^\/play\/?(\?|$)/.test(req.url)) req.url = "/" + req.url.replace(/^\/play\/?/, "");
  next();
};

export function landing(): Plugin {
  let root = process.cwd();
  let out = "dist";
  let building = false;
  return {
    name: "rush-landing",
    configResolved(c) {
      root = c.root;
      out = resolve(c.root, c.build.outDir);
      building = c.command === "build";
    },
    configureServer(server) {
      server.middlewares.use(playPath);
    },
    configurePreviewServer(server) {
      server.middlewares.use(playPath);
    },
    closeBundle() {
      const src = join(root, "site");
      if (!building || !existsSync(out) || !existsSync(join(src, "index.html"))) return;
      mkdirSync(join(out, "site"), { recursive: true });
      for (const f of FILES)
        if (existsSync(join(src, f))) cpSync(join(src, f), join(out, "site", f), { recursive: true });
      // the clips' content versions into the page's script: tools/server.ts lets a ?v= file be kept for good
      const clips = readdirSync(join(src, "img")).filter((f) => f.endsWith(".mp4"));
      const v = (f: string) =>
        createHash("sha1")
          .update(readFileSync(join(src, "img", f)))
          .digest("hex")
          .slice(0, 8);
      const page = join(out, "site", "index.html");
      const html = readFileSync(page, "utf8");
      if (!html.includes("const V = {};")) throw new Error("site/index.html: no place for the clips' versions");
      const table = JSON.stringify(Object.fromEntries(clips.map((f) => [f, v(f)])));
      writeFileSync(page, html.replace("const V = {};", `const V = ${table};`));
      for (const f of ["index.html", "site.css"]) {
        const p = join(out, "site", f);
        writeFileSync(p + ".gz", gzipSync(readFileSync(p), { level: 9 }));
      }
    },
  };
}
