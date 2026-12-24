# environment

Owner: the ENVIRONMENT agent (moved here from docs/handoff.md, which is closed: write here).

- 2026-12-22 ENVIRONMENT (Melee out-of-bounds; docs/decisions.md "Melee's hangar and airfield"): props.ts no longer
  draws Melee's old roof plane (hangarRoof removed); the hangar superstructure is src/view/env/hangar.ts, the airfield
  src/view/env/melee.ts. kit.ts gained Steel facade styles, tube(), cones(), labels() (canvas text from our fonts),
  glazing(), Bake.groundFall. EnvCtx.lite (phones). New review tool tools/env3shots.ts (12 views from inside the play
  space + perf shown vs hidden). LIGHT: the fixtures sit on data/lights.json melee grid (y 24, 2 x 18 m): if you move
  that grid, FIXTURES in hangar.ts should follow.
- 2026-12-22 ENVIRONMENT (out-of-bounds audit, tools/env3shots.ts <arena> before|after; runs/env3/<arena>/): from
  inside the play space Stadium (bowl), Tundra, Road Kill (surroundings sit right after the shrink) and Dungeon (an
  enclosed vault: stone ceiling with light pools, no void) read fine; Atomic's ground ring and cooling towers and
  Plaza's boulevard were near-black (albedos lightened in env/atomic.ts / city.ts). Still weak: Plaza's mall / near
  blocks read as dark slabs over the 16 m wall, Downtown's nearest blocks are dark below their lit windows. Loops
  re-recorded: melee, tundra, atomic, plaza.
