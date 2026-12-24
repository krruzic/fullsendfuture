# polish-roadkill

Owner: the Road Kill polish agent (docs/handoff/polish-pass.md). Before / after: runs/polish/roadkill/sheet.jpg.

- 2026-12-23 What changed (visual only: every collision prim is the old one, the new pieces are deco over them):
  - Warehouses (tools/facades.py roadkill): no interiors painted in. Lit windows are obscure glass (the bars kept,
    the room blurred out to a glow); the "open" dock door picture is a second shut roller door with hazard posts.
  - Generated props (tools/rkprops.ts -> tools/blender/roadkill_build.py -> src/sim/arenas/models/roadkill.ts,
    public/models/arena/roadkill.webp): the tanker and the pump islands (greybox -> NB3 -> Tripo); the wrecks are
    HIRISE's saloon / SUV re-packed into the same atlas (an arena draws one model atlas). `modelGain` 0.5.
  - Containers: their own painted side texture (sheet C; layer `container`, tinted per container).
  - Lamps: every baked lamp near a soffit or wall has a body (src/sim/arenas/roadkillDress.ts lampFittings reads
    data/lights.json: bulkheads under the viaduct / flyover, wall packs on the perimeter and warehouse fronts).
    Mat.Glow is a plain lit lens here (data/textures.json `lamp`: additive option in arenaView.ts, other arenas
    unaffected); the canopy has recessed light panels and steel column shoes instead of a glowing brick slab.
    If you move lamps in lights.json the fittings follow.
  - Ground (src/view/roadkillDress.ts, not baked): worn road paint (ring-road centre line, ramp arrows, parking and
    numbered loading bays, forecourt, hatching round the site, STOP / SLOW / FUEL in Big Shoulders), wall-foot dirt
    strips round every block and the perimeter, storm drains (tools/roadkill_tex.py from sheet C).
  - Signs from our fonts: PULSE (brands.md #7) on the canopy fascia, the price board on the station's pole, the
    catwalk board (they were blank glowing brick).
  - Surroundings (src/view/env/roadkill.ts): traffic is vehicles now; freeway decks are a thin slab on girders with
    span joints and a parapet rail; the pole boards on the east side face the arena (a sign bug had them behind the
    west wall facing out).
  - Floor texture 8 m -> 5 m a repeat, ramps' asphalt brought down to the lots' level, deck / pier sides are
    concrete (the guardrail picture was stretched over them).
- **Shared: low-poly traffic** is `src/view/env/traffic.ts` (`traffic(streams, air, time, look)`: one instanced draw of
  saloons / vans / box trucks along straight or arc streams, lamps on the bodies, and the glow Sparks to add to your
  `sparks()` list). Downtown, Plaza, HIRISE: use it instead of bare light streams.
- Left: the perimeter wall's concrete and the flyover's own soffit are as they were; the scaffold and crane are
  still kit pieces (not generated); the refinery and skyline rings unchanged; the sheet's manhole cover is unused
  (the generator scratched letter-like marks into it). Pole billboards' backs are plain dark panels.
- fal: $1.37 (two concept sheets, two meshes, one texture sheet; SPEND.md "polish-roadkill:").
