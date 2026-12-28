# The cars

Thirteen cars, all on the same physics (src/sim/car.ts) with a handful of numbers changed per car in
`data/cars.json` (`tune` overrides `data/tuning.json`'s `car` section: mass, size, wheel positions and radius,
suspension, grip). The feel stays the base car's; the differences are weight, size, ride and a little grip.

| car         | kind                 | frame    | mass | one line                                                                                                     |
| ----------- | -------------------- | -------- | ---- | ------------------------------------------------------------------------------------------------------------ |
| Vortex      | GT racer             | light    | 1150 | Mid-engined wedge with twin turbine intakes and a tall rear wing; quick, planted, a little light.            |
| Brawler     | muscle car           | heavy    | 1450 | Long-nosed V8 bruiser with a blower through the hood and twin fins; rear-drive, loves to slide.              |
| Pip         | compact hatch        | light    | 980  | Tiny hot hatch with a roof-mounted jet pod; turns on a coin, gets shoved around.                             |
| Interceptor | police interceptor   | standard | 1300 | Pursuit sedan with a push bar, light bar and roof spoiler; the all-rounder.                                  |
| Hauler      | pickup               | heavy    | 1550 | Big-cab pickup with a twin-turbo engine standing in the bed; nose-heavy, hits hard, floats on its springs.   |
| Stomper     | monster truck        | heavy    | 1700 | A short monster truck on 1.2 m tyres and long-travel springs; shrugs off landings, slow to turn in.          |
| Glider      | hover wedge          | light    | 1100 | A flat wedge with the wheels tucked inside hover-pod fairings and fins for days; slippery and fast.          |
| Sandstorm   | dune buggy           | light    | 950  | Open roll-cage buggy with a rear fan engine on soft long-travel springs; bounces, slides, never sulks.       |
| Freighter   | van                  | heavy    | 1650 | A slab-sided courier van with a rocket thruster where the back doors were; heavy, stable, a wall on wheels.  |
| Inferno     | hot rod              | standard | 1200 | Chopped hot rod with a chrome V8 and stacks out in the open and fat rear tyres; all torque, light front end. |
| Monarch     | luxury cruiser       | heavy    | 1600 | A long chrome-toothed land yacht with tail fins and a jet nacelle; soft, wide, unstoppable once moving.      |
| Apex        | formula open-wheeler | light    | 900  | Open-wheel formula car with wings at both ends; the grippiest car, stiff and twitchy, fragile in the air.    |
| Cabbie      | taxi                 | standard | 1350 | A boxy future cab with a roof sign and bull bars; tall, sturdy, slower to rotate.                            |

Weight is the main trade: engine force and air drag scale with mass^0.65 and brakes with mass^0.85, so every car
tops out at the same speed, a heavy car (1700 kg) gets to it ~10% slower than the base 1250 kg car and a light one
(900 kg) ~10% quicker, everyone stops in about the same distance, and in a collision the heavy car wins.

On top of that each car has a battle profile (docs/decisions.md "Parts and car profiles"): its own health (85-120),
`bash` (crash / ram damage dealt: push bars, bull bars, chrome teeth), `wheelHold` (the hit that knocks a wheel
off), `wingLift` / `wingControl` (glide and air control) and `iceGrip`, plus a strength and a weakness the car
select prints (`strong` / `weak`). Mass is a battle stat too: knockback taken scales with (1250 / mass)^0.5 and
crash damage splits by each car's share of the hit. The parts (engine, gearbox, tyres, frame; data/parts.json)
multiply on top. Car-to-car hits use both cars' masses and inertias, so heavy cars push light ones around.

## Models

Each body is one mesh with one texture (public/models/cars/`<id>`.glb, ~11k triangles, Draco, 2048 webp albedo baked
onto clean UVs) plus a 1024 paint-zone mask (`<id>_mask.webp`). Wheels are separate objects (below). Origin = the physics centre of mass, +Z
forward, +X left; the wheel wells sit on the physics wheel positions at rest.

- **Paint**: three zones (zone 1 = main body, 2 = the secondary panels named in cars.json `zones`, 3 = trim), each
  from a 16-colour palette (`PALETTE` in src/view/carModels.ts). The texture keeps a grey shade where the paint goes
  and the mask holds the three zone weights; the shader multiplies the chosen colour by the shade. In a match zone 1
  is the team colour by default (`?paint=red-white-gunmetal,...` per player).
- **Liveries** (8, any car; src/view/liveries.ts): flames, stripes, checks, camo, number, split, chevrons, lightning,
  in the zone 2 colour (black or white where that would not show; `?livery=flames,none,...`). A car wears a sheet of its
  five square-on views (left, right, top, front, rear) in metres; the shader projects it back by the way the surface
  faces. The designs are drawn in canvas to the body's anchors in `data/liveries.json` (door, bonnet, tail, flank band,
  belt and sill, read off `tools/liveryortho.ts`' views), so they keep their size on every car and both flanks read the
  right way round. Under a livery zone 2's doors, roofs and side panels join the body colour (`absorb`); wings, fins and
  pods keep theirs (`keep`). The number is the seat's, in Big Shoulders. Review: `tools/liveryshots.ts <dir> [cars]
[liveries]` (car x livery x view grid).
- **Special liveries** (liveries `special`, `special2` ... `special4`, four per car, picked after the standard ones; a skin's key is the
  car's id, the others' with a 2, 3 or 4: `skinOf`; src/view/specials.ts, tools/specials.py): a full-body sheet
  (`special/<id>.webp`) over every paint zone, with its own colours for the wings and weapon mount. Freighter AMBULANCE,
  Interceptor POLICE, Cabbie TAXI, Hauler WRECK & ROLL, Pip BIG SLICE, Stomper GATORJAW, Sandstorm DUNE RAID 7, Monarch
  MOONLITE, Vortex ZAPRA GT 88, Brawler THUNDERPIPE 49, Inferno EIGHT BALL, Glider ORBITER OV-49, Apex FULL SEND WORKS.
  The seconds: Freighter BRAIN FREEZE (ice-cream van), Interceptor EX-COP (sold off and badly house-painted), Cabbie
  STUDENT DRIVER (driving school), Hauler CANADIANA, Pip PIXEL PALACE (arcade), Stomper SCHOOL'S OUT (school bus),
  Sandstorm DO NOT FEED (zebra), Monarch WANDERER (wood-panel wagon), Vortex DRIFT MISSILE, Brawler KNUCKLE SANDWICH
  (comic), Inferno THE 10:49 (steam locomotive), Glider NIGHT SHIFT (stealth), Apex KOI.
  The thirds: Vortex FRESH KICKS (trainer), Brawler EL KABOOM (masked wrestler), Pip TOAST (toaster), Interceptor STAKEOUT
  (police car dressed as a hedge), Hauler DRY CREEK (plain two-tone ranch truck), Stomper NAN'S SOFA, Glider RUG BURN
  (flying carpet), Sandstorm OARSOME (longship), Freighter HOLDFAST (cash-in-transit van), Inferno ONE-MAN BAND, Monarch
  COUNT VROOMULA, Apex SLIPSTREAM (banana), Cabbie BOOGIE CAB (disco).
  The fourths: Vortex THE GETAWAY, Brawler BARN FIND, Pip THEY KNOW (the crank's car), Interceptor COMET COCO (itasha, our
  own character), Hauler SUNDOWNER (stripe package), Stomper BEACH PATROL, Glider BLUEPRINT, Sandstorm DIG SITE 49, Freighter
  SPELLBOUND (wizard van), Inferno MOTHER GOOSE (bomber), Monarch JUST MARRIED, Apex CARDBOARD GP, Cabbie BOLT-ON BANDIT.
  Their words are in tools/specials4.py; a skin may have odd wheels (`rims`) and a picture on its glass (a sign's `art`). Designed by Nano Banana 3 straight on
  the square-on views (prompts: tools/specials.py `LOOK2`; words and marks: tools/specials2.py). A skin can also have
  `signs` (writing on the glass, the cab's roof panes), a `model`, its own wheel colour (`rim`), leaves on
  the glide wings (`leaf`) and strong colours that shine (`lit`; strengths in src/view/glow.ts `trim`, `bulb`).
- **Windows** (tools/blender/car_glass.py, data/glass.json): the interiors painted on the models' textures are covered by one
  tinted glass, in every livery. The panes are marked in the zone mask as grey (what all three zones share: the distance to
  the pane's edge, 0.5 on it), so they cost no texture. The body shader gives them the pane's own plane with a slight crown
  for a normal, the car's environment as a mirror, the key's glint held under the bloom (`uGlassCap`), a rubber seal, and cracks
  on a wreck. A special may have its own tint (`glass`). Writing on the glass (`signs`) stands over it.
- **Lamps** (tools/blender/car_lamps.py, data/carlights.json; docs/handoff/carlights.md): the headlights and tail lights painted on
  the models light up in every livery, with halos, beams and the red on the road starting from them.
- **Solid extras** (tools/blender/skin_props.py -> public/models/cars/props/`<skin>`.glb + three pictures; src/view/skinProps.ts):
  light bars, lamps, the ice-cream cone, the giant pencil. Parametric surfaces, each with its own painted patch (colour,
  height -> normals, coat / roughness / metal), occlusion traced against the car's body; about a second a skin on the CPU.
  They take the body's light, reflections and shadows (`propLight`, src/view/carPaint.ts); lenses are glass over a lit inside.
  Each has a distance version (about a sixth of the triangles, from 17 m) and may have one part that turns (`spin`).
  Beats: the two sides of a flasher, steady, or a place in a chase. 1.3k-18k triangles (the ice-cream van is the big one).
- **One light bar**: the Interceptor's and the Hauler's modelled roof bars are cut off their bodies and the roof is closed
  (tools/blender/car_unbar.py, run by car_build.py too); every livery mounts one of ours, standard colours a dark one (`STOCK`).
  data/liveries.json `top0` keeps the Interceptor's livery sheets where they were.
  Made by painting the approved mockup onto the car's square-on views with Nano Banana 3 (no lettering), taking the
  render's light out, and laying words and emblems on from our fonts. Lamps: light bars and beacons flash (faster with a
  rival close ahead or while firing) and light the ground near them, the taxi's sign goes dark on the wreck. About
  one CPU car in three wears its special. Review: `tools/specialshots.ts`.
- **Team underglow** (src/view/underglow.ts): with teams on, every car has light in its team's colour on the ground round it;
  with teams off, none has. Strength `under` in src/view/glow.ts (0.56), reach `REACH` (0.8 m past the outline, up to twice
  that seen from 45 m). It lies on the floor under the car, ramps and banks included; none on wrecks or 5 m up.
- **Invisible, on your own screen** (src/view/ghost.ts): 40% opaque (`GHOST`) with a soft rim, for as long as the power-up
  lasts, 0.3 s in and out. Nobody else sees it.
- **Shield bubble** (src/view/shieldFit.ts): the smallest ellipsoid round the body, wheels, mounted weapon and (when out) the
  wings, plus 4%. The picture only: the shield has no shape in the sim. Review of all three: `tools/carfxshots.ts`.
- **Rims**: 9 designs (star, mesh, turbine, tri, steel, wire, blade, honeycomb, smoothie) x 3 finishes (chrome,
  gold, black) = 27 (`?rims=turbine-gold,...`); each car has a default design.
- **Wheels** (src/view/tyres.ts): one closed lathe mesh per tyre part (stock radials, all-terrain, off-road, slicks,
  pro slicks), rim face + tyre in one draw, scaled per car to its tyre radius and width (`tyreWidth` in cars.json;
  rears 8% wider and `rearWheelScale` bigger on the hot rod, muscle car and formula car) and the TYRE SIZE rule. Round
  profile (crown, rounded shoulder, bulging sidewall), smooth normals, the bead on the rim face's own ring of vertices
  (watertight: no gap at the rim, no cracks), an inner plate and hub behind; 56 segments (all-terrain 64, off-road 80,
  their knobs also in the silhouette from the tread heights), ~1.9-2.7k triangles. Tread and sidewall from one
  atlas (public/models/cars/tyres.webp + tyres_n.webp normals, 1024 x 512): the part's tread band and a sidewall band
  with raised HYPERGRIP lettering (brands.md). Rubber takes the brightness of the body's local / rim light but stays
  near-black and neutral (the arena tint drained, a faint grey rim sheen). At speed the tread is
  blurred round the tyre and its normals fade (no strobing). Atlas pipeline: tools/blender/tyre_greybox.py (six flat
  strips) -> Nano Banana 3 edit (`cargen sheet ../tyres/sheet --tag tyre --ref assets/tyres/grey.png --res 4K --aspect
16:9 --prompt assets/tyres/prompt.txt`, $0.14) -> `python3 tools/tyres.py` (tileable bands, heights -> normals,
  tyres.json). Review: `showroom.html?view=tyre&tyre=offroad|all`, `carshots tyres <dir> <car> <part> [size]`.
- **Suspension arms** (cars.json `arms`: Apex, Sandstorm, Stomper): where the wheels stand clear of the body, each
  wheel gets an axle stub, an upright and upper / lower wishbones from the body (anchor half-x and height per axle),
  re-posed every frame so they follow the suspension travel, the steer and the big-tyres spread (one instanced draw
  per car). Tripo's own arms on the Apex are cut off in the build (they missed the wheels by ~15 cm).
- **Wings** (src/view/carWings.ts; Rush 2049's come out of the flanks: thin, swept, tapered, with a pod at the tip):
  one procedural aerofoil per side (~250 triangles: a cambered NACA-style section lofted over a swept, tapered
  planform with a little dihedral, a slide rail and hinge knuckle at the root, a zone 2 endplate fin, a tip pod with a
  glowing nozzle). Painted from a generated mask in the car's zones: zone 1 skin (a plain field, livery-friendly),
  a zone 2 chevron and tip band, zone 3 leading edge and trailing-edge flaps, panel lines, flap splits and rivet rows;
  it takes the body's local / rim light. Deploy over the sim's `wingsOpen` (0.22 s): the rail slides out of the flank,
  then the wing swings forward from swept-back-and-drooped to spread with a small overshoot; retract runs it back.
  The hinge is found on each body's flank between the wheels (cars.json `wing` overrides y / z / scale); `wingTip()`
  gives the pod's nozzle for the wingtip vortices (src/view/fx.ts). Review: `carshots wings <dir> [ids]`,
  `showroom.html?wings=1`.
- **Big-tyres cheat**: `wheels.tyreScale` in tuning.json (`?tyres=1.5`) scales every tyre's radius and width in the
  physics (the car rides higher on longer rays) and the look, and pushes the wheels out so they clear the body.

## Wheels coming off

- **Explosions**: when a car is destroyed its four wheels fly off with the blast (spinning, bouncing on the arena)
  and the burnt hulk hops and tumbles until the respawn.
- **Damage**: a single hit of `wheels.loseHit` (18) or more on a car below `wheels.loseBelow` (50%) health knocks
  off the wheel nearest the hit (`wheelOff` event: sparks, the wheel flies away). At most `wheels.maxLost` (1).
  That corner then rides on its hub: a ray `hubRadius` (55%) of the tyre radius long, at `hubGrip` (60%) grip, so
  the car leans onto that corner, pulls a little, throws sparks, and still drives, jumps and flies. A repair
  power-up or a respawn puts the wheel back. `wheels.loseWheels: false` turns it off.

## Pipeline (tools/cargen.ts, tools/blender/)

`cargen` below is `node --experimental-transform-types --no-warnings tools/cargen.ts`.

1. `cargen grey [id...]`: tools/blender/car_greybox.py builds each blocky body (no wheels, wheel wells cut on the physics wheel positions,
   painted in the three zone colours red / green / blue) and renders 3/4, side, front and back:
   `assets/cars/<id>/grey.jpg`.
2. `cargen concept <id>`: Nano Banana 3 edit (2K) redraws the sheet as a finished Rush 2049-style body, same views,
   no wheels, the three zones in flat red / green / blue, everything else unpainted ($0.07).
3. `cargen mesh <id>`: the front / side / back cells (+ the side mirrored as the right) go to Tripo H3.5
   multiview-to-3D on fal (standard texture, no PBR, $0.40): `assets/cars/<id>/tripo.glb`.
   `--geo detailed --tex detailed --faces 120000 --name tripo_hd` is the sharper source (4K texture, $0.65; used for
   Brawler, Inferno, Apex, Vortex, Monarch, Hauler, Interceptor); the build prefers tripo_hd.glb when it exists.
4. `blender -b --python tools/blender/car_build.py -- [id...] [--preview dir]` (~10 s a car): weld the glTF (it
   arrives split along every UV seam), turn the nose to +Z, fit the mesh per axis to the greybox body box (so the
   wells land on the wheels), close small holes, collapse-decimate to ~11k triangles, hard edges at panel breaks +
   face-weighted normals, new UVs, bake the Tripo colour onto them (Cycles, 16 px margin + every gutter texel filled),
   split into albedo + zone mask, export Draco + webp to public/models/cars/ (`OUT=x` for another folder).
5. `python3 tools/car_decals.py`: the rim atlas and the menus' livery icons from their Nano Banana sheets
   (`cargen sheet rims|liveries --prompt <file>`).
6. Review: `node --experimental-transform-types tools/carshots.ts showroom|game|boom` with the dev server running
   (runs/cars/); `carshots close <dir> [ids] [tag]` shoots close-up / front 3/4 / side / rear / top per car
   (`MODELS=models/x/` for an A/B folder); `showroom.html` shows every car on a turntable
   (`?scheme=0..2&livery=&tyres=&yaw=&only=&view=close|front34|side|rear|top&models=`).

Every paid call is a row in SPEND.md (purpose `car: ...`, the clean-up pass `--tag car2`, its own $6); cargen stops
at its own budget (`CAR_BUDGET`).
