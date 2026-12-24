// Production server (docs/deploy.md): the Vite build (dist/) and the online relay on one port in one node process,
// via @kindling/server (static files, the build's .gz variants, a year's cache for the hashed assets/, revalidation
// for everything else, /healthz) with @kindling/net's relay injected (rooms at /net/ws, the room list and player
// counts at /net/info, counters at /net/stats), as QUICKLORE runs it. The landing page (site/, copied into dist/site by
// the build) is the front door at /; the game is at /play. A /?... link from when the game lived at / (debug params,
// ?rules=, ?arena=, ...) is sent on to /play?..., and /play/ to /play (the game's URLs are relative to /).
//   pnpm build && pnpm serve                      (PORT default 8080, STATIC_DIR default dist, PUBLIC_URL optional)
import { fileURLToPath } from "node:url";
import { serve } from "@kindling/server";
import { createRelay } from "@kindling/net/relay";

const root = process.env.STATIC_DIR ?? fileURLToPath(new URL("../dist", import.meta.url));
const relay = createRelay({ kinds: ["rushbattle"], maxPeers: 6, publicUrl: () => process.env.PUBLIC_URL ?? "" });
const running = await serve({
  root,
  routes: { "/": "/site/index.html", "/play": "/index.html" },
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST || undefined,
  route: (req, res) => {
    const url = req.url ?? "/";
    const to =
      url.startsWith("/?") && url.length > 2
        ? `/play${url.slice(1)}`
        : /^\/play\/+(\?|$)/.test(url)
          ? url.replace(/^\/play\/+/, "/play")
          : "";
    if (to) {
      res.writeHead(302, { Location: to, "Cache-Control": "no-store" }).end();
      return true;
    }
    // a file asked for by its content version (src/view/assets.ts: textures, light maps, models) never changes
    // under that URL: a year's cache, like the hashed assets/, instead of a revalidation per file per visit
    if (/[?&]v=[0-9a-f]{8}(&|$)/.test(url)) {
      const writeHead = res.writeHead.bind(res) as (s: number, h?: Record<string, string | number>) => typeof res;
      (res as { writeHead: unknown }).writeHead = (s: number, h?: Record<string, string | number>) =>
        writeHead(s, s === 200 || s === 206 ? { ...h, "Cache-Control": "public, max-age=31536000, immutable" } : h);
    }
    return relay.handleRequest(req, res);
  },
  attachRelay: (server) => relay.attach(server),
  log: (m) => console.log(m),
});
console.log(
  `FULL SEND FUTURE on ${running.url} (the game at /play, relay at /net/ws, rooms at /net/info, health at /healthz)`,
);
const stop = () => {
  relay.close();
  void running.close().then(() => process.exit(0));
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
