# Lighting mood pass (one agent per map)

Owner, 2026-12-23: "They're all bright now and it's good you can see well, but it's just globally lit; they have no
vibes and no mood. Dungeon is closest to having vibes and mood but it's too green."

## The job

Give your map its own lighting character. Same art direction, same geometry, same materials: this pass is light only.

- A clear **key**: where the main light comes from, its colour, and shadows that show it (long floodlight shadows, a
  low sun through a flyover, moonlight, tube pools).
- **Contrast**: pools of light and real shade between them, instead of even light everywhere. Shade is coloured
  (cool against a warm key or the reverse), never black.
- **Motivated colour accents**: every coloured light comes from something you can see (neon, a core glow, beacons,
  windows, a pool, crystals, signage). No light from nowhere; fixtures exist for most lamps now (the polish agents
  added them: read your map's docs/handoff/polish-<map>.md).
- **Air**: haze, light cones / shafts, fog colour and depth, glow around bright sources, where they fit the place.
- **Grade**: per-map exposure, tone and colour grade that support the mood. Cars must still read with their true
  paint colours (docs/decisions.md "Car look").

## The limit that matters

It must stay readable to drive. The owner complained before that Road Kill and Tundra's river were too dark to see
("the vibes are good but it's hard to see in some places: way too moody"). Mood comes from direction, colour and
contrast, not from turning the lights down. Ramps, edges, walls, obstacles, pickups and other cars must be visible
from the chase cam everywhere a car can go. One run of `tools/light2.ts <map>` at the end as a sanity check (it's
fast now); a few spots under target in deliberate shade are fine if shapes still read, large dark areas are not.

## How to work

- Own worktree (`tools/agent-worktree.sh new mood-<map>`), `pnpm bake <map> --draft` while iterating (10-45 s on the
  GPU), a full bake at the end, `pnpm check --release` must pass.
- Work freely: look, change, look again. No approval gates, tables or clip sets. Compare against the other maps'
  current look so the nine end up clearly different from each other.
- Edit only your own map's blocks in shared data (data/lights.json, data/render.json / themes, data/textures.json),
  and keep shared shader changes additive and opt-in per arena: eight other agents are doing the same.
- Real-time lights are expensive in 4-player split: prefer the bake, emissive fixtures, light cones (sprites), fog and
  the grade. One perf look at the end; keep 60 fps and give phones a lighter version of anything heavy.
- Finish: full bake, re-record the arena-select loop + poster, `finish` (rebase, check, merge), a short note in
  docs/handoff/mood-<map>.md, ONE before/after sheet at runs/mood/<map>/sheet.jpg in the main tree (same cameras
  before and after, including a 4-player frame).
