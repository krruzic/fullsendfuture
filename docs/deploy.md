# Deploying FULL SEND FUTURE (https://fsf.couchbox.games)

The game is static files plus the online relay (docs/decisions.md "Online"), served like QUICKLORE: one node process
on one port. `pnpm build` makes `dist/` ready to serve (lightmaps as lossless WebP: python3 + PIL on the host, a
`.br` and a `.gz` beside every file that compresses, the MOBILE preset's smaller textures in `textures/m/` and
`light/<arena>.m.webp`; vite.config.ts), and `deploy/Dockerfile` puts it in `node:22-alpine` with
`tools/server.ts` (@kindling/server: static files, the `.br` / `.gz` variants, a year's cache for the hashed `assets/`
and for any file asked for by its content version (`?v=<hash>`, below), revalidation for everything else, `/healthz`; @kindling/net's relay: WebSocket rooms at `/net/ws`, the room list and
player counts at `/net/info`, counters at `/net/stats`). The landing page (`site/`, site/README.md; copied into
`dist/site` by the build) is the front door at `/` and the game is at `/play`; an old `/?arena=...` / `/?rules=...` link
is redirected to `/play?...` (and `/play/` to `/play`), so deep links and the tools' `<url>?...` keep working. Kindling comes in as a second build context
(`--build-context kindling=../kindling`); only its net and server packages (and ws) are in the image. It listens on
:8080 and runs as any uid (read-only, tmpfs /tmp). A reverse proxy in front of it terminates TLS for
`fsf.couchbox.games` and must pass the WebSocket upgrade on `/net/ws`. The host-specific setup (where the container
runs, the proxy's config, certificates) is in `docs/deploy.local.md`, which is not in the repository. The old address,
`rushbattle.couchbox.games`, serves only `public/moved.html` for every path: it hands the save over (the setup save and
the tag book in the URL fragment; src/app/handoff.ts takes them in where the new host has none) and sends the player
to the same path on fsf.couchbox.games. Its other paths (`/net/`, `/healthz`, `/site/`, ...) are a plain 301.

Locally: `pnpm dev` (the relay rides on the dev server: two browser windows on http://localhost:5230, ONLINE > HOST in
one, ONLINE > JOIN + the code in the other; the landing page is at http://localhost:5230/site/, `/play` is the game
too), or `pnpm build && pnpm serve` (PORT, default 8080: the page at `/`, the game at `/play`).

## Caching and compression (what the server sends)

- `assets/*` (Vite's hashed bundles, fonts, sounds): `Cache-Control: public, max-age=31536000, immutable`.
- Textures, light maps, models and the transcoders under `textures/`, `light/`, `models/`, `basis/`, `draco/`: the
  build hashes every one of them into the script (`__ASSETS__`, vite.config.ts `assetVersions`) and the game asks for
  `<path>?v=<first 8 hex of the content's sha1>` (src/view/assets.ts: every three.js loader through the loading
  manager, the light maps' `fetch`); tools/server.ts answers a `?v=` request with the same year-long immutable header.
  A deploy changes the version of what changed and nothing else, so a returning player downloads only that, and
  nothing is revalidated file by file. The same path without `?v=` (a tool, an old tab) is `no-cache` as before.
- Everything else (`index.html`, `site/`, `ui2/`, icons): `no-cache` + `Last-Modified` (a 304 when unchanged), so a
  deploy shows on the next visit. No service worker: the versioned URLs already make a repeat visit free of
  downloads, and a worker would add the one thing this setup cannot have, a stale `index.html` after a deploy.
- `.br` (brotli 11) is preferred over `.gz` when the browser accepts it (js, css, html, json, wasm, glb, ttf, svg).
  The files' mtimes must survive the copy into the image (`COPY` keeps them; `cp -r` without `-a` does not, and the
  server then ignores a variant older than its file).
- A change to how the build encodes a public file (the light maps' WebP settings, the mip cut) needs `LIGHT_CODEC`
  bumped in vite.config.ts (`DIR_CODEC` for the light direction maps `<arena>.d.webp`), or browsers keep the old encoding
  under the same version. Both light maps are lossless: lossy WebP puts a neighbour's light on every chart's edge.
- The arena models' drawn meshes are `assets/<model>-<hash>.bin` (tools/lib/meshsplit.ts; `application/octet-stream`,
  with `.br` / `.gz`), the arena and texture workers `assets/arenaWorker-<hash>.js` and `artWorker-<hash>.js`: a proxy with
  a Content-Security-Policy must allow workers from the same origin.

## Redeploy (after a change)

```sh
pnpm check --release                         # everything + the release gate: no draft lightmaps, every shader links (~6 min)
pnpm build                                   # python3 + PIL for the lightmaps (cached by hash after the first run)
PORT=8080 pnpm serve &                       # the build, for the next two
node --experimental-transform-types tools/weakcheck.ts http://127.0.0.1:8080             # slow line, no float targets, lost context, ...
node --experimental-transform-types tools/marathon.ts http://127.0.0.1:8080/ --angle=gl  # as most Linux players' Chromium draws
docker build -f deploy/Dockerfile --build-context kindling=../kindling -t rushbattle:latest .
# copy the image to the host and recreate the game's container there: the exact commands are in docs/deploy.local.md
node --experimental-transform-types tools/smoke.ts    # landing page, title (/play) + a 2-player CPU battle, no errors
node --experimental-transform-types tools/marathon.ts # 8 matches in one page through the menus + 2 online (3 min)
```

Recreating the game's container takes a second or two; rooms open at that moment are lost. The proxy does not need a
reload for a new game build.

## Shader limits, weak machines

- **Budget** (src/view/caps.ts): at most 900 fragment uniform vectors on ULTRA, HIGH and MEDIUM, 200 on LOW and MOBILE.
  Chromium has 1,024 on Direct3D, Metal and OpenGL; the tools' usual Vulkan has 4,096 and hides it. WebGL2 promises 224,
  and four Android phones in ten report 256 (web3dsurvey.com). A big table goes into the shader as constants
  (foldUniforms.ts) or into a texture, not into uniforms.
- `tools/shadercheck.ts` (in `pnpm check --release`): links every shader of every preset in every arena on OpenGL, and LOW
  and MOBILE on SwiftShader; fails on one that does not link, a console error, a lost context or a budget exceeded.
- `tools/weakcheck.ts <url>`: at 9 Mbit/s floor and walls are there from the first frame the card lifts; a battle without
  half-float targets, without multisampling, with 256 uniform vectors, with the shadow shaders broken on purpose, and after
  the graphics context is taken away twice. Look at the pictures in runs/weak/ too.
- **Large 2D canvases** (signs, floor paint) go through src/view/sheet2d.ts: painted on the graphics card, HIRISE's 2048 x 16384
  sheet took a 1.2 GB surface while loading. Where one allocation may not pass 1 GB (ANGLE on Vulkan with Chromium's own Vulkan
  off) the browser restarts its graphics process, and the page loses its context. `weakcheck`'s `lostload` loses it on purpose there.
- To see a weaker machine: `?caps=nofloat,nomsaa,frag256,tex4096`.

## Checks before a release

- `pnpm check --release`: the whole check plus the release gate: no arena may ship a draft lightmap (`pnpm bake
<arena> --draft` writes `"draft": true` into `public/light/<arena>.json`). `pnpm build` refuses one too; rebake
  with `pnpm bake <arena>` (full, on the GPU) and commit it.
- `node --experimental-transform-types tools/perf.ts all --url=<build> [--rules=chaos]` and the weak profile
  `--scale=0.5 --cartex=1024 --throttle=4` (numbers in docs/decisions.md "Release 1").
- `node --experimental-transform-types tools/firstload.ts <url>/play [--attract=melee] [--battle=all]
[--card=all]
[--profile=phone]`: what the title screen downloads and holds (requests, MB by type, anything fetched twice, long
  main-thread tasks, heap, GPU memory), the same again from the cache, and a cold load into a battle per arena;
  numbers in docs/handoff/perf-load.md;
  `pnpm site:check --url=<url>/` looks at the landing page (full-page shots in runs/site/, its weight: < 4 MB).
- After an arena, car or HUD change that shows on the landing page: `pnpm site:shots` (dev server up; site/README.md).
- `node --experimental-transform-types tools/marathon.ts <url>`: matches back to back in one page (other arenas, rematches,
  other cars, 4 players then 1), then online; fails on a card that never ends, any error, a lost WebGL context, memory
  that climbs. After a change to the loading path: `--matches=20 --online=10`, once more with `--angle=gl` and `--firefox`.
- Test the image locally: `docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --user 101:101 -p
127.0.0.1:5232:8080 rushbattle:latest`, then `tools/smoke.ts http://127.0.0.1:5232/` and
  `pnpm online --base=http://127.0.0.1:5232` (host + guest through the image's relay, a full battle, same end hash).
- `curl https://fsf.couchbox.games/net/info` (rooms, players) and `/net/stats` (relay counters) on the live site.
