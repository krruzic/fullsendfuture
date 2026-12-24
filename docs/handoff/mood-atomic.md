# mood-atomic

Owner: the ATOMIC lighting-mood agent (docs/handoff/lighting-mood.md). Sheet: runs/mood/atomic/sheet.jpg (before |
after, same cameras: six free views, three chase views, one 4-player frame; `tools/atomicmood.ts`).

- 2026-12-23 MOOD-ATOMIC. A plant at night with something alive in the core; light only (the one geometry change is
  eight small deco beacon fixtures on the wall coping).
  - **Key**: moonlight from the north-west (data/lights.json atomic `moon`, the disc in the theme's sky on the same
    bearing): long shadows off the towers, bridges, pads and tanks; the sky fill is blue, so shade is blue-violet.
  - **Outer ring, warm**: the wall fixtures at 0 / 30 / 60... are sodium floods (spots thrown inward from the
    housing, a small wall wash behind each, a haze cone under each), the 24 between them dim amber markers; pools with
    blue shade between. The under-pad lamps are sodium too. The wall-foot strip is a dim green line.
  - **Centre, green-cyan**: the 8 white lamps over the rim with no fixture are gone; their light is now 8 soft
    lamps inside the vapour column over the shaft (r 13, y 8), which is drawn (src/view/atomicDress.ts: nested additive
    shells, thinning with height, thin from inside so the apex is not a green screen) with the shaft's vapour puffs
    rising through it. Pool, column and the baked light inside r 26-62 breathe together (theme `corePulse`, ~6 s).
  - **Accents**: eight rotating red beacons on the coping, one over each spawn bay (deco fixtures `atomicBeacons`,
    lens + slim beams in env/atomic.ts, their light on the arena from the shader: theme `beacons`); cold white
    uplights on the two towers and colder, brighter steam; the coolant spills keep their own green (one soft lamp each).
  - **Air / grade**: fog a visible blue-grey and denser near the floor (theme `lowFog`); lift blue, gain warm,
    saturation 0.95, exposure 1.45.
  - Shared shader (src/view/arenaView.ts): three uniforms groups, all zero unless a theme sets `corePulse`, `beacons`
    or `lowFog`. Phones: no beacon light or beams, no lamp cones, one column shell, fewer puffs.
  - Readability: `tools/light2.ts mood atomic`: 7 of 497 spots under target (worst p10 5.25; median 35.9), all
    mid-ring shade between pools where shapes still read.
  - Perf: only measured on the worktree's dev server with eight other agents' jobs running (4 players 1080p: 64 fps,
    game CPU 14 ms a frame: CPU-bound by the load, not a clean number). Wants one `tools/perf.ts atomic` on a build on
    a quiet machine (polish measured 403 fps).
  - Left: the pad pylons' glowing foot rings still bloom hard at close range (emission, as before; the bake's `emit`
    went 0.5 -> 0.35); cars are not lit by the beacons (they take the baked light under them only); the beacon beams
    are flat blades, fine at range, plain from right under one. No fal spend.
