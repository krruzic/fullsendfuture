# quality2-plaza

Owner: the PLAZA agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after: runs/quality2/plaza/sheet.jpg.

- 2026-12-23 QUALITY2-PLAZA.
  - **The civic deck** (`plazaDeck()` in src/sim/arenas/battle.ts; docs/arenas.md "6. Plaza" has the plan): sunken
    court (x -20..20, z 12..36, 2 m down, a ramp on each side, rocket on its floor), planted seat walls on three of
    its corner blocks and the armillary (`armillary()`: three tilted lathe rings on a drum; its lit core is a lamp
    drawn by plazaDress) on the fourth, a pavilion on four columns over the east lane, two long planters on the west
    lane, the fountain (moved to -26, 0) and a paved mound (r 7.5, 1.2 m) on the spine, a pergola in two wings over
    the south lane with seat walls in alternate bays. Collision is what is drawn (boxes, ramps, polys, lathes).
    The north half is built from slabs round the court; the court's ramp wedges start 1.2 m down inside the floor
    block (an underside flush with the floor's top read as a cavity to flowcheck).
  - **Checks**: flowcheck = master's list (8 nose-first corners, the tower roof, 1 pinch; no trap, no stranded);
    hitbox: every new piece 0.00 over / pen; pickups: rocket ground 3 / 3 in 6 s, nothing else changed; pickupmap:
    closest pair 31.5 m, spawn to item 30.4 m at least; bots2 60 s x 2: 6.1 s stuck a bot-minute, nothing on the deck
    over 3 s but one 4 s nose-on-wall at the court's south ramp; `pnpm soak wings plaza`: the canopy's repair reached.
  - **Light** (tools/plazalights.py; fittings in src/view/plazaDress.ts "deck"): step lights and ramp-foot markers in
    the court, pavilion downlights, a strip under each pergola beam, the armillary's core, markers round the mound,
    bed uplights; the readability items in decisions.md. tools/light2.ts: 22 of 572 spots under target on the full bake
    (3.8 %; the mood pass left 9 %), median of medians 44. What is left: views straight at the north / south walls
    from the spawns there (5 each, p10 5), a few across the court's floor at its ramps, singles in the lots.
  - **Materials**: one fal sheet (runs/gen/plaza_w1.png -> `cladding`, `stained`, `cast`, `hedge` through
    tools/antitile_tex.py); the old jointed `wall` tile is gone (it was what the stochastic blend smeared
    diagonally). Shader: `blend` with a negative amount = an upright weathered state of a wall (arenaView.ts).
  - **Judged good and left**: the tunnel, the car park's decks and ceilings, both lots and their cars, the dock, the
    floor's paving plan and decals, the canopy, the sky, the galleria / skybridge / campus / boulevard / traffic from
    the floor, the deck, the roofs, the air and the orbit (nothing black, flat or floating found), the fountain and
    the wall planters (both were already the generated models of the props pass, not the old prims).
  - **fal**: $0.42 ("quality2-plaza:" rows: $0.14 for the sheet, and two earlier calls whose results were lost
    because runs/gen did not exist in the new worktree: tools/fal.ts writes the image before it logs, so those two
    rows are entered by hand with an estimated cost).
  - **Left / flags**: no trees on the deck (the planted corners are hedges: a tree wants a model in an atlas Plaza
    can draw, the shared props atlas was being rebuilt by others); the pergola's column shafts show the shared
    concrete's form lines as stripes under the strips; coplanar seams between the deck's slabs read as fine dark
    joints round the court (they sit on the paving grid); phones not measured. tools/fal.ts now
    creates the output directory before the paid call.
- Tools: tools/plazashots.ts has the deck's cameras (deckCourtN, deckCourtIn, deckPergola, deckPavilion, deckArm,
  deckMound, deckHigh, deckHigh2).
- 2026-12-23 QUALITY2-PLAZA-B (owner: no brickwork on Plaza). The red-brown "brick" under the pergola was the
  anti-tiling pass's `setts` layer, which pass 2 had laid there (and it already lay round the fountain and on the
  tower's drive). No floor draws setts now: the pergola's lane is the 1 m granite paver, the fountain's surround and
  the tower's drive the basalt paver (data/textures.json `zones`; the layer stays in the sheet, unused). Column
  shafts on Plaza are lathes in the cast concrete (a cylinder's facets were a lightmap chart each, 1.2 texels wide:
  the stripes). The deck's body is a grid of blocks sharing whole top edges and has one fascia round the whole deck
  (the dark joints round the court were outer-edge shading where blocks met part-way; the line along the tunnel's
  edges was each half's own fascia lip). flowcheck unchanged, hitbox 0.00 on the columns. Full bake, loop + poster.
