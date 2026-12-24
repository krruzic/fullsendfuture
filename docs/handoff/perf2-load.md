# Performance pass round 2, lane LOAD

Brief: docs/handoff/perf-pass.md "Round 2". Worktree `perf2-load`. Round 1 of this lane: docs/handoff/perf-load.md.
Finished 2026-12-24. The sections below are the log, in order; this first one is the result.

## Result

Before = 67b3bd1 (start of round 2). After = 4d37dee in the Docker image (deploy/Dockerfile, read-only, 101:101), which also
has the other lanes' work, the new look and the third textures pass in it. `tools/firstload.ts --card=all --exclusive`, two runs
each, alternating; the after column is the mean, the before column the run on the quiet machine where the other was not.
**Phone columns are emulation (844x390 at 3x, CPU x4, 9 Mbit/s): no real phone was used.**

| title, Melee | desktop | phone profile |
|---|---|---|
| ready, cold | 1.8-1.9 -> 2.3-2.5 s | 10.1 -> 6.3-6.7 s |
| ready, cached | 1.7 -> 2.0-2.1 s | 6.5 -> 4.2-4.8 s |
| longest main-thread task | 1.31 -> 0.18-0.21 s | 4.57 -> 0.71-0.79 s |
| MB on the wire (script) | 28.0 -> 31.4 (1.82 -> 0.65) | 11.1 -> 11.6-12.0 |
| requests | 72 -> 73 | 70 -> 71-73 |
| JS heap MB | 126 -> 81 | 107 -> 64 |

- **The desktop title downloads more than before**: +4.2 MB is the surroundings' new texture array (`env_alb.ktx2`), +0.2 the light
  maps of the new look; this lane took 1.3 MB off (script, fonts, repeats).
- **The desktop title shows 0.3-0.6 s later**: uploads, shaders and reflections now come before it instead of on top of it.

| arena | desktop: battle after s | longest task ms | heap MB | phone: battle after s | longest task ms | heap MB |
|---|---|---|---|---|---|---|
| stadium | 3.49 -> 2.35 | 1518 -> 236 | 157 -> 82 | 8.41 -> 3.94 | 5965 -> 892 | 150 -> 63 |
| melee | 3.09 -> 1.76 | 1034 -> 129 | 152 -> 99 | 5.74 -> 2.64 | 3492 -> 292 | 133 -> 68 |
| tundra | 3.34 -> 2.10 | 1375 -> 87 | 171 -> 84 | 7.51 -> 4.68 | 5273 -> 302 | 163 -> 62 |
| atomic | 3.03 -> 1.70 | 1209 -> 87 | 137 -> 85 | 6.59 -> 4.17 | 4394 -> 313 | 130 -> 64 |
| downtown | 3.07 -> 1.92 | 1124 -> 258 | 236 -> 137 | 5.43 -> 4.11 | 3254 -> 553 | 193 -> 92 |
| plaza | 3.31 -> 2.08 | 1329 -> 96 | 226 -> 97 | 8.06 -> 4.79 | 5349 -> 288 | 219 -> 77 |
| roadkill | 3.78 -> 1.91 | 1262 -> 129 | 219 -> 92 | 7.56 -> 4.42 | 5001 -> 472 | 212 -> 72 |
| dungeon | 3.67 -> 1.68 | 1787 -> 71 | 223 -> 77 | 7.56 -> 4.43 | 5013 -> 254 | 217 -> 57 |
| hirise | 4.54 -> 2.78 | 2251 -> 248 | 317 -> 120 | 11.12 -> 6.04 | 8244 -> 723 | 304 -> 92 |

"Battle after": from the loading card coming up; it holds for 1.6 s by design. 

GPU textures in a battle, MB (nine arenas in a row, 20 s into each, all contexts; the CPU cars are random: +-28 desktop, +-11 phone):

| | stadium | melee | tundra | atomic | downtown | plaza | roadkill | dungeon | hirise |
|---|---|---|---|---|---|---|---|---|---|
| desktop | 475 -> 531 | 619 -> 674 | 439 -> 479 | 411 -> 455 | 486 -> 495 | 570 -> 601 | 490 -> 507 | 396 -> 352 | 716 -> 681 |
| phone | 136 -> 177 | 169 -> 200 | 154 -> 169 | 160 -> 165 | 181 -> 193 | 183 -> 192 | 180 -> 182 | 174 -> 155 | 213 -> 194 |

**GPU memory did not come down overall**: the look's maps and probes, the surroundings' array (32 MB desktop, 8 phone) and the HUD's
sprite page (17) took what this lane freed. The phone preset is at 155-200 MB, over its 150 MB target.

### Found and fixed on the way

- Release builds had wrong light at chart edges (section 8). - A rematch in the same arena hung on the card (6; an interaction of
  my change with another lane's, on master for some hours). - Reflections depended on download order (4). - HIRISE's signs on
  phones (10). - Menus kept car textures on two contexts, and I had made that worse in section 3 (7).

### Dropped, and why

- Precomputed vertex buffers as files: 0.3-2.7 MB more download an arena; the worker is free. - One copy of Melee's jet atlas
  (22 MB): one pixel differs. - Shorter sign sheets on desktop (61 MB on HIRISE): up to 27 pixels differ, **owner's call**
  (section 10). - Compressed formats for the desktop's plain images: lossy. - Online battles are still put together in one task
  after the worker (lockstep builds inside one call); a guest rejoining a running battle builds everything on the main thread.

### Left

- The HUD's 2048 x 2048 page on phones (CPU lane's file). - Plaza differs by up to 0.02% of a picture between dev and a
  release build: cause not found. - The Stadium's card on the phone profile: 0.9 s in one task (its bowl).

### Needs a real device

1. Memory: does 155-200 MB of textures, 25-83 MB of buffers and the heap survive iOS Safari over ten battles? (In emulation nothing
   leaks over twenty.) 2. The workers and `createImageBitmap` with options on Safari 17+, the `<img>` path below 17. 3. Time to title and
   to battle on real 4G and a real CPU: x4 throttling does not slow the workers or the GPU. 4. Shader compile time (no parallel
   compile on some phones: the card would stand still there). 5. HIRISE's and Plaza's signs. 6. MOBILE's softness on the screen
   itself (sheets: `tools/mobilestills.ts`). 7. Frame rate, heat, the 120 Hz pacing (round 1's list).

Not checked: the live host's proxy (Content-Encoding, a worker-src policy, `.bin`); nothing was deployed.

## For CULL (and SHADE, CPU): the format the arena build is moving to

Decision: **a worker builds the arena's buffers at load; nothing is precomputed into files.** Measured (node, nine
arenas): the built vertex buffers are 13-47 MB raw an arena and 0.3-2.7 MB each after brotli (byte planes split, the
best simple coding I tried), on top of a 28 MB title / 11 MB phone load; the worker costs no download, runs while the
textures are still coming in, and cannot go stale against the code.

- `src/view/arenaGeo.ts`: `buildArenaGeo(def: ArenaDef): ArenaGeo`, a **pure function** (no three.js, no DOM, no
  Math.random, no Date): typed arrays and plain JSON only, so it runs the same in the worker, on the main thread
  (fallback) and in node (tests, tools). Everything derived from the drawn triangles at build time belongs in there.
- `src/view/arenaWorker.ts` runs it, transfers the arrays; `src/view/arenaPrep.ts` `prepareArena(def)` returns the
  promise and keeps the last arena's result; `buildArenaMesh` only wraps the arrays in three.js objects.
- **CULL: put your chunking there.** A step at the end of `buildArenaGeo` that reorders / indexes the triangles and
  fills `geo.chunks` (first, count, box, whatever your visibility sets need) with typed arrays; the worker then does
  it for free, whatever it costs. Visibility sets that are too slow for a worker (seconds) are the one thing worth a
  file: make it `public/vis/<arena>.bin`, keyed by `arenaHash` like the light maps, fetched through `assetUrl`.
  The attributes' values per triangle must stay as they are (tests hash them); their order may change after
  `layoutLightmap` (the light map is addressed by uv, not by index; the probe `lightAt` keeps its own copy).
- `Arena.tris` becomes lazy: the sim builds only the collision triangles; the deco (85% of them) is built when
  somebody reads `tris`. Don't read `arena.tris` / `drawnTris(arena)` on the main thread in the client: ask
  `ArenaGeo` for what you need, or add it there.

If this does not fit what you are building, write it in docs/handoff/perf2-cull.md; I read it before every merge.

## Notes to the other lanes

- SHADE: HIRISE captures are bimodal on **untouched master** (67b3bd1): three saves gave two states; `cam2` then differs
  by 48 px over tolerance (max 4 levels), the other six by 1-2 levels. Not caused by a change: `load-base` against
  `load-base-h2` in the store shows it.
- `Game.prepare(params)` then `configureInSteps()` is how the menus start a match now; `newMatch()` / `configure()` stay
  synchronous (dev URLs, a rematch, an online rejoin) and build on the main thread whatever was not prepared.

## 1. Arena build in a worker

`--card=all` in tools/firstload.ts: title battle, then the loading card per arena in one page, 1 player + 3 CPU cars,
served builds, whole queue held (`--exclusive`), one run each. Before = master 67b3bd1.

| arena | desktop: battle after s | longest task ms | heap MB | phone profile: battle after s | longest task ms | heap MB |
|---|---|---|---|---|---|---|
| stadium | 3.51 -> 2.20 | 1562 -> 444 | 157 -> 83 | 8.34 -> 3.41 | 6030 -> 1037 | 150 -> 77 |
| melee | 3.08 -> 2.17 | 962 -> 513 | 152 -> 109 | 6.25 -> 2.91 | 3924 -> 636 | 132 -> 90 |
| tundra | 3.53 -> 2.09 | 1568 -> 471 | 172 -> 85 | 7.49 -> 3.83 | 5240 -> 661 | 163 -> 76 |
| atomic | 2.94 -> 1.96 | 1127 -> 332 | 137 -> 84 | 6.47 -> 3.56 | 4282 -> 549 | 130 -> 77 |
| downtown | 3.28 -> 2.52 | 1271 -> 501 | 236 -> 162 | 5.77 -> 3.75 | 3446 -> 959 | 193 -> 120 |
| plaza | 3.39 -> 2.18 | 1322 -> 476 | 226 -> 97 | 7.69 -> 4.17 | 5099 -> 644 | 219 -> 90 |
| roadkill | 3.26 -> 2.18 | 1263 -> 486 | 219 -> 93 | 7.27 -> 3.74 | 4676 -> 594 | 211 -> 85 |
| dungeon | 3.16 -> 1.97 | 1298 -> 360 | 223 -> 79 | 6.91 -> 3.62 | 4367 -> 495 | 217 -> 72 |
| hirise | 4.71 -> 2.69 | 2434 -> 709 | 317 -> 118 | 11.00 -> 4.58 | 8081 -> 1281 | 304 -> 104 |

The card holds for 1.6 s by design, so ~1.7 s is the floor. Same bytes downloaded. Proof: every vertex attribute's sha1
on ten arenas equals master's; simhash identical (29 matches); pixdiff: see the HIRISE note above, all else in tolerance.

## 2. The models' drawn meshes out of the script

tools/lib/meshsplit.ts (build only): each generated model's drawn arrays become one hashed `assets/<model>.bin` (raw
arrays; byte planes and deltas compress worse), fetched for the arena being built. The collision meshes (30 KB) stay in
the script, so a World is still built synchronously and lockstep is untouched. Script 1.80 -> 0.60 MB on the wire; an
arena fetches 0-0.33 MB of its own. The one arena nobody can prepare for (a guest rejoining a running online battle)
reads its files with a blocking request.

Title on Melee, cold: phone 11.1-11.2 s -> 7.3-7.7 s (4 runs), 11.1-11.5 -> 9.7-10.1 MB; cached 7.3-7.4 -> 5.2-5.6 s;
longest task 5.4-5.6 -> 1.1-1.4 s. Desktop 28.1 -> 26.4-27.0 MB, ready about the same (1.8-2.4 s both). The size varies
with the four random cars. The worker's own script (21 KB) is not in the page's count. Two early runs, one per build,
printed nothing (most likely `timeout` hit while queued) and are not counted.
Served builds against each other in pixdiff: 55 of 63 identical, 8 in tolerance (Tundra, Downtown).
Rebased on 0dfbc42 with SHADE's bit-exact pixdiff: 63 of 63 pictures identical, `--allow` 0.

## 3. The first frame and the surroundings, off the battle's first second

`src/view/images.ts`: image textures decoded off the main thread, one upload a task, one GPU copy per file
(`loadImage`; an arena's own are dropped with it). `Game.warm()` behind the card and the title: canvases uploaded one a
task, every shader of the scene compiled in parallel (also the effects' that first show at a kill). `env/kit.ts`'s
Builder writes typed arrays (same bytes: sha1 of every surroundings mesh; 45-70% off its time in node); the cowl under
the roof weapon is raycast once per car model, not per car and match.

Before = section 1 + the CPU lane's merge; `--card=all`, one run each:

| arena | desktop: battle after s | longest task ms | phone: battle after s | longest task ms | all long tasks ms |
|---|---|---|---|---|---|
| stadium | 2.19 -> 1.83 | 421 -> 257 | 3.30 -> 3.48 | 1005 -> 1050 | 2045 -> 1787 |
| melee | 2.17 -> 1.66 | 505 -> 95 | 2.90 -> 1.97 | 637 -> 238 | 1609 -> 870 |
| tundra | 2.08 -> 1.63 | 462 -> 64 | 3.81 -> 3.79 | 611 -> 165 | 1459 -> 557 |
| atomic | 1.95 -> 1.65 | 315 -> 65 | 3.56 -> 3.38 | 543 -> 206 | 1451 -> 504 |
| downtown | 2.42 -> 1.90 | 466 -> 238 | 3.69 -> 3.50 | 948 -> 540 | 2010 -> 962 |
| plaza | 2.20 -> 1.65 | 474 -> 85 | 4.12 -> 4.19 | 565 -> 297 | 1682 -> 1111 |
| roadkill | 2.17 -> 1.66 | 484 -> 92 | 3.74 -> 3.69 | 609 -> 325 | 1592 -> 918 |
| dungeon | 1.95 -> 1.66 | 339 -> 0 | 3.67 -> 3.57 | 548 -> 256 | 875 -> 553 |
| hirise | 2.83 -> 2.15 | 720 -> 231 | 4.53 -> 4.33 | 1295 -> 703 | 2679 -> 1265 |

The time to battle barely moves on the phone (downloads set it); the card stops standing still.

**GPU texture memory reads higher right after the card** (+13 to +80 MB desktop, up to +36 MB phone) because the other
cars' bodies are uploaded there instead of in the frame they first come into view. After 40 s of battle with every car
and the whole arena shown, both builds hold the same within one car body (28 MB; the CPU cars are random): Dungeon
346 / 374, HIRISE 671 / 650, Stadium 506 / 478, Downtown 505 / 505 MB; phone 155 / 155, 193 / 188, 182 / 193, 201 / 201.
So round 1's 126-150 MB for the MOBILE preset was measured too early: **it is 155-200 MB in a battle**, over the target.

Dropped: one texture for Melee's two copies of the jet atlas (22 MB) by turning the uvs over: one pixel of 126 million
differs by 3 levels, so not identical. HIRISE's two copies of its model atlas were the same way up: one now.
pixdiff against master: 63 of 63 identical.
Rebased on e5edc83 (SHADE's folded shader): 63 of 63 identical again. Title on the phone profile, three alternating runs
each: cold 7.4-8.0 -> 7.3-7.9 s, cached 5.0 -> 5.4-5.7 s (the first frame's uploads now come before the title shows, not
on top of it), all long tasks 4.8-5.0 -> 4.0-4.3 s.

- SHADE / CPU: `Game.warm()` (game.ts) is the warm-up: uploads and `Renderer.compile()` for the whole scene, run after
  `arenaLoaded` behind the card. Whatever else must be linked before a battle belongs in there, rather than in a second one.

### With the new look (rebased on b4a065f, baselines re-saved: 63 of 63 identical)

The look adds a direction map (0.25-0.45 MB on desktop) and reflection probes that draw the scene 6 times each inside
`arenaLoaded`. The warm-up now runs inside `arenaLoaded` ahead of them; on master they pulled every upload and link into
their own task. Desktop, median of 4 runs (mine) and of 3 (master); phone profile one run each:

| arena | desktop: battle after s | longest task ms | phone: battle after s | longest task ms | all long tasks ms |
|---|---|---|---|---|---|
| stadium | 2.19 -> 1.88 | 330 -> 256 | 3.57 -> 3.65 | 1001 -> 1012 | 2121 -> 1912 |
| melee | 2.10 -> 1.65 | 365 -> 94 | 3.00 -> 1.92 | 421 -> 237 | 1785 -> 861 |
| tundra | 2.07 -> 1.72 | 366 -> 79 | 4.33 -> 4.15 | 422 -> 253 | 1483 -> 937 |
| atomic | 1.92 -> 1.66 | 209 -> 72 | 3.92 -> 3.73 | 431 -> 257 | 1522 -> 927 |
| downtown | 2.47 -> 1.83 | 467 -> 233 | 4.03 -> 3.80 | 975 -> 539 | 2123 -> 1337 |
| plaza | 2.13 -> 1.68 | 377 -> 96 | 4.49 -> 4.31 | 577 -> 289 | 1841 -> 1191 |
| roadkill | 2.15 -> 1.64 | 400 -> 94 | 4.27 -> 3.94 | 602 -> 324 | 1882 -> 998 |
| dungeon | 1.91 -> 1.64 | 253 -> 70 | 4.14 -> 3.88 | 371 -> 267 | 1111 -> 580 |
| hirise | 2.76 -> 2.21 | 608 -> 237 | 4.73 -> 4.55 | 1291 -> 704 | 2811 -> 1502 |

Two other desktop runs of my build were thrown away: part way through, the machine's load went over 6 and times
doubled. Three runs with the busiest processes sampled did not show it again, so I put it down to other jobs.

## 4. Reflections wait for the finished arena (**pictures change slightly everywhere: re-save baselines**)

The look's probes photographed the arena when `arenaLoaded` resolved, with the floor stains, some dressing atlases and
the lettering (painted again once its font is in) still on their way: what a floor reflected depended on download order.
`dressing(promise)` in src/view/assets.ts registers such a late piece and `arenaLoaded` waits for all of them. **A new
piece of dressing that loads something has to be wrapped in it** (`loadImage(..., { arena: true })` does it itself).
Found because a change that kept every byte moved 39 of 63 pictures (worst: HIRISE cam2, 6% of the pixels, up to 50
levels, in the reflections). Isolated: master with only this waiting = this whole batch, 63 of 63; the same pictures on
a 3x slower CPU. By eye the two cannot be told apart side by side.

## 5. The rest of the title's start

- The effects atlas and the noise texture are made in a worker (src/view/art.ts; same bytes): 1.05 + 0.24 s of main
  thread on the phone profile. They stay on the GPU between matches; their 4.8 MB in RAM go after the upload.
- The debris pieces' palette is fetched and uploaded once (was 4x); GLBs that name an image file share it.
- One arena's car environment map is kept instead of one per arena visited (6.3 MB each).
- Fonts: the four TTFs as WOFF2 cut to Latin (`python3 tools/fontsubset.py`; assets/fonts/web/): 271 -> 214 KB on the
  title. Round 1's "0.25 MB" was against the uncompressed files. Checked glyph by glyph in the browser at two sizes and
  several weights: the same but for the hinting of Saira's superscript 1 2 3 a, which nothing uses.
- The tuning panel's ~800 elements are made when it is opened, not at every boot.
- The Stadium's bowl: numbers instead of strings as keys (same bytes, -24%).

Title on Melee, phone profile (before = master c5d471f, a run at machine load 10 left out): cold 7.5 -> 6.4-6.8 s, cached
5.4 -> 4.2-4.5 s, longest task 1115 -> 642-650 ms, all long tasks 4.2 -> 2.7-3.0 s.

- CPU: the HUD's sprite page is 2048 x 2048 on phones too (src/app/hudKit.ts PAGE): 16.8 MB of GPU memory, the
  MOBILE preset's largest texture, and as much again for its canvas. Not mine to change; worth a smaller page there.

## 6. Fixed: a rematch in the same arena never left the loading card

On master from 1f16df6 to the commit of this note. The arena's vertex arrays leave RAM once they are on the GPU (section
1); SHADE's light grid measured the arena from them, so a second match in the same arena got a box of NaN and its shader
could not be made. The box now comes with the geometry (`ArenaGeo.box`). **Nothing on the main thread may read the arena
mesh's attributes**: work it out in arenaGeo.ts. No check played two matches in one page; `tools/smoke.ts` now goes
through the menus into three battles, the last two in the same arena (it fails on the broken build).

## 7. GPU memory the menus left behind

- My own regression from section 3: opening the menus put the paint masks of all thirteen car bodies on the GPU (50 MB,
  phones too). Bodies' textures go up only when something shows them now (`loadImage` `later`).
- The menu stage has a WebGL context of its own and kept its copies of the cars (64 MB desktop, 20 MB phone) and one 6 MB
  studio environment per arena colour. `CarStage.rest()` lets all of it go when the loading card comes up.
- A battle loads the bodies it uses. Before, going into a battle or to the results asked for all thirteen again, on MOBILE
  right after the battle had let nine of them go, and a rematch waited for them.

GPU textures (all contexts), Dungeon, before -> after; the four cars of a battle are random (28 MB a body on desktop):

| | desktop | phone preset |
|---|---|---|
| arena select open | 384 -> 362 | 191 -> 130 |
| car select, six cars looked at | 583 -> 560 | 282 -> 221 |
| battle after it | 443 -> 392 | 177 -> 160 |

63 of 63 pictures identical; `mobile.ts flow` (car select, results hero) and `pnpm online` green.

## 8. Release builds had wrong light at chart edges (**the shipped picture changes; dev captures do not**)

Found with the MOBILE stills below. The look's direction map shipped as lossy WebP, whose colour is stored at half
size; charts turn sharply from one to the next, so directions at their edges were off by up to 200 of 255: walls lit
from behind, faces black that should be warm (Melee's columns). Against the bake, up to 22% of a desktop picture's
pixels were off, 11% by more than 16 levels. Dev and capture servers use the PNG, so nobody's pictures showed it.
On phones the map was halved as well (Road Kill's overpass beams pale, its garage door unlit).

- Desktop: lossless (0 off). **Release build against dev in pixdiff: 56 of 63 identical**, was 0 of 14 on the two arenas
  tried; what is left is Plaza, at most 0.02% of a picture (open: not culling, not this map).
- MOBILE: full size, lossless, in steps of 8 (at most 4 of 255 off).
- Cost: +0.5-0.8 MB an arena on desktop, +0.4-0.5 MB on phones, +3 MB of GPU memory there. Its own version salt
  (`DIR_CODEC` in vite.config.ts), so nothing else is downloaded again.
- **LOOK**: check a look on a served build too: `tools/pixdiff.ts save x --url=http://127.0.0.1:<port>/`.

## 9. MOBILE side by side at the same frame (owed from round 1)

`tools/mobilestills.ts <served build>`: one build, once with the desktop's textures (`&fulltex`), once with the preset's;
frozen clock, one seed; a pair whose two worlds are not in the same state is refused. Sheets in runs/mobilestills/ (not in
git: rerun it). 18 pairs, mean difference 0.4-1.8 of 255, 99th percentile 4-19. What is left is softness: near asphalt and
floor paint, the hairlines beside painted stripes, the weapon's edges. **The owner still has to look at them.**

## 10. GPU memory: what the big textures are, and what is left for the owner to decide

Twenty battles in one page through the menus (30 s each, all nine arenas twice): **no leak**. The second time round an
arena holds the same GPU textures and buffers as the first (one car body, 28 MB, up or down); the heap settles after the
first round (Stadium 73, 71, 71 MB); DOM nodes, listeners flat; no page error. Phone preset 161-201 MB, desktop 358-710 MB.

- **Sign lettering** (`labels()` in env/kit.ts) is one canvas whose height was rounded up to a power of two: 2048 x 16384
  on HIRISE, **179 MB**, half of it empty. MOBILE now draws one tightly packed 1024 x 1024 sheet: before, the 1024 px cap
  shrank HIRISE's to 128 px across, and a real iPhone cannot make a canvas that large at all (limit 16.7 million pixels).
  **Desktop is unchanged and waits for a yes**: whole blocks of 256 rows save 61 MB on HIRISE, 39 on Plaza, 22 on Melee,
  but the uvs round differently: 18 of 35 pictures identical, at most 27 pixels of a picture over 2 levels. By the rule
  (identical or not at all) I left it. One line in `sheet()`.
- The stand-in car environment goes once the probes have replaced it (6.3 MB, every preset). 63 of 63 identical.
- BC7 / ASTC for the desktop's plain images (cars 22 MB each, weapons 50, props 45, floor paint 106): lossy, so not tried.
- `__probe.raw()` in tools/lib/loadprobe.ts lists every texture with its id.
