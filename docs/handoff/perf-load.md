# Performance pass, lane C: loading, memory, phones

Brief: docs/handoff/perf-pass.md. Worktree `perf-load`, merged 2026-12-23. Measured with `tools/firstload.ts` on
builds served by tools/server.ts (before = master c9c54e7 + the measuring params; after = this branch), headless
Chromium on the RX 5700 XT, each run holding the whole heavy-job queue (`--exclusive`). The phone profile is
emulation: 844x390 at 3x, touch, 9 Mbit/s / 60 ms, CPU x4. **No real phone was used.**

## Before -> after

Bytes, requests, memory are exact; times are one run each on a machine other agents were also using between runs
(the queue was exclusive during a run), so read them as sizes of effect, not to the tenth.

### desktop

| load | requests | MB on the wire | ready s | long tasks s (longest) | heap MB | texture copies in RAM MB | GPU textures MB |
|---|---|---|---|---|---|---|---|
| title (melee) | 109 -> 72 | 34.5 -> 28.2 | 4.6 -> 2.2 | 5.0 (3.7) -> 2.8 (1.6) | 189 -> 125 | 73 -> 5 | 565 -> 537 |
| title again (cached) | 109 -> 72 | 0.0 -> 1.4 | 4.1 -> 2.2 | 4.5 (3.4) -> 2.6 (1.5) | 188 -> 124 | 73 -> 5 | 565 -> 565 |
| battle stadium | 79 -> 57 | 30.9 -> 25.8 | 5.4 -> 4.2 | 4.3 (3.2) -> 3.3 (2.2) | 187 -> 132 | 64 -> 5 | 450 -> 450 |
| battle melee | 80 -> 58 | 32.6 -> 27.5 | 4.4 -> 4.5 | 3.3 (2.1) -> 3.5 (2.1) | 188 -> 124 | 73 -> 5 | 593 -> 593 |
| battle tundra | 80 -> 58 | 32.3 -> 27.2 | 5.2 -> 4.4 | 4.1 (2.9) -> 3.5 (2.2) | 203 -> 137 | 74 -> 5 | 411 -> 411 |
| battle atomic | 78 -> 56 | 31.2 -> 26.1 | 4.9 -> 3.6 | 3.7 (2.8) -> 2.6 (1.5) | 158 -> 92 | 74 -> 5 | 375 -> 375 |
| battle downtown | 86 -> 64 | 32.5 -> 27.3 | 4.2 -> 3.9 | 3.1 (2.1) -> 2.9 (1.8) | 260 -> 185 | 84 -> 5 | 443 -> 443 |
| battle plaza | 81 -> 59 | 35.4 -> 30.4 | 5.5 -> 4.2 | 4.3 (3.1) -> 3.3 (2.1) | 239 -> 167 | 80 -> 5 | 515 -> 515 |
| battle roadkill | 81 -> 59 | 32.1 -> 27.0 | 6.4 -> 4.2 | 5.3 (4.1) -> 3.3 (2.0) | 214 -> 149 | 74 -> 5 | 433 -> 433 |
| battle dungeon | 78 -> 56 | 28.2 -> 23.1 | 5.5 -> 3.6 | 4.4 (3.5) -> 2.8 (1.8) | 176 -> 140 | 45 -> 5 | 345 -> 345 |
| battle hirise | 81 -> 59 | 30.9 -> 25.8 | 8.4 -> 5.3 | 7.5 (5.7) -> 4.3 (2.5) | 283 -> 223 | 69 -> 5 | 651 -> 651 |

title by type, before: webp 12.48, ktx2 11.70, glb 6.93, js 2.19, png 0.39, ttf 0.33, wasm 0.31, woff2 0.18, css 0.02, svg 0.01
fetched more than once: /draco/draco_wasm_wrapper.js x3, /draco/draco_decoder.wasm x3, /light/melee.json x2, /models/debris/Textures/colormap.png x8, /light/melee.webp x2

title by type, after: ktx2 11.70, webp 9.98, glb 3.59, js 1.81, png 0.39, ttf 0.27, wasm 0.25, woff2 0.18, css 0.01, svg 0.01
fetched more than once: /models/debris/Textures/colormap.png x4

### phone

| load | requests | MB on the wire | ready s | long tasks s (longest) | heap MB | texture copies in RAM MB | GPU textures MB |
|---|---|---|---|---|---|---|---|
| title (melee) | 107 -> 72 | 34.1 -> 11.5 | 26.6 -> 11.1 | 21.9 (12.6) -> 8.1 (5.3) | 176 -> 105 | 73 -> 5 | 346 -> 126 |
| title again (cached) | 109 -> 70 | 0.0 -> 0.7 | 39.1 -> 7.1 | 46.3 (28.9) -> 8.0 (5.2) | 176 -> 106 | 73 -> 5 | 321 -> 137 |
| battle stadium | 79 -> 57 | 30.5 -> 10.4 | 39.1 -> 16.6 | 17.9 (13.5) -> 10.0 (7.3) | 189 -> 129 | 64 -> 5 | 273 -> 142 |
| battle melee | 80 -> 58 | 32.2 -> 11.0 | 63.3 -> 14.7 | 52.6 (23.8) -> 7.8 (5.1) | 175 -> 107 | 73 -> 5 | 331 -> 149 |
| battle tundra | 78 -> 58 | 31.9 -> 10.9 | 56.9 -> 16.2 | 34.5 (24.4) -> 9.8 (7.0) | 202 -> 132 | 74 -> 5 | 283 -> 133 |
| battle atomic | 78 -> 56 | 31.2 -> 10.7 | 36.3 -> 14.4 | 13.4 (9.6) -> 8.1 (5.5) | 159 -> 89 | 74 -> 5 | 275 -> 130 |
| battle downtown | 82 -> 60 | 31.6 -> 10.8 | 32.9 -> 14.1 | 10.4 (6.7) -> 8.2 (5.4) | 225 -> 145 | 84 -> 5 | 311 -> 142 |
| battle plaza | 81 -> 59 | 35.0 -> 11.7 | 41.0 -> 17.0 | 15.4 (11.4) -> 10.4 (7.4) | 240 -> 163 | 80 -> 5 | 306 -> 140 |
| battle roadkill | 81 -> 59 | 31.6 -> 10.9 | 42.0 -> 16.7 | 19.4 (15.4) -> 10.1 (7.0) | 215 -> 144 | 74 -> 5 | 305 -> 143 |
| battle dungeon | 78 -> 56 | 28.2 -> 9.9 | 37.6 -> 15.6 | 16.8 (13.3) -> 9.1 (6.2) | 179 -> 137 | 45 -> 5 | 243 -> 126 |
| battle hirise | 81 -> 59 | 30.4 -> 10.8 | 46.8 -> 19.1 | 28.0 (22.2) -> 12.5 (8.2) | 277 -> 212 | 69 -> 5 | 334 -> 150 |

title by type, before: webp 12.07, ktx2 11.70, glb 6.93, js 2.19, png 0.39, ttf 0.33, wasm 0.31, woff2 0.18, css 0.02, svg 0.01
fetched more than once: /draco/draco_wasm_wrapper.js x2, /draco/draco_decoder.wasm x2, /light/melee.json x2, /models/debris/Textures/colormap.png x8, /light/melee.webp x2

title by type, after: webp 3.49, ktx2 3.44, js 1.81, glb 1.60, png 0.39, ttf 0.27, wasm 0.25, woff2 0.18, css 0.01, svg 0.01
fetched more than once: /models/debris/Textures/colormap.png x4

- "GPU textures" is what the page allocated at the WebGL context (tools/lib/loadprobe.ts), every context included
  (the menus' car stage has its own). "Texture copies in RAM" are the transcoded / decoded copies the scene's
  textures still hold. Heap is after a forced collection.
- "title again (cached)" before is 0.0 MB because a disk cache answers `no-cache` files with 304s (109 conditional
  requests); after, the 0.7-1.4 MB are the four *other* random car bodies of that visit, and the versioned files are
  not even revalidated.
- Desktop HIGH GPU memory per arena is unchanged on purpose (pixel-identical was the rule): 345-651 MB. What
  changed on desktop is that only one arena's textures are held at a time and none are kept in RAM.
- MOBILE GPU textures per arena: 243-346 MB -> 126-150 MB (target: 150).
- Phone-profile frame rate (tools/mobile.ts perf, pixel7 viewport, CPU x4, MOBILE preset, dev server, real GPU):
  Melee 59.4 fps (p99 16.8 ms, game CPU 10.5 ms), HIRISE 60.1 (10.1 ms), Downtown 60.0 (9.6 ms), render scale stays
  1 (1373x618). `--stress=2` (2745x1236, 4x the pixels) still holds 60 on this desktop GPU, so the step-down path was
  not exercised by a GPU-bound case here: that needs a device. The same runs on master printed no fps line (my
  grep missed the old format), so there is no before number; nothing in this lane changes per-frame work.

## Is the picture the same (desktop HIGH)

`tools/pixdiff.ts save loadC-mine && compare base loadC-mine` (A's tool and A's `base` pictures, this branch's
capture server): **63 pictures: 56 identical, 7 within tolerance, 0 FAIL**; the 7 are Tundra / Downtown, the arenas
A lists as not stable frame to frame (A's own `base` vs `base-check`: 51 identical, 12 within tolerance).
Things found on the way that matter to A and B:
- The pictures depend on **how many three.js objects exist before the match is built**: three draws its UUIDs from
  Math.random, pixdiff seeds Math.random, and the effects' random phases come from the same stream. Loading 4 car
  bodies instead of 13 moved every particle. So a dev URL still loads all 13 (`&lazycars` loads like the menus).
  Any change that creates more or fewer objects before `newMatch` will show as "differences" in sparks and smoke.
- Master compared with **itself under a 3x slower CPU** differs in 19 of 63 pictures on served builds (Downtown,
  Dungeon, Plaza, Stadium, Tundra): the order async assets land in changes what is drawn. HIRISE's painted floor
  lines differ by 1-4 levels that way too. That is the tool's noise floor for anything that changes load timing.
- **A: I broke your first commit, sorry.** I had put `tools/pixdiff.*` in the shared `.git/info/exclude` for ten
  minutes while borrowing your files, and 5dc698f went in without tools/pixdiff.ts / pixdiff.py although its
  message and your note say they are there. The exclude line is gone; the files are still untracked in your
  worktree: please commit them.

MOBILE: no valid side-by-side stills. `tools/mobilestills.ts <urlA> <urlB>` shoots both builds, but each build runs
live until its arena has loaded, so the pairs in runs/mobilestills/ are near moments, not the same frame (my
attempt to hold the frames until load timed out and was taken out again). Looking at those pairs the preset reads
the same on the phone viewport, with the ad boards visibly softer (the 4096 atlas is 2048 there now). **The owner
has not been shown a like-for-like MOBILE comparison; that is still owed.**

## What each change gave (commits, in order)

1. **Tooling**: firstload (requests, repeats, long tasks, heap, GPU memory, cached reload, battle loads, phone
   profile), `&attract=`, `&quality=`, `&lazycars`.
2. **Light map charts packed once** (data/lightmaps.json from the bake): the search ran ~84 packings per arena
   build; in node on a loaded machine the full search is 0.4 s (Downtown) to 6.9 s (Roadkill). Same uvs (tested per
   arena). After a rebake on another branch: `node --experimental-transform-types tools/lighthints.ts` (the bake
   does it itself from now on; the bake test names the command when it is behind).
3. **One fetch per asset, one arena build on boot, four car bodies for the title**: the light map twice (6.8 MB on
   Melee), the Draco decoder three times, the debris models once per match, a whole arena build thrown away on boot.
4. **Content versions on URLs + a year's cache, brotli**: script 2.19 -> 1.81 MB, fonts 0.33 -> 0.27 MB; a repeat
   visit makes no request for textures / light maps / models.
5. **Arena build without string keys** (two commits): same arrays (sha1 on nine arenas); boundary distances HIRISE
   1137 -> 225 ms, Dungeon 585 -> 196 ms in node.
6. **Debris fetched once**; `arenaLoaded` waits for debris and projectile models.
7. **Texture memory**: caches own the textures (one arena at a time, nothing re-uploaded on a rematch, RAM copies
   dropped: 45-84 -> 5 MB), and the MOBILE preset's files (KTX2 one mip down, light map at half size, 1024 cap, unused
   bodies dropped).
8. **MOBILE dynamic resolution recovers; 60 fps pacing on >100 Hz screens**; mobile.ts perf `--stress`.
9. **MOBILE images / model atlases at 1024 from the build**.
10. **Venue posters load with the menus** (1.44 MB off the title).
Steps 3, 4 and 10 are what moved the desktop title 34.5 -> 28.2 MB; 7 and 9 are the rest of the phone's 34.1 ->
11.5 MB. I did not measure every step alone: the per-step figures in the commit messages for 3 and 4 ("31.7 MB")
were estimates from the file list, the tables above are the measured totals.

## Server / image

Verified on the image path of docs/deploy.md (`docker build -f deploy/Dockerfile ...`, run read-only as 101:101):
the script comes back `Content-Encoding: br` (gzip when asked), `light/melee.webp?v=<hash>` and
`textures/m/ads.ktx2?v=...` are `public, max-age=31536000, immutable`, the same path without `?v=` is `no-cache`,
`/play` is `no-cache`, the MOBILE files are there, `tools/smoke.ts` passes (landing page, title, a battle),
firstload's phone title against the container: 72 requests, 11.47 MB. dist/ grows 190 -> 229 MB (the MOBILE copies
and the .br files). No service worker. New build needs: python3 + PIL + numpy on the host (it already needed PIL).
docs/deploy.md has a "Caching and compression" section. **Not checked: the reverse proxy in front on the live host** (that it passes
`Content-Encoding: br` and the cache headers through unchanged); look at one `?v=` response on the live site after
the deploy.

## Tried and dropped

- Smaller desktop light maps: 32-49% of each atlas is already zeros and the rest is path-traced noise; lossless
  WebP at method 6 is what ships. Near-lossless / lossy breaks pixel identity and RGBM makes small errors large in
  the dark (1 step of the multiplier at m = 16 is 6%). cwebp is not installed here, so near-lossless was not even
  measured.
- Brotli / gzip on .ktx2, .glb (Draco), .webp: 0-3%, not worth a variant.
- A fixed order for the debris pool of my own: A's landed first, I took theirs.
- Service worker: the versioned URLs already make a repeat visit download-free; left out on purpose.

## Left on the table

- **The script: 2.6 MB of its 4.7 MB (raw) is base64 mesh data** in src/sim/arenas/models/*.ts (Tundra alone 774
  KB). Loading it per arena would take ~1 MB off the 1.8 MB brotli download, but the sim builds arenas
  synchronously everywhere (Game, lockstep, tools, tests): a B-lane job.
- **Main-thread time building an arena is now the load**: phone profile, the longest task is 5-8 s (HIRISE 8.2 s),
  desktop 1.5-2.5 s. In the profile (HIRISE, desktop, 2.3 s): arena mesh 1.1 s (charts 0.5, boundary distances 0.1),
  surroundings 0.45, the bots' nav grid 0.38 on the first tick, the effects atlas 0.25, then 0.65 s of
  texSubImage2D on the first frame. Next steps: build the mesh off the main thread (the sim worker B is making can
  run the layout), upload textures over several frames, decode TextureLoader images with createImageBitmap.
- Fonts: Saira-Variable.ttf is 484 KB for a Latin menu; subsetting the three TTFs to WOFF2 is ~0.25 MB. The python
  tools read the same TTF files, so it needs its own copies.
- Desktop GPU memory: 345-651 MB is mostly uncompressed RGBA with mips (Melee: floor paint canvas 106 MB, weapons
  atlas 50, props atlas 45, four car maps 90, the jet's albedo loaded twice with opposite flipY 45). BC7 / ASTC
  would cut it to a quarter but is not pixel-identical; the duplicate jet texture is free to fix with a uv flip.
- The time-to-battle from the menus (loading card) was not measured, only the cold dev-URL load.

## Needs a real device

Everything in the phone columns. In particular: whether 126-150 MB of textures plus the heap survives iOS Safari's
tab limit across several arena changes; ASTC vs ETC2 transcode time on a phone; the frame rate at 1.5x on a phone
GPU and whether the step-down / step-up of the render scale settles or hunts; the 120 Hz pacing (untested: no
emulated display here runs over 100 Hz); thermal behaviour over a ten-minute battle; first-load time on real 4G.
