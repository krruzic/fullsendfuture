# antitile

Owner: the anti-tiling / surface agent (all arenas). Before / after: runs/antitile/sheet.jpg (main tree; pairs: Plaza
deck view, Plaza ramp, then one per arena). Review stills: `tools/tileshots.ts <arena|all> <tag> [--cam=name:x,y,z:atx,aty,atz[:fov]]`.

- 2026-12-23. Visual only (no geometry, collision, pickups, spawns). fal: $1.14 ("antitile:" rows, 8 sheets; the first
  anti_a sheet with a reference image came out jointed and was regenerated text-only).
- **Shader (arenaView.ts), all opt-in per layer / arena in data/textures.json:**
  - `pave: [w, h, bond, joint]`: the layer is a JOINTLESS material; the shader draws the joints on the world grid and
    gives each tile its own window of the material (random offset, quarter turns), tint, sheen and tilt, one in twenty
    newer / damper, dirt in the joints by world noise. Negative h = never turned (plate with a grain).
  - `bomb: "hex"`: stochastic triangle-lattice sampling (three weighted samples, random offset and turn) for
    unstructured ground. Phones (`LITE_PROPS`) fall back to the old two-sample blend.
  - `bomb: "u"`: the grain-preserving second sample along u (grooved ramp).
  - `blend: [[layer, amount], ...]`: up to two other states of the same ground in macro patches (world noise).
  - `zones` (arena): a paving plan, up to 24 rects with a height range and layer; later entries win.
  - `decals` (arena; src/view/floorDecals.ts): stains, tyre marks, scorches, damp, grit from one 4x4 atlas
    (public/textures/stains.webp), seeded scatter on flat tops, skid marks gathered at ramp feet, pads and spawns;
    one multiplied draw; phones place half.
- **Sources**: `tools/antitile_tex.py` cuts runs/gen/anti__.png and plaza_p_.png into assets/textures (seamless; regular
  patterns cropped to whole periods; some matched to the mean colour of the layer they replace), then
  `tools/textures.py --pack <arena>`. The raw sheets are in this worktree's runs/gen: copied to the main tree's
  runs/gen at the end.
- **Per arena:**
  - Plaza: new granite paver (1 m, `pave`), basalt bands every 20 m and at the deck's foot, asphalt on the tunnel
    road and both lots (hex), setts on the tower's drive and round the fountain / plinth, sealed concrete on the car
    park's levels and the tower roof (6 m pours), grooved-concrete ramps, tactile stud strips at the ramps, trench
    drains at the tunnel mouths, travertine deck as 1 m pavers; the wall's dado is the basalt. Decals.
  - Stadium: the infield is packed clay (hex) with churned dirt and mud in patches (was one asphalt stamp with the same
    yellow smear and skid every 6 m); plate decks as staggered sheets. Decals (skids, doughnuts, mud).
  - Melee: sealed sea-green floor in 6 m pours with worn-through patches (blend); chequer plate as staggered sheets.
  - Tundra: packed driven snow (hex) with powder drifts in patches (blend), powder on tops (hex); grating as panels.
  - Atomic: poured concrete in 4 m slabs (`pave`); grating as panels; yard asphalt / gravel / scrub hex. Decals.
  - Downtown: street asphalt (hex) with patch repairs (blend). Decals (light).
  - Road Kill: yard asphalt (hex) with patch repairs; roofs hex. Decals.
  - HIRISE: decks are sealed concrete in 7.5 m pours (`pave`), the roof mastic asphalt (hex) with patches. Decals.
  - Dungeon: flagstones and coursed walls left as masonry; rock hex; a few damp / scorch decals.
- Perf (tools/perf.ts all on the build, 4 players 1080p): 349-501 fps (stadium 412, melee 445, tundra 401, atomic
  501, downtown 349, plaza 407, roadkill 391, dungeon 414, hirise 373); the brief's before range was 358-507. No
  per-arena before run was taken on this machine state, so per-arena deltas are not measured.
- Full CPU bakes: all but Dungeon (its albedo is unchanged). Loops + posters re-recorded for the same eight.
- **Left / not done**: walls (Plaza's perimeter concrete, Stadium's yellow planks, Atomic's panels, Road Kill's wall,
  HIRISE's board-marked concrete) keep their one layer with the existing macro variation: no new wall materials or
  drips below fixtures; Road Kill's deck `lanes` / `edgeline` and Downtown's `centreline` still tile (painted lines
  in the texture); Downtown setts and pavements untouched; texel density on odd ramp faces not audited; the plazaDress
  paint's joint mask still assumes a 1 m grid (matches the new pavers; not the asphalt lots); phones not measured on
  a device; decals are a fixed scatter, not driven by real driving lines.
