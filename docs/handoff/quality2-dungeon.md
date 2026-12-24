# quality2-dungeon

Owner: the Dungeon agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after:
runs/quality2/dungeon/sheet.jpg (main tree; rows in pairs, before over after). Review stills: `tools/dungeonshots.ts <tag> --out=runs/quality2/dungeon`
(it gained the chasm, bridge, arch, orbit and flyer views).

- 2026-12-23 QUALITY2-DUNGEON (docs/decisions.md "Dungeon quality pass 2"). fal: $0 (nothing generated: the arches
  and the bridge are too big for a model atlas to match the hall's tiled stone, about 45 px/m against 400).
- **Judged good, left alone**: the chasm's depths (dressed stone, bedrock ledges, slime, mist, drains), the coffered
  ceiling and its beams, the guardians / chandelier / lantern models, banners and doors, the rune band, the
  colonnades and their lanterns, the gallery's ramps, the bridge's ramps and kickers, the stone hop and its kicker,
  the high beam, every pickup position and spawn, the firelight mood (chandelier pools, amber lanterns), the floor
  and wall materials and decals.
- **Changed**:
  - Arches (`src/sim/arenas/dungeonStone.ts` `arch`, was props.ts): thirteen wedge voussoirs with chamfered joints,
    a keystone, a hood mould, piers with a plinth, chamfered arrises and a moulded impost. Collision: one plain prism
    per stone (ghost) + the piers. The broken one keeps its west haunch; the east pier is a stump with two of its
    stones and chunks at its foot (they collide).
  - The broken bridge (`bridgeHead`): an abutment wall along the chasm's lip under each span (collides: the gap under
    the span was open to the chasm with no kerb; it is a passage shut on the chasm's side now, lit by the rune band on
    its walls), the stub of the fallen arch springing from a corbel on the chasm face with buttresses below, core
    stones sticking out of the break under the kicker's lip, copings and capped end posts on the parapets, a lantern
    on a bracket off each parapet. The old tilted box "arch" and the two boxes in the faces are gone (four chamfered
    stones on the ledges instead).
  - Lamps: chandeliers and violet lanterns pulled up under the beams (lowest point 19.3 m, was 15.6-18). Violet
    lantern light 12000 -> 7000, the guardians' crystals 7000 -> 2600 (the purple floor round them), chandelier spots
    retuned for the height. The hall's shade fill is a little stronger and bluer (themes.ts dungeon: fill 0.34 ->
    0.46, "#5a8ce8"). Two more wall lanterns in the gallery's north corners. The big fixtures are tagged
    (`tag: "big"` on the light) instead of being recognised by their power.
  - Flames flicker more (env/dungeon.ts: +-15% flutter, a sway, now and then a gutter; the glow's size follows).
  - Sponsor panels: none in this hall (billboards.ts ACCENTS dungeon; a printed tyre ad on ashlar did not fit).
  - Layout: the north corner deflectors are 14 m on both levels (flowcheck's four corner issues gone, 20 m/s trap
    cells 54 -> 14); four pillars from the north gallery's railed edge up to the main beams (cover on a bare 156 m
    corridor; the vault stands on something); three pinches opened (a ruined column, a fallen drum and a rune block
    moved 3-5 m); the rune block at -24, -40 moved to -27, -46 (it stood on the line from the south spawn to the
    gatling: a CPU driver nosed into it for 8 s every match).
  - Arena-select orbit (tools/arenaloops.ts): over the chasm's east end at 15.5 m (it flew through a chandelier and
    its cone for half the loop).
- **Checks**: flowcheck clean (was 4 corners, 3 pinches); hitbox: arches over 0.16 / pen 0.24 (hood mould), nothing
  new over tolerance; pickups as before (ram 1 / 3 by the hop, the beam's repair by wing); bots2 60 s x 2: 13.2 ->
  9.2 stuck s / bot-minute; light2 10 / 261 under target (was 13; two of the ten are spots on the new deflectors'
  slopes, the rest views into an arch pier or along the west colonnade's wall).
- **To know / flag**: the ram's stone is still a one-way hop from the south bank (a wider stone did not change the CPU
  drivers' 1 / 3: it is the drive round to the south bank that takes them the minute). The north gallery is only
  reached by the two south ramps (a ramp from the north floor would need the north bank re-planned: not done). The
  passage under each bridge head is 5 m wide and 2.8 m high: the chase camera sits low in it. Pickup positions and
  spawns are unchanged; collision changed (arches, abutments, pillars, deflectors, moved props), so an old build and
  this one desync online.
