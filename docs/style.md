# Style guide: late-90s Rush 2049 / Atari Games arcade, rendered modern

References: `ref/screens/` (not in git; sources in `ref/screens/SOURCES.md`): N64 stunt arenas (night sky, sponsor
band, glossy blue floor with glowing tiles), 2- and 4-player battle (teal floors, sandy brick, cyan neon wall feet,
green/yellow chevrons, metal structures with glowing panels), the LCD HUD and the blue tech menus.

## The look (rules since the look pass; ROM stills in `ref/rom/` are the reference for every arena)

- **Dark first.** Arenas are dim and moody: mostly unlit floors, light coming from _sources you can see_ (strip
  lights at wall feet, ceiling strips, skylights, lamps, glowing blocks, windows) in pools, deep shadow between, a
  dim coloured sky fill. Never flat, even, bright light: it shows every texture at full strength.
- **Light is baked.** `data/lights.json` per arena (sky, moon, wall-foot strips, lamps, spots, area lights, glowing
  materials) -> `pnpm bake <arena>` (Blender Cycles, headless: direct + 3 bounces, no albedo) -> `public/light/`
  (in layers mixed by the hour where the arena has a day and a night: docs/handoff/daynight.md).
  Charts are recomputed from the collision triangles (`src/view/lightmapUV.ts`), so only the image ships; a geometry
  change makes the bake stale (it is ignored, flat fallback) until rebaked. Runtime light on top is cheap and
  dynamic only: car headlights, pickup glows, explosion flashes (`src/view/arenaLights.ts`). No shadow maps.
- **Every visible light has a source and every source lights something**: the emissive strip / panel in the shader
  and its baked light come from the same place (foot strips, Melee's roof strips, Tundra's skylight banks, Dungeon's
  green blocks).
- **Cars read**: each car gets the baked light under it (eased) plus a floor, and a rim light in the arena's tint;
  clear-coat paint (metallic flake on silver / gunmetal) reflecting a cheap environment made from the arena's theme,
  the paint pre-saturated against the grade so the colour survives it (src/view/carPaint.ts).
- **Grade** (`src/view/themes.ts`): exposure into a filmic (ACES fit) curve, saturation a little under 1, coloured
  shadows (lift) and highlights (gain) per arena; bloom only on what is really bright.
- **No visible tiling**: texture sizes are real-world (bricks ~1.4 m a texture), every layer gets world-space macro
  variation (brightness, dirt blotches, roughness) from `src/view/noise.ts`; stochastic layers (asphalt, concrete,
  snow, stone: `bomb` in data/textures.json) blend a rotated second sample by noise; grime darkens wall feet and
  streaks down from wall tops; outer edges wear; trims break up big faces (`cap`: a band along wall tops; `edge`:
  a strip along the outer edges of decks / tops; `base`: a band at wall feet); floor decals (oil, tyre marks, damp,
  scorches, manholes, drains; `src/view/floorDecals.ts`) are multiplied in, so they sit in the baked light.
- **What lies on a floor says what it is**: no soft dark blob. Oil has a wet middle, a film of colours and the line it
  dried back from; damp is darker with an edge; a scorch has rays; a cover is square to the place and made of iron.
- **Painted lines are sharp where they are whole** (`src/view/paint.ts`: measured in metres, not drawn in a picture) and
  worn by pattern: chips, thin patches where tyres run, cracks. Never noise by the pixel, never blur.
- **Palette per arena from its ROM still**; neon and signage are accents: the Stadium keeps one sponsor band over its
  walls (dim, printed), the city arenas a few rooftop frames / highway boards, the rest a handful of wall panels.

| arena (Rush)   | floor                                | walls                                                                 | light                                                                                                                                                                                                                                                                             | sky / grade                                                                                      |
| -------------- | ------------------------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Stadium (B1)   | dark asphalt, olive patches          | olive-yellow panels, steel cap                                        | cool-white floodlight key from the two north towers (long shadows, pools where beams cross), warm sodium shade, orange strip at every outer wall foot, slow coloured spill off the video screens                                                                                  | dark night, lit haze, shafts; neutral-cool gain, blue lift                                       |
| Melee (B2)     | teal tiles                           | teal riveted steel, hazard cap                                        | night shift: white pools under every other high-bay, sodium under the mezzanines, cyan foot strips and pool, moon / apron light through skylights and door                                                                                                                        | indoor: dark roof, steel-blue shade and lift                                                     |
| Tundra (B3)    | pale grey-blue ice / snow            | dark panel blocks with cyan windows, red / white barriers             | a low moon in the west-north-west as the key, white luminaire banks pooling under the long walls, amber sodium lamps along the river banks and round the station, ice glowing cyan from within                                                                                    | polar night: aurora in the north filling the shade, neutral moonlit snow against blue-teal shade |
| Atomic (B4)    | mottled olive / blue                 | ornate grey concrete                                                  | moonlight (blue shade, long shadows), twelve sodium floods on the yard wall with amber markers between, the shaft's green-cyan glow in the middle, red beacons on the coping                                                                                                      | moonlit night, blue lift, warm gain                                                              |
| Downtown (B5)  | grey streets, damp                   | brick, glass towers, shops                                            | last sun from the west, each shop's sign colour on the pavement, sodium lamps, cool garage tubes, the LED wall                                                                                                                                                                    | ember-to-blue dusk, blue lift, warm gain                                                         |
| Plaza (B6)     | dark granite                         | dark stone / concrete                                                 | warm deck strip, uplit walls and tower lobby, amber tunnel, aqua fountain, white flood pools                                                                                                                                                                                      | blue hour: blue sky as the key, teal west, blue lift                                             |
| Road Kill (B7) | purple-brown streets                 | concrete, brick warehouses                                            | a low pale-gold sun (long shadows, shafts under the decks), blue-violet shade, lamp colour by place (sodium under the viaduct, mint-white tubes under the flyover, cool white depot, warm white north side), the white station, the refinery flares flickering on what faces them | sunset: gold to violet dusk sky, blue lift                                                       |
| Dungeon (B8)   | dark slate flagstones, moss, puddles | mossy ashlar, carved frieze cap, violet banners, bedrock in the chasm | candle-gold chandelier pools, amber lanterns, violet lanterns and guardian crystals, ice-blue runes at wall feet and the chasm lip, green only out of the chasm                                                                                                                   | dark coffered vault, cool blue shade, warm gain                                                  |

## HUD (FSF LIVE broadcast, 2026-12-21; src/app/hud.ts, hudKit.ts, rulesHud.ts; per view, sized from the view height)

The match HUD speaks the front end's language (hard flat slabs, Big Shoulders numerals, Archivo names, JetBrains
Mono data, black / white / the arena's accent) and keeps Rush's information. The essentials are big and still in the
corners, away from the car; everything transient slides in and out like a lower-third.

- **Unit**: k = 1% of the view's height (0.72% for one player: the view is twice as tall), capped by the width. 2
  players are stacked, 3-4 in quadrants; the empty 3-player quarter is THE TABLE.
- **Small text**: Big Shoulders at 6.1 k (24 px capitals in a quarter of a 1080p screen), nothing smaller: read from a
  couch. A thing is said once, in one place; what a picture or an effect on the car says has no words.
- **Driver plate**, bottom outer corner (left views left, right views mirrored): the P-number on the player's colour,
  the shape + name over a 10-segment health bar of the car's own max (green, amber <= 50%, flashing red <= 25%, a blue
  frame with a shield), the boost as a thin bar along its foot (white while it charges, orange and lit when ready), then the weapon as a flat pictogram in its pickup's
  colour, larger than its box and cut off by it, with the ammo as a big numeral at the right (amber at <= 2, a drawn ∞
  when unlimited). The WRECKED card uses the same pictograms cropped, the kill feed whole (public/icons/glyphs). No hp number, no weapon name.
- **Gauge**, beside the plate on its inner side (same height): the speed as a big numeral with MPH, over a tach drawn as a
  rising white ramp, so it is never taken for the health bar. Manual boxes add the gear tile: it and the tach are the
  shift light (green, amber, red + up arrow = shift, fast red flash = limiter, blue + down arrow = bogging, a green
  frame flash after a clean upshift).
- **Score tile**, top outer corner (top right for 1-2 players): the points as a big ink numeral on white with the
  player's colour edge, the place (=1ST on a tie; LIVES in Last Car Standing); Gun Game's ladder as pips under it; it
  flashes in the accent when it changes.
- **Scorebug**, one for the screen where the views meet (top centre with one player): the clock on a white slab (red near
  the end / overtime), FIRST TO n, everyone's score by shape; the roulette's rule and its seconds under it. The game's
  name and the rules are the opening's match card, the loading card's and the pause's (src/ui/ruleList.ts).
- **Kill feed**: under the scorebug (3-4 players), the top view's bottom right (2), top left (1): two lines at most,
  3.5 s, as a sentence: KRIS WRECKED ZED, MAXINE HIT BY A METEOR, ZED IS OUT.
- **Mode strap**, top centre of the view: YOU'RE IT / CHASE, the hill, YOU HAVE THE BOMB with the fuse, lava, the
  ring, in the mode's colour, with a progress bar where there is one.
- **Lower-third** above the plate: the driver's own kill (white slab, a bar in the accent), 1.8 s.
- **Rivals**: a chevron in their colour + shape / name chip over each car in view, the shape alone far off (IT /
  JUGGERNAUT / BOMB above it); off screen, an arrow at the view's edge (kept above the plate band) with the shape; the
  hill too. None while the driver is wrecked.
- **Damage**: red arcs round the middle of the view toward the attacker, turning with the camera, ~1 s.
- **WRECKED** card mid-view: over it, in red, BY and the killer's shape and name (or HIT BY A METEOR, CRASHED OUT), the
  weapon's picture large at the left (in words where there is none: CHAIN REACTION), BACK IN n.n under it with a draining
  red line. **FULL TIME** card (YOU WIN on white with the accent, NAME WINS on the slab).
- **Colour-blind safe**: every player colour also carries a shape (P1 circle, P2 triangle, P3 square, P4 diamond;
  per team in team games).
- **Touch** (a phone, one view; decisions.md "Mobile play"): the bottom corners are the thumbs', so the plate sits top
  left with the gauge under it, the score tile top right beside PAUSE, the scorebug between, the lower-third
  beside the gauge, the kill feed under the score tile, on a unit of 0.95% of the height, inside the safe area. The
  on-screen controls are the HUD's own material: flat translucent ink discs with a hairline ring, Big Shoulders
  labels, white when pressed, the corner button (FIRE; GAS on CLASSIC) ringed in the accent; the stick's rim lights in
  the accent with the gas and in red with the brake.
- **Cheap**: every text / panel is rasterised once into one 2048 atlas canvas and blitted; numbers that tick (clock,
  ammo, hp, countdowns) are composed from cached digits. `tools/hudperf.ts` measures it, `tools/hudshots.ts` shoots
  every state (runs/hud2/).

## Brand: FULL SEND FUTURE, its channel FSF LIVE (2026-12-21; was RUSH BATTLE / RBN, the Rush Battle Network)

- **Wordmark** (public/ui2/logo.svg, site/img/logo.svg): FULL SEND in graphic white, Big Shoulders Display 900
  slanted 11 degrees forward, a thin rising speed cut through it with a spike out past the F and the D; under it
  FUTURE in ink, Archivo 900 expanded and widely tracked, on a signal-orange tab that ends in an arrow point plus a
  chevron (a lower-third pointing forward). On a light or accent field FULL SEND turns ink (the tab stays orange).
- **Mark** (public/ui2/mark.svg, public/favicon.svg, site/img/mark.svg, the site's PNG icons): FSF in ink, same
  slant, on an orange plate skewed forward. The network bug is FSF (orange square) | LIVE / FULL SEND FUTURE.
- Designed with Nano Banana 3 (two direction sheets, runs/brand/sheet1.png, sheet2.png: direction A of round 2),
  then rebuilt as vector from the game's own fonts by `python3 tools/brand.py` (glyph outlines, no font needed), so
  it is sharp at every size and matches the menus' type exactly. Flat colour only: no chrome, bevel, glow or gradient.

## Menus (src/ui): FSF LIVE, Full Send Future's channel (the owner's pick of the three directions, 2026-12-21)

- **Idea**: the front end is the live TV broadcast of tonight's battle on our own channel. Title = the cold open over
  the live attract battle (LIVE bug, timecode, "on screen now"); main menu = tonight's rundown; options = the set-up
  desk; arena select = tonight's venue; car select = driver introductions with a tale of the tape; loading = coming
  up; results = full time. A paddock ticker crawls our made-up sponsors (brands.md) along the bottom; the network bug
  (FSF | LIVE | segment) sits top left.
- **Type** (all OFL, assets/fonts, woff2 Latin subsets): Big Shoulders Display 800-900 for headlines and numerals,
  Archivo (expanded for labels / kickers) and JetBrains Mono for data, timecodes, kickers. One huge condensed
  headline per screen; mono data in small caps.
- **Colour**: studio black #0a0b0f, graphic white #f2efe8, signal orange #ff5b14 (the logo's: the network's own
  colour, on the title / rundown / options / credits), on-air red only for LIVE. **Each arena owns an accent**
  (src/ui/identity.ts: Stadium orange, Melee teal, Tundra ice, Atomic acid lime, Downtown pink, Plaza yellow, Road
  Kill red, Dungeon violet): it floods the venue field and the loading card, colours the selection bars, wipes and
  kickers from the arena select on, and the match HUD's callouts (Hud.accent). Players keep their HUD colours.
- **The big moments** (from the C direction): huge numerals where they matter (the arena number on the venue field
  and the loading card, the P-numbers on the car select, the winner's 1), flat colour fields (the venue, coming up,
  the winner's colour behind the full-time hero), registration marks and hairline grids on the studio backdrop.
- **Materials**: hard flat slabs, hairline rules, no bevels, no glow, no screen filters. The selected row is a white
  slab that wipes in from the left with the accent bar beside it. The logo is vector (public/ui2/logo.svg, "Brand"
  above), so it is crisp at 4K.
- **3D**: the cars on the car select and the full-time hero are live on a studio stage (src/ui/stage3d.ts: softbox /
  strip-light reflections in the clear coat, a warm key, a cool fill, a white kicker, accent lights from behind, a
  gloss floor with the car's reflection and the player's colour pooled round it, neutral tone mapping); the venue window
  shows a pre-rendered loop of the arena with CPU cars fighting (tools/arenaloops.ts; building an arena live hitched
  1-3 s); title / rundown / options / credits sit over the live
  attract battle.
- **Motion**: broadcast transitions, snappy (all CSS, compositor-friendly): a skewed slab in the accent with a white
  edge sweeps across on every screen change (0.42 s) and each block wipes in from the left behind it (clip-path,
  staggered 40 ms); the selection slab wipes in (0.14 s); changing arena sweeps the new colour across the field and
  the number rises; the ticker crawls at ~95 px/s; the LIVE dot blinks.
- **Layout**: a 1920 x 1080 stage zoomed to the screen (CSS zoom: text and lines are laid out at the final size, so
  crisp at 4K). Squint test: every label reads at 25% of a 1080p screenshot (`UIOUT=ui2 node --experimental-
transform-types tools/uishots.ts 1080`, `python3 tools/uisquint.py 1080 ui2`).
- **The venue map** (src/ui/venueMap.ts, venueSheets.ts, venues.ts): the right of the arena card's panel, beside the ink band with
  its number, name, line and chips. Calgary's real streets as a flat drawing tilted 16 degrees: the arena's colour as the ground,
  black roads by weight (freeways, arterials, streets, homes at half strength), cream rivers, contours for Tundra. The chosen arena's
  plan is the only plan on the screen at that size; others in the frame are thin outlines. Changing arena slides the map in
  0.4 to 0.7 s, backing off for the far ones; the ground's colour fades on the way. No buildings, no labels but the arenas' own.
  A phone has none. The plans are drawn from the arenas: `pnpm glyphs` after an arena change (test/venuemap.ts says when).
- **On a phone** (src/ui/phone.css; decisions.md "Phone front end"): the same language re-flowed in real CSS px, not
  the zoomed stage: a 48 px header (BACK, the FSF square, the segment), lists that scroll with a finger, the primary
  action a full-width slab in the accent pinned to the bottom, chips (hairline box, white slab when chosen) for
  choices, a square switch for on / off, a ◂ ▸ pair for values; Big Shoulders for names and numerals, mono kickers,
  body text 14 px; every target at least 44 px. The desktop sheets live in the cascade layer `fe` so the phone
  sheet never fights them.
- **Pause** (src/ui/screens/pause.ts, src/ui/pause.css): TIME OUT in the broadcast language, over the frozen battle
  (lightly dimmed, never blurred): a side panel at the left in studio black with the arena's accent edge (the bug
  saying PAUSED, a huge condensed TIME OUT, who paused in their colour / shape / P-number / tag), the white "on air"
  rows (RESUME, RESTART MATCH, CHANGE CARS, CHANGE ARENA, OPTIONS, HOW TO PLAY with that seat's own buttons, QUIT;
  the ones that end the match ask twice), the standings as a lower-third at the right (the game, target or clock,
  scores by shape). Online a red LIVE strip ("the match is still running") and live standings, no restart / change.
  Phones: the same panel in CSS px, 46 px rows.
