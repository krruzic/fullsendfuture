# tundra3 (Tundra's halls, ice arch, end walls, decking, flakes)

2026-12-29. Pictures: runs/tundra2/ (main tree): sheet-roof.jpg, sheet-arch.jpg (noon, dusk, night), sheet-day.jpg, sheet-night.jpg
(before, after). View only: the collision triangles hash the same. fal: seven sheets, $0.98 ("tundra2:" rows; $1.39 for both passes).

- **Halls**: data/tundraroof.json is the plan (sheds, vents, skylights, signs, floods). After a change: `tools/tundra_roof.py` (the snow
  and sheets, painted whole, 248 m a side; its slopes in tundra_roof_n.ktx2), and data/lights.json `spots` stand at `floods`.
  src/view/env/tundraBanks.ts builds them. Materials: tools/tundra_hall.py from the fal sheets (roofing, plate, snow, ice).
- **Ice in the mass** (textures.json `mass`, arenaView.ts HAS_MASS): laid by world axes, its inside at two depths. It is drawn by a
  mesh of its own (iceMass) with the same shader: inside the arena's shader it cost 0.7 ms a frame on pixels that have no ice.
- **Arch**: tundraArch.ts. The snow banked at its feet is drawn, not solid. `patch` prims can go round a body (`round`).
- **Walls**: crash boards are listed by bay (BOARDS); end walls got gates, lean-tos, lookouts, tanks, perched containers.
- **Decks**: `timber` is one run of wood cut into boards by `pave`; the snow map also says where wheels keep the decks clear.
- **Also fixed**: two collapsed folds in the south-west drift, a dark dotted hem round the lakes and drifts, the tunnel's jumbled
  arch stones, the dimples' repeat, denser glitter than wanted.
- **Cost**, tools/perfab.ts, 4 players HIGH, GPU ms a frame, before all Tundra work (4d712b1, own server) > now: 1080p 6.44 > 6.40 (earlier
  runs 6.60 > 6.57, 6.74 > 6.74, 6.80 > 6.81); double scale 11.09 > 10.92. By view: about 0.12 less in the one, 0.06 to 0.14 more in
  the other, where a player is on the arch. A dev server that was reset under its feet read 1 ms too fast: restart it first.
