# roadkill-fix (ramp seams, flickering billboards)

2026-12-27. Before / after clips and pairs: runs/roadkill-fix/ (main tree), shot by `tools/rkpan.ts` (moving cameras at
the game's own near plane, any held hour). No sim change: the collision triangles of all nine arenas hash the same.

- **Pale lines across ramps**: the arena shader wears the outer rim of every flat top, and a curved ramp is ten flat tops.
  `boundaryDistances` (src/view/arenaGeo.ts) now leaves out an edge that a flush top carries on past (4 cm, 25 degrees):
  ramp segments, ramp to deck or floor, slab to slab. All arenas.
- **Shade steps**: ramps have smooth normals (`Tri.road`, all arenas). The bigger step was the asphalt texture
  `shared/patch`, darker along its borders, so it showed at every 4 m repeat: evened with `tools/textures.py --even`.
- **Light map**: a ramp with `strip: true` is one chart instead of ten (one joint still showed a hairline on LOW and
  MOBILE). Road Kill only: setting it on another arena means baking that arena.
- **Deck joints**: the deck's 6 cm lip ran across the road at the viaduct's and flyover's ends and the ramps' tops.
  `deck(..., { lips })` leaves those sides out (Road Kill only; others still have it).
- **Billboards**: the art lay 2 cm in front of a solid frame box. With the near plane at 0.12 m the depth buffer steps 2 cm
  at 200 m and 6 cm at 350 m. The frame is a rim and a back panel now, nothing within half a metre behind the art on the
  pole boards (src/view/billboards.ts). Painted signs (`labels`, env/kit.ts) stand 9 cm off their wall, was 3.
- Shared by: framed boards on Downtown, Plaza, HIRISE, Atomic; `labels` on Downtown, Plaza, Melee, HIRISE.
- **For a new sign**: keep it 5 cm or more off what is behind it, 10 cm if it is seen from over 200 m.
