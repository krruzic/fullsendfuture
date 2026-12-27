# gfx-image (post chain: AA, sharpness, bloom, grade, emissive levels)

Worktree `gfx-image`. Stills: `tools/gfxshots.ts <tag> all` (4 players, a car 80-120 m ahead, with a zoom) and
`tools/looks.ts <tag> all --dir=runs/gfx-image`.

## For SCENE: where your results enter (agreed order in src/view/renderer.ts `render()`)

1. your shadow passes (own targets), before the views;
2. the views, into `this.target`: RGBA16F, **multisampled** on HIGH / ULTRA. three.js resolves a multisampled target after
   every `gl.render`; the renderer turns that off while the views draw and resolves once, after the last;
3. after the resolve: `target.texture` (linear HDR, not exposed) and `target.depthTexture` (one sample a pixel) are
   ordinary textures. **AO / reflections: composite into the resolved HDR here** (a `ScenePost` step between "resolve" and
   "bloom"), or multiply inside the arena shader from last-known depth: your choice, but before the haze, bloom, exposure;
4. mine: bloom, then haze + exposure + tone + grade in one pass into an 8-bit target, then AA + sharpen + downsample.

`renderer.width / height` are the INTERNAL size (views' rects are in those pixels); the canvas may be smaller
(supersampling) and the internal size can change between frames (dynamic scale): size your targets in `fit()`.
A screen-space pass must respect the view's rect (split-screen): do not read across it.

## What there is (2026-12-26)

- **src/view/post.ts**: the whole chain after the scene. **src/view/glow.ts**: every emissive level (`GLOW`) and the bloom
  (`BLOOM`) in one table. **src/view/carMask.ts**: a car's pixels are alpha 0 in the scene target (1 or more elsewhere).
  A new opaque car material calls `carMask(sh, gl)`; nothing else may write alpha 0.
- **AA**: 4x multisampling of the HDR scene, resolved once a frame, then an edge pass (FXAA kind) on the graded picture
  for what that misses (speculars, thin lights, sprites, cut-outs), then a contrast-adaptive sharpen. FAST = the edge pass
  only. OPTIONS > VIDEO > ANTI-ALIASING: AUTO / OFF / FAST / FULL. AUTO: mobile, low off; medium fast; high, ultra full.
- **Resolution**: HIGH was held to one pixel per CSS pixel, so a 4K screen at 200% scaling rendered 1920x1080. It is the
  screen's own now, and up to 1.5x each way more in 3-4 views (1.25x in 1-2), at most 8.3 million pixels. `Renderer.pace`
  moves it in steps of 1/8 by the GPU's own time (budget 7 ms, more on a 60 Hz screen, where the card clocks down);
  without a GPU timer it goes by the frame rate and never over the screen's size. In clip mode it stays put.
  `?aa=off|fast|full&over=1.25` fixes both for a comparison.
- **Textures**: anisotropic filtering 16x on arena layers, floor paint, decals (was 4-8), car bodies 8x; phones keep 4x.
- **Glare**: `level()` in post.ts. The old curve gave everything over 1.2 its full strength back while the rest went down
  1.2-1.6 stops: headlights on a pale wall became a white hole. Highlights now take 40% of the arena's `dim` and are
  pressed under a ceiling. Bloom starts above a white wall, is spread instead of added, and stops at each view's edge.
- **Colour**: themes.ts `accents` (one or two hues) and `rest` (what the others keep). Cars are exempt.
- **Far cars**: 60% less haze, a lift from 35 m on, lamps that keep a least size from 45 m, HUD markers that fade less.

Rejected: temporal AA (needs motion vectors from some thirty materials, ghosts on fast cars and particles, history per
view); SMAA (three passes and lookup textures for little over multisampling + the edge pass). Tried nowhere: both on paper.

## Numbers (build, 4 players, 1920x1080, vsync off; other agents' jobs on the machine)

| arena    | before (dist of master)  | HIGH, 2880x1620    | HIGH, 4K screen           |
| -------- | ------------------------ | ------------------ | ------------------------- |
| hirise   | 347 fps, 1.8 ms GPU      | 227, 4.2 ms        | 166 at 3362x1890 (143 at full 4K) |
| tundra   | 424, 2.2                 | 176, 5.4           | -                         |
| plaza    | 560, 1.6                 | 237, 4.0           | -                         |
| dungeon  | 474, 1.7                 | 229, 4.2           | -                         |
| stadium  | 468 (aa off, new chain)  | 207, 4.6           | 154 at 3362x1890          |
| downtown | 349 (aa off, new chain)  | 186, 5.2           | 155 at 2882x1620          |

Multisampling + edge pass + sharpen alone at 1080p: +0.6 ms GPU. HIRISE: LOW 1.64 -> 1.43 ms, MEDIUM 1.66 -> 1.62, MOBILE
3.43 -> 3.52 (in Chromium, not on a phone). Melee, Atomic, Road Kill and ULTRA were not measured. The 4K rows were taken
with a budget of 6.5 ms; it is 7 now.

## Left

- `max` in tools/perf.ts shows single 70-140 ms frames with vsync off at high resolutions; with vsync on (stadium,
  downtown, 10 s each) the longest frame was 16.8 ms.
- Cut-out materials (cages, tree cards) are not alpha-to-coverage: the edge pass and the supersampling carry them.
- A car at 120 m is 7 px wide in a quarter view at 1080p whatever the filter; more needs a narrower camera or a 4K screen.
- tools/pauseshots.ts times out: it starts a match while the title still ignores input (since b38e6e6).
- The landing page's pictures and the arena-select loops show the old picture.
