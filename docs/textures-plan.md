# Real textures pass: plan

Goal: replace the procedural "Tron" grid look with painted, late-90s Rush 2049-style textures (Atari Games arcade
art rendered modern: hand-painted, slightly grimy, saturated, readable at speed), each arena with its OWN identity
and signature materials. Only generic trims (hazard stripes, kerbs), plain steel, glass and the boost-pad chevrons
are shared. Plus ~24 made-up sponsor brands as billboard ads placed in every arena.

## What Rush's arenas look like (ROM stills, `ref/rom/NOTES.md`)

Stadium: olive-yellow walls with an orange glow strip at the foot, dark asphalt floor, grandstands all round, white
trusses on hazard-banded pillars. Melee: teal floors, blue glowing pools, riveted teal metal, hazard stripes.
Tundra: pale icy floor, lattice skylights, dark panel blocks with cyan windows, red/white barriers. Atomic: mottled
floors, round emblems, white concrete with green louvres, domes, pink/green neon. Downtown: asphalt with yellow
centre lines, brick buildings. Plaza: concrete, fountain pool, blue neon canopy, tunnel. Road Kill: night streets,
brick warehouses. Factory: dark, mossy stone, green glowing blocks.

The owner's brief per arena (below) wins where it differs; Rush's cues are kept where they fit (Stadium's orange
foot glow and yellow walls, Melee's teal + blue pools, Tundra's red/white barriers, Atomic's green glow).

## Generation (fal, Nano Banana 3, tools/fal.ts; every call in SPEND.md)

- `google/nano-banana-3/edit` with 2-3 public Rush screenshots from `ref/screens/` as style references (ROM stills
  are NOT sent anywhere: clean room; they only guided the prompts), `google/nano-banana-3` for brand logos.
- Price: token-billed; a 4K image is ~3,780 output tokens = ~$0.133 + input/thinking (~$0.01); 2K ~$0.06, 1K ~$0.04.
  `thinking_level: minimal`. Transparent output: `background: transparent` gives a true RGBA PNG (used for logos and
  ad sheets). Seamless tiling: no option; fixed in PIL.
- Sheets: one 4K 1:1 call = a 2x2 sheet of four 2048 px swatches (cut, made seamless, downsized to 1024). Two sheets
  per arena (A: ground surfaces; B: walls / structures) = 8 materials for ~$0.30; budget ~$2-3 per arena allows
  re-rolls. Shared sheet(s) ~$0.5. Ads: 8 sheets of 3 brands x (wide, square, tall) + 2 logo sheets, ~$2.
- Processing (`tools/textures.py`): cut by gutters, seamless by offset + feathered blend (checked by a wrap-seam
  metric), 1024 px; normal from blurred luminance (Sobel), roughness from luminance / a per-material base, emissive
  mask from per-material colour rules (lit windows, coolant, light panels); packed as KTX2 2D-array textures with
  mipmaps (albedo+emissive mask: ETC1S RGBA; normal+roughness: UASTC 512 px), billboard atlas UASTC.
- Texture memory on the 3400G (BC7 after transcoding, 1 B/px): per arena ~11 MB albedo + ~3 MB normals, shared
  ~6 MB, ad atlas ~21 MB: ~40 MB. Only the current arena's arrays are loaded.

## Rendering

- One arena draw stays one draw: the shader samples a per-arena albedo array and normal array (+ the shared
  array) by material id: per Mat a top layer, a side layer, an optional bottom-band layer (shopfronts under glass,
  kerbs), metres per repeat, emissive strength. Walls map v from the wall foot so trims line up with the ground.
  Ceilings (faces pointing down) get the arena's ceiling layer (light panels in tunnels / the factory roof).
- Neon only where Rush has it: wall-foot glow strips per theme (Stadium orange, Melee cyan, Tundra orange on sandy
  walls, Atomic green, Downtown / Road Kill none, Plaza amber in the tunnel, Factory sodium).
- Lighting goes from blue-night Lambert to a more neutral night key so the textures read; sky and skyline stay.

## Arenas

| arena | floor | walls | decks / ramps | structures | specials |
| --- | --- | --- | --- | --- | --- |
| Stadium | rubberised asphalt, olive wear | yellow painted stadium wall panels | red rubber track decks, steel ramp plates | hazard-banded steel, concrete bunker | grandstand ring with crowd, floodlight towers, orange foot glow |
| Melee | teal polished concrete tiles | sandy brick courtyard walls | teal checker plate | riveted teal steel | blue glowing pool tiles, cyan foot glow |
| Tundra | packed snow / ice over concrete | snow-crusted concrete | frosted steel grating, icy ramps | frosted metal with cyan windows | clear cracked ice river and lakes, red/white barriers |
| Atomic | lead-grey concrete slabs | grey concrete with hazard-yellow steel bands | hazard-yellow steel plating | yellow steel, white concrete with green louvres | green glowing coolant pool, green foot glow |
| Downtown | asphalt streets | brick / stone building walls | concrete sidewalk pavers, asphalt ramps with yellow lines | glass towers (lit windows) over shopfronts | kerbs |
| Plaza | polished granite tiles | polished stone cladding | travertine tiles, stone ramps | concrete car park | fountain water, planters, lit tunnel (move the tunnel spawn) |
| Road Kill | worn highway asphalt | concrete sound walls | highway deck with lane markings | brick warehouses | rusted guardrail band on deck edges, billboards on poles |
| Factory | oil-stained concrete | corrugated metal | diamond-plate steel | rusted girders | sodium light roof, crane rails, conveyor along a wall |

Shared: boost pad chevrons (green arrows on dark steel, emissive mask), hazard stripe trim, plain brushed steel,
dark glass.

## Billboards

~24 made-up, mostly car-related brands (tyres, oils, plugs, energy drinks, parts, insurance, fuel, future car
makers) listed in brands.md; never real brands or marks. Each: a logo + ads in wide (4:1), square and tall (1:3)
layouts, late-90s / 2049 arcade ad style. Placed generously per arena: grandstand bands (Stadium), rooftop frames
(Downtown, Road Kill), poles behind the walls (Road Kill), wall panels (all), some lit (emissive). One atlas, one
draw for the boards, one for their frames / poles.

## Checks

Screenshots of every arena (1p and 4-way split) beside the ROM stills, camera views never all red / all dark, boost
pads and ramps readable, 4-player fps on the dev box (aim 60) and texture memory noted for the 3400G.
