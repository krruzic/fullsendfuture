# edgelights (the marker lamps on open edges)

2026-12-27. Owner: the lights on the edges of things "look horrible, because they're just a rectangle that glows".
Code: `src/view/edgeLamps.ts` (models, shaders), `src/view/edgeMarks.ts` (where they stand, what each view draws).
Pictures: runs/edgelights/ (main tree). View only: no collision, no sim.

- **Models** (built in code): `stud` (flush cast disc, glass dome, four ribs), `marker` (cast shoulders, ribbed glass barrel,
  two hoops), `beacon` (bolted flange, enamelled bell, fresnel glass in a cage). 600 / 402 / 960 triangles near, 72 / 64 / 120
  far; which one is drawn goes by pixels, not metres, so a quarter view draws less.
- **Where**: studs on slopes, markers on level edges, beacons where a floor ends over a shaft (every other lamp: red, pulsing) or
  over a drop of more than 9 m (every third: amber), never on a wall's or a rail's top. An edge's pieces are joined first and lamps spaced evenly along it (about 5 m). Each goes to the
  nearest place to the edge where its whole foot is on one drawn level, tilted with the surface.
- **An arena's own**: a prim with `fixture: { kind, wall, size, edge, pool, pulse }` is not meshed, the lamp is drawn there in the
  prim's tint. Tundra's river rim and hump bridges, Hi-Rise's P2 bridge, Road Kill's end posts. (Adding, moving
  or taking one out needs no bake. Tundra, Hi-Rise and Road Kill were baked once, 2026-12-27, because the glowing boxes these
  took the place of were part of the arena's mesh, whose hash the light map must match.)
  The Plaza's in-ground markers come from `plazaMarks()`.
- **Glass**: one skin; the shader bends the view ray and follows it to the diodes and the reflector behind them. Strengths:
  `GLOW.stud`, `studHalo`, `studPool`. Dull with a trickle of light by day, on from dusk one by one (`dyLamp.x`); answers headlights.
- **Pool and halo**: two additive quads a lamp, one draw for all; the pool lies in the surface's plane and stops at the edge.
- **Housing's light**: `lightAt` plus the key (one ray), three lamps looked up a frame.
- **Cost**: at most seven draws a view, buffers per view as the wheels have.
- **Atomic's shaft rim** (2026-12-27): the flat glowing strip is gone from the mesh (baked once more). In its place a yellow steel
  kerb, 9 cm, with `bar` fixtures on it (2 m lengths of light line: channel, opal diffuser, end caps), a beacon at each corner and
  mid side, a marker between (battle.ts `atomicRimLamps`). `always`: lit by day too. Drawn only: nothing to hit. The edges' own
  lamps keep off places where an arena has put its own.
