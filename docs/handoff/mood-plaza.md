# mood-plaza

Owner: the PLAZA lighting-mood agent (docs/handoff/lighting-mood.md). Before / after: runs/mood/plaza/sheet.jpg.

- 2026-12-23 MOOD-PLAZA. **Blue hour in a civic square**: the sky is the key (deep blue from above, a teal last
  light low in the west that also bakes as a soft wash from that side: the west wall, the deck and the tower throw
  long soft shade), and the architecture is lit like architecture, warm against it.
  - **Warm (2700 K, `#ffc27a`)**: a recessed strip under the deck's coping all the way round (56 small baked lamps,
    scallops down the deck's sides and onto the paving); an in-ground uplight in every bay of the north and south
    walls (arches of light up the granite: the boundary reads from anywhere); the tower's lobby under the canopy, its
    west glass spilling on the paving, an uplight at each column; the four deck posts.
  - **Amber (`#ffb060`)**: the tunnel, the one saturated place, seen glowing from both ends of the square.
  - **Aqua (`#40dcff`)**: six lights under the fountain's water and moving caustics on the deck round it (one
    additive quad, plazaDress.ts `caustics`).
  - **Clean white (`#eef3ff`)**: the coping floodlights are now real spots from their heads (they were floating
    40 kW points): distinct pools on the lots with blue shade between; pole lamps, wall packs (one added, west z -60).
  - **Car park**: cooler tubes (`#c4dcff`).
  - **Air / grade**: dusk sky (blue zenith, teal horizon west, broken blue cloud, a few stars), blue fog a little
    denser, blue lift, warm gain, saturation 1.0 (was 0.85), blue readability fill 0.9; cars get a warm rim. Soft
    cones under the pole lamps and from the floods (kit `cones` got an optional `lean`). Surroundings re-keyed blue.
- **Where things live**: the whole baked plan is `tools/plazalights.py` (rewrites only Plaza's block of
  data/lights.json; run it, then `pnpm bake plaza --draft`). Fixtures are drawn from that data by
  src/view/plazaDress.ts (strip, uplight lenses, glows, cones, caustics); `DECK_STRIPS` is duplicated in both: keep
  them in step. Pole lamp colours / powers are in `plaza()` (battle.ts). Grade and sky: themes.ts `plaza`.
- **Readability** (tools/light2.ts): 53 of 576 spots under target (9%; it was 8% before the pass), median of medians
  46. The misses are views straight at the upper perimeter wall / dado in the car park's back corners and the south
  wall between uplights: shapes read, nothing is black (blue fill).
- **Perf**: +3 draws (glow sprites, caustics, cones), nothing per-light at runtime; 4 views at 1080p hold the 60 fps
  cap (2.6 ms CPU). No phone branch needed. No fal spend.
- **Left / flags**: the tower's lit rooms are the shared cool-white OfficeHi windows while their spill is warm; the
  galleria is outside the 16 m wall so it cannot light the paving (only its own frontage glows); the flood shafts
  are barely visible (kept subtle on purpose); the deck's top is the calmest area (sky + four warm posts + fountain).
- Tools: `tools/plazamood.ts <tag>` (fixed cameras + a 4-player frame into runs/mood/plaza/<tag>/), `... sheet
  <before> <after>`.
