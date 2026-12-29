# Perf 3, area B: the lit shaders, shadows and ambient occlusion

**Merged on 2026-12-28 on the owner's word ("Let's just merge the perf agent stuff, it's fine"), not yet measured on the test
machine** (3400G), which was the owner's again before a sound comparison had run. All seven commits below are on master; their
gains are estimates until someone runs the commands under the table.

## What was found

- **The arena's and the cars' shaders ran 2 waves a SIMD on Vega.** A SIMD has 256 registers a lane; the arena's shader took 116
  to 128, a car's body 128. 84 leave room for 3 waves, 64 for 4. What held them: whole surfaces waiting through shadow reads, view
  direction and gradients kept from the top to the bottom, material structs kept through 18 lights.
- `mediump` is real there: radeonsi makes 16-bit code of it, two numbers to a register. On ANGLE's Vulkan backend (this machine's
  captures) it does nothing: **test it on GL** (`--use-angle=gl-egl`), or the pictures prove nothing about it.
- What parts of the passes cost, by leaving them out in the live page (`fine`, mean of Plaza, Melee, Dungeon; GPU ms, before this
  work): lamps' shadow tests 1.0 of the arena's 5.5, layers 2.1, moving lights 0.4, probes 0.4, key's shadow 0.3, occlusion read
  0.2; the light loop 1.07 of the cars' 2.1. One build a run, so not touched by the rig's mix-up, though one run each.
- Models (over half the triangles in seven arenas) read their material's layers and threw the result away.

## Merged, not yet measured on the 3400G

Expected gains are estimates from the parts above, at the owner's settings. They overlap.

| #   | commit                                          | expected   | what to look at                               |
| --- | ----------------------------------------------- | ---------- | --------------------------------------------- |
| 1   | arena: reads first, short lives, 16-bit colours | 3 to 6%    | `fine`: v.main:arena                          |
| 2   | cars: lights by the grid, shadows first         | 3 to 4%    | `fine`: v.main:cars 2.1 -> 1.5                |
| 3   | cars' shadows by the grid                       | 4 to 6%    | arena -1 ms; `--over=0.15` for the CPU's cost |
| 4   | arena: highlights before the moving lights      | 0 to 2%    | Plaza and Dungeon: what a 4th wave is worth   |
| 5   | glints by mask                                  | 1%         | Plaza                                         |
| 6   | arena: 64 registers in seven arenas             | 0 to 2%    | drop it if 4 gave nothing                     |
| 7   | cars: no diffuse environment read               | under 0.5% | under the noise alone: goes with 2            |

Together perhaps 8 to 14% while the GPU is the limit. The main thread is close behind (11 to 14 ms), so less will show until D's
work is in: judge by GPU ms too.

How, when the machine is free. The four areas' stacks went in at the same time, so master before and after says nothing of one of
them: each commit against the one before it. Find them by their titles (their numbers changed as they were rebased):

    c() { git log --format=%h -1 --fixed-strings --grep="$1" master; }
    C1=$(c "Arena shader: shadows and occlusion read first")
    C2=$(c "Cars: only the lights that reach")
    C3=$(c "Cars' shadows by the light grid")
    C4=$(c "Arena shader: highlights before the moving lights")
    C5=$(c "Arena shader: pickups' and blasts' glints")
    C6=$(c "Arena shader: 64 registers")
    C7=$(c "Cars: no diffuse read of the environment")
    O="--runs=2 --frames=900"
    node tools/perf3400.ts --commit=$C7 --vs=$C1~1 $O                        all seven, nine arenas (about 20 min)
    node tools/perf3400.ts --commit=$C1 --vs=$C1~1 $O                        1, and so on for each:
    node tools/perf3400.ts --commit=$C2 --vs=$C1 $O                          2
    node tools/perf3400.ts --commit=$C3 --vs=$C2 $O                          3
    node tools/perf3400.ts --commit=$C3 --vs=$C2 $O --over=0.15              3, what it costs the main thread
    node tools/perf3400.ts --commit=$C4 --vs=$C3 $O --arenas=plaza,dungeon   4
    node tools/perf3400.ts --commit=$C5 --vs=$C4 $O                          5
    node tools/perf3400.ts --commit=$C6 --vs=$C5 $O                          6
    node tools/perf3400.ts --commit=$C7 --vs=$C6 $O                          7 (under the noise, most likely)
    node tools/perf3400.ts --commit=$C7 --vs=$C1~1 --modes=vsync --runs=2    late refreshes, p95, p99
    node tools/perf3400.ts --commit=$C7 --vs=$C1~1 --config=high --runs=2    stock HIGH

One that turns out slower: `git revert` it. 6 needs 4 and 5 under it, 3 needs 2: later ones first.

## Evidence so far

- **Pictures**: pixdiff's seven a scene, nine arenas, day and night at the owner's settings and dusk at stock HIGH (189), on GL, the
  stack against master; and each commit alone on four arenas. Shading differs by +-1 level of grain (16 bits round differently).
  Averaged over 16 x 16 blocks, which leaves only what is not grain, no block moves by more than 0.65 of a level of 255. Single
  pixels of the finished picture go further (0.1 to 0.3% over 2 levels, up to 30 to 50): the edge filter's yes or no tips over
  on that grain; with `aa=off` they are gone but for 0.04% at worst (Tundra), nearly all by 3 or 4 levels, one picture up to 25.
  MEDIUM, LOW and MOBILE: the same (0.63), three arenas.
- Downtown's cam3 by night is not quite repeatable on master (2,000 pixels between two saves, once).
- `pnpm check --release` passes: uniform budgets, five presets on GL, LOW and MOBILE on SwiftShader.
- **This machine's RX 5700 XT, a hint only**: 9.5% less GPU time a frame at the owner's settings and four times the pixels (9.75 ->
  8.84 ms, again 9.72 -> 8.78), faster in all nine arenas. Others were using the card, so this is the fastest tenth of the
  samples, not the middle. Stock HIGH: about 10%, on four arenas, one run.
- **Withdrawn**: +5.9% (three arenas) and +2.0% (nine) from the rig before its fix: the "before" side was partly this work's own build.

## Rejected

- Implicit instead of explicit gradients: no faster on Vega (3.53 against 3.59 ms).
- The shadow filter's disc kept inside its map once instead of tap by tap: a wall at HIRISE's edge changed by 46 levels on HIGH.
- Normals and the hex tiling's weights in 16 bits: highlights beside a blast moved by up to 70 levels.
- Skipping a car's second shadow map when no lamp needs it: in use some 80% of the time, 0.03 ms.
- AO's ray as scale and offset: 4% fewer instructions of a 0.34 ms pass, about 0.01 ms.
- Cars before the arena's colours: A has done it better (the arena last).

## Left

- Melee (70 registers, its container lettering) and Stadium (66) to 64: only if commit 4 shows that a fourth wave pays.
- The depth pass before AO (0.7 ms) and the moving shadows (0.35) are bound by triangles.
- After this the arena's shader is about 570 vector instructions that always run and some 1,000 more on a usual pixel: no single large
  thing left in it.

## The compiler without the machine

Mesa's own driver compiles for Raven on any Linux box, with register counts and what is live at the fullest point:

1. Mesa's source (the version installed), `meson setup b -Dtools=drm-shim -Dgallium-drivers=radeonsi -Dvulkan-drivers=
-Dllvm=disabled -Dplatforms= -Dglx=disabled -Degl=disabled -Dgbm=disabled`, then build only
   `src/amd/drm-shim/libamdgpu_noop_drm_shim.so`.
2. A small surfaceless EGL program that links a vertex and fragment shader and draws once, run with `LD_PRELOAD=<shim>
AMDGPU_GPU_ID=raven MESA_SHADER_CACHE_DISABLE=1 AMD_DEBUG=ps,stats` ("VGPRS", "Max Waves"); `AMD_DEBUG=ps,aco
ACO_DEBUG=liveinfo` prints the demand at every instruction.
3. The shaders from the page: `WEBGL_debug_shaders`, compiled again through `WebGL2RenderingContext.prototype.shaderSource`
   (packed.ts wraps the game's own).

The scripts are in `runs/perfb/tools/` of the main tree (not tracked): dump.ts, stat.c, rv.sh, peaks.sh, live.py, exp.ts (many `--eval`s
under one lock).

On the test machine a folder `~/.rbperf-b` (a compiler test and shaders, 1 MB) is left over from this work: delete it when it is free.
