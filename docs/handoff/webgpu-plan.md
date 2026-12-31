# WebGPU: the plan

2026-12-29, worktree `webgpu-plan`. A plan and a measured spike, no port. Each number says where it comes from: **[m]** measured
for this plan on the development desktop, **[rig]** measured on the 3400G in earlier rounds, **[web]** looked up, **[guess]**.

## In short

- **Do not port the game to WebGPU now.** The main thread's cost is three.js's own JavaScript. The WebGL calls are 5 to 8% of the
  main thread's instructions [m]; three.js round them is 30 to 47%.
- **The gain is in leaving three.js on the hot draws, and WebGL2 allows that too.** The same recorded frame costs 3.45 M instructions
  through three.js, 1.23 M through hand-written WebGL2, 0.57 M through WebGPU bundles [m]. So 77% of the saving needs no new API.
- **The owner's machine would not get it.** Chrome gives AMD cards on Linux no WebGPU without developer flags [web].
- **three.js's WebGPU renderer would make it slower**: 1.7 times the instructions of what we have [m]; published tests agree.
- **On the 3400G expect 0 to 2% more frames from WebGPU over a good WebGL2 path**, and 0 to 5% from that path itself: the GPU is as slow as
  the main thread there. What the path does give is about 3 ms of room on the main thread [guess].
- Do first: a hand-written WebGL2 path for the arena, surroundings and cars, laid out so a WebGPU version can follow. Run step 0 on
  the 3400G when it is back: it is built, and it costs one command.

## 1. What it would buy

### Where the main thread's frame goes [m]

Four CPU cars, owner's settings, next to no pixels, master 33d231f; mean of Plaza, HIRISE, Melee. Million instructions a frame (user
mode), because the desktop was busy and times swung. Layers were switched off in turn within one running battle.

| views | whole frame | sim, effects, HUD, cameras, sound | our renderer (culling, passes, tables) | three.js's own work | WebGL calls | calls / draws a frame |
| ----- | ----------- | --------------------------------- | -------------------------------------- | ------------------- | ----------- | --------------------- |
| 1     | 10.8        | 4.7 (44%)                         | 2.1 (19%)                              | 3.3 (30%)           | 0.7 (7%)    | 1,111 / 112           |
| 2     | 14.7        | 5.0 (34%)                         | 2.9 (20%)                              | 5.6 (38%)           | 1.2 (8%)    | 2,040 / 206           |
| 3     | 17.5        | 5.3 (30%)                         | 3.3 (19%)                              | 8.0 (46%)           | 0.9 (5%)    | 2,716 / 277           |
| 4     | 20.8        | 5.5 (26%)                         | 4.2 (20%)                              | 9.7 (47%)           | 1.4 (7%)    | 3,446 / 356           |

- "WebGL calls" = what goes when every drawing, state and uniform call returns at once. It swings by 0.1 to 2.2 from run to run.
- "three.js's own work" includes our hooks that run inside its render (trees, edge marks, wheels: about 1.7 in Plaza).
- Inside three.js, from the profile (Plaza, four views, each with what it calls; calls to WebGL included): choosing the program and
  sending uniforms 5.2, the rest of a draw 2.3, walking the scene 1.7, sorting 0.2. World matrices are ours (flat.ts, 0.5).
- **Not in these numbers**: time in the kernel, and waiting for the graphics process. Instructions are not milliseconds.

### The same frame through each way of drawing it [m]

Step 0's spike (section 4). One real frame's draws in the views, one simple shader. Million instructions a frame of the main thread:

| way                                        | Plaza (299 draws) | HIRISE (317) | Melee (224) | mean     | Plaza 2 views | Plaza 1 view |
| ------------------------------------------ | ----------------- | ------------ | ----------- | -------- | ------------- | ------------ |
| three.js WebGLRenderer, with our patches   | 3.61              | 3.83         | 2.90        | **3.45** | 1.81          | 0.94         |
| WebGL2 by hand                             | 1.31              | 1.33         | 1.04        | **1.23** | 0.75          | 0.50         |
| WebGPU by hand, every draw encoded         | 1.68              | 1.75         | 1.37        | **1.60** | 1.00          | 0.72         |
| WebGPU by hand, one recorded bundle a view | 0.57              | 0.57         | 0.57        | **0.57** | 0.49          | 0.48         |
| ... with counts from a buffer (indirect)   | 0.58              | 0.55         | 0.57        | **0.57** |               |              |
| three.js WebGPURenderer                    | 6.33              | 6.54         | 5.08        | **5.98** | 3.18          | 1.90         |

- WebGPU without bundles costs **more** than WebGL2 by hand. Bundles are the whole advantage: the cost stops growing with draws.
- The page's own idle frame is most of the last 0.5. The game's three.js path costs more than the spike's (more uniforms, a larger
  scene), so the first row is kind to three.js.
- Script time, Plaza: three.js 1.28 ms, WebGL2 1.02, bundles 0.13. The quietest tenth of frames: 0.58, 0.23, 0.07. WebGL's mean
  holds waiting for the graphics process; without vsync that is worse than a player has it.
- The graphics process also does less with bundles: 10.2 M against 17.8 M for WebGL2 by hand (mean of three). Noisy, headless.
- GPU ms on this RX 5700 XT (0.2 to 0.6) say nothing about Vega.

### What to expect on the 3400G

- **The room is nearly gone.** Four views at 1200x676 before this round's main-thread work, mean of five arenas [rig, perf4-gpu.md]:
  a frame 13.5 ms, its GPU 12.0. If the main thread had cost nothing, that was 12% at the very most. perf4-cpu has since taken 1.0 to
  1.2 ms off the main thread there (its own limit is now 11.1 ms, perf4-cpu.md), so I expect frame and GPU to be about level today.
  **Nobody has measured the merged work at the real size yet.**
- 11.1 ms for the 20.8 M instructions above: about 0.5 ms a million. That turns the spike's counts into milliseconds, roughly.

| step                                                 | main thread there       | frame rate, four views | sure?                                        |
| ---------------------------------------------------- | ----------------------- | ---------------------- | -------------------------------------------- |
| hand-written WebGL2 for some 70% of the views' draws | -2.5 to -3.5 ms of 11.1 | +0 to 5%               | [guess] from the two tables                  |
| the same in WebGPU bundles, on top                   | another -0.3 to -0.5 ms | +0 to 2%               | [guess]                                      |
| three.js WebGPURenderer instead of what we have      | +3 ms or more           | slower                 | direction sure, size a [guess]               |
| the GPU's side (RADV instead of the OpenGL driver)   | none                    | -10 to +10%            | [guess], **unknown sign: step 0's question** |

- What a main thread with 3 ms to spare does give: fewer late frames when a battle gets busy, less power and heat taken from the
  GPU on a shared chip, and room for new effects. Machines with a better card and a slow processor gain frames.
- With two views the card is the limit once the pacer lets the resolution climb (perf4-scale.md): expect about 0 from any of this.
- When the new pacer turns spare time into pixels, four views become GPU-bound sooner, too.

**Worth it only if all of these hold**: (1) after the WebGL2 path the main thread is still the limit on machines that matter; (2) step 0 shows bundles at least 1 ms of main thread a frame, or the GPU 10%, ahead of hand-written WebGL2 on the 3400G; (3) Chrome enables
AMD on Linux, or the owner cares about gains elsewhere; (4) or we want what only WebGPU has: compute (GPU culling, particles).

## 2. Will it run where the game runs [web]

| where                       | WebGPU by default                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Chrome, Edge: Windows, Mac  | yes, since 113 (Windows on ARM: flag)                                                               |
| Chrome: Linux               | Intel gen 12+ since 144, NVIDIA on Wayland since 147. **AMD: only behind flags**, up to version 159 |
| Chrome: Android             | 12+ on ARM, Qualcomm, Intel (121); Imagination on Android 16+ (139); Samsung Xclipse: no            |
| Firefox                     | Windows 141, Apple-silicon Macs 145 / 147. Linux, Intel Macs and Android: not in release versions   |
| Safari, all iPhone browsers | from macOS 26 / iOS 26 only                                                                         |
| Electron                    | as its Chromium; on Linux the app can pass the flags itself (we ship no Electron app)               |

Sources: [implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) (Oct 2026),
[Linux, Dec 2026](https://webgputest.com/enable/linux), [adapters, Chrome 159](https://browsergaming.com/guides/no-webgpu-adapter-found),
[Chrome 144](https://developer.chrome.com/blog/new-in-webgpu-144), [Firefox on Linux](https://bugzilla.mozilla.org/show_bug.cgi?id=2006676).

- **AMD on Linux**: Chromium's 2026 plans name "AMD (radv)" ([issue 465119473](https://issues.chromium.org/issues/465119473)); nobody
  gives a date. An [open task](https://issues.chromium.org/issues/493262920) looks into failures of WebGPU's own tests on AMD Linux.
  A report shows WebGPU working on a Renoir chip, the same graphics generation as Vega 11, with Vulkan switched on
  ([report](https://github.com/SPixs/nanozero/issues/1)). **Vega 11 itself: found nothing.**
- Here [m]: Chromium 156, RX 5700 XT, headless. No flags: no adapter. With the flags all our tools use already
  (`--use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist`): a hardware adapter with time stamps, BC textures, 11+11+10
  targets.
- **Share**: 79% of visitors to [web3dsurvey](https://web3dsurvey.com/webgpu) have a working adapter: Windows 84, Mac 91, iOS 89,
  Android 76, **Linux 15**. caniuse says about 87 to 90% by browser version, which does not see blocked cards. Our own players: not known; a
  one-line count in the game would tell.
- **Multi-draw is not available**: experimental, behind a flag, 0.13% of adapters, and not in bundles. Plan with bundles.

So one player in five at least stays on WebGL2, the test machine among them. **WebGL2 has to stay for years**, and every later effect
would be written, looked at and released twice unless one source serves both.

## 3. Which route

### What there is to port [m, counted in the source]

| what                                  | count                                                                          | size, notes                                                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GLSL in src/view                      | 84 files                                                                       | about 8,700 lines: arena 1,570, surroundings (env/) 2,370, effects (fx/) 1,050, passes (gfx/) 590, sky and day 320                                                                                          |
| `new ShaderMaterial`                  | 143 places                                                                     | view 75, env 35, fx 23, day 6, gfx 4                                                                                                                                                                        |
| `onBeforeCompile` patches             | 18 in 14 files, over 100 text replacements                                     | car paint, tyres, wings, weapons, rounds, mines, litter, bomb, parked cars, relight, lit.ts. They patch three.js's Phong, Lambert, Standard and Physical shaders, **which WebGPU's renderer does not have** |
| Shaders one frame uses                | 35 to 51 in the views                                                          | [m] from the spike's recordings                                                                                                                                                                             |
| Render targets                        | 22 places                                                                      | scene (4 samples, colour + car mask + depth), bloom, grade, occlusion, reflections, ghost, screens, photo                                                                                                   |
| Post                                  | 7 shaders, 272 lines                                                           | grade, bright, down, up, edges, out; bloom chain                                                                                                                                                            |
| Shadows                               | atlas, still and moving casters, headlight maps: 262 lines of GLSL             | hardware depth comparison                                                                                                                                                                                   |
| Occlusion and reflections             | gfx/screen.ts, 174 lines                                                       | half-size depth and normals, blur by depth                                                                                                                                                                  |
| Light maps                            | blended strips by the hour (day/layers.ts), direction maps, relight            | in the arena's shader                                                                                                                                                                                       |
| Probes                                | cube, PMREM, atlas, read-back                                                  | raw WebGL (pixel buffers)                                                                                                                                                                                   |
| Effects                               | sprites, trails, boom, shells, hazards, ooze, mines, skid and battle marks     | 23 + 6 materials, 20 instanced meshes in all of src/view                                                                                                                                                    |
| Raw WebGL                             | cull.ts, packed.ts, submit.ts, renderer.ts, caps.ts, prof.ts, hudGl.ts, probes | rewritten, not ported: half of round 2 to 4's gains live here                                                                                                                                               |
| Our patch of three.js (vite.three.ts) | 43 edits                                                                       | WebGLRenderer only: all lost                                                                                                                                                                                |
| Shader preparation                    | foldUniforms, packed's added lines, caps' plainer shaders                      | work on GLSL text                                                                                                                                                                                           |
| Other renderers                       | stage3d, turntable, showroom, armoury                                          | menus; may stay on WebGL2                                                                                                                                                                                   |
| Tools and tests                       | 80 files name WebGL, its flags or the renderer                                 | not all would change                                                                                                                                                                                        |

three.js here is **r186**; its WebGPU renderer is in the package. r187 (October) is the newest. No version step is needed.

### The three routes

|                     | (a) three.js WebGPURenderer, all shaders in TSL                                   | (b) our own hot path                                                                | (c) our own renderer                      |
| ------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------- |
| speed               | **worse**: 1.7x the instructions [m]                                              | the best there is on the draws it covers                                            | the same, on all draws                    |
| its WebGL2 back end | worse still: 7.9 M against 3.6 M, Plaza [m]                                       | our WebGL2 path is the fallback                                                     | needs a second back end                   |
| shaders             | one source for both, but all 8,700 lines rewritten before the first whole picture | WebGL2: today's GLSL, nearly untouched. WebGPU: all of what is in the scene (below) | all                                       |
| same picture        | hard: three.js's lighting in nodes is other code than the Phong we patch          | WebGL2: provable to the pixel                                                       | hard                                      |
| verdict             | **no**                                                                            | **yes, in WebGL2 first**                                                            | no: scene, loading, materials for no gain |

- Could (a)'s WebGL2 back end replace the current renderer? **No**: 2.2 times its instructions here [m], and slowest of three in
  [another test](https://3d-asset.com/guides/threejs-webgpurenderer-vs-webglrenderer-benchmark). three.js's
  [manual](https://github.com/mrdoob/three.js/blob/r187/manual/pages/webgpurenderer.html) calls the new renderer experimental and
  WebGLRenderer the recommended one for WebGL2.
- Per draw in [web-engines-compare](https://github.com/mvaligursky/web-engines-compare): three.js r186 2.10 us in WebGL2 and 4.68 in
  WebGPU (Windows); PlayCanvas, tuned for it, 1.66 and 1.22. The API is good; three.js's use of it is not there yet
  ([issue 30560](https://github.com/mrdoob/three.js/issues/30560), open since February 2025).
- three.js's `BundleGroup` narrows (a)'s gap for still things. Not tried here: we have one scene in four views with other culling in each.
- **The catch in (b) with WebGPU**: a picture belongs to one API. WebGL cannot draw smoke into WebGPU's depth buffer. So a WebGPU hot
  path cannot sit beside three.js's WebGL drawing: **everything in the scene's target has to move at once**, or be copied over each frame
  with its depth, which would eat the gain. "WebGPU for the arena and cars only" is good for a test, not for a release.
- In WebGL2 there is no such wall: the hot path shares three.js's context, target, textures and programs, draw by draw.

### One source of shaders, if it comes to that

Keep GLSL as the source and translate to WGSL in the build (naga, or glslang and Tint). Our shaders are plain GLSL ES 3.0 text in
TypeScript, which suits this better than TSL. **Not tried**; phase 2 tries it on the arena's shader, the hardest, before anything else.

## 4. Step 0: built, runs here, waits for the 3400G

`tools/gpuspike.ts` and `spike/webgpu/` on branch `wt/webgpu-plan` (not merged). It records every draw into the scene's target in one
frame of a real battle (real triangles, matrices, order, blending, number of textures, what moves) and plays it back in each way, with
one simple shader compiled once per game shader, four samples, 11+11+10 bits, small stand-in textures, 8 KB of tables a frame. Shadows, occlusion,
post and HUD are not in it.

    tools/agent-worktree.sh dev webgpu-plan        (in its worktree: ~/Projects/rushbattle-wt/webgpu-plan)
    node --experimental-transform-types tools/gpuspike.ts run plaza --rig
    node --experimental-transform-types tools/gpuspike.ts run hirise --rig
    ... --flags="--enable-unsafe-webgpu --ignore-gpu-blocklist"      if the default WebGPU flags give no adapter there
    ... run plaza                                                    the same on this desktop

It takes the machine's lock, runs WebGL as the owner's Chromium draws it and WebGPU with flags, three times each, and prints script ms,
frame ms, GPU ms, and CPU ms of the main thread and of the graphics process.

- **Here**: section 1's table. All ways draw the same picture: at most 0.9% of the pixels differ by over 8 levels of 255, three.js in
  WebGL2 against WebGL2 by hand 0.00%.
- **Never run**: `--rig` itself (the machine is off; it needs its host file back). Expect a small fix or two.
- One recording serves all ways. Another `take` gives another moment of the battle (299 and 280 draws in two of Plaza's), so compare
  within a recording only.

**Reading it.** `gpu-bundle` against `gl-own` is WebGPU's gain; `gl-own` against `gl-three` is that of leaving three.js.

| on the 3400G                                                             | then                                                             |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| no adapter, a lost device, or a wrong picture                            | stop; look again when Chrome enables AMD                         |
| bundles under 1 ms of main thread and under 10% of GPU ahead of `gl-own` | WebGL2 path only                                                 |
| more than that                                                           | WebGL2 path first all the same, then ask the owner about phase 2 |

## 5. Phases

A session is one agent with one brief, as in rounds 2 to 4. **The counts are guesses.** Most of a session is checking, not writing.

| phase                                                                                       | behind             | sessions | ships              | go on if                                                              |
| ------------------------------------------------------------------------------------------- | ------------------ | -------- | ------------------ | --------------------------------------------------------------------- |
| **0** the spike on the 3400G                                                                |                    | under 1  | nothing            | table above                                                           |
| **1** WebGL2 hot path: arena, surroundings, then cars, drawn from a list we keep            | `?hot=0` turns off | 3 to 5   | yes, to everybody  | pixdiff clean, the main thread at least 1 ms faster on the rig        |
| **OWNER: go or no-go for WebGPU.** After phase 1, with step 0's numbers. My expectation: no |                    |          |                    |                                                                       |
| **2** device, targets, GLSL to WGSL for the arena's shader, one still arena in four views   | `?gpu=webgpu`      | 3 to 4   | flag only          | translated shaders work and link in time; GPU ms no worse than WebGL2 |
| **OWNER: go or no-go for the full port.** The last cheap place to stop                      |                    |          |                    |                                                                       |
| **3** cars and lit materials, shadows, occlusion                                            | same               | 5 to 7   | flag only          | same picture in three arenas                                          |
| **4** surroundings, effects, sky and day, probes, post, ghost, screens, photo               | same               | 8 to 12  | flag only          | all arenas, day and night                                             |
| **5** loading, lost devices, pacer and its timers, phones, tools                            | same               | 3 to 5   | opt-in for players | marathon clean, load no slower, memory no higher                      |
| **OWNER: on by default?** Per browser and card, from a list we keep                         |                    |          | yes                |                                                                       |

WebGPU in all: some **19 to 28 sessions**, then a second back end to check with every later effect. Nothing before phase 5 reaches a
player.

**Same picture.** `tools/lib/still.ts` holds the battle still, `tools/pixdiff.ts` compares. Its rule (no pixel over 2 levels) holds for
phase 1. Between APIs it cannot: even the spike's simple shader leaves 0.2 to 0.8% of the pixels over 8 levels, I think at edges and
in the choice of mip levels (not looked into). Phase 2 has to set a tolerance the owner accepts by eye. `unstable()` in still.ts reads the
canvas through WebGL and needs a second way.

**Risks**

| risk                                                                                                                 | what to do                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pipelines: WebGPU wants one per shader **and** blend, depth, cull, target format and samples: more than our programs | make them all with `createRenderPipelineAsync` behind the loading card; tools/lateshaders.ts needs a WebGPU counterpart                                   |
| Bundles are recorded again when culling changes a view's triangles (cull.ts works by index ranges)                   | counts from a buffer (indirect), same CPU cost in the spike; older Safari was [very slow](https://github.com/WebKit/WebKit/pull/70420) at them in bundles |
| Driver bugs on RADV with old Vega; Chrome has not cleared the pair                                                   | a list of allowed cards, WebGL2 on any device loss                                                                                                        |
| Loading: a second set of shaders, the translator's output, two code paths                                            | separate chunk, fetched only when used                                                                                                                    |
| Memory on shared RAM: both back ends alive at once would double textures and targets                                 | choose before anything loads; never switch in a session                                                                                                   |
| Mesa's offline shader statistics (perf3-B, perf4-gpu) read GLSL programs                                             | lost for WGSL as built; RADV can print its own statistics, but only for a card that is there [guess]                                                      |
| Capture, trailer, perf tools drive headless WebGL                                                                    | they stay on WebGL2, the default; their flags do give a WebGPU adapter here [m]                                                                           |
| GPU timing: the pacer uses WebGL's query; WebGPU has time stamps on 98% of adapters, coarse without a flag           | new code in prof.ts                                                                                                                                       |

## 6. First, whatever is decided

In this order; all of it helps WebGL2 today and is what a WebGPU path would need anyway.

1. **The hot path in WebGL2 (phase 1).** 64% of what grows with the number of views is three.js. Keep per view a flat list of draws: program, vertex
   array, textures, a range in one buffer of matrices; one uniform buffer a view, one for the frame's tables (shadows, lamps,
   moment). That is also a bundle's contents. Start with the arena and surroundings (still, no hooks), then cars and wheels. The rest stays in three.js.
   The hard part is order: see-through things and equal depths must stay as they are (perf2-cpu.md, "Material order is draw order").
2. **Shared uniform buffers.** perf4-cpu has the camera in one already (ada4de4, on its branch: -380 of 3,620 calls). Tables next.
3. **Fewer draws a view**: about 75 now, 35 to 51 shaders among them. Merge still surroundings that share a shader; one material for
   parked cars, roof weapons, pickups.
4. **Look at the hooks that run once a view**, whether once a frame would do: trees' lighting and edge marks take 1.5 M of Plaza's 21.9 M.
5. **Culling** as it is (index ranges, a worker) suits both. Do not build GPU culling: it needs compute, so WebGPU only.
6. **Count our players**: does `requestAdapter()` answer, and which system. The owner's call, as it reports something home.

The sim and the rest of the game are 26% of the four-view frame and 44% with one view. No renderer touches that.

## Beside perf4-cpu

docs/handoff/perf4-cpu.md has a short assessment of WebGPU.

- **Agreed**: not for this machine; three.js's WebGPU renderer takes no GLSL, so every shader is written again, with the culler, the packed
  target and vite.three.ts, and WebGL2 kept beside it; the GPU is the limit there at the real size.
- **Different**: it says the savings "are in what costs here", the uniform, texture and vertex array calls. By my count those calls
  are 5 to 8% of the main thread, and most of the cost is three.js deciding what to call. Its own stack fits that: 380 calls fewer
  gave 1 to 2%, another 160 to 220 gave nothing. Mine leaves out the kernel and waiting, so the rig has the last word.
- It leaves an own path for static draws to perf4-geo, which had no notes yet when I finished: **settle with that agent who does
  phase 1** before anyone starts.

## Not known

- Anything about WebGPU on Vega 11: adapter, picture, speed.
- Milliseconds on the 3400G for any way of drawing in section 1, and the frame there with perf4-cpu's work at the real size.
- Whether GLSL-to-WGSL translation copes with the arena's shader.
- Phones: nothing was run on one.
