# Decisions log

## Direction (from the owner)

- A 2-4 player split-screen car combat game modelled on San Francisco Rush 2049's Battle mode; everything unlocked.
  One difference: wings work in battle. Working name Rush Battle (repo `rushbattle`). Was "local only"; since
  2026-12-21 also online (the owner): four cars across machines, each machine split-screen for its own players
  ("Online" below).
- Order of work: driving + weapons feel, then stages, then models, then menus. "Clone the exact physics" of the
  real game: a clean-room behavioural clone (measure the game, fit our own model; never copy its code).

## Phase 1: driving, weapons, test arena

- **Stack:** grudge's: TypeScript 7, Vite 8, three.js r186, pnpm; Kindling linked (`link:../kindling/packages/*`):
  core (FixedLoop, Mulberry32, applyMut), input (pads, GameCube adapter / Switch 2 over WebHID, keyboard halves),
  three (Particles, glow / ring / radial textures, RenderStats + PerfOverlay), audio (AudioEngine, sample bank,
  split-screen placement). No Kindling changes were needed. Dev server on :5230.
- **Physics: our own raycast-suspension car on a rigid body, not Rapier.** Arcade feel lives in the tyre and air
  rules, which we want to own line by line and fit to Rush's measured numbers; the sim stays plain TypeScript (runs
  in node tests and the `drive` tool, deterministic, no WASM); arenas are closed primitive meshes we generate, so a
  triangle soup in a uniform grid with one-sided ray and sphere queries is all the collision we need. Rapier's
  vehicle controller would give robust contacts but a sim-ish tyre model we'd fight, and a WASM dependency in the
  sim. Revisit if body collisions against future (imported) arena meshes misbehave.
- **The car (src/sim/car.ts):** 120 Hz substeps; four struts (ray along the body's down axis, spring + damper +
  bump stop, anti-roll bars); tyres: slip-angle curve to `peakSlip`, falling to `slideGrip` (powerslides keep
  sliding), longitudinal grip in a friction ellipse, grip fading with speed (`gripFast`); tyre forces applied part
  way up toward the centre of mass (`forceLift`) so Rush's 2.8 g brakes and 2.4 g corners don't stoppie or roll the
  car; speed-sensitive lock with a curved stick (`steerExpo`); handbrake = rear grip cut + yaw kick; reverse after a
  short stop with the brake held; six body spheres for walls and roofs; self-righting from the side; wrecks: roof
  impact, resting upside down, stuck, falling out.
- **Tuning:** every number in `data/tuning.json` with a note beside it (`key_`). Live panel (backquote): sliders
  per section, SAVE writes the file through the dev server, COPY, RESET.
- **Rush 2049 measured** (docs/rush-reference.md): the recomp's headless build plus a local probe (outside this repo)
  drove the stock car in the first Stunt arena from scripts and logged its state per frame. Findings that changed
  the plan: gravity is _heavier_ than real (1.2 g) and constant (no float: the airtime comes from speed and ramps);
  braking 2.8 g; cornering grip-limited at 2.4 g with 3.5-4 deg of slip; neutral wings do nothing in Rush and the
  stick adds angular _acceleration_. `pnpm drive` prints our model beside those numbers; acceleration, coasting,
  braking, yaw rates and gravity match within a few percent.
- **Wings (our battle difference):** Rush's stick response (3.5 rad/s^2), plus an assist that levels the car toward
  a shallow glide with the stick centred (`wings.level`, Rush = 0) and some lift and flight-path alignment
  (`liftG`, `align`, Rush ~0). Without the assist a scripted glide over the test kicker flipped every time; with it a
  hands-off glide lands on the 14 m deck. The owner's playtest decides how much assist stays.
- **Weapons and rules (src/sim/world.ts):** Rush's eight weapons, pea shooter and three power-ups with the FAQ's
  ammo and hits-to-kill. Projectiles inherit the car's forward speed (a slow rocket must not hit its own car at
  60 m/s). Auto-aim cones per weapon (pea 7, gatling 5 + tracking, plasma 3, rocket 4 deg). Splash falls off with
  distance; grenades that go off by proximity count as direct hits (two hits kill). The sonic wave ignores walls;
  missiles, shots and rockets don't. No self-damage, no friendly fire. Plasma is fast (the FAQ) though the brief
  said slowish: a one-number change.
- **Look:** grudge's pipeline: one half-float target, scissor viewports per player, one grade pass (sRGB,
  saturation 1.14, contrast, vignette, a red rim flash when hit); one sun + hemisphere on Lambert; gradient sky; fog.
  No shadow maps: blob shadows. The arena is drawn from the collision triangles (one draw) with a world-space grid
  texture and darkened wall feet.
- **Placeholders (CC0, SOURCES.md):** Kenney Car Kit cars (8 models, paint swapped in the shader on each model's
  main body colour), its debris for car explosions; Kenney Sci-Fi and Impact sounds; Barlow fonts from grudge (OFL).
- **Dev URLs:** `?arena=test|stadium|melee|tundra|atomic|downtown|plaza|roadkill|factory&players=1..4&weapon=missile&kills=10&teams=1&neg=1&seed=7&cars=race,police&tune&perf`.
  `window.rb` is the Game (override commands per car, `advance(secs)` for clips).
- **Checks:** `pnpm check` (tsc, node tests, prettier), `pnpm drive` (fit to Rush), `pnpm shots <scenario>` (browser
  clips: jump, wings, slide, weapons, split4; PNG frames, contact sheet, mp4 in runs/shots).
- **Performance:** 4 views at 1920x1080 on the dev box: 60 fps, ~105-150 draw calls a frame, ~34k triangles, ~2 ms
  CPU a frame (`?perf`). The 3400G should hold 60 (grudge held it with ~270 draws); measure there with `?perf`.

## Look, HUD and the eight arenas

- **Reference set** in `ref/screens/` (gitignored, sources recorded): IGN / GameSpot screenshots via the Black Falcon
  review, YouTube stills. Learned: 2-player battle splits top / bottom; health bars in brackets; kill counts on
  coloured discs; LCD digits in rounded dark boxes; teal floors, sandy brick, cyan wall-foot neon, chevrons. ROM
  stills through the recomp were not captured: the headless build has no renderer and the desktop build (Vulkan
  window) wasn't built; worth doing for exact arena layouts.
- **Arena shader** (one draw): per-face material ids carried from the arena data (`Mat` in src/sim/arena.ts:
  floor, wall, ramp, metal, ice, glow, deck, brick) and drawn procedurally: glowing grid floors with lit tiles and a
  fresnel sky reflection, neon wall feet / tops, chevron ramps, metal with glowing inserts. Themes per arena
  (src/view/themes.ts). docs/style.md is the guide.
- **Bloom**: one quarter-resolution bright pass + two separable blur rounds over the whole split target (cost is
  per screen, not per view), added in the grade pass.
- **Backdrop**: night sky shader (stars, city glow), 64 instanced skyline towers with window textures (one draw),
  sponsor billboard band (one draw; made-up brands).
- **HUD** rebuilt on Rush's: 7-segment LCD digits drawn in code, bracket health bar at the inner edge, kill disc,
  weapon box with icon and LCD ammo, LCD speed and clock.
- **Eight arenas** (src/sim/arenas/battle.ts) from a kit (src/sim/arenas/kit.ts), following the guides' and the
  review's descriptions, each with air-only decks / pads (repair usually up there) and kickers to reach them.
  A test per arena checks every spawn lands on its wheels and every pickup sits on a floor in the open.
  4-way split on the dev box: 60 fps in every arena, 87-164 draw calls a frame.

## Cars (models, paint, wheels)

- **13 cars** (docs/cars.md, data/cars.json): our own designs and names in Rush 2049's spirit (GT racer, muscle,
  hatch, police, pickup, a short monster truck, hover wedge, dune buggy, van, hot rod, land yacht, formula, taxi).
  No six-wheeler: the physics has four struts. Per-car differences only through existing car numbers (mass, size,
  wheel positions / radius, suspension, grip) plus `rearWheelScale`; `carTuning()` merges them over the live tuning
  every tick (the panel still edits the base). Unknown model ("base") = the plain tuning car, so tests and `pnpm
drive` are unchanged. Engine force and air drag scale with mass^0.65, brakes with mass^0.85: same top speed and
  stopping, heavy cars ~10% slower to it. Body spheres scale with each car's length and width; car-car impulses use both masses.
- **Pipeline**: blocky greybox (Blender, painted in the 3 zone colours, wells on the physics wheels) -> Nano Banana 3
  edit (2K, $0.07) of a 4-view sheet -> Tripo H3.5 **multiview** (front, left, back, mirrored left as right; $0.40)
  -> Blender fit per axis to the greybox box, decimate to 8-9k tris, texture split into albedo + zone mask, Draco +
  webp. Multiview kept the proportions and the empty wheel wells; one try per car was enough (the hot rod's second
  concept was not needed). KTX2 skipped (no basisu here): webp textures, 1024 px.
- **Paint zones as a mask texture** from the concept's flat red / green / blue (hue windows, shade kept as grey) so
  any palette colour goes on any zone; tail lamps were asked to be white so they never read as paint.
- **Liveries projected in car space** (sides + top) instead of per-model UVs (Tripo's UVs are scattered islands): one
  atlas works on every car.
- **Wheels are separate objects**, one procedural mesh (tyre + rim face from a Nano Banana rim atlas + barrel, one
  draw each). Rims: 9 designs x 3 finishes. Explosions fling all four wheels (view-side debris physics; the hulk
  tumbles until respawn). **Losing a wheel**: one big hit (>= 18) below half health knocks off the nearest wheel; the
  corner rides on its hub (shorter ray, 60% grip, sparks) so the car leans and pulls but stays drivable; max one
  wheel; repair / respawn fixes it. All in tuning.json `wheels` (loseWheels off switch).
- **Big-tyres cheat**: `wheels.tyreScale` (`?tyres=1.5`) scales the physics radius and the look; wheels move out by
  half the extra width.
- The Kenney Car Kit placeholder cars are gone (its debris pieces stay for explosions, minus the tyre).
- **Perf** (4 views, 1920x1080, dev box): ~150 draw calls, ~170k triangles a frame with four Tripo cars, 60 fps.

## Real textures, unique arenas, billboards

- **ROM stills of the 8 arenas** (`ref/rom/`, gitignored, notes in `ref/rom/NOTES.md`): the recomp's desktop Linux
  release driven by an `--input` script with `--players 2` (Battle needs 2 players), the Hotwire 2049 mod's ALL TRACKS
  cheat for Battle 5-8, the window grabbed with ImageMagick. They only guided prompts and colours; nothing from them
  was sent to a generator or put in the repo.
- **Generation**: fal Nano Banana 3 (`google/nano-banana-3/edit` with three public Rush screenshots as style refs,
  `google/nano-banana-3` for the ads), 4K 2x2 sheets (~$0.15 each), `thinking_level` minimal for textures, medium for
  the typography-heavy ad sheets. `background: transparent` gives real alpha (used to cut the ad sheets). Every call is
  a row in SPEND.md (tools/fal.ts; it refuses past $25 total).
- **Seamless tiling by image quilting** (tools/textures.py): the right / bottom strip overlaps the left / top strip and
  the two are joined along the minimum-error cut (4 px feather), best overlap width searched; grids and bricks don't
  ghost the way an offset cross-fade does. Normals (blurred-luminance Sobel) and roughness are derived, never
  generated; the albedo alpha is an emissive mask by per-layer rule (lit windows, coolant, lamps, chevrons).
- **KTX2 2D arrays** (KTX-Software toktx, not shipped): per arena 8 albedo layers at 1024 (ETC1S, ~1.8 MB) and 8
  normal-roughness layers at 512 (UASTC + RDO + zstd, ~1.7 MB), a 4-layer shared set (boost chevrons, hazard, steel,
  glass) and a 4096 ad atlas (ETC1S, 2.9 MB). On the GPU (BC7 / BC1-3 after transcoding): ~15 MB per arena + ~7 MB
  shared + ~22 MB ads, only the current arena's set loaded: well inside the 3400G's budget.
- **The arena stays one draw**: data/textures.json maps each Mat to a top / side / bottom-band layer and the arena's
  ceiling layer; walls map v from their foot (which now counts from the ground, not the buried box bottom), ramps and
  boost pads along their slope / push. `topMat` now wins on driveable faces and `mat` on the rest (it used to win
  everywhere), so decks, pads and planters get distinct tops.
- **Look per arena**: neutral-ish key and fill tinted per arena (floodlit stadium, snow bounce, reactor green, sodium
  factory, twilight Road Kill) instead of the blue night fill, so the paint reads. Neon wall-foot strips only where Rush
  has them (Stadium orange as in the ROM, Melee cyan, Atomic green, Plaza amber, Factory sodium; none in Tundra,
  Downtown, Road Kill). The procedural grid floors are gone.
- **Billboards** (src/view/billboards.ts): 28 made-up brands (brands.md), wide / square / tall ads + logos in one
  atlas; band along the wall tops, panels on the walls, frames on roofs, poles behind Road Kill's walls; lit ones go
  into the bloom. Two draws.
- **Props**: Stadium grandstand bowl (crowd layer) + six floodlight towers (outside the walls, no collision); Plaza
  fountains and planters, Factory conveyor and crane rails / bridge under the roof (these collide; arena tests pass).
  The Plaza spawn in the tunnel moved to (-30, -78); the tunnel ceiling has light panels.
- **Camera in tunnels**: the last floor check cast down from 2 m above the camera, which inside a 3.8 m tunnel started
  on the roof and lifted the camera onto it (a view full of roof). It now starts under any ceiling.
- **Perf** (4 views, 1920x1080, dev box, with the Tripo cars): 60 fps in every arena, frame p90 16.8 ms, 75-145 draw
  calls, 75-160k triangles.
- **Test arena jump** (look pass): the jump / split4 scenarios threw cars ~250 m over the north wall at 65 m/s because
  the boost pad (added with the pads) sat on the kicker's run-up, not because of the per-car tuning (every car still
  launches at ~40 m/s and lands on the far side of the trench, as before the pads). The pad moved to (-80, -10); a test
  keeps the run-up inside the walls. Pads in front of some battle kickers (Stadium, Melee, Tundra, Downtown decks) can
  still throw a flat-out car over the walls: level design, flagged.

## Look pass: baked light, no tiling, ROM palettes, Rush HUD

- **Why**: the arenas were brightly, evenly lit (sun + hemisphere on every face), so every texture showed at full
  strength and every repeat was obvious; the ROM's arenas are dark with light from visible sources.
- **Baked lightmaps** (`pnpm bake`, tools/bake.ts + tools/blender/bake_light.py): Blender 5.2 Cycles on the CPU (no
  HIP device for the RX 5700 here), DIFFUSE direct + indirect without colour = the light arriving per texel, materials
  carry each layer's mean colour so bounce is tinted, glowing layers emit. 64 samples, ~40-130 s an arena, 2048 RGBM
  PNG (range 8) per arena. The charts (coplanar, edge-connected triangle groups, guillotine-packed at ~4-6 texels/m)
  are recomputed at runtime from the arena triangles in a few ms, so nothing but the image and a hash ships; a
  geometry change makes the bake stale (warned, flat fallback) until rebaked. Chosen over vertex AO (faces are huge
  two-triangle quads) and an in-engine baker (Cycles gives shadows, area lights and bounce for free).
- **Runtime light** is only what moves: 4 headlight cones, 8 nearest pickup glows, 4 explosion flashes (all
  analytic, no shadows), the car's own light sampled from a CPU copy of the lightmap under it, and a rim light.
- **Grade**: exposure -> ACES fit -> saturation / contrast, coloured lift / gain per arena (themes.ts).
- **Anti-tiling** in the one arena shader: world noise for macro brightness / dirt / roughness, a rotated second
  sample blended by noise on stochastic layers, grime at wall feet and streaks from the tops, worn edges and trims
  from per-vertex distances to each face's outer edges, plus ~150-340 multiplied floor decals per arena (one draw).
- **Battle 8 is the Dungeon** (renamed from Factory; the ROM is a mossy stone vault with glowing green blocks): two
  new fal sheets (Nano Banana 3, $0.29, SPEND.md), same layout and collision.
- **Signage as accent**: the band of boards only over the Stadium walls (printed, dim), a few panels / rooftop frames
  elsewhere. Melee got a visual hangar roof with its strip lights, Tundra the skylight banks; both are out of reach.
- **HUD** is the ROM battle layout (no speedometer / clock: Rush's battle has no time limit); Fredoka (OFL) digits.
- **Perf**: the arena shader costs ~2x the texture fetches it did on stochastic layers; 4 views at 1080p hold 60 fps
  on the dev box. For the 3400G the knobs are the bomb flags (data/textures.json) and renderScale.

## Gameplay pass: boost pads, air fence, CPU drivers, fun tuning

- **The 215 mph jump** (test arena `jump` / `split4`): the boost pads pushed toward a 62 m/s target for 0.6 s after
  the pad, +25-40 m/s, so a pad on a kicker run-up launched every car at ~67 m/s (218 HUD mph). Not the per-car
  engine / brakes / drag scaling: every car tops out within 1%, pulls within ~6% and launches off the big kicker
  within ~2% of the base car (test/run.ts keeps all three inside bounds). Re-reading Rush's straight-line run, the
  arrow strips add speed only while you're on them (~36 m/s^2 for ~0.3 s: +12.5 m/s at 38, +9.8 at 51); the pad is now
  that (boost.accel 27 over the strip plus a wheelbase, 0.02 s after; boost.speed only a 78 m/s cap). `pnpm drive`
  prints both strip gains beside Rush's.
- **Air fence** (ArenaDef.fence, default from the billboard band = the inner wall faces): an invisible wall to any
  height, a car's centre bounces back in (sim.fenceBounce 0.35). Kickers aimed at walls (Stadium's tangential ones,
  Tundra's quarter-pipe, Melee's road kicker) threw flat-out cars over 10 m walls even at Rush's arrow-strip gains;
  Rush's battle arenas never let you out. A `fence` event is emitted for effects / sound. Test: flat out over every
  pad of every arena stays inside.
- **CPU drivers** (src/sim/bot.ts, src/sim/nav.ts; off unless the game sets `autopilot` = `botAutopilot(humans)`):
  a nav grid (3 m floor samples on every level, edges where a car can drive: slope, headroom, no steps; drops off
  decks; ballistic launch edges off ramp / kicker lips) and cached distance fields per goal (one new field a tick
  across all bots). Bots pick the best reachable pickup / power-up / enemy, follow the field as far as they can see,
  slide / brake for corners, back out of dead ends toward open space, fly with wings at a shallow glide toward the
  goal, and fire on each weapon's own rule after a short reaction time. Deterministic (own seeded RNG).
- **Soaks** (`pnpm soak`, tools/soak.ts): fight (kills by weapon, self-wrecks, out-of-arena, stuck spots, pickups
  never taken, spawn kills, camped cells), wings (every spot with no path on wheels flown to from every launch lip /
  deck edge in range), perf (4 armed bots firing endlessly). Findings in docs/handoff.md.
- **Respawns**: spawnShield 1.5 -> 3 s, cut to 0.25 s when you fire; the spot is picked at random from the safer half
  (distance to the living enemies, +60 m when none can see it). Bot spawn kills went from up to ~20% of respawns
  (Melee) to 0-6%.
- **Weapons** (a duel harness: a turret aimed perfectly at a car crossing at 0 / 15 / 30 m/s, 15-80 m): plasma (2 hits,
  150 m/s, auto-aim) killed in 0.7-1.0 s at every range, the fastest by far: refire 0.38 -> 0.55, auto-aim 3 -> 2.2
  deg, a 2.5 m/s shove per bolt. Gatling put five rounds in at 80 m in 2 s: spread 1.6 -> 2.2 deg (still shreds up
  close). The ram killed on nearly every bump (30-50% of bot kills): killSpeed 11 -> 14 m/s. Blasts: the shove is in
  tuning (`blast`: 6 -> 8 m/s, a lift bias and 2.2 rad/s of tumble) and now also hits the car struck directly (it got
  none before); the missile's wall hit, rocket's wall share and every knock are tuning numbers now.
- **Perf**: the sim is not the budget. 4 bots + 4 cars firing gatling / grenades / rockets / plasma without end:
  ~0.05-0.1 ms a tick median, p99 1-3 ms (a new distance field), on the (shared, loaded) 5700G; the nav build is
  ~0.1-0.6 s per arena once at match start (when bots are on).

## Effects (VFX pass 1, 2026-12-21)

- **GPU sprites instead of CPU particles** (src/view/fx/sprites.ts): Kindling's Particles moved every particle on the
  CPU and allocated per frame. Ours are stateless: a sprite is written once into a ring buffer (start, velocity, life,
  sizes, two colours, tile, mode) and the vertex shader computes it from its age (gravity + exponential drag in closed
  form, a floor it slides on). Premultiplied blending, so additive glows, alpha smoke and half-additive fire share one
  draw. Systems: scorch decals, ground pools / shock rings, live pools, smoke, glow, live projectile sprites, plus
  ribbon trails (src/view/fx/trails.ts: skid marks that stay ~30 s, wingtip vortices, missile cores, boost streaks,
  the glowing groove of a hub dragging): about 10 draws per view in all, pickup beams one instanced draw.
- **One procedural atlas** (src/view/fx/atlas.ts, 4 x 4 tiles at 256 px made at start-up: glow, hot core, streak,
  star flare, 4 lit smoke puffs, ring, shock ring, scorch, shard, electric arc, plus, flame tongue, disc). No files.
- **Soft against the ground**: billboards fade toward where they cut the floor (the floor slot holds the ground
  height), which removed the hard horizontal cut lines that the bloom smeared into rectangles. Alpha-blended sprites
  take the arena's ambient (smoke isn't lit like a lamp at night); additive ones are emissive.
- **No effect can blow out a view** (owner's "I start glowing" bug): the damage-stage engine fire was 30 additive
  puffs/s at 4x intensity left behind the car (inherit 0.5) and stacking when stopped, so in the chase view the whole
  car sat inside an HDR blob + bloom halo + the low-health rim. Fire is now 16/s, 1.6x, half additive and rides with
  the car; every sprite's emission is capped at 2.5 and additive sprites fade out within 1.5-5 m of the camera.
- **Rate-based emission** (accumulators), adaptive density (bursts thin to 0.5 when frames run > 21 ms).
- **Perf** (tools/vfxperf.ts, 4 views 1920x1080 Stadium, vsync off, 4 gatlings + slides + a car explosion beside
  every car every 0.5 s): fx off 198 fps (5.05 ms), fx on 172 fps (5.82 ms); the effects' CPU update 0.13 ms/frame.

## Audio pass 1 (2026-12-21; docs/audio.md)

- **Split screen: one combined mix, one listener per view** (Kindling's `place`): each sound once, at its loudest
  view's level, panned by where it lands on that view's slice of the screen (camera projection), muffled off screen,
  own sounds floored, minor sounds (pickups, beeps, kill confirm, lock warning) only in the owner's view. Summing four
  per-view mixes would play every sound up to four times.
- **Engines are a synth in one AudioWorklet** (src/app/audio/engineDsp.ts), not loops: continuous rpm / load
  response, 13 profiles (V8 burble, turbo whistle and blow-off, V10 scream, turbine hover...), overrun pops, shift cut,
  limiter, ~1% of a core per engine, no allocation. The sim's gears are cosmetic, so src/app/audio/rpm.ts owns the
  gearbox feel. Generated constant-rpm loops were tried and rejected (they rev inside "constant" loops, don't match
  each other). Realism is the open question: listen first.
- **All sound effects generated** (ElevenLabs SFX v3 via fal, $0.002/s) and **music generated** (Stable Audio 3
  medium via fal, $0.04 a track; Lyria 3.5 takes lost: festival EDM with vocal chops). Takes chosen with
  measurements plus an audio LLM's review (tools/audio/judge.ts); Kenney placeholders removed. Audio spend $4.24.
- **Loudness**: files normalised (one-shots -14 LUFS momentary max, music -15 LUFS integrated), mix -> compressor-limiter
  (-2 dBFS) -> soft clip; measured in the browser ~-17 dBFS RMS mean with one player, ~-15 with four, peaks < -1 dBFS.
- **Music loops** are bar-accurate with the seam crossfade baked into the file; each track is decoded only while
  wanted (~35 MB PCM), the arena picks the battle track (data/audio.json `arenaTrack`).
- **Brightness** (owner: "night maps WAY too dark"): playfield luminance is now measured against the ROM stills
  (rows 45-80% of a 2-player view, Rec.709 luma; ours / ROM ~1.0 for Stadium, Atomic, Plaza, Road Kill; Melee, Tundra,
  Downtown and Dungeon a little brighter). Done with per-arena exposure, a hemispheric fill floor added on top of the
  bake (themes.ts `fill`) and a `gain` on dark road layers; walls and skies keep their contrast. Bloom input is
  clamped and the car's local light capped so nothing on a car blows out.

## Roof weapons (2026-12-21; docs/weapons.md)

- **Every weapon is a model on the roof**, as in Rush 2049's battle mode (ROM stills: the grenade drum and the pea
  shooter's barrel sit on top of the car). Except the battering ram (owner's correction): it goes on the FRONT, a
  plough plate with yellow / black diagonal hazard stripes on the nose (`frontMount` per car), and the roof stays
  empty while it is held. It is procedural (crisp stripes in a texture, no paid pass); the ram's hit rules (front of
  the car) are unchanged.
- **Shots leave from the weapon's muzzle** (src/sim/mounts.ts, data/weapons.json + data/cars.json `mount`) instead of
  2.6 m ahead of the nose: the shot you see comes out of the gun. Only the spawn point moved; aim, speeds and damage
  are unchanged, mines still drop 3.2 m behind and sonic waves start at the car. Shots start ~1 m higher (1.5 m on the
  monster truck); aimed weapons aim at the target's centre, so they still hit.
- **Tripo for the hardware, procedural for thin shapes**: 4 Nano Banana sheets of 3 items (4 views each, 4K) were
  enough for 11 Tripo meshes (the ram's is no longer used); the spanner and the ram plate stay the greybox with flat swatches. Animated parts are cut out of the
  Tripo mesh by the nearest greybox primitive, so the greybox's pivots and muzzles hold. $4.98 of $6.
- **One atlas, one material per car**: the red zone takes the car's zone 1 (team) colour so the mount matches the
  paint, the magenta zone glows in the weapon's pickup colour; ~2.4k triangles a weapon, built lazily per kind.
  Pickups float the same model (merged to one mesh) in their beams; power-ups are a spanner, a shield and an eye.
- **The rocket launcher is an RPG** (owner, 2026-12-21; Rush's is a big tube on a post, ref/screens web_328622): the
  2 x 2 rack read as a cube. Procedural (no spend): tube on a yoke, flared muzzle, warhead out the front that vanishes
  after a shot and slides back in; one muzzle at the warhead tip (the four-tube cycling is gone).

## Front end (src/ui)

- **Modelled on Rush's own menus**, captured from the owner's ROM through the recomp (docs/menus-reference.md, stills
  in ref/rom/menus, never committed): title -> main menu (disc + row column) -> SELECT ARENA (icons board, live
  porthole with the arena icon tilted in, a window of rule rows) -> car select (per-player panels in a 2 x 2 grid,
  PLAYER n pill with B / A orbs, car on a pedestal, a 3-row scrolling window, A = done -> READY plate) -> battle;
  pause is Rush's PLAYER n PAUSED box with a plain list. Differences (no sign-in / mode select, stat bars, paint
  always on, results screen) are listed in that doc.
- **The look is a generated kit, rendered crisp** (docs/style.md, Menus): hand-drawn CSS shapes read as "tacky
  flash game", so the pieces are Nano Banana 3 sheets (refs: the ROM stills) cut by tools/uikit.py at 4 pixels per
  layout unit. The layout is 640 x 360 units because Rush's rows are ~1/15 of the screen tall (at 960 x 540 it read
  small next to the ROM stills). A pass that also rendered the menus at 640 x 360 and upscaled them nearest with
  scanlines, dithering and bitmap text was rejected by the owner ("WAY too much... corny and unreadable"): no screen
  filters; real text at native resolution; only the title logo keeps its paletted look. ~$0.76 of fal (SPEND.md `ui:`).
- **DOM over the game canvas**, one small extra WebGL renderer for the turntables / podium (drawn into canvases in
  the panels). The game itself runs the title's attract (GAMEPLAY's bots, a cutting chase cam), renders the setup's
  porthole (an orbit view copied out of its canvas) and idles behind the opaque menus. Game hooks: mode, onFrame,
  onPause, onOver, onEvents, onRendered, autopilot, camera; params field / team / parts / weapons / wheels / gravity /
  bots / botskill (src/app/game.ts header). `?menu=<screen>` opens the front end on a screen; match params skip it.
- **Input**: any device drives the menus (merged), the car select and pause read seats; a device joins a seat by
  pressing OK / Start / gas (joinActions). Menu actions ok / back / prev / next were added to controls.ts. Before a
  battle the seated devices are compacted to seats 0..n-1 so car i is seat i.
- **Parts** (data/parts.json, src/sim/parts.ts): engine / gearbox / tyres / frame multiply and add to the car's
  tuning (World PlayerSpec.parts -> carTuning); stat bars are scaled over every car x part combination. Manual
  gearboxes are real manual boxes since "Manual gearboxes" below.
- **Saves**: one versioned localStorage record (players' setups by seat, rules, cheats, settings), every field
  validated on load (src/ui/setup.ts cleanSave); tests in test/ui.ts.
- **CPU cars**: the setup's CPU CARS (fill 1-3 empty seats, never more than 4 cars) and CPU SKILL rows -> `?bots`,
  `&botskill`; the nav grid is built on the loading card.
- **CPU cars on by default** (owner: "a normal match had no CPUs"; was off by default): CPU CARS is 0 / 1 / 2 / 3 /
  FILL (`BOTS_FILL` = 4: a CPU driver in every empty seat), FILL by default. Saves went to v2: a v1 save's `bots: 0`
  (indistinguishable from the old default) becomes FILL once; 1-3 and any v2 value stay. Online the host's setting
  fills the empty seats across all machines (matchParams counts every machine's players).

## Chase camera (2026-12-21)

- **Owner: "there are some camera issues".** Measured first: `tools/camaudit.ts` runs the CPU drivers in every arena
  (2 seeds x 180 s x 4 cars, the stomper and the apex in every run) with a chase camera per car per view shape
  (16:9 = 1 or 4 players, 32:9 = 2 stacked), rendered at 144 Hz (and 60) through the game's FixedLoop, look-back
  pulled every 17 s, and counts per frame: camera behind geometry, car occluded, near plane cutting geometry or a
  car, car off screen, snaps, judder, roll, fov rate, steep pitch, car tiny / huge, by situation. The old camera
  (per 1.86 M camera-frames, 144 Hz): judder on **44-46%** of frames (the cars and cameras drew the latest 60 Hz
  tick: 0 / 1 / 2 ticks a frame), car off screen 1.9% (look-back 11%, landings 7%), snaps 2.1%, camera behind
  geometry 0.5%, near plane cutting walls 1.2% of 2-player frames (15% under roofs: its 0.3 m near plane is 0.8 m
  across at 32:9), a 135 deg fisheye across 2-player views, the car shrinking far ahead at speed (a world-space lerp
  lag) and dropping out of frame or under the camera on kickers (its height lag put the camera under the ramp).
- **Rush's camera measured** through the recomp (docs/rush-reference.md, The chase camera).
- **New camera** (src/view/camera.ts, every number in `camera` with notes): render-frame poses for the cars and the
  cameras (src/view/poses.ts: between the last two ticks, a cut on a respawn / teleport); a polar boom (yaw,
  elevation, length) on critically damped springs around a pivot that follows the car exactly sideways and rides
  its smoothed vertical speed (no lag up ramps or along flight arcs; bumps and landings settle on a spring; the
  pivot never sinks under the car); yaw behind the travel line (Rush), the nose when slow or reversing, the flight
  path in the air (flips and spins don't turn it), never rolled; Rush's speed stretch; air pitch follows 55% of the
  flight path; collision by a cone of rays sized to the near plane's rectangle, a slightly wider soft cone pulling
  in early on a spring, a hard clamp only when the camera itself would touch geometry, slow let-out; a short boom
  lifts / swings toward a clearer line, and a boom shorter than the car rises over the roof (near plane never in
  the car); under a roof the boom stays below it; wreck cam orbits pulled back and up; look-back and respawn are
  cuts; per car the boom scales with its height / length; per view a wide view keeps the horizontal angle under
  104 deg (2 players: 44-46 deg vertical instead of a 135 deg fisheye) and backs off to keep the car's size; fov
  kick +5 deg toward top speed (was +12), +2.5 on a boost strip; near plane 0.12 m.
- **After** (same runs): judder 0.1% (car) / 1.0% (view: mostly landings and hard clamps), car off screen 0,
  snaps 0.02%, camera behind geometry 0.05%, near plane cutting geometry 0, near plane in a car 0.2%, roll 0.
  Worse on purpose: "part of the car out of frame" 4.4% (was 3.8%) and "car big" 2.6% (was 1.5%), both in tight
  spots where the boom is pulled in (the old camera cut walls open instead), and steep pitch 1.2% (the over-the-roof
  view backed into a wall). 2 players: 6.6% / 6.4% (a narrower fov). Clips: `tools/camclips.ts` (runs/camera/*-
  compare.mp4, before on top).

## Car models, clean-up pass (car2)

- **Why the bodies were wobbly**: the glTF importer splits a Tripo mesh along every UV seam (~hundreds of loose
  islands), and the build decimated that 35k -> 8k: each island collapsed on its own, so panel edges tore apart
  (white slivers = the texture atlas gutter showing through cracks and smeared triangles across islands), silhouettes
  went jagged and flat panels went lumpy. The raw Tripo mesh itself was clean enough (runs/cars2/raw).
- **Fix: Blender retopology-lite + rebake, per car, free** (tools/blender/car_build.py): weld, close small holes,
  collapse-decimate to 11k triangles (was 8-9k; 4 cars on screen = ~45k of body), hard edges at 32 deg panel breaks
  - face-area weighted normals (flat panels shade flat), fresh angle-based UVs, the Tripo colour baked from the welded
    high mesh (Cycles, diffuse colour, 16 px margin, then every gutter texel filled coarse-to-fine so no mip level
    blends an empty gutter), 2048 albedo (was 1024; 1024 measurably softer on grilles at close range) + 1024 mask.
    Voxel / quad remesh (option b's full version) was not needed: at 11k the collapse on a welded mesh keeps the hard
    edges better than evenly spread quads; hand-modelling (c) not needed.
- **Tripo options measured** (option a): H3.5 multiview has no quad / smart-low-poly switch (Tripo's separate remesh
  endpoint would re-bake Tripo's blurry texture; not tried); `geometry_quality: detailed` + `texture_quality:
detailed` + 120k faces ($0.65) gives a 4K texture and crisper hard surfaces (grilles, wings, bumpers). Used for
  Brawler, Inferno, Apex, Vortex, Monarch, Interceptor; Hauler's came out worse (smeared grille) and stays on the
  standard mesh (assets/cars/hauler/tripo_hd_rejected.glb, not committed). The other 6 stay standard: clean enough
  after the rebake. $5.20 of the $6 car2 budget (8 calls; one brawler call was doubled by a client timeout).
- **Exposed wheels** (Apex, Sandstorm, Stomper; cars.json `arms`): the Apex's Tripo arms ended 10-20 cm below and
  inside the wheel hubs and the wheels were hollow from inside (back plate faced the wrong way). Tripo's arms are cut
  off in the build; the view draws an axle stub, an upright and two wishbones per wheel from the body to the wheel,
  posed every frame (travel, steer, big-tyres spread; one instanced draw per car). The wheel mesh got a solid inner
  plate with a hub, smooth normals round the tyre and step walls between the tread blocks (the dark slits).
- **Perf** (4 views 1920x1080 Stadium, Apex / Inferno / Brawler / Stomper): 60 fps (vsync), frame p90 16.9 ms, ~100
  draw calls, ~215k triangles. Texture memory for 13 bodies ~365 MB (was ~145 MB); if the 3400G is short, drop TEX to
  1536 or load only the match's cars.
- Review: `carshots close` (runs/cars2/before, after, contact.jpg = close + rear, before | after per car).

## Front end: RBN broadcast identity (2026-12-21)

- The owner rejected the Rush-kit menus as generic; of three directions (TV broadcast, night garage, graphic
  futurism; mockups in /tmp/opencode/ui-directions) he picked "mostly A with C's big vibes". The menus are now RBN, a
  2049 motorsport broadcast (docs/style.md "Menus"); flow, state and tests are unchanged (CarSelectState, ListCursor,
  setup.ts saves). Rush's pause box stays.
- A 1920 x 1080 design stage with CSS zoom instead of 640 x 360 units with transform: scale, so type is laid out at
  the final size (crisp at 4K) and the layout can use real pixel values from the mockups.
- Each arena owns an accent colour that floods its select / loading moments and tints that match's HUD callouts
  (Hud.accent); the HUD's layout stays the ROM one.
- No new generation: the logo is its own full-resolution source, the sponsors are the ad sheets' logos.

## Arenas 2: a real kit and eight redesigned arenas (2026-12-21)

- **Why**: the owner found the arenas boring (random rectangles, walls that don't meet the floor). Every arena is
  redesigned around a landmark and a signature moment (docs/arenas.md: concept, flow sketch, weapon logic).
- **Collision and visuals split** (src/sim/arena.ts): prims can be `deco` (drawn and baked, never hit) or `ghost`
  (hit, never drawn); `Arena.tris` lists the collision triangles first (same indices as the collision world, so
  lightAt / decals still work) then the deco. Collision stays simple (boxes, wedges, cylinders, convex prisms, ghost
  proxies under curved visuals); a test still guards the bake hash over everything drawn.
- **New primitives**: `poly` (convex prism with inset / bevel: plinths, frusta, spires), `lathe` (profile revolved:
  towers, tanks, domes, fountains, tyres, hoops when tilted), `sweep` (profile along a path, mitred: coves, copings,
  kerbs, handrails, pipes, jersey barriers), `tilt` on boxes / prisms / lathes, `tint` per piece (container paint,
  cars). Curved pieces carry smooth normals and their own unrolled lightmap chart (one chart per lathe / sweep, split
  every 90 m) and texture coordinates, so they bake and texture as one surface instead of a chart per facet.
- **Kit** (src/sim/arenas/kit.ts): perimeter walls stand on a 1.2-1.4 m collision cove (cars ride up it like Rush's
  bowls; the foot glow strip moves to the top of the cove), deco ribs with corbels and a coping; ramps are `ease`
  shaped by default (flat foot and top, they blend in), with edge beams, piers and handrails; decks are slabs on
  legs (drive under them) with plinths, capitals, beams, a fascia lip and railings (ghost collision boxes + deco
  posts and rails) only on the edges you shouldn't leave; kickers get cheeks, a lip plate and braces.
- **Set pieces** (src/sim/arenas/props.ts, all procedural, no downloads): containers, crates, tyre stacks / walls,
  crashed cars, jersey barriers, cooling towers, tanks, pipes, domes, fountains, statues, scaffolding, arches, ruined
  columns, fallen drums, ice spires, pines, lamp posts (with baked lights via `ArenaDef.lights`), trusses, billboard
  towers, a parked jet, a tanker truck, city buildings (cornice, string course, pilasters, awnings, water tanks).
- **Materials**: five new Mats (trim, struct, prop, prop2, rail) mapped per arena in data/textures.json (missing
  ones fall back: src/view/matNames.ts), plus a shared sheet (corrugated steel, cast concrete, rubber, LED screen;
  Nano Banana 3, $0.14).
- **Hazards without sim changes**: Atomic's reactor shaft and Dungeon's chasm are open pits below `killY` (fenced at
  ground level in Atomic, so only jumps and glides risk it); Tundra's river and the coolant spills are ice. Moving
  traffic / collapsing pieces would need dynamic collision: not done (the Dungeon bridge is already broken).
- **Verification**: `pnpm soak` (no arena with long stuck spots left after the fixes; spawn kills <= 5 / 36), `pnpm
soak wings all` (every air-only spot reached), `tools/arenashots.ts` (free-camera views, close looks at the repair
  and weapon spots, 1p chase and 4p views with the perf overlay into runs/shots/arenas2/<tag>/). Lightmap density
  dropped from ~5-6 to ~4.8-5 texels/m (Road Kill 3.0) with the extra surface.

## Car wings (car2)

- **Wings** (owner: "plain rectangles"): the only Rush reference we have of wings out is one still
  (ref/screens/web_328607: white swept wings from the car's flanks with a graphic, glowing pods / thrusters at the
  tips, smoke from the tips); the recomp's headless build has no renderer, so no new capture. Procedural, not Tripo:
  13 cars x 2 sides need one shape scaled per car, a mechanism that animates and paint that follows the zones; ~250
  triangles a wing (was 12). Deploy is staged over the sim's 0.22 s `wingsOpen` (slide out, then swing forward
  with overshoot), retract twice as fast, so the gameplay timing is unchanged. The wingtip vortices now start at the
  pod nozzles (`wingTip`): ~0.45 m further back (z ~-0.95 instead of -0.5), ~0.15 m lower, and 2.2-2.5 m out
  depending on the car (was 2.25 m for all).
  Before / after: runs/cars2/wings-before, wings-after (sheet.jpg).

## Tags (2026-12-21)

- Named driver profiles ("tags", from Heroes in a Hurry): name, last car setup and lifetime stats, kept by id so a
  rename keeps the records. Own localStorage key `rushbattle.tags` (not inside the menu save: a bad menu save must
  never cost anyone their record, and the tags export / import on their own), envelope `{ v, data }`, every field
  validated on load, `MIGRATIONS[n]` upgrade in order and write back; a corrupt or newer-build save goes to
  `rushbattle.tags.bak` before anything can overwrite it. Export = a JSON download + clipboard; import merges by id
  (a different tag with the same name gets a number). At most 40 tags, names 10 characters of A-Z 0-9 - . and space.
- A match counts only when it ends with a winner and at least one tagged human played; quitting or restarting drops
  it. Guests and CPU cars never get stats; kills of CPU cars still count as kills. Head-to-head is kept only between
  tags (matches met, kills / deaths between them, wins / losses = one won and the other didn't).
- Accuracy is hits / shots per weapon from the sim's `fire` and `hit` events, capped at 100% (sonic and splash shots
  can hit several cars). The ram and collisions have no shots ("crash" kills: collision and ram wrecks).
- Self-wrecks are kills with no other killer (flipped, stuck, fell out, roof crash). Airtime is time with no wheel
  contact; wing time the part of it with wings open; distance is speed x time while alive.
- The car select asks "who's driving?" on join only once any tag exists (a fresh machine isn't nagged; the GUEST chip
  with Y shows how). Y (look) or a click on the chip changes tag at any time before locking in.
- Arena select previews are pre-rendered loops (tools/arenaloops.ts -> public/ui2/arenas/*.webm, 6.7 MB), not a
  live arena: building an arena (`Game.configure`) measured 0.8-3.3 s of main thread per switch (Road Kill worst),
  plus a second long task for its textures. Now a switch is a class flip on 8 preloaded <video>s: 5 ms in the
  handler, no long tasks, frames stay at 16.7 ms while scrolling (runs/uidir/prof2.mjs). The game idles behind the
  venue. Rerun the tool after an arena's look changes.
- Mutators: the setup reads GAMEPLAY's rules schema generically (src/ui/mutators.ts), so new rules need no UI work;
  the rulebook groups them (presets, match, weapons, cars, physics, chaos) with the description of the selected
  rule shown large on the right.

## Rules and mutators (2026-12-21)

- **One rules object, one engine.** `Rules` is a flat id -> value object whose schema, ranges, descriptions,
  conflicts and presets live in data/rules.json (src/sim/rules.ts types and parses it). src/sim/mutators.ts is the
  only code that reads a rule: the World calls it at fixed hooks (tune / carTune each tick, start, tick, attack,
  damage, onHit, onKill, credit, onCrash, canFire, usesAmmo, spawnWeapon, pickupKind, spawnPenalty, hostile,
  turnRate, ricochet, explosive, winner) and keeps no per-rule branches. Numbers for modes and mutators are in
  tuning.json `modes`.
- **Effective tuning per tick.** `world.T` is spec.tuning with the rules applied (shallow section copies, ~20 small
  objects a tick); when no rule changes the tuning it IS spec.tuning, so a default match replays bit for bit (test)
  and the live tuning panel still works. The tuning-backed rules (kills, teams, neg, respawnDelay, spawnShield,
  pickupReturn, tyres) override tuning.json only when given, so tests and tools that set the tuning keep working.
  Per-car changes (speed, weight, size, grip, toughness, handicap, juggernaut) go on car.T after its model / parts.
- **Its own RNG** (seed ^ const): turning a rule on never shifts the World's stream. Everything stays deterministic
  (tests run presets twice).
- **Game speed** splits `world.dt` (real seconds per tick: the game loop, bots) from `world.simDt` (game seconds:
  physics, clocks, timers). Slow-mo and turbo change nothing else.
- **Low gravity keeps grip** (car.groundStick, low-gravity levelling in the air, slower flip-wreck): at 0.17 g the
  tyres had a sixth of their load, CPU drivers took 3 pickups and 0 kills in 90 s; with the stick 9 and 4; at 0.3 g
  11 and 7 (normal: 14 and 7). Moon Battle uses 0.2.
- **Knockouts is a rule, off by default** (Rush: a wreck is your own fault). Rocket Arena soaked 11 flip-wrecks to 5
  rocket kills, so it, Chaos, Pinball, Kaiju, Bigfoot and Floor Is Lava turn knockouts on (a wreck or a burn within
  rules.assistTime of an enemy's hit is that enemy's kill).
- **Modes:** King of the Hill's zone sits on a spawn spot (always drivable) and moves every 30 s; points only when
  alone in it. Tag: IT can't be hurt and can't fire; any hit or bump on IT passes it (no tag-back for 2.5 s; 1.5
  passed it every second). Juggernaut: 4x health, 1.8x weight, 1.5x damage; only it scores kills; killing it scores
  and crowns you. Last Car Standing: lives; out cars stay dead; a clock ranks lives then kills. A tie at the clock
  goes to overtime (next point wins; SUDDEN DEATH: every weapon hit kills).
- **Hazards:** lava covers the ground floor (the median spawn height) for 9 s in every 38 (5 s warning, 25 hp/s; at
  34 hp/s and 4 s warning lava took 15 of 34 deaths); spawns in it are avoided. The ring closes over the time limit
  (or 4 min) to 24 m. Meteors are rocket shots with owner -1 dropped from under the ceiling (indoors they mostly hit
  the roof), with a red ring 1.6 s ahead; 60% are aimed at a car's lead. Minefield mines are owner -1 and hurt
  everyone. The hot potato passes on a bump between enemies; the blast's kill goes to whoever passed it.
- **Roulette:** a curated pool of 22 spells (each a partial Rules over the match's), never the same twice in a row;
  rules a spell may touch are marked `live` in the schema (tested).
- **Cuts:** random car every life (the car views and the effects' cloak meshes are built per match; needs the car
  views to swap a model mid-match), ghost cars with only the weapon showing (the view hides the whole car), drunk /
  mirrored controls (input layer, not the sim), turbo start (the boost pads already do it), "infinite wings" (wings
  never stall here; SUPER WINGS doubles the lift instead), slow-mo as its own rule (it's GAME SPEED), sudden death as
  a mode (it's what overtime does).
- **Checks:** test/rules.ts (a block per family plus every preset with four CPU drivers, deterministic);
  `pnpm soak rules [preset|all] [arena|mix] [secs]`; `node --experimental-transform-types tools/ruleshots.ts
[name|all]` -> runs/rules/<name>/ (sheet.jpg, clip.mp4; dev server up). `?watch` makes every seat a CPU driver.

## Release 1 (2026-12-21)

- **Live at https://rushbattle.couchbox.games** (docs/deploy.md): a static nginx-unprivileged container behind
  the host's reverse proxy, like grudge / quicklore but with no server of its own (local split-screen only).
- **First load** (title screen, gzip on the wire): ~26 MB, was ~49 MB. Lightmaps ship as lossless WebP (exact, so
  bilinear taps at chart edges match; 9.6 -> 6.4 MB an arena; converted in the build, cached by hash, the PNGs stay
  the bake's output); the boot game loads the arena the title's attract shows first (it loaded Stadium, then
  another); the arena-select loops (6 MB of WebM) download when the venue screen first opens, not with the title.
  index.html has a loading screen (logo + bar over THREE's loading manager). Not done: the 13 car GLBs (5.9 MB) still
  load at boot (the car select's turntables build bodies synchronously; lazy bodies would need async displays).
- **Car textures:** only the match's cars keep their body textures on the GPU (the others are disposed at match start
  and upload again if a menu shows them; they piled up over matches before); LOW / MEDIUM draw the bodies at 1024 /
  1536 px (a downscaled canvas, the full image kept to go back up). GPU texture estimate in a 4-car match: 241 MB
  (HIGH), 174 MB (LOW).
- **Perf** (tools/perf.ts, release build, 4 split views 1920x1080 of CPU drivers, RX 5700 / Ryzen 5700G, vsync off):
  normal rules 460-530 fps, frame p90 2.5-3.1 ms, 123-228 draw calls, ~300-390k triangles, JS heap 100-135 MB; CHAOS
  370-500 fps, p90 2.6-3.5 ms. Weak profile (CPU throttled 4x, LOW: half render scale, 1024 px cars): normal 80-93
  fps, p90 13.8-17 ms; CHAOS 66-93 fps, p90 14-17 ms except Tundra / Downtown (28-30 ms: the HUD canvas text and
  bots). GPU-side weakness is not simulated (no iGPU here; SwiftShader is far slower than any real one).
- **Dungeon chasm:** it is a designed bottomless pit (docs/arenas.md), but a car took ~3 s to fall to the global kill
  plane (y -40) under the arena. `ArenaDef.killY` (Dungeon: -7) wrecks it just below the floor. Soak: 0 ticks out of
  the arena.
- **HUD:** "FIRST TO N" reads the match's rules (world.T); with no points limit it says PLAY TO THE CLOCK; unlimited
  ammo shows ∞; the health bar and the low-health flash divide by the car's own max hp (a heavy frame tops out full).
- **Meteors** are a tumbling glowing rock with a fire tail and heavier smoke instead of a rocket body.
- **Arena-select loops** re-recorded after the arena redesign; the Dungeon's orbit runs under its roof (the old loop
  showed the roof from above: black).
- **Pickup swap** (owner: "drive over a new pickup, it should replace yours"): a held weapon no longer blocks weapon
  pickups. Driving over another weapon swaps (new one at full ammo; the old one goes home after PICKUP RETURN, as if
  it ran out); the same kind from another spot reloads to full; power-ups as before. Rush 2049 does the same: the
  GameFAQs guides say a weapon "is gone until they grab a new weapon or it runs out of ammo", and reload by waiting on
  your weapon's spot (it returns there when you run out). Rule `pickupSwap` (WEAPONS, default on; off: the old
  drop-first behaviour). One pickup a car a tick (no ping-pong between overlapping spots). Bots: armed, they detour
  for a weapon worth 0.25+ more (WANT) or the same one when at half ammo or less; 3 min soaks on all arenas: kills as
  before, no swap loops.

## Stadium bowl (2026-12-21)

- Owner: "the crowd on the Stadium doesn't look right: there's no stadium sections or staircases". The textured
  cone of crowd (one draw) is replaced by a built bowl, src/view/stadium.ts, deco only (outside the arena wall and
  the air fence; nothing in the sim or the lightmap charts changes): two tiers in 32 sections (lower 101-132, upper
  201-232) with aisle staircases (two steps a row, yellow nosings, centre handrails), a cross walkway in each tier
  with a vomitory per section (slot, dark mouth with a warm light, rails, SEC plates either side), a concourse under
  the upper tier's 2 m overhang (gates A-P, lit concessions, soffit lamps), the suites band (tinted glass, warm /
  TV-lit ceilings, a press box west), an LED sponsor ribbon on the upper fascia (billboards.ts, same draw as the
  band), two video screens on the rim (standings; KILL / THROUGH THE HOOP! flashes) and six lattice floodlight towers
  whose heads are the baked ring in data/lights.json (moved to r 155, y 73 to sit on them; rebaked).
- The bowl's light is baked once at build into vertex colours (the six heads with occlusion by the tiers, sky, shade
  under the overhang, AO at tread backs): no textures, no lightmap area taken from the play space.
- Crowd: one draw of per-row cards (a fragment shader draws each seat: seat back, seated / standing person, raised
  waving arms; occupancy with gaps per section; far away each seat becomes a shirt-and-head block pulled toward a
  dark crowd tone, so no shimmer) and one instanced draw of ~1000 low-poly figures (38 tris) in the front row, which
  swap with their card seat by seat between 70 and 100 m (same integer hash in JS and GLSL). Cheering per section
  (32 uniforms): a kill stands up the stands near it, the hoop jump the north end (and the south a bit), and an idle
  Mexican wave runs round once a minute; driven from game.ts (`props.userData.crowd.handle / update`), on `w.time`
  so the arena-select loops stay deterministic.
- Cost (tools/stadiumshots.ts, 4 views 1920x1080, this machine): +18 draw calls (5 a view when the whole bowl is in
  frame), +~110k triangles a view, 4-view render 1.3 -> 1.6 ms uncapped (structure 0.07, cards 0.03, the rest ~0.01
  each); 60 fps either way. Build: ~60k structure tris baked in ~0.2 s at arena load.

## Weapons 2 (2026-12-21)

- **Roof weapons have no base plate.** The owner found the pads and pedestals stupid-looking. The models are cut at
  the pad's top and the game seats each on its car with a cowl raycast onto the body (no gap on curved roofs); mount
  heights come from the body itself (tools/mountfit.ts), so they sit flush. Cars with something on the roof were
  re-placed: Pip on its jet pod, Cabbie ahead of the taxi sign, Apex on the engine cover, Hauler clear of its light bar.
- **Pea shooter and land mine from the pipeline** (NB3 sheet 4 + Tripo, cleaned up like the cars), not by hand; a
  procedural pea was tried first and dropped on the owner's call.
- **Peas, not tracers**: a round white-hot ball with a 0.05 s soft trail and a ring pop on a hit; the gatling keeps
  its tracer streaks (it's the machine gun).
- **Mines read per view**: your own (or a teammate's) mine shows a green lamp in your view, everyone else's blinks
  red, faster as an enemy closes in. One uniform per view (`Fx.setViewer`), no extra draws.
- **Pickup beams are soft**: fresnel falloff to nothing at the edges, fade off the ground and toward the top, alpha
  ~0.07-0.19 additive (was up to 0.5), faint within 14 m of the camera, up to 2.2x stronger past 110 m where they are
  thin, so they still mark pickups across the arena without washing out a view.

## Projectiles (2026-12-21; docs/weapons.md "Projectiles")

- **Real rounds** (owner: "make the weapons shoot REAL projectiles"): grenade canister, RPG round, guided missile and
  gatling casings are models from the same pipeline as the weapons (greybox -> one NB3 sheet -> Tripo -> Blender
  cleanup and rebake, $1.75), not hand-built; flames, smoke, the plasma bolt and the sonic field stay GPU sprites /
  shaders. One instanced draw per kind, nothing allocated per frame.
- **The rocket is slow, homes and runs out of fuel** (owner's change from Rush's unguided rocket): 42 -> 30 m/s, locks
  the nearest enemy in a 22 deg cone, 0.9 rad/s turn with a lead, 1.9 s burn (~57 m powered), then it falls and
  tumbles and still explodes on impact. Damage, splash, ammo and refire unchanged. Bots now get rocket kills (none
  in the 120 s soaks before; 2 of 9 arenas after).
- **The missile is fast** (owner): 36 -> 68 m/s after a 0.2 s spool-up out of the pod, turn 2.3 -> 3.6 rad/s, life
  7 -> 4.5 s, still stopped by walls. One hit kills, as before; bots only fire it with a clear lane out of the pod.
- **Grenades are physical**: a 0.22 m canister that bounces off floors, walls and friendly cars with restitution and
  friction, rolls once a floor contact is soft, and goes off on the hard contact after 5 bounces, on its 4 s fuse or
  near an enemy (as before). Rolling contacts don't count as bounces, so a grenade on the floor waits for its fuse.
- **The sonic front eases out** (r = R (1 - (1 - t)^2) over 0.4 s, was linear over 0.45 s) and the sim's hits and the
  view's shell use the same function, so a car flips exactly when the shell reaches it.
- **The sonic blaster clears the crowd** (owner: "the radius is too small"; Rush's isn't measured, the FAQs only say
  it flips cars near you): radius 20 -> 32 m (the dome grows to it, still in sync), kill radius 8 -> 9, damage still
  linear to 0 at the rim; the shove (8 -> `push` 10 m/s) and lift now fall off as 1 - k^2, so they stay strong
  through mid range. Before, only cars within ~14 m flipped and 18 m was a nudge; now ~10 m wrecks, 14-24 m
  barrel-roll and land (78-35 damage), ~30 m is a nudge. Bots fire it with an enemy within 0.4 radius (12.8 m, was
  12). Stadium soak 4 bots: sonic 18% of kills before, 24% after (gatling still first). Clip: runs/sonic2/.
- **Tracer streaks were 115-150 m long**: the live streak took the full velocity as its length (the per-weapon
  shutter in SHOT_LOOK was never applied). Gatling tracers are now 6 m, plasma bolts a 3 m elongated core.
- Not done: screen-space refraction for the sonic field (a full-screen copy per view; the noise shell reads without
  it); LOD switching per view (the rounds are small; the casing always flies as its LOD1).

## HUD 2: the broadcast HUD (2026-12-21)

- **Why**: the owner: "the in-game HUD sucks". The ROM-style HUD (steel capsule bar, glossy disc, 7-segment LCD,
  Barlow italics with outlines) clashed with the RBN front end the owner liked and was unreadable at quarter-screen.
- **Two mockups** over real frames (runs/hud2/mock-a-_, mock-b-_): A corner plates + one scorebug where the views
  meet, B one lower-third rail along the bottom of each view with a clock tab. B ate the bottom of every view, spread
  its parts 1900 px apart in the stacked 2-player view and had no hierarchy (the score was as small as the name); A
  won and was refined (shape moved off the P-number tab where "1" + dot read as "!", hill / IT duplicated in the bug
  and the strap dropped from the bug, digits live).
- **Health moved off the car**: the bar under the car is Rush's, but it sat where the car is and competed with it; the
  plate in the corner has the same bar (10 segments, the car's own max) and the weapon beside it.
- **Rules HUD folded in**: rulesHud.ts no longer has its own full-screen canvas; it supplies the bug's mode / clock,
  the straps, car tags and the floor rings to hud.ts's canvas (one canvas, one clear).
- **Cost** (tools/hudperf.ts, 4 views 1920x1080, CPU throttled 4x, the old HUD from a HEAD worktree on another port
  measured interleaved, JS time in the HUD's draw per frame; the machine was shared so runs vary): normal 3.1-4.5 ->
  1.5-1.7 ms, CHAOS 4.6-5.8 -> 2.1-2.5 ms, 2 players 1.7 -> 0.7 ms, King of the Hill 3.5 -> 1.4 ms. Text was the
  cost (strokeText outlines, gradients, LCD paths every frame); now panels are built once into a 2048 atlas (one
  texture to blit from; ~7 builds / s in CHAOS, mostly score / plate changes) and ticking numbers are cached digits.

- **The RPG through the pipeline, glows down** (owner: the procedural RPG looked handmade, its lavender rings bloomed
  into halos): sheet 5 + Tripo, cleaned up like the cars; same tilt, parts (`tube`, `warhead`) and muzzle as before.
  Weapon glow strengths now stay near 1 (were up to ~4) so the bloom never makes halos; no glowing rings on the RPG.

## Surroundings (2026-12-21)

- Owner: "any other outdoor arenas with a skybox etc. need the same polishing touches" (as the Stadium got). The
  generic ring of 64 window-textured boxes is gone wherever an arena has surroundings (src/view/surround.ts, one file
  per arena in src/view/env/); deco only, nothing inside the air fence (test/surround.ts checks every vertex), seeded
  so the arena-select loops stay deterministic, driven on `w.time` through the same `props.userData.crowd` hook as
  the Stadium.
- **Tundra**: the hall's flat black roof plane is gone (the light banks stay): a moonlit snowy valley with layered
  snow-capped ranges, a frozen lake with ice-fishing huts and a lit shore path, a timber lodge with warm windows and
  chimney smoke, a gondola with moving cabins up the west hill, ~1100 snow-laden pines, an aurora and snowfall.
  **Atomic**: the wider plant: ring road with sodium lamps and a security fence, turbine hall, containment dome,
  three cooling towers venting lit steam, a banded stack, tank farm and pipe racks, a switchyard with transmission
  lines on lattice pylons marching away, warning beacons, a distant town, a low sodium-lit cloud deck.
  **Downtown**: the hillside city: street grid with moving traffic and sodium lamps, blocks with cornices, setbacks,
  shopfronts, water tanks, antennas with aviation lamps and lit blade / roof signs, an El viaduct on the hill with a
  train crossing every 90 s, landmarks (a pyramid, a stepped deco tower, a red-and-white TV mast), skyline rings, the
  sun just set in the west. **Plaza**: a boulevard ring with palms, planters, cool lamps and traffic, a glazed mall
  with lit shopfronts and people, a covered skybridge to three glass office towers with lit crowns, a forecourt
  fountain, shops and blocks beyond, an overcast evening. **Road Kill**: freeways on piers on all four sides (two
  levels) and a loop ramp with streams of head- / tail-lights, lamp masts, four pole billboards, a refinery east
  with distillation columns, tanks, lit racks and two burning flares, warehouses, a sunset sky with clouds.
  **Melee**: you see out of the hangar now: upper walls with a clerestory window band, through it a night airfield
  (runway and taxiway lights, approach strobes, control tower with beacon, parked jets under flood masts, other
  hangars) under a moonlit sky. **Dungeon**: fully enclosed (no outside to dress); untouched.
- How: one vertex-coloured mesh per 60-degree sector (view culling) whose light is baked at build (sky / ground
  hemisphere, the arena's moon or sun, each local lamp with falloff, contact AO) and whose facade windows are drawn
  in the fragment shader per cell (lit share, warm / cool / TV, blinds, sills, slabs; averaged when a cell is under
  ~3 px, so no shimmer); far away layered silhouette rings (ridges with snow lines and forest teeth, stepped city
  blocks with windows and aviation lamps, works with stacks) at 600-880 m for parallax; one instanced draw of light
  sprites on segments (traffic, gondolas, beacons, strobes, flares; at least 1.6 px so they never vanish); one of
  puffs (steam, chimney smoke, flare smoke) and one of snow. Fog per arena shades into the sky's horizon with
  distance (air), so far pieces melt into the sky. The sky (backdrop.ts) gained per-theme options (themes.ts `sky`):
  moon disc + halo, a sun glow below the horizon, an fbm cloud deck lit from below, aurora curtains.
- No paid generation: everything is procedural (the brief allowed NB3 up to $6; the shader-drawn facades and
  silhouettes integrate with the baked light better than cards would have). No arena geometry or data/lights.json
  changed, so no rebake.
- Cost (tools/envshots.ts, 4 views 1920x1080, render-only, shown vs hidden): Tundra +0.42 ms / +8.5 draws a view,
  Atomic +0.13 / 7.8, Downtown +0.25 / 7.8, Plaza +0.21 / 7.5, Road Kill +0.18 / 8.3, Melee +0.08 / 7.0; whole 4-view
  render 1.6-2.1 ms. Build ~50-150 ms at arena load.
- Menu buttons: the button printed A confirms, printed B goes back, on every pad (Xbox / PlayStation south / east,
  Switch-layout east / south, GameCube A / B); Start confirms too. HIAH (quicklore) instead puts confirm on the east
  button everywhere (Nintendo positions: Xbox shows a red B); the owner wants A on Xbox, so we only follow it on
  Switch pads. Text hints (tickers, the rundown's header, LOCKED IN's undo) use the device's own labels.
- The battle setup is two steps (src/ui/setupFlow.ts): pick the stage (arena list + preview, A confirms), then set
  the rules (the match card slides in for that arena, which is a locked chip in its header, not a row). The arena
  was reading as just another rule.
- The menu stage fills the viewport (wider at ultrawide, taller at 16:10) instead of a letterboxed 16:9 box, so
  full-bleed backgrounds and veils reach the screen's edges (the owner saw a dark band at the left in a browser
  window that wasn't 16:9). `tools/uilayout.ts` (run by uishots on every screen; `uishots sweep` = 720p, 1080p,
  1440p, 4K, 3440x1440, 1920x1200; STRESS=1 long names) reports wrapping, truncated / clipped / off-screen text,
  text painted over and overlapping blocks; headlines with long names shrink to fit (dom.ts fitText).

## Brake-turns and drifts (2026-12-21)

- **What Rush does** (new probe runs bt1-bt8, docs/rush-reference.md): B + stick from a straight run spins the car
  round on the brakes, more the faster you go: 28 deg by the stop from 20 m/s, 71 from 27, 132 from 32 at half
  stick, a full 180 in 1.45 s (29 m) from 39 m/s, ~175-205 deg from 46 m/s even at 0.3-0.5 stick. A short B + lock
  then gas swings the tail out ~20-35 deg and it grips again within ~0.5 s. At a standstill B + stick does nothing
  (B never reverses in Rush).
- **What we had:** never matched, so no commit broke it. The bisect (brake + full lock from 25 m/s, every commit from
  42ca6fb to 9579e4f) gives the same numbers throughout (36 deg by the stop, then reverse turned it back the other
  way: 180 after 3.6-3.8 s); only d9d9d2e (reverse delay) added ~0.2 s to that. Our tyres let half stick spin the car
  under braking like Rush, but at full lock the fronts went past their peak slip and the car ploughed (39 m/s: 83 deg
  vs Rush's 182). Probably what felt "gone": the full-lock spin and the 180 at battle speeds.
- **Brake-turn** (`car.brakeTurnGrip` 0.3, `brakeTurnSpeed` 30): brake x stick^steerExpo x speed/30 cuts the rear
  grip toward 0.3 (Rush fit, `pnpm drive` prints all six runs within ~15%). Brakes now act in any direction of travel
  (a car spun past 90 deg keeps braking instead of rolling free).
- **Pivot** (ours; `pivotSpeed` 7, `pivotRate` 3.2, `pivotAccel` 9, `pivotGrip` 0.15, `pivotStick` 0.3): below 7 m/s
  brake + lock turns the car on the spot at up to 183 deg/s (tyres scrub, brakes don't fight the turn), so a
  brake-turn that runs out of speed short of 180 finishes it instead of stopping and reversing the other way. 180s:
  1.27 s from a stop, 1.45 s from 8 m/s, 1.6 s / 11 m from 25 m/s, 1.27 s / 30 m from 39 m/s (before: 2.7 / 3.0 / 3.8
  s via the reverse J-turn, none at 39). Reverse still engages with the brake held at a stop and the wheel straight;
  once reversing, steering reverses round as before.
- **Brake drift** (ours; Rush only flicks): a brake-turn or the slide button that swings the tail past `driftEnter`
  (10 deg) arms a drift; with the brake / slide let go and the gas on, the rear grip drops to `driftGrip` 0.6 and a
  capped yaw assist (`driftHold`, `driftDamp`, `driftAssist` 10 rad/s^2) holds the slip at the stick's angle: centred
  17 deg (wide, keeps speed), half stick 28, full stick 35 (`driftAngle`; tight, scrubs speed). Countersteer or lift
  off and it straightens in under ~0.5 s with no swing the other way (<5 deg); the assist straightens the car while
  the grip comes back (`driftOut` 0.35 s). Normal cornering (3-4 deg of slip) never arms it, so the slide button held
  down, jumps, wings and grip driving are bit-identical (runs/physics2/same.ts); after the slide button is let go the
  slide now holds on the gas instead of fading.
- **Bots**: reverse out of dead ends with the wheel straight until reverse engages (else they'd pivot); brake into
  turns at 0.6 stick, full lock (a brake-turn) only for a goal behind; countersteer out of a drift once the nose is on
  the goal. A pivot branch for slow bots made them worse (spun in place 11% of the time) and was dropped. 4 bots x 6
  arenas x 8 seeds x 90 s: kills 435 vs 432 before, self-wrecks 209 vs 212, mean speed 11.3 vs 10.9 m/s.
- Tests: test/physics.ts (180 time / reach from 0 / 8 / 25 / 39 m/s, Rush yaw fit, straight braking and reverse, drift
  entry / hold / let-go / countersteer, no drift in normal cornering, the `pnpm drive` numbers pinned, determinism).
  Clips: `pnpm shots braketurn|brakedrift` (Plaza's long lane).

## Online (2026-12-21)

- **What (the owner):** four cars across machines in any mix (two on the couch here and two there; each machine shows
  split-screen for its own players only); CPU cars fill the battle as the host's CPU CARS rule says. Rush itself had
  no online play; this follows HEROES IN A HURRY (~/Projects/quicklore), which shipped it on the same pieces.
- **Built on @kindling/net, as HIAH:** the relay (4-letter rooms, `/net/info` with player counts, `/net/stats`) on the
  Vite dev server and in the production node server (tools/server.ts); LobbyHost / LobbyGuest for the menus;
  LockstepHost / LockstepGuest for the battle. Kindling unchanged. src/app/net.ts is the protocol (no DOM, node
  tests drive it), src/ui/online.ts the front end's side, src/ui/screens/online.ts the ONLINE screen.
- **Menus:** the rundown's ONLINE: HOST A ROOM (the room opens with its code and the host goes on to the two-step
  battle setup, which every guest watches live: stage, then the match card, the host's rules) or JOIN A ROOM (type
  the code on the keyboard, or the on-screen letter pad with a pad: stick / d-pad, A types, B deletes, Start joins;
  typing never seats a keyboard half). The four seats are the four cars on every machine: the host's pads keep the
  input seat they joined, a guest's device gets the first free seat and that guest's input system moves the pad
  into it, and seats held elsewhere are blocked, so the car select's column i is seat i everywhere. Each machine
  runs its own seats' car select (car, parts, paint, livery, rims, team, tag: tags and records stay per machine) and
  reports it; the others' columns mirror the reports; the host's all-ready countdown starts the battle (a guest's
  own countdown waits for it). A guest only goes where the host's phase says (setup / cars / loading / match /
  results); B on a guest's setup, or the rundown from any room screen, asks twice and leaves the room. A room chip
  (code, role, machines, ping) sits at the top of the room's screens.
- **Battle start:** the host's countdown builds one spec: the Game params (src/ui/setup.ts matchParams: setups of the
  occupied seats in seat order, then CPU cars, the host's rules / mutators / cheats, a random seed), seat -> car,
  names. Every machine builds that World (`&local=` its cars, `&pads=` their input seats: one view each) behind the
  loading card; guests report their arena is up; the host starts the lockstep when all have (or after 20 s) and
  everyone cuts to the battle on the start message. CPU drivers think only on the host; their commands travel in
  the frames. Commands travel as one integer (sticks / pedals in thousandths, buttons as bits; src/sim/netcode.ts)
  and the host steps on the unpacked commands too.
- **Input delay: max(3, 2 + round trip in ticks), at most 12** (src/app/net.ts `inputDelayTicks`), round trips
  sampled on the menus (median; a guest building its arena answers pings late and gave 12 ticks before). One tick
  under HIAH's 3 + RTT. Measured with tools/online-test.ts (key down -> the tick that applies it, on the page's own
  clock; headless Chromium, three pages on one machine, LAN-like 3-4 ms ping): offline 7-13 ms; online D = 3, host
  55-62 ms and guest 53-62 ms, i.e. +~50 ms (HIAH's rule would be 4 ticks, +67 ms, on the same link). A fixed 2
  stalled the host 775 times with 16 visible hitches in 23 s (0 with 3) and wasn't faster: the host waited for the
  guest's input anyway. At 40 ms of round trip the delay is 5 ticks (83 ms; HIAH 100). The physics is untouched.
- **Determinism across machines:** Kindling only fingerprints the float math (`mathPrint`) and warns; HIAH's sim
  barely uses trig, ours is quaternions and trig everywhere (cars, bots, arenas built from sin / cos at load). So the
  sim's transcendentals are our own: src/sim/dmath.ts ports fdlibm's sin / cos / tan / atan2 / asin / acos / exp /
  pow (what V8 is built on) and V8's hypot in plain IEEE arithmetic, so every engine gets the same bits. On V8 they
  match Math.* bit for bit (millions of random inputs; test/net.ts) except pow (V8 has another pow; within an ulp):
  `pnpm drive`'s output is byte-identical and the arenas' bake hashes didn't move. A test fails on any
  Math.sin / cos / tan / atan / asin / acos / exp / pow / hypot / log / random in src/sim. The rest of the audit:
  Maps / Sets in the sim are filled in sim order (crash cooldown keys, rule ids in param order: the spec travels as
  a param string, so order survives); no DOM / clock / camera feeds the sim (steering is the stick, not
  camera-relative; look-back is view-only); fixed tick, no frame dt in the sim; mutators, the roulette, meteors,
  pickups, random spawn weapons use the World's RNG; the arena-select loop is a video; CPU drivers run on the host
  only. Known hole: the tuning panel (`) edits the shared TUNING live, which would desync an online battle (dev only).
- **Hashes and desyncs:** the World hashed every tick in sections (cars, shots, mines, pickups, match, rng, clock;
  exact float bits; src/sim/netcode.ts), so a desync names the part and the tick; guests compare and tell the host;
  `[net] OUT OF SYNC ... AT TICK n: CARS` in the console, a toast in dev builds.
- **Pause online:** a local menu, as HIAH: the battle goes on and the pausing player's car coasts (idle commands).
  The host's QUIT ends the battle for everyone (back to the car select); a guest's QUIT leaves the room. No RESTART
  online.
- **Leaving (as HIAH):** a guest late for 0.3 s stalls the battle with WAITING FOR P3 everywhere; after 10 s a CPU
  drives its car (sooner if it said goodbye: a guest leaving the room hands its cars over at once); a guest whose
  socket drops reconnects with its tab's client id within 10 s and replays every frame; the host leaving ends the
  battle for everyone (back to the online menu with the reason). Another build is refused by the relay.
- **Full time:** every machine reaches it on the same tick; the host's results end the lockstep; a guest a few ticks
  short goes to its results on the end message. The host picks what's next (rematch, cars, arena); guests follow.
- **Tests:** test/net.ts (in-memory relay on a virtual clock: seats across machines with a two-pad guest, reports
  validated, the host's menus mirrored, a leaver's seats freed; the loading handshake; 1500 ticks of lockstep with
  CPU cars, rockets, meteors and the roulette on the same hash every tick, a guest leaving mid-battle; a desync
  caught on its tick with the section; the codec; dmath vs V8). tools/online-test.ts (`pnpm online`, ~2 min:
  headless host + one or two guests through the real menus with the keyboard, a full battle with a CPU car and
  mutators, the same tick / hash / scores at full time on every machine, a rematch, the host's QUIT, `--drop`).
- **Tags across machines (as Grudge, which sends a slot's tag name and tag id; HIAH sends the name):** each seat's
  report carries its tag's name and id; the spec carries a name per car. Every screen on every machine names each
  driver by its own tag: car select columns (other machines' columns show their tag, no tag hint, can't open the
  picker; a tag another machine holds is greyed out in this one's picker: an imported copy can't drive two cars),
  the loading card, the HUD (plates, kill feed, WRECKED / callouts, markers), results and rematches (src/ui/tags.ts
  `remote`, `name(car)`). Stats as Grudge: each machine folds the match into its own tags only; other machines'
  drivers get no stand-in tags, so head-to-head records only rivals whose tags live on the same machine (the book
  already drops `vs` entries for ids it doesn't have). A guest driver shows as P-n / "Player n" everywhere.
- **Not done:** invite links (HIAH has them; phone / touch guests came with "Mobile play" below); Firefox / Safari not tried on real hardware
  (dmath covers the transcendentals, everything else is IEEE).

## Landing page (2026-12-21; site/README.md)

- `site/`: a short, loud front page in the menus' RBN look (fonts, colours, arena accents, big numerals): the hero with
  the four-way split and PLAY, the paddock ticker, four numerals, four beats (one line and one loop each), the eight
  arenas on their accents, the controls in one line, PLAY again. The owner asked for "simple short key stuff, make it
  seem fun"; a phone gets a note that the game wants a pad or a keyboard.
- Served as QUICKLORE / Grudge do: `/` the page, `/play` the game (tools/server.ts), old `/?...` links redirected to
  `/play?...`; on the dev server `/` stays the game (every tool's URL) and the page is `/site/`.
- Every picture is the game, re-runnable (`pnpm site:shots`): P1's hoop run is scripted on top of CPU drivers and the
  busiest window over several seeds is filmed. Loops are H.264 mp4 (animated WebP of this footage, crowds and
  textures, came out 3-4x bigger); below the fold they load only near the screen (the page's one small script).

## Layout flow: no dead ends (2026-12-21; docs/arenas.md "Never back up")

- Owner: Downtown "and probably others have stupid dead ends: a ramp that juts right into the wall, an alley with no
  way out except turning around"; the acceptance rule is "I should never have to back up unless I drove straight
  into an obvious wall". `tools/flowcheck.ts` checks it per arena on the collision world and the real sim (turning
  circles measured from every car, no handbrake: the widest is 9.5 m at 10 m/s, 15.7 m at 20 m/s; brake-turns are not
  relied on) and draws a top-down map per arena (runs/layout2/<arena>/before.png, after.png).
- Downtown: the "alley" was the space behind the side blocks (x 43..70) on the bottom and middle terraces, open only
  past a street ramp's side; the "ramp into the wall" was the garage-roof kicker (at 14-22 m/s it fell short into the
  retaining wall's foot). The blocks now fill each side to the wall and sit level with the terrace above or below, the
  retaining walls got a middle street from the garage (whose ground floor is an open car park you drive through) and
  bastions between the streets, the rooftop run's drop is a low kicker (a 1.4 m one at 30 m/s flipped cars onto the
  bottom roofs' far wall), lamps are wall-mounted.
- Worst finds elsewhere: Tundra's bridges were solid blocks (the river was three dead-end troughs; the "river is a trap"
  soak result), Melee's pool ramps were built backwards (sealed pool), Road Kill's flyover ended in 20 m corridors and
  a one-way gap, outer warehouses and decks 1-5 m off the walls (slots that stop a wall slide), boost pads that throw a
  flat-out car across a gap and into the far wall (Melee gantry, Stadium kickers). Per-arena notes in docs/arenas.md.
- Soft fixes rather than walls: `deflector` prisms in inside corners, `deck({ against })` (legs at a wall or a ramp
  end drawn but not hit), rounded ghosts round prop piles (crates, spires, wrecks), snow lanes along the ice river.
- Kept on purpose: corners you can only enter nose first (reported as "corner", not failures), the ski jump and the
  gaps as jumps you can fall short of (falling is into open ground or a basin now, not into a wall), air-only roofs.
- Physics seen while testing (not changed here): a car flying more than ~1.5 s without wings keeps the pitch it left
  the lip with and can land on its nose / roof (Tundra ski jump at 28-34 m/s, Downtown's old rooftop kicker).
- Second pass (owner: "the ramp that goes straight into the wall is still there", a Downtown screenshot): it was the
  bottom blocks' old roof ramp (df97e7d, the live site), gone in 4fcca47; same view rendered on both builds in
  runs/layout2/ramp-check/ (tools/rampviews.ts, an old worktree on its own port). flowcheck missed it because it only
  flew ramps that end in a lip: it now drives ramps that run onto a level too, requires the car to end able to drive
  on forward, and checks every such ramp up and down for a head-on wall closer than brake-and-turn distance. That
  found the same mistake elsewhere: T junctions at ramp tops (Melee's wall ramps, Road Kill's viaduct and flyover
  ends, Plaza's car park roof, Tundra's tower) and ramp feet facing a wall (Road Kill's flyover ramps into the
  warehouses, Stadium's bunker ramps into the tyre walls, Tundra's escape ramps across the river, Dungeon's wing
  ramps); fixed with overpasses (ramps both ways), big deflectors, moved props. Downtown's garage entry ramp (2 m off
  the wall, only usable sideways) became footbridges from the bastions.
- Road Kill shrunk (owner: "the Road Kill map is too big and too wide open; a good design, just too big"): measured
  with tools/arenasize.ts against the arenas that play well (Stadium, Plaza, Melee: drivable 35-47k m^2, median
  spread 90-106 m, median sightline 41-49 m) it was 105k m^2 / 156 m / 74 m. Walls 160 -> 124 (fence 60% of before),
  everything but the overpasses and the gap moved in, a container stack per open lot: 70.5k / 125 / 50. Still the
  biggest (its decks add area), now in the same range. Its lights are re-laid with it (the lots were the dark part).

## Rename: FULL SEND FUTURE, FSF LIVE (2026-12-21; docs/style.md "Brand")

- The owner renamed the game FULL SEND FUTURE (was RUSH BATTLE) and its channel FSF LIVE ("instead of RBN just FSF
  Live or something"). The bug is FSF (orange square) | LIVE / FULL SEND FUTURE; the 49 square is gone with RBN.
- Logo: two Nano Banana 3 direction sheets with the menus as references (runs/brand/sheet1.png, sheet2.png, $0.30),
  pick: round 2 direction A (FULL SEND slanted with a speed cut, FUTURE on an orange lower-third tab with a chevron).
  Rebuilt as vector from the game's own fonts (tools/brand.py, glyph outlines into SVG) rather than shipping the
  generated raster: sharp at 4K and at favicon size, the letters are exactly the menus' Big Shoulders / Archivo, and
  no AI artefacts. The old chrome RUSH BATTLE logos (public/ui2/logo.webp, public/ui/logo.png, logo_s.png) are gone.
- Kept on purpose: localStorage keys (`rushbattle.save.v1`, `rushbattle.tags`, `rushbattle.cid`), the tags export's
  `game: "rushbattle"` (old exports still import), the relay room kind `rushbattle` (old and new builds keep seeing
  each other's rooms), the repo, the Docker image / container / network names and the domain (rushbattle.couchbox.games,
  pending the owner). Rush 2049 references are the source game and stay.

## Weapons 3 (owner playtest, 2026-12-21; docs/weapons.md "Weapons 3")

|                                      | old                                         | new                                                                                      |
| ------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| RPG ammo                             | 20                                          | 3 (DOUBLE AMMO 6)                                                                        |
| pea aim                              | 7 deg 3D cone                               | +-15 deg yaw, angle then distance, in sight; straight after                              |
| direct-fire pitch                    | inside the aim cone only (full pitch)       | up to +-6 deg toward a target within the yaw cone (or 12 deg), else level                |
| gatling refire / speed / tracking    | 0.075 s / 115 m/s / 1.4 rad/s               | 0.14 s / 72 m/s / 0.6 rad/s (dps 267 -> 143 at 20 a round)                               |
| missile ammo / damage / refire       | 3 / 100 (one-hit) / 0.9 s                   | 10 / 33 (3-4 hits) / 0.4 s                                                               |
| missile speed / turn / splash / lock | 68 m/s / 3.6 rad/s / 3 m / 70 deg, re-locks | 56 m/s / 2.6 rad/s / 2 m, 0.45 shove / 45 deg; lost behind cover (0.35 s) or past 80 deg |
| sonic grow / look                    | 0.4 s, additive white-blue shell            | 0.4 s, ~75% opaque blue dome, faint for the shooter                                      |
| sonic on your roof / side            | nothing                                     | rights you (5 m/s hop, roll over the hop)                                                |
| Atomic sonic                         | ring by the spawns, back after 3 s          | pylon pad, first at 20 s, back after 25 s                                                |

- Rush's machine gun isn't measured (battle needs two players; docs/rush-reference.md): the gatling numbers are a
  feel call. 4 bots, Stadium, 90 s, 3 seeds: gatling 35% of kills before, 21% after (one seed alone: 25% -> 56% of 9
  kills, noise).
- The pitch assist mostly matters for what you see (the sim's 1.7 m hit sphere already caught most high shots): with
  it off, a Stomper's plasma missed an Apex at 5, 15 and 30 m; with it on everything hits and the rounds visibly go
  into the low car.
- Aim assist is the sim's (deterministic, dm.* math); bots fire the pea inside 0.8 x its yaw cone.

## Parts and car profiles (2026-12-21; data/parts.json, data/cars.json, src/sim/parts.ts, src/sim/stats.ts)

Owner: every part (but rims) a tradeoff, cars that matter, the physics feel kept. The stock base car on stock parts
is bit-identical (`pnpm drive` unchanged); the cars keep their handling and mostly change on battle axes.

- **Audit (before)** with `tools/balance.ts` (scripted runs on a flat floor; base car): engines only added mass and
  mass barely costs anything (grip, springs and wing lift all scale with it), so the V10 was 0-30 m/s 15% quicker,
  +12% speed at 8 s, for 1.7 m more braking: a ladder. Gearboxes: pro boxes -6% 0-30 for nothing, manual = auto
  (pareto: autopro / manualpro dominated four others). Tyres: off-road was dominated by stock and all-terrain (less
  grip, slower 180, worse on ice). Frames already traded (light: +14% accel, -15% hp). Cars: all 100 hp; mass only
  mattered through car-to-car impulses, so the light cars (Apex: best launch, grip and ice) beat the heavy ones on
  every measured axis (blasts shoved every car the same).
- **Axes and where the sim applies them** (deterministic, `dm.pow`, every car's `T.car` each tick; bots use the same
  World): speed / acceleration (driveForce, drivePow, topSpeed, mass); handling (grip, slideGrip, gripRear,
  brakeTurnGrip, pivotRate, yawInertiaScale); toughness (hp; `wheelHold` x wheels.loseHit); weight (mass: knockback
  taken = (1250 / mass)^`blast.massExp` 0.5 on blasts, the sonic's push / lift / flip and shot knock; crash and ram
  damage split by each car's share of the hit, (2 m_other / (m_a + m_b))^`rules.carDamageMassExp` 1, times the
  hitter's `bash`); air (`wingLift` x the wings' lift, `wingControl` x their spin-up); surface (`iceGrip` on ice /
  dirt). Equal cars get exactly the old numbers. src/sim/stats.ts holds the formulas (World, tools, tests).
- **Parts** (stock = the middle; base car, measured; manual boxes measured shifting like the autos, the driver's
  shifting is the GEARBOX lane's on top):

| part                     | gives                                            | costs                                 | 0-30 s             | 30-50 s            | 180 s              | lat m/s²     | ice        | hp       | kg   |
| ------------------------ | ------------------------------------------------ | ------------------------------------- | ------------------ | ------------------ | ------------------ | ------------ | ---------- | -------- | ---- |
| stock engine             | -                                                | -                                     | 2.67               | 3.13               | 1.57               | 23.9         | 9.5        | 100      | 1250 |
| 5.0L HP V6               | launch, agility                                  | top end, weight                       | 2.47               | 2.95               | 1.55               | 23.8         | 9.4        | 100      | 1210 |
| TURBO 400                | pull at speed                                    | launch, hp                            | 2.60               | 2.55               | 1.55               | 23.7         | 9.5        | 94       | 1265 |
| 7.0L V8                  | torque, weight                                   | turns / stops slower                  | 2.52               | 2.82               | 1.60               | 23.8         | 9.9        | 97       | 1310 |
| 6.5L HP V8               | strong, lighter than V8                          | hp                                    | 2.42               | 2.63               | 1.58               | 23.7         | 9.8        | 92       | 1285 |
| TURBO 500                | the top end                                      | launch lag, hp                        | 2.70               | 2.38               | 1.55               | 23.6         | 9.4        | 90       | 1280 |
| 8.0L V10                 | most power, weight                               | slowest 180, longest stop, hp         | 2.33               | 2.48               | 1.65               | 23.6         | 10.1       | 88       | 1365 |
| AUTO STANDARD            | -                                                | -                                     | 2.67               | 3.13               | 1.57               |              |            |          |      |
| AUTO SPORT / PRO         | launch (short gears)                             | top end (-2 / -4%), pull above 35 m/s | 2.58 / 2.52        | 3.18 / 3.30        | 1.57               |              |            |          |      |
| MANUAL STD / SPORT / PRO | top end (+1 / +2 / +3%), quicker 180s and drifts | launch                                | 2.72 / 2.78 / 2.87 | 3.07 / 3.05 / 3.07 | 1.52 / 1.50 / 1.47 |              |            |          |      |
| STOCK RADIALS            | -                                                | -                                     |                    |                    | 1.57               | 23.9         | 9.5        | wheel 18 |      |
| ALL-TERRAIN              | ice, tougher wheels, quicker 180                 | road grip                             |                    |                    | 1.53               | 23.5         | 11.9       | wheel 20 |      |
| SLICKS                   | road grip                                        | 180s, ice, wheels                     |                    |                    | 1.63               | 24.9         | 7.6        | wheel 16 |      |
| OFF-ROAD                 | ice, 180s, soft landings, wheels                 | road grip                             |                    |                    | 1.53               | 23.1         | 13.6       | wheel 23 |      |
| PRO SLICKS               | most road grip                                   | slowest 180, hopeless on ice, wheels  |                    |                    | 1.73               | 25.7         | 6.3        | wheel 14 |      |
| STOCK frame              | -                                                | -                                     | 2.67               |                    | 1.57               | brake 16.5 m | wings 83 m | 100      | 1250 |
| LIGHT ALLOY              | launch, stops, glide                             | hp, knockback x1.07, rams             | 2.35               |                    | 1.62               | 14.8         | 94         | 92       | 1100 |
| STANDARD ALLOY           | a little of light                                | a little of light                     | 2.55               |                    | 1.58               | 15.7         | 87         | 96       | 1188 |
| HEAVY ALLOY              | hp, knockback x0.94, rams, wheels                | launch, stops, drops in the air       | 3.05               |                    | 1.53               | 18.8         | 77         | 110      | 1425 |

(`wheel`: the hit that knocks a wheel off; `wings`: range from a 20 m drop at 32 m/s, wings open.) The engines
split into displacement (low-end torque, weight in the nose: gripRear / yawInertiaScale up) and turbos (drivePow >
1: weak off the line, strong above ~15 m/s), all bigger ones losing hp. Names are Rush's (FAQ: heavy alloy "the
best for battle", light "you'll get beaten up", slicks / off-road road vs grass); we have no grass, so ice stands in.

- **Cars** (stock parts; the car select prints the strength and the weakness):

| car         | kg   | hp  | bash | knock | strength                                             | weakness                                 |
| ----------- | ---- | --- | ---- | ----- | ---------------------------------------------------- | ---------------------------------------- |
| Vortex      | 1150 | 95  | 1    | 1.04  | top end, grip                                        | health, gets shoved                      |
| Brawler     | 1450 | 105 | 1.1  | 0.93  | rams, health, torque                                 | loose tail, ice (0.85), wings (0.8)      |
| Pip         | 980  | 90  | 0.9  | 1.13  | quickest 180 (1.37 s), air control 1.25              | health, shoved, loses rams               |
| Interceptor | 1300 | 100 | 1.2  | 0.98  | push-bar rams, all-round                             | no standout, wings 0.9                   |
| Hauler      | 1550 | 105 | 1.2  | 0.90  | hardest rams, wheels 1.15                            | slow to turn (1.70 s) and launch         |
| Stomper     | 1700 | 115 | 1.05 | 0.86  | toughest, wheels 1.6, ice 1.3                        | slowest launch, least grip, wings 0.8    |
| Glider      | 1100 | 95  | 0.9  | 1.07  | wings (lift 1.5, control 1.25: +14% glide)           | health, slippery, ice 0.85               |
| Sandstorm   | 950  | 95  | 0.9  | 1.15  | ice 1.5, quick 180, launch, wheels 1.3               | shoved, least road grip                  |
| Freighter   | 1650 | 115 | 1    | 0.87  | most health, a wall                                  | slow, wings 0.7                          |
| Inferno     | 1200 | 95  | 1    | 1.02  | launch and pull (more torque, lower ratio: same top) | health, ice 0.85, loose tail             |
| Monarch     | 1600 | 100 | 1.15 | 0.88  | top end (topSpeed 105), rams                         | slowest to swing round (1.87 s)          |
| Apex        | 900  | 95  | 0.9  | 1.18  | most grip (26.7 m/s²), launch                        | wheels fly off (0.7), shoved, loses rams |
| Cabbie      | 1350 | 105 | 1.1  | 0.96  | sturdy, bull-bar rams                                | slow to rotate, wings 0.85               |

- **Car select**: five bars SPEED (top speed), ACCEL (0-30), HANDLING (cornering x sqrt of how fast it swings round,
  fitted to the measured runs, r 0.96), ARMOR (hp, a little for wheel hold), WEIGHT (mass), scaled over every car
  with each part option (stacked extremes clamp); the window under the rows says the selected part's line (`desc`)
  or the car's + strength / − weakness. Wings, ice, bash and wheel hold stay hidden behind those lines.
- **Checks**: `tools/balance.ts pareto` and test/balance.ts (on every car: no option of a slot at least as good on
  every axis; no car beats another everywhere; stock neutral; blasts shove by the knockScale ratio). Bot
  round-robin (`tools/roundrobin.ts`, 4-car 60 s free-for-alls over the eight arenas, ~100 games a car): before the
  profiles K/D ranged 0.52-1.04 (noise level: the same car moved ±0.2 between runs); with the first profiles (hp
  80-135) heavy cars led (0.42-0.91, light cars all at the bottom: bots don't use launch, handling or wings), so hp
  was squeezed to 90-115 and the frames to 0.92 / 1.1. Then 0.69-1.11 (Apex last at 90 hp, Monarch first), and with
  Apex at 95: 0.72-1.16 (Apex and Freighter first, Inferno and Sandstorm last; Monarch mid): the order reshuffles
  between runs, so no car sits outside the noise. Parts: 0.80-1.12, no slot's options consistently ordered (the V10
  was last in one run, first in the next); heavy frame vs light 1.03 vs 0.83 (bots undervalue launch, stops and
  wings: humans should find the light side stronger than the bots do). The other agents' bot and weapon changes were
  landing during these runs, so compare only runs made side by side (`BASELINE=1` runs the old profiles).

## Billboards fit the layout (2026-12-21)

- Layout report: a rooftop frame stood across Downtown's rooftop run (cars drove through it; its back drew black).
  Every board now passes `boardFits` (billboards.ts) against the arena (air fence + every collision / deco
  triangle): a flat print may sit in the play space only flush on a wall over its whole face; anything framed or on
  legs stands outside the play space (so never on a roof, deck or road a car can reach) and no face edge, frame or leg
  passes through geometry. Wall panels try nudged / smaller variants until one lies flush (clear of ribs and
  copings). Rooftop frames inside the arenas are gone; the surroundings' boards carry the city signage. Frames are
  light galvanised steel with a little self-light, so a board's back reads as a frame. test/surround.ts checks it.

## Manual gearboxes, speedometer and shift light (2026-12-21; src/sim/gearbox.ts, tuning `gearbox`)

- **Owner**: "There should be a speedometer in the HUD and a way to know when to shift gears if manual (also what
  shifts, lol)." Until now MANUAL boxes only shifted quicker; the sim's gears were cosmetic.
- **Rush 2049** (N64 manual / control guides; not measured with the probe): manual boxes shift on R (up) and C-down
  (down); auto boxes shift themselves. The probe can't pick parts yet, so the rev / limiter behaviour below is ours.
- **Mechanics** (manual only; `car.manual` = 1, added by the MANUAL parts): the gear changes only on
  `Command.shiftUp / shiftDown` (pressed this tick, latched like drop, a bit each in the packed command, merged with
  "any of them" in lockstep). Gear g redlines at topSpeed x 0.6^(gears - g) of road speed (stock 22 / 36 / 60 / 100
  m/s; first tried (g / gears)^0.85, 31 / 55 / 78, but CPU drivers in the arenas never reached 2nd's redline: arena
  driving at 20-50 m/s should run through 1st-3rd). Revs = road speed / redline (road speed, not forward speed: a drift keeps its gear's revs, where an auto box
  drops gears mid-drift and pays a shift kick on the way out). Drive = the auto curve x a band factor: +8% rising
  from 0.75 revs to the redline (the power band), bogging below 0.42 revs in gears 2+ (down to 35% at 0), 0 on the
  limiter, and past the redline the engine brakes (an early downshift, a boost pad in a low gear). A clean upshift
  (>= 0.9 revs, the red light) has no torque cut; an early one loses 60% of the drive for 2 x shiftTime.
- **What it trades** (stock car, straight line; test/gearbox.ts pins the shape): shifting at the light, MANUAL STANDARD is level
  with AUTO STANDARD to 40 m/s and 0.4 s quicker to 60 (the taller gears BALANCE gave it); shifting at 0.6 revs it is
  ~8% slower to 40; held in 1st it tops out at 33 m/s; from a crawl in 3rd it takes twice as long to 20 m/s. So
  manual is a skill choice: better when driven well (power band, held gear through drifts, engine braking into a
  corner with a downshift), clearly worse when not. Auto boxes are untouched (bit-identical runs, `pnpm drive`).
- **Controls**: pads flick the right stick up / down (the closest thing to Rush's C buttons, and the right thumb is
  already there), plus the d-pad (the remappable pair: OPTIONS > CONTROLS lists SHIFT UP / DOWN). GameCube: C-stick
  (Rush's C-down) and d-pad; R stays fire. Keys: Q / Z (left half), ' / L and numpad 8 / 2 (right half). Presses
  made while paused are dropped (the d-pad moves the pause menu). The car select shows MANUAL [up] UP [down] DOWN
  under the car when a manual box is chosen; the in-game help (H) has the line.
- **CPU drivers** shift a manual box at 0.95 revs and down when bogging (when the lower gear has room); 0-50 m/s
  within 10% of the auto box.
- **HUD**: a gauge beside the driver plate (inner side, same height): speed in true MPH (m/s x 2.237;
  `car.hudSpeedScale` is now 1, it was an unmeasured 1.45 that read 30% fast: Rush's speedometer is a real unit (it
  has an MPH / KPH option) and our speeds are fitted to Rush's, so a stock car reads ~110 mph at 50 m/s and ~140 flat
  out, as the Rush guides' "140 MPH for the jumps"), MAN / AUTO, the gear on a tile and a 12-segment tach. On a manual
  box the tile and tach are the shift light: green (0.62), amber (0.78), red with an up arrow at the shift point
  (0.9; the tach flashes red), the limiter flashes fast, a blue tile with a down arrow when bogging; a clean upshift
  flashes a green frame round the gauge. Auto boxes show gear and revs only. Six blits a frame (slab, three cached
  digits, a cached tile, a cut of a cached lit tach): ~16 us a view unthrottled (the health bar costs 16-27 us).
  `tools/hudshots.ts gauge` shoots every state from real driving (the CPU steers, the tool works the gas, brake and
  shifts until each car is at its gear and revs; no forced speeds) at 1-4 players, 720p to 4K, ultrawide and 16:10 into runs/hud3/;
  every hudshots run is also a layout check now (Hud.boxes: plate, gauge, score, bug, feed, chips, lower-thirds,
  straps; overlaps and panels out of their view are printed): no overlaps in any hud2 or hud3 shot.

## Billboards fit the layout (2026-12-21)

- Layout report: a rooftop frame stood across Downtown's rooftop run (cars drove through it; its back drew black).
  Every board now passes `boardFits` (billboards.ts) against the arena (air fence + every collision / deco
  triangle): a flat print may sit in the play space only flush on a wall over its whole face; anything framed or on
  legs stands outside the play space (so never on a roof, deck or road a car can reach) and no face edge, frame or leg
  passes through geometry. Wall panels try nudged / smaller variants until one lies flush (clear of ribs and
  copings). Rooftop frames inside the arenas are gone; the surroundings' boards carry the city signage. Frames are
  light galvanised steel with a little self-light, so a board's back reads as a frame. test/surround.ts checks it.

## CPU drivers get unstuck (2026-12-21)

- Owner playtest: "CPUs get stuck and don't know to reverse". `tools/bots2.ts [arena|all] [secs] [seeds]` measures it
  from outside the bot: every arena, 4 bots and 3 bots + a parked human seat, a car within 3 m of one spot for 1.5 s
  or more is stuck (turning round on the spot is progress, spinning there is not), classed where it starts (nose /
  tail on a wall, pinned by a car, hung off its wheels, on its roof, pivoting, unreachable goal); heatmaps in
  runs/bots2/<arena>/ (red stuck, yellow loitering), `--trace=` prints one bot, `--old=` measures an older bot.
  `tools/botclip.ts` films a recovery in the game (runs/bots2/clip-*/).
- Before (60 s x 2 seeds x 2 setups, every arena): 12.5 s stuck per bot-minute, 84 episodes over 3 s, worst 48 s
  (Atomic) / 28 s (Dungeon). The old rule (speed < 1.5 for 0.9 s, then 1.4 s of reverse with lock) backed 1 m into
  the same wall, wedged cars between two things, and steered at enemies across rails and gaps.
- After: 7.1 s per bot-minute (2.8 s counting only episodes of 2.5 s and more), 47 over 3 s, worst 6 s; kills +18%,
  self-wrecks the same, bot cost unchanged (~0.15 ms a tick for 4). What is left is mostly the ~2 s a bump and back
  out takes (touch, reverse delay, 3 m of reverse) and car-on-car shoving in fights.
- Detection: no 2 m of progress in 0.8 s (not "slow": wedged, hung, wall-bouncing on the spot), or touching a wall /
  car at a crawl for 0.25 s (braking straight at once so reverse is ready).
- Recovery: a 12-way room scan (bumper height, other cars, pits) scores five ways out (forward either lock, reverse
  wheel-straight then the nose swung to either side, a pivot) by room, the way on and the way it came; each runs
  until clear (variable time), a way that goes nowhere is dropped for the next; the third strike in a row drops the
  goal and slides out. On its side: the sonic if held (it rights the car), else rocking. Reverse needs the wheel
  straight (the pivot rule) until it engages.
- Avoidance: the aim lookahead checks a car's width (it cut rail ends and ramp sides), rays at ~0.3 m off the floor
  steer round walls / jersey barriers / pits / other cars / the last things it hit, a wall inside stopping distance
  brakes, too fast for the arc to the aim point brakes, a goal behind in a tight spot is a pivot (not a U-turn into
  the wall, not in a dogfight), up close to an unrammed enemy it drives past (sticky side) instead of shoving it.
- Nav: drop edges onto a floor under the deck they leave are gone (Melee's upper roads aimed bots at the floor 6 m
  below through the rail).
- Still stuck: cars hung on a rail or barrier with two wheels down (Atomic's pit rail, jersey barriers) never meet
  the wreck rule (`stuckT` needs fewer than two wheels down); handed to GAMEPLAY in docs/handoff.md.

## Flips and righting, wing boost (2026-12-21; src/sim/car.ts `stability()`, tools/flips.ts, test/flips.ts)

- Owner: "way too easy to flip over and too hard to right yourself"; LAYOUT: no-wings flights over ~1.5 s land on the
  nose or roof. **What flipped cars** (tools/flips.ts: 21 driving scenarios + 6 hit / upset ones, every car, flat
  floor): not cornering, brake-turns or drifts (0 of 13 in each), but landings: a level touchdown bottoms the body
  spheres out, and a corner sphere's impulse (and its scrape at 40-60 m/s) kicked 200-400 deg/s of roll in one frame;
  sideways landings tripped over the tyres; kicker lips sent cars off pitched and nothing levelled them; kerbs / ramp
  edges / wall rides tipped cars onto two wheels and nothing brought them back. Upside down at rest wrecked you after
  1.4 s (no way to right yourself), a roof hit over 8 m/s wrecked at once.
- **Rush** (new probe runs fl1-fl3, j1-j2; docs/rush-reference.md): no attitude help in the air (spins persist), and a
  car at rest on its roof is reset by the game after ~3.0-3.4 s: a ~2 m hop, turned upright over ~0.6 s, lowered back,
  ~1.6 s; no input needed (or used). A ~9.4 m/s roof landing did not wreck.
- **What we do** (ours where Rush has nothing; every number in tuning `car`, each 0 = off):
  - air attitude assist (`airAssist` 12 / `airAssistDamp` 7 / `airAssistMax` 8 rad/s^2, after `airAssistDelay`
    0.35 s of air, half with the stick held): the up axis turns toward the ground under the car. Wings keep their own
    control (off while open). Rotation only: the flight is the same (kicker at 60 m/s: 23.2 m apex, first touch at
    181 m before and after; before, it touched nose-first and tumbled on to "255 m", which the old `pnpm drive` row
    reported as the range: the rows now say where it first touches and on what).
  - landings: a low body sphere's hit from below while landing (`bellyWindow` 0.6 s after touch-down, or harder than
    `bellyHit` 9 m/s: kerbs) acts through the centre of mass (`bellyFlat`); a heavily loaded tyre sliding far past its
    peak (`tripFrom` / `tripSpan` x peakSlip, over `tripLoad` x static load) pushes at the centre of mass's height
    (`tripLift`): no trip-over on sideways landings, while grip driving, brake-turns and drifts keep `forceLift` (their
    `pnpm drive` rows are unchanged; the half-stick brake-turn moved 176.02 -> 175.92 deg).
  - tip assist on the ground (`tipAssist` 30, `tipDeadband` 7 deg, up to 75 deg): a car tilted off the surface its
    wheels touch is rolled back onto four.
  - knocks (a blast, the sonic, a car hit over `knockCrash` 10 m/s) switch the assists off for `knockTime` 1 s:
    weapons still flip you (rocket under the car 13 / 13, sonic 13 / 13, rocket beside 3 / 13 vs 6 before).
  - righting: on the roof / side / wedged up a wall (up.y < `rightBelow`) and touching, the stick, gas or brake after
    `rightInputDelay` 0.15 s, or nothing for `rightAuto` 1.5 s (owner's 1.5-2 s; Rush waits ~3.4 s), hops it (`rightLift`
    4 m/s) and rolls it upright over the hop. The sonic self-right stays (it also fires mid-air / at speed).
  - hung (BOTS' report: Atomic's pit rail, Stadium's jerseys, Road Kill's flyover rail): right way up but beached
    (body touching with two wheels or fewer gripping, or 25 deg off the surface its wheels stand on) and under 2 m/s
    for `hungTime` 1.5 s: a hop (`hungLift` 4.5, `hungPush` 5 m/s) toward the side its free wheels hang over (the side
    with more room when all four hang), set down upright; each retry before it stands clear is bigger. The world's
    stuck wreck now counts two wheels down too and decays instead of resetting (the last resort, `stuckWreckTime` 6 s);
    `flipWreckTime` 1.4 -> 5 s and `roofCrashSpeed` 8 -> 12 m/s are fallbacks behind righting.
- **Before / after** (HEAD 50a72b5 / now): flip matrix driving roll-overs 38 / 273 -> 0 / 273 (kicker landings 6-7 of
  13 per scenario -> 0, kerbs / ramp sides / wall rides 2-3 -> 0), driving wrecks 11 -> 0; righting from the roof
  (incl. a ~0.4 s fall onto it): wrecked -> 1.3 s with the stick, 2.7 s hands off; on its side with gas 1.2 s. Hung on
  a jersey / rail (5 cars x 3 positions, gas or not): never / wrecked at 4 s -> clear on its wheels in 0.5-4.8 s.
  Arena kickers at 30 / 42 m/s hands off (`runs/physics3/kick.ts`): Atomic's four, Plaza's deck, Road Kill's flyover,
  Downtown's, Melee's landed on the roof or side, now on the wheels (Stadium's tangential ones still meet the wall in
  the air). CPU drivers, 8 arenas x 60 s (assists off / on): roll-overs while driving 25 -> 9, after hits 44 -> 25,
  self-wrecks 17 -> 4, car-seconds upside down 86 -> 24; tools/bots2.ts (HEAD / now, 1 seed): longest stuck 8.4 ->
  5.7 s, stuck on the roof 75 -> 6 s, self-wrecks 44 -> 5.
- **Wing boost** (owner): the first time the wings open in a flight (wings shut, re-armed on landing) a push of
  `wings.boostAccel` 8 m/s^2 for `boostTime` 0.3 s along the heading, `boostLift` 0.15 up, x (`boostMassRef` 1250 /
  mass)^`boostMassExp` 0.75 with the car's mass after parts. Off a 35 / 60 m/s kicker gliding: Apex + light frame (792
  kg) +24 / +41 m (+14 / +15%), Interceptor stock (1300 kg) +11 / +15 m (+8 / +7%), Stomper + heavy frame (1938 kg)
  +6 / +8 m (+5 / +4%). Bots get it whenever they open their wings. `wingboost` event: a flare and puff at each wing
  tip (fx.ts), the boost-pad whoosh pitched up (sound.ts; AUDIO may want its own sample).
- Clips: runs/physics3/ (landing-before / landing-after: Plaza's deck kicker hands off; flip-recover: a rocket under
  the car, then the stick; wingboost/). `pnpm shots landing-before|landing-after|flip-recover|wingboost`.

## Readability light (2026-12-21)

- **Readability light** (owner: Road Kill and the Tundra river too dark): `tools/light2.ts` surveys every drivable nav
  spot (all levels) in the chase view at a 4-player quarter (960 x 540): display luma of the arena pixels (sky,
  surroundings, effects masked), worst of four headings; target p10 >= 8 and median >= 20 (calibrated on Stadium / Melee
  middles). Fixed with light: lamps in data/lights.json under decks, viaducts, mezzanines, in tunnels, alleys and
  courts, 5 diffuse bounces, lightmap space for below-ground faces open to the sky (the Tundra river was baked black: no
  chart), brighter dark road / wall albedos (Road Kill, Downtown, Plaza, Stadium, Atomic, Dungeon), fill / exposure
  nudges only where needed. Below-target spots before -> after: Stadium 32% -> 5%, Melee 29 -> 6, Tundra 33 -> 24 (river
  ice median 0 -> ~75), Atomic 65 -> 9, Downtown 98 -> 69 (p10 from dark window panes on the brick walls; median 41 ->
  60), Plaza 54 -> 8, Road Kill 100 -> 11, Dungeon 78 -> 20. Baked, so no runtime cost.

## Weapons 4: sonic and missile nerfs, random starts (owner playtest, 2026-12-21)

|                           | old                                                       | new                                                                                                                           |
| ------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| sonic damage              | 100 within 9 m (instant kill), falling to 0 at 32 m       | no kill radius: 80 x (1 - d / 18)^1.5 (61 at 3 m, 48 at 5 m, 24 at 10 m, 5 at 15 m, 0 past 18 m); two blasts within ~3 m kill |
| sonic shove / lift / flip | 10 / 9 / 7 at point blank, (1 - k^2) from the kill radius | 10 / 7 / 5, (1 - d / 32): parked cars beside you roll, mid range is rocked                                                    |
| sonic charges / refire    | 5 / 1.4 s                                                 | 3 / 2.2 s                                                                                                                     |
| sonic growth              | 0.4 s to 32 m                                             | 1.1 s, eased out (a travelling wave; hits still on the front: a car 25 m out has ~0.6 s)                                      |
| sonic dome                | 32 m, ~75% blue                                           | unchanged (the owner wanted it big and visible)                                                                               |
| missile refire            | 0.4 s (10 in 4 s)                                         | 0.95 s (10 in ~9 s); the pod's fired slot reloads over 0.8 x refire                                                           |
| missile damage            | 33                                                        | 33 (3-4 hits)                                                                                                                 |
| start spawns              | player i on spawn floor(i n / players) every match        | random per match seed (own RNG), far apart (see below)                                                                        |

- Kill share, 4 CPU drivers, 90 s x 3 seeds per arena (before / after): Stadium sonic 22% / 21% (ram 27% / 24%
  tops both); Melee sonic 18% / 5%, missile 20% / 26%; Tundra sonic 50% / 24% (still first there: open ice). All
  three: sonic 26% of kills -> 15%. Starts are random now too, so seed-for-seed rows differ.
- A moving pair 12 m apart no longer rolls from the slower wave (the target drives on as the front comes), only a
  car near a stopped / slow shooter; tools/flips.ts gained "sonic parked", test/flips.ts uses it.
- **Random starts** (`startSpawns(spawns, players, seed)` in src/sim/world.ts): 16 greedy far-point sets from
  random first spawns on `Mulberry32(seed ^ 0x5b17a5)`, one of those within 90% of the best closest-pair distance,
  shuffled over the players. The world's own RNG stream is untouched; online machines share the seed, so they
  agree (test/net.ts). `spec.spawnAt` still wins (tests, tools).

## Knockouts on by default (owner, 2026-12-21)

- Owner: "if you get shot 1-2 s before self-destructing or dying to the ring etc., the shooter should get the kill".
  The KNOCKOUTS rule (until now off: "Rush: a wreck is your own fault"; Rush 2049's own rule isn't documented beyond
  the FAQs' "self-destructs cost a point with negative points on") is now on by default with a 2.5 s window
  (rules.assistTime, was 4 s). The last enemy to hit or knock a car (any weapon hit, a sonic shove even past its
  damage range, a mine / blast, a car or ram hit at >= rules.assistKnock 6 m/s; World.markHit) gets the kill when it
  then dies to anything without a player behind it: a wreck (roll-over, roof crash, stuck), a fall out, lava, the
  ring, a meteor, a bomb nobody passed. The kill event keeps the attacker's weapon and `forced` = the real cause (HUD:
  KNOCKOUT callout, a small tag in the feed, "· KNOCKOUT" on the wreck card; stats / tags count it as that weapon's
  kill with its streak and head-to-head). The victim loses no negative point. Not credited: past the window, an
  attacker that has died since, team-mates (their hits and knocks are never recorded), the rule switched off. Modes
  follow their own rules with the credited killer: a knocked-out juggernaut hands over to the hitter, IT passes to
  them, Last Car Standing still takes the life. Respawning clears the mark.

## Tyres (owner: "fix the tyre models")

- **Why they cracked**: the old procedural wheel stepped its tread blocks with separate wall quads (lit as hard
  facets, flat-shaded seams), and the tyre's outer bead (x 0.5, r 0.64) never met the rim face's edge (x 0.42,
  r 0.66): through that ring you saw the back face of the barrel, culled, i.e. the background (the orange slivers).
  Flat grey, no tread or sidewall.
- **Now** (src/view/tyres.ts): an indexed lathe per tyre part, the rim disc and the inner plate on the tyre's own bead
  rings (watertight), normals from the surface, ~2k triangles (off-road ~2.7k with knobs in the silhouette); detail
  from a Nano Banana 3 sheet (greybox strips -> one 4K edit, $0.14 of the $2 tyre budget, "tyre:" in SPEND.md) turned
  into a tread / sidewall albedo + normal atlas by tools/tyres.py (shipped 1024 x 512: ~5.6 MB GPU). No Tripo: a
  lathe plus texture is cheaper and shares the rims' one draw. The wheels now take the body's local / rim light (they
  were the only unlit part of a car in the dark arenas). Spin: a tread pattern repeats every ~1/60 of a turn, so
  any driving speed strobes; the tread is averaged along the tyre over the frame's travel (5 taps, mip bias <= 1.5)
  and the normals fade out by ~10 m/s.
- **Perf** (tools/perf.ts stadium, 4 CPU cars, stock tyres): HEAD 832 / 815 k tris, after 856 / 823 / 834 k (+~2-3%),
  draw calls unchanged (~190), fps within run-to-run noise (other GPU work on the box), +2 textures.
- Shots: runs/tyres/sheet.jpg (each tyre part on Vortex / Stomper / Apex, big tyres, the stopped -> moving strip, 4p),
  before in runs/tyres/before and spin-before.

## Prop collision hugs the drawn shape (owner: "the icicles' hitboxes are way bigger than they are", 2026-12-21)

- Audit: `tools/hitbox.ts` groups every arena's set pieces (Prim.tag, set by kit.ts `named()`) and shoots rays at
  each from 17 directions, against its collision and its drawn faces separately: `over` = air between a collision hit
  and the drawn surface (what a car or a shot stops on), `pen` = depth into something drawn before collision.
  `--shots` overlays the collision (red ghosts, yellow drawn collision) on the game (runs/hitbox/<arena>/, before /
  after pairs in compare.jpg, runs/hitbox/icicles.jpg), `--cars` drives a car into every prop type from 8 sides.
- Offenders (worst over, m): Tundra ice-spire clusters 4.0 (one octagon ghost 2.6 m past the spires, 2.2 m tall),
  Melee crate piles 4.0 and Stadium wreck + tyre piles 4.0 (same rounded ghosts), Melee jet 2.6 (a 3.6 x 4.6 x 26 box
  under a round fuselage, box engines, a gear fairing; its fin / tail had none), Road Kill scaffold 2.0 (solid to the
  top, planks 2 m lower), Stadium tyre walls 0.8, Road Kill tanker 0.7, crashed cars 0.6 (a 1.5 m box over a 0.95 m
  body and narrow cabin; 30 of them), Plaza fountain 0.55 (+1.4 drawn tiers with nothing), fallen drums 0.43, statues
  0.36 (+2.7 figure / arms not solid); drawn but not solid near the ground: column plinths 0.9, cooling tower / dome
  foot rings 0.7 / 0.5, lamp bases 0.22, tank ladders 0.35, Atomic core flare 1.6; arch stones, board frames up high.
- Fix (only ghost prims change, so no drawn prim moved and no rebake: the bake hash skips ghosts): ghost copies of
  the drawn parts (`solidCopy()`) or tight proxies; piles lose their rounded ghosts. Without them flowcheck found
  slots (gaps narrower than the widest car you could see through, a nose-in wedge), so `webs()` fills only those
  notches, up to the lower item and only while narrower than 2.4 m. The jet keeps a 0.8 m keel under its belly (a roof
  wedged under the fuselage from behind). Railings stay 0.4 thick (0.2 made wall slides stop on the Atomic rim's
  joints).
- After: every prop type within 0.2 m except the gap fills (<= 1.2), the keel (1.6), the scaffold lattice below its
  planks (1.3), tyre holes (0.6) and the gaps between rails (0.27); see docs/arenas.md "Prop collision". A car driven
  in stops 0.0-0.13 m from the drawn surface (its own spheres reach ~0.1 short of its nose). Sim cost, 4 scripted
  cars, ms / tick old -> new: stadium 0.249 -> 0.250, melee 0.415 -> 0.336, tundra 0.366 -> 0.246, atomic 0.227 ->
  0.224, downtown 0.109 -> 0.098, plaza 0.118 -> 0.138, roadkill 0.102 -> 0.101, dungeon 0.183 -> 0.198 (collision
  triangles +20-80%, mostly small faces). flowcheck: no new traps, stranded spots, slots or wall stops; new pinch
  warnings beside the wreck piles (Stadium) and crate piles (Melee). ONLINE: arena collision changed, so builds
  before / after desync in lockstep.

## CPU drivers get unstuck (2026-12-21)

- Owner playtest: "CPUs get stuck and don't know to reverse". `tools/bots2.ts [arena|all] [secs] [seeds]` measures it
  from outside the bot: every arena, 4 bots and 3 bots + a parked human seat, a car within 3 m of one spot for 1.5 s
  or more is stuck (turning round on the spot is progress, spinning there is not), classed where it starts (nose /
  tail on a wall, pinned by a car, hung off its wheels, on its roof, pivoting, unreachable goal); heatmaps in
  runs/bots2/<arena>/ (red stuck, yellow loitering), `--trace=` prints one bot, `--old=` measures an older bot.
  `tools/botclip.ts` films a recovery in the game (runs/bots2/clip-*/).
- Before (60 s x 2 seeds x 2 setups, every arena): 12.5 s stuck per bot-minute, 84 episodes over 3 s, worst 48 s
  (Atomic) / 28 s (Dungeon). The old rule (speed < 1.5 for 0.9 s, then 1.4 s of reverse with lock) backed 1 m into
  the same wall, wedged cars between two things, and steered at enemies across rails and gaps.
- After: 7.1 s per bot-minute (2.8 s counting only episodes of 2.5 s and more), 47 over 3 s, worst 6 s; kills +18%,
  self-wrecks the same, bot cost unchanged (~0.15 ms a tick for 4). What is left is mostly the ~2 s a bump and back
  out takes (touch, reverse delay, 3 m of reverse) and car-on-car shoving in fights.
- Detection: no 2 m of progress in 0.8 s (not "slow": wedged, hung, wall-bouncing on the spot), or touching a wall /
  car at a crawl for 0.25 s (braking straight at once so reverse is ready).
- Recovery: a 12-way room scan (bumper height, other cars, pits) scores five ways out (forward either lock, reverse
  wheel-straight then the nose swung to either side, a pivot) by room, the way on and the way it came; each runs
  until clear (variable time), a way that goes nowhere is dropped for the next; the third strike in a row drops the
  goal and slides out. On its side: the sonic if held (it rights the car), else rocking. Reverse needs the wheel
  straight (the pivot rule) until it engages.
- Avoidance: the aim lookahead checks a car's width (it cut rail ends and ramp sides), rays at ~0.3 m off the floor
  steer round walls / jersey barriers / pits / other cars / the last things it hit, a wall inside stopping distance
  brakes, too fast for the arc to the aim point brakes, a goal behind in a tight spot is a pivot (not a U-turn into
  the wall, not in a dogfight), up close to an unrammed enemy it drives past (sticky side) instead of shoving it.
- Nav: drop edges onto a floor under the deck they leave are gone (Melee's upper roads aimed bots at the floor 6 m
  below through the rail).
- Still stuck: cars hung on a rail or barrier with two wheels down (Atomic's pit rail, jersey barriers) never meet
  the wreck rule (`stuckT` needs fewer than two wheels down); handed to GAMEPLAY in docs/handoff.md.

## Car look: paint that pops (owner: "light the cars better so the colours really pop, especially in the menus", 2026-12-22)

Measured first (tools/carlook.ts shoots the car select with 13 cars x 8 paints, the results hero, the title's attract
and the 4-player chase on Stadium / Melee / Road Kill, each frame frozen and re-drawn with the paint zones as code
colours; tools/carlook.py measures each car's painted pixels in OKLab against the swatch; runs/carlook/before|after,
sheets runs/carlook/sheet-*.jpg). Before, the car select kept only 38-55% of a paint's chroma (green 0.38, yellow
0.50, red 0.53, blue 0.55), hues shifted 11-20 degrees, white came out at L 0.71 (swatch 0.96) and black at 0.38
(swatch 0.19: grey), no highlights at all. What washed it out, by switching each thing off:

- **The body texture's baked shade**: the paint was `zone colour x shade x 2` with the shade (the Tripo texture's
  grey) at ~0.12 linear median, 0.19 on lit panels, so a painted panel's albedo was 25-45% of its swatch: white
  paint was mid grey. All 13 bodies agree (p75 0.17-0.20). Now shade / 0.22 (clamped, ^0.7 so AO stays).
- **A blue fresnel rim baked into every display car** (turntable.ts sets uRim 0.18 / 0.32 / 0.6 on the body): -20
  points of chroma and the black lift (black 0.37 -> 0.17 without it). The stage now zeroes it.
- Coloured key / fill / hemisphere light: only 2-5 points; the player-colour bounce light did nothing.
- In game: the arena rim (cubed fresnel in the arena tint) cost red / green 15-20 degrees of hue; the grade's
  saturation (0.8-0.95) 3-4 points; fog nothing at chase distance; red / green sat dark (L 0.33 for a 0.56 red).
  Changes:
- **Body material** (src/view/carPaint.ts; carModels.ts `makeBody` only builds the uniforms): MeshPhysicalMaterial,
  clear coat 1 (roughness 0.06) over the zone paint; solid paints a nearly matt base (base specular x 0.2, the gloss
  is the coat's), metallics (silver, gunmetal: `METALLIC`) a 65% metal base (roughness 0.32) with flake (a fine random
  tilt of the base normal, faded out below a pixel); liveries in the base colour (no flake). Non-paint parts keep the
  texture, coat 0.3. The wreck burn kills the coat. Same uniforms as before (uLocal, uRim, uBurn, liveries), so
  wings / roof weapons / tyres that share them are unchanged.
- **Reflections**: a prefiltered environment (PMREM) per scene. In game one per arena from its theme (sky colours
  above, fog below, the arena's neon as a ring of wall-foot strips, its key colour as overhead lamps, rim colour and
  windows), made once when the theme is set (Renderer.setTheme -> setGameLook); used for specular only (the arena's
  hemi + baked local light still do the diffuse), scaled by the baked light where the car is (0.45-1.4), so a car in
  a dark corner doesn't shine. Rim exponent 3 -> 4 (a thinner edge), and the paint is pre-saturated by 1 / the
  arena's grade saturation (max 1.25) so the grade doesn't wash the paint (the arena itself keeps its grade).
- **Menu stage** (src/ui/stage3d.ts, car select + results hero): a studio environment (dark room, big overhead
  softbox, two long strips overhead for highlights down the bonnet, tall strip boxes either side, a front fill card,
  a low strip in the arena accent behind), a warm key, cool fill, white kicker, a spot from above and two accent
  lights from behind just under the horizon (a light above the horizon glints across every top surface of a dark
  gloss car: the black car read copper), a gloss floor (the stage drawn mirrored under a fading floor disc; at half
  strength on the results field) with a contact shadow and the player's pool, Neutral tone mapping (Khronos PBR
  Neutral: keeps hue and saturation, unlike ACES).
  After (runs/carlook/after/report.md): car select chroma kept blue 0.88, red 0.97, yellow 0.84, green 0.95, livery
  0.90; hue shifts <= 8 degrees; white L 0.92, black 0.22, metallic L range 0.29 -> 0.56 (flake and highlights). In
  game: red 0.34 -> 0.62, green 0.55 -> 0.83, blue 0.76 -> 0.89, yellow 0.77 -> 0.87; white 0.71 -> 0.85; arenas
  untouched. Cost: GPU time of the 4-player frame with cars minus without (tools/carperf.ts, timer queries) 0.01-0.07
  -> 0.05-0.10 ms (+0.03-0.05 ms); one PMREM bake per arena / accent at load.

- **Readability light 2** (2026-12-22, owner: Road Kill / the Tundra river still too dark in places): the Tundra river
  walls and coping were black because the bake shadowed faces lying flush on other faces (Cycles counts a coplanar twin
  as an occluder) and the chart rule buried faces under any overhang; fixed in the bake (the baked surface is invisible
  to rays, a copy 3 mm behind every face shadows) and in lightmapUV.ts (LAYOUT 3: buried only when inside a solid or
  under the world, sampled at 7 points over the face). Cold lamps in the Tundra basins and behind the barriers, Dungeon
  corner / gallery-back / colonnade lamps, Downtown street-front lamps and garage ceiling lights. Spots below target
  (p10 >= 8, median >= 20) before -> now: Tundra 33% -> 4%, Dungeon 78 -> 1, Road Kill 100 -> 11 (handed to the layout
  agent, who is shrinking it), Downtown road surfaces 17 of 422 (camera clipping awnings; its whole-view p10 stays low
  from the dark window panes).

## Textures 2: facades, shopfronts, awnings (2026-12-22)

- Owner: "the brick buildings texture used in Road Kill sucks, and the 'shops' in Downtown do too: it's nonsense".
  Audit (runs/tex2/, `node --experimental-transform-types tools/texshots.ts <tag> [arena]`: fixed chase-height and
  close cameras on what fills the screen): Road Kill's warehouses were one 10 m AI brick-and-window swatch stretched
  over every wall (windows smeared across corners and cut at the tops, giant bricks); Downtown's brick was a 9 m swatch
  and its shop band an 8 m AI strip of garbled signs repeated round every block (gibberish lettering, awnings painted
  on); the 3D awnings and Road Kill's gas-station canopy were tinted tyre rubber (near black from the chase cam);
  the surroundings' shops were plain glowing rectangles; Tundra's wall panels were busy noise with cyan speckle; the
  Dungeon's stone was camouflage-like mush. Fine as they are: Stadium, Melee, Atomic, Plaza's playfield.
- **Facade cells** (arenaView.ts `facade()`, data/textures.json `var`): a wall face is cut into whole cells fitted to
  its length (bays) and its height (storeys from the bottom band up; the plain wall above the last storey that fits),
  each cell one of n variant layers picked by a hash, so windows never cross a corner or get cut at the top and no two
  neighbours repeat. Spans come from the coplanar face groups at build (`aSpan`). Bottom bands are one row of cells.
- **Modules** (tools/facades.py, then `python3 tools/textures.py --pack <arena>`): 4 x 4 m layers composed from Nano
  Banana 3 element sheets (runs/gen/tex2/f1-f4: seamless 2 m brick + cast stone, steel factory windows lit / dark /
  boarded, sash windows warm / blind / dark / TV, roller doors shut / open, a steel door, louvres) on a seamless brick
  background (every module tiles with every other), with cast-stone lintels and sills, soot and drips; normals and
  roughness from a height map built with the parts (recessed openings, proud stone, mortar), alpha = lit rooms. Road
  Kill: 5 storey modules + 4 dock modules (the 4 m ground band); Downtown: 6 tenement modules. Tundra's wall panels
  are 4 framed modules from one sheet (control-room window lit / dark, louvre, plain bay; `module`: used whole).
  Dungeon: a calmer ashlar / flagstone / vault / paving sheet (no stochastic blend on the dressed stone: courses).
- **Shopfronts** (tools/shopfronts.py, data/shops.json, brands.md "Shops"): 16 made-up shops (diner, pawn shop,
  laundromat, arcade, auto parts, noodle bar, records, barber, pizza, pharmacy, electronics, donuts, tattoo, mini mart,
  hardware, tacos). NB3 painted the fronts on a layout template (same band heights in every cell: kickplate, glass,
  door, transom, awning rail, a black fascia, cornice) with no lettering; the tool paints each sign over the fascia from
  our fonts (Fredoka, Big Shoulders, Archivo, Saira, Barlow) as a lit box, neon tubes or channel letters, alpha = lit
  interiors + sign light. One 2048 atlas (ETC1S, 1.3 MB; UASTC was 3.2 MB for no visible gain). Downtown's shop band
  draws whole fronts per wall face; the surroundings' street shops (Downtown blocks, Plaza's mall and podiums) draw
  them from the same atlas (kit.ts `shopRow`, with 3D striped awnings in each shop's colours).
- **Awnings / canopies**: new Mats `Canvas` (14) and `Canopy` (15) (render-only, the bake hash ignores Mats: no
  rebake). Awnings get a canvas weave layer striped per shop in the shader: each awning finds its wall's span and
  tangent (`aCanv`) and picks the same shop as the front under it (stripes and colours from data/shops.json, a gap
  between shops; pharmacy / mini mart get a dark steel canopy). The gas station canopy is white enamel fascia panels
  with a red band (shared canvas / canopy layers, procedural in tools/facades.py).
- **Bake**: it reads each layer's mean albedo (bounce tint) and emission; the new layers move those by <= 25%
  (bounce only), so the committed LAYOUT 3 bakes stay; the next rebake of each arena picks them up (tools/bake.ts
  reads the shop atlas for the shop band).
- **Memory** (GPU estimate per arena incl. the shared arrays, BC7 / BC3 1 B/px + mips; download of its arrays):
  Road Kill 26.7 -> 43.3 MB (3.6 -> 5.8 MB), Downtown 26.7 -> 43.7 (3.5 -> 5.8), Plaza 26.7 -> 35.3 (3.3 -> 4.6),
  Tundra 26.7 -> 35.0 (3.4 -> 4.2), the rest 26.7 -> 30.0 (shared arrays +2 layers, ~0.4 MB download). Only the
  current arena's set is loaded. Draw calls unchanged; one more texture fetch on facade faces.
- Cost: $1.88 of NB3 (13 sheets, SPEND.md "tex:").

## Sonic 3: Rush's sphere (owner playtest, 2026-12-22)

Owner: "too weak now, and I don't like the look of the shockwave. It should be a sphere, so if you use it in the air
it can hit below you", with a Rush 2049 still: the car inside a big milky, pale icy cyan-white bubble that washes the
whole view, no arcs, no rings on the floor.

|                                                              | Weapons 4 (cb61e34)                                                             | now                                                                                                                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shape                                                        | a dome on the ground (view); 3D distance in the sim but the knock always lifted | a sphere on the car's centre: hits below you in the air and above you on a deck; knock radially out in 3D, lift only for cars level with / above the centre (cars below are slammed down and away)      |
| damage                                                       | 80 x (1 - d / 18)^1.5: 0 past 18 m                                              | 60 x (1 - d / 32)^1.3: 50 at 4 m, 33 at 12 m, ~15 at 21 m (2/3), 0 at the rim; never a one-shot                                                                                                         |
| shove / lift / flip                                          | 10 / 7 / 5, (1 - d / 32)                                                        | 10 / 8 / 6, (1 - d / 32)^0.8: parked cars roll out to ~20 m (60% of the radius), not at 26 m                                                                                                            |
| charges / refire                                             | 3 / 2.2 s                                                                       | 3 / 1.8 s                                                                                                                                                                                               |
| growth                                                       | 1.1 s eased                                                                     | 1.1 s eased (unchanged; hits on the front)                                                                                                                                                              |
| walls                                                        | through (Rush)                                                                  | through (unchanged)                                                                                                                                                                                     |
| look                                                         | ~75% blue dome, plasma veins, arcs, floor rings                                 | milky icy cyan-white sphere: translucent body nearly opaque toward the rim; from inside, a pale cyan-white wash over the whole view (lighter and gone in 0.5 s for the shooter); no arcs, no floor ring |
| kill share, 4 bots, Stadium / Melee / Tundra, 90 s x 3 seeds | 26% / 8% / 18% (18% overall)                                                    | 29% / 14% / 8% (18% overall)                                                                                                                                                                            |

- The wash is a back-face pass with no depth test that draws only while the camera is inside the sphere (a uniform
  test in the shader), so it tints everything in view; the shell is a front-face pass with depth, so outside views
  see a big pale sphere with the floor cutting its lower half.

## Sonic FX: the blue dome back, more opaque (owner, 2026-12-22)

Owner on e8b3ce6 (pulse rings / ground ripples / screen punch in the grade pass): "looks worse than ever. Before I said
to make changes, that was close to good enough, just make it more opaque please." So e8b3ce6's look is gone (and with
it the grade-pass hook and the depth texture in renderer.ts), the milky sphere stays gone, and the Weapons 3 / 4 blue
dome (cb61e34's shader, arcs, floor ring and fire flash / dust / floor shock, code taken from git) is back in
src/view/fx/sonic.ts with only these changes:

- **More opaque**: shell front faces 0.68 -> 0.84 (+ rim 0.14, veins 0.1: ~0.9 from other players' views), inside
  (back faces) 0.32 -> 0.46; the shooter's own was faint (x 0.12-0.30), now x 0.8. Where the shell is within ~1.5-7 m
  of a camera it thins (to x 0.25) for the moment it sweeps over, so no view goes flat blue. Same colours, rim, veins.
- **Fits the sphere** (gameplay as ea0e907): a full sphere on the shooter's centre (was a dome on the floor, 0.6
  high), radius = sonicRadius(), so it meets a car on its hit frame and shows below a car fired in the air; the floor
  ring sits where the sphere meets the ground (radius sqrt(r^2 - h^2), none while the sphere is clear of the floor);
  arcs anywhere on the shell above the floor.
- `?sonicfx=orig`: the first look (4637139^'s additive white-blue plasma field) as an equally opaque shell, its body
  colour darkened (x 0.4) so it isn't a flat white wall; same sprites.
- Cost (`tools/sonicshots.ts perf`, 4 players 1080p, four blasts): 5.2 -> 5.5 ms Stadium, 5.9 -> 6.2 Tundra.
  Clips runs/sonicfx/restore/ (rival / shooter / air, Stadium and Tundra; orig-rival-stadium), compare-cb61e34.jpg
  (cb61e34's dome beside the new one at the same moments).

## Weapons 7: rounds in flight, missile homing, one-shot plasma (owner playtest, 2026-12-22)

|                       | before                                                                                                        | now                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RPG / missile pose    | nose along the velocity, then a roll multiplied in (fine), the RPG's tumble applied only after burnout (fine) | the same maths in one place (`flightPose`, tested: nose exactly along the velocity at any roll, nozzle straight behind); the lopsided look was the exhaust: a white blob centred on the nozzle reached ahead of the round, and a 5 m orange floor pool                                                                                                   |
| exhaust               | a white-hot streak centred on the nozzle, a core and a big glow                                               | `motor()`: a white-yellow core in the nozzle, an orange flame cone and a shorter yellow-white inner cone laid back from the nozzle (flicker), a plume of short sparks, a soft heat glow at the tail, the smoke trail; emission 1-3 (no bloom halos); the small missiles get it at ~half size; the RPG's sputter / burnout puff / thinning wisp unchanged |
| missile lock          | 45 deg cone at fire, re-locks in 50 deg of its nose                                                           | 22 deg cone of the shooter at fire (in sight), none: straight; re-locks only within 22 deg of its nose                                                                                                                                                                                                                                                   |
| missile turn / break  | 2.6 rad/s (21 m circle), lock lost past 80 deg                                                                | 1.4 rad/s (40 m circle: no U-turns or hairpins), lost past 60 deg                                                                                                                                                                                                                                                                                        |
| plasma ammo / hit     | 20 / 50 damage (2 hits)                                                                                       | 5 / a hit kills any car (hp, armour, frame); a shield blocks it (50 x 0.25), the respawn shield too                                                                                                                                                                                                                                                      |
| plasma speed / refire | 150 m/s (0.27 s over 40 m) / 0.55 s                                                                           | 95 m/s (0.42 s over 40 m: seen coming) / 0.9 s                                                                                                                                                                                                                                                                                                           |
| bots                  | plasma inside 4 deg, 140 m                                                                                    | inside 2.5 deg, 55 m                                                                                                                                                                                                                                                                                                                                     |

Kill share, 4 bots, 90 s x 3 seeds (before / after): Stadium plasma 8% / 9%, Melee missile 22% / 15%, plasma 5% / 3%;
Tundra plasma 4% / 8%. The missile was the top killer on Melee, now second.

## Mobile play: touch controls (2026-12-22; src/app/touch.ts, touchMap.ts, mobile.ts, tools/mobile.ts)

- **Owner**: "Implement mobile controls: landscape, translucent buttons basically. A for gas, B for brake and X for
  wings or something, just come up with something that works." Follows HEROES IN A HURRY (~/Projects/quicklore, its
  decisions.md "Touch controls"): the input is @kindling/input's TouchPad (family `touch`), nothing new invented and
  Kindling unchanged. Emulated only (Chromium's device emulation): see "Not verified" at the end.
- **A normal seat.** The touchscreen is one more pad provider of the InputManager (src/app/controls.ts): one player
  per phone, seated by a tap anywhere in the menus (the pad's "press to join"), bound in padBindings.ts like any
  family (GAS south, BRAKE east, WINGS west, FIRE rt, SLIDE lb, LOOK north, DROP back, shifts up / down, PAUSE
  start; no menu buttons: menus are tapped). Its Commands are ordinary Commands, so online lockstep needed no change
  (a phone guest against a desktop host: the phone checks the host's world hash every tick, 0 desyncs).
- **Layout** (touchMap.ts `touchPlan`, sizes in millimetres at ~5.5 CSS px / mm; the tests run it on six screens x
  both hands x three sizes x auto / manual): left thumb on a **floating analog stick** (appears where the thumb lands
  in the lower left 42%; full lock at 10 mm; x steers, y pitches with wings). Right thumb: **GAS** in the corner
  (17 mm, the biggest), **BRAKE** left of it, **SLIDE** up-left, **FIRE** above, in an arc of one radius so a thumb
  rolls between them; **WINGS** outside the arc; small **LOOK** and **DROP** above; the manual box's **shift pair**
  above FIRE only when the car has one; small **PAUSE** in the top corner. The cluster shrinks to fit short screens
  and stays in the safe area. Drawn in the HUD's language: flat ink discs, hairline ring, Big Shoulders labels (the
  owner's A / B / X as small kickers), white when pressed, GAS ringed in the arena's accent, BRAKE in red.
- **Stick, not a left / right pad**: the sim's steering is analog and wings need pitch on the same thumb, so two
  digital arrows would lose both; a floating stick also has no fixed target to miss. A thumb is coarse round the
  centre, so touch steering has a little expo (`steerCurve`: half tilt is 36% lock). Decided on those grounds and in
  emulation; nobody has compared the two on a real phone.
- **One thumb, two buttons** (`TouchDrive`): letting off the gas to shoot is no way to fight, so a thumb that slides
  off GAS onto FIRE, SLIDE, WINGS or a shift button **keeps the gas down** until it lifts (GAS stays lit); sliding
  onto BRAKE lets go. That is why SLIDE (a powerslide wants the gas) has the arc slot and WINGS (the gas does nothing
  in the air) doesn't. **AUTO-GAS** (options): full gas by itself, BRAKE overrides it (brake at a stop still
  reverses: the sim's rule). Left-handed mirrors everything. Size (0.8-1.3x) and opacity sliders. All saved.
- **Haptics**: navigator.vibrate: a tick under each button press, pulses for hits taken (by damage), crashes, hard
  landings, kills, your own wreck. Android only: iOS Safari has no vibration API.
- **HUD for one view on a phone** (hud.ts `Hud.touch`): the bottom corners belong to the thumbs, so the plate goes
  top left with the gauge under it, the score tile top right beside PAUSE, the scorebug between them, power-up chips
  and lower-thirds beside the gauge, the kill feed (2 lines) under the score tile; left-handed mirrors it (the plate
  stays on the stick's side). Unit 0.95% of the height (was 0.72%: a phone is small), shrunk until the top row fits
  between the safe-area insets. The gauge was bottom centre first: it sat on the car. tools/mobile.ts checks the
  HUD's own boxes against every button and the stick's zone.
- **Menus by touch** (they were already DOM with click handlers in places): every row, tab, key and chip takes a
  tap; a BACK slab sits over the ticker's lead (it is B); a swipe is the d-pad; prompts say TAP. Where a target was
  a few millimetres on a phone it is bigger by touch only (`#fe.touch`, set while touch is the input in hand): list
  values step from the row's right half (left part down, right part up); the match card is drawn 1.55x as an
  overlay; the room-code letter pad 1.5x; the tag picker / keyboard opens as a large panel over the screen; the car
  select has ‹ › halves over the car that step the selected row; the pause box 1.7x. The stage sits inside the
  safe area with flat bars over the margins. Desktop layouts and behaviour are unchanged (uishots 1080 / ultrawide
  clean). Still small on a phone: the car select's rows (17 CSS px: tap to select, a miss selects the neighbour),
  the options / rulebook rows (22 px), the venue list (23 px), the records screen. The car select is still four
  columns; a phone-first one-column layout would be better.
- **Phone manners** (mobile.ts): landscape only (a TURN YOUR PHONE card upright; an offline battle pauses),
  fullscreen + landscape lock from the first tap where the browser allows, wake lock during a battle, no page
  scroll / pinch / double-tap zoom / long-press menu (index.html `touch-action: none`, viewport-fit=cover), a web
  manifest (fullscreen, landscape) for Add to Home Screen, audio unlocked on touchend.
- **MOBILE quality preset** (picked on a phone's first visit; options > VIDEO): at most 1.5 device px per CSS px
  (844 x 390 @3 renders 1266 x 585), car textures 1024, image textures over 2048 uploaded at 2048 (the weapons'
  3072 atlas was 50 MB with mips), and the render scale steps down 1/8 at a time (to 0.5) after two 2 s windows
  under 45 fps. Texture estimate in a battle ~220-250 MB (arena KTX2 arrays transcode to ASTC on phones).
- **Perf** (tools/mobile.ts perf: one view + three CPU cars, phone viewport, headless Chromium, CPU throttled 4x,
  this machine's GPU): 60 fps locked on all three sizes (CPU 9-10 ms a frame under the throttle; uncapped 125-135
  fps, p99 14-16 ms on Stadium / Road Kill / Downtown); iPhone SE size at 6x in Road Kill CHAOS: 57 fps, p99 33 ms.
  That is the CPU side only: a phone's GPU isn't emulated (SwiftShader gives 3 fps and says nothing).
- **WebGL2 against iOS Safari** (read, not run): half-float render targets (EXT_color_buffer_half_float, iOS 15+),
  texture arrays, derivatives, instancing: all core WebGL2; KTX2 / Basis
  picks ASTC; no float32 targets, no MRT, no 3D textures.
- **Landing page**: the "wants a pad or a keyboard" note for phones is now "Tap PLAY and turn it sideways: touch
  controls, and a friend's room code gets you into their battle"; the controls line says pads, keyboard or touch.
- **Fixed on the way**: the wipe's white edge came to rest on screen on stages wider than 2200 design px (every
  phone, ultrawides); the ONLINE menu's labels were truncated by a long note; an eager press in the title's first
  0.4 s was dropped.
- **Tests**: test/touch.ts (layout on six screens; stick + GAS + FIRE; the gas carry; auto-gas; one-press DROP /
  shifts; the lockstep codec); `node --experimental-transform-types tools/mobile.ts [flow|online|perf|all]`: the
  whole front end and a battle by touch events on iPhone 14 / Pixel 7 / iPhone SE sizes with the layout checks,
  a desktop host + phone guest online, perf. Screenshots in runs/mobile/. `tools/uishots.ts p844,p915,p667` shoots
  the pad-driven menus at phone sizes.
- **Not verified (no real hardware)**: anything on a real iPhone or Android phone: thumb comfort and reach, whether
  the stick or the expo feel right, palms and edge swipes, the Android back gesture, iOS Safari's toolbar and
  `env(safe-area-inset-*)` (faked with `?safe=`), CSS zoom on iOS, fullscreen / orientation lock / wake lock /
  vibration (headless Chromium refuses or ignores them), real frame rates, GPU memory and whether iOS keeps the
  tab alive, touch latency, audio unlock, Add to Home Screen.

## Car explosions: a ball of fire (owner, 2026-12-22)

Owner: "when cars explode they're a ball of fire too? What we already have with the pieces flying is awesome, but
some realistic explosion stuff would be cool." The wreck (pieces, wheels, roof weapon, hulk), fx.ts's blast sprites
(flash, shock rings, sparks, chunks, scorch, light pool), the arena light pulse, the camera shake and the `bigboom`
sample are unchanged; src/view/fx/boom.ts adds a layer on the car `explode` event (view only, online unaffected):

- **Fireball**: 12-17 soft billboards in one instanced draw (its own ring buffer, motion from age on the GPU like the
  sprites), each a disc eaten by two scrolled, warped samples of a procedural tileable noise (128 px RGBA, made at
  start-up, no files): density and heat from the noise, so it billows and breaks into tongues; heat runs white-yellow
  -> orange -> deep red -> black smoke as it rises, swells and cools over ~1.3 s, a few late puffs rolling up through
  it. Fire adds light, smoke covers (premultiplied), so no blown-out white; colours capped under 2.
- **Smoke**: the fireball's own smoke, then a black column coming off the hulk for 3.5 s (5 s on a stuck wreck),
  thinning, drifting on a fixed breeze, lit by the arena's ambient; **embers** on long streaks arcing down; a
  **dust ring** thrown out along the floor in the surface's colour; **flames + smoke streaming off the flying wheels,
  roof weapon and hulk** for the first 1.8 s.
- **By cause** (the kill event's forced cause / weapon): plasma, rocket 1.35x, missile, grenade 1.25, mine 1.3,
  bomb / meteor 1.45, gatling / pea 1, a car crash 0.8; a self-wreck from a roof crash 0.75, other wrecks 0.65, a stuck
  or upside-down wreck 0.6 and mostly smoke (two cool fire puffs, no embers, a longer column). Never team coloured.
- **Phones** (coarse pointer, or `?fxlite`): half the billboards and sprites, half the buffer; fx.ts's frame-time
  density thins it further. `?noboom` turns the layer off (the before, for A/B).
- **Not done**: heat shimmer (needs a scene copy / post pass, the cost the sonic work showed); no reduce-motion /
  shake setting exists to respect (the shake is game.ts's existing 0.9 within 40 m).
- **Cost** (`tools/boomshots.ts perf`, 4 players 1080p, all four cars blown up together every 1.5 s, each view near
  them, RX 5700-class): Stadium median 7.1 -> 9.4 ms (p90 8.0 -> 10.4), Tundra 6.5 -> 8.6 ms; lite 8.5 ms. The first
  kill of a match hitches ~40 ms with or without this layer (first use of the wreck's materials; not from here).
  Clips: runs/boomfx/after and runs/boomfx/before (near 10 m / far 40 m chase cam, pileup, causes; Stadium, Tundra,
  Melee).

## Phone front end (2026-12-23; src/ui/phone.css, fe.css, the phone branch of src/ui/screens/cars.ts)

- **Owner**: "Make the rest of the UI, like menus and car setup, mobile friendly." The first mobile pass left the
  1920 x 1080 stage zoomed to 36% on a phone with a few targets enlarged: car select rows 17 CSS px, options /
  rulebook rows 22, the venue list 23. Now a phone (a handheld whose short side is <= 520 CSS px; `?phone` forces
  it; decided once at boot, `ui.phone`) gets every front-end screen laid out for it. Tablets and touch laptops keep
  the desktop layouts with the earlier touch tweaks.
- **How, without touching the desktop**: the desktop sheets (menu.css, tags.css, online.css: unchanged) are
  imported into a cascade layer (`fe.css`: `@import ... layer(fe)`), the phone sheet is unlayered. Unlayered rules
  beat layered ones whatever their specificity, so phone.css starts each screen from a clean slate (`all: revert`
  on everything inside a screen, except the shared pieces: swatches, liveries, rims, plans, pad glyphs, stat bars,
  meters, the tag keyboard) and lays it out again in real CSS px: on a phone the stage isn't zoomed. Same screens,
  same DOM, same state classes; only the car select builds extra DOM. Desktop check: `uishots sweep` (six sizes)
  clean, and every element's box and computed style on 17 screen states at 1280x720, 1920x1080, 1920x1200,
  2560x1440, 3440x1440 and 3840x2160 compared against a server running HEAD: identical (only the title bar's pulse
  phase differs).
- **The frame**: a 48 px header (BACK 52 x 48 top left: it is B; the FSF square; the segment's title), a body that
  scrolls with a finger where it is longer than the screen (native momentum scrolling: `touch-action: pan-y` on
  the lists; the page itself never scrolls; Kindling's touch pad stops every touchmove that reaches the document, so
  the front end's root stops them first), and the screen's primary action pinned (SET THE RULES, PICK CARS, LOCK
  IN, the results' four buttons). The ticker only on the title; the bug is the header. Inside the safe area.
- **Targets**: everything tappable is at least 44 x 44 CSS px (rows 46-52), body text 14 px, labels 9-13 px mono /
  expanded caps. List values have real buttons on a phone (`ListMenu`: a ◂ ▸ pair, or a switch for an on / off row:
  `Item.toggle`); a row tap selects (or flips its switch), it never steps.
- **The garage** (car select, one driver per phone): the car big on its turntable (drag turns it, a flick or ‹ › is
  the next car), tabs CAR (13 chips, the car's strengths) / PARTS (the five stat bars with the change lit, each
  slot's options as chips and the chosen part's trade-off line) / PAINT (16 swatches per zone; zone 1 is the
  team's with teams on) / LIVERY / RIMS (design and finish) / TAG (pick or make: the picker and its keyboard as a
  full-screen panel, keys 44 px) / TEAM; LOCK IN stays at the bottom (tap again to take it back); everyone else
  (pads on this phone, other machines online) is a strip of chips: P-number, name, car, CHOOSING... / LOCKED IN. A
  pad on a phone still walks the rows: the panel follows its cursor. The owner's list had WINGS / BIG TYRES: there
  is no per-car wing option, and big tyres is a match rule (the rulebook's CARS group), so neither is a garage tab.
- **Setup**: the stage is a tall list beside the preview loop with the arena's field and SET THE RULES; the match
  card a full-width scrolling list with steppers / switches and PICK CARS pinned; the rulebook has the groups as
  a strip of chips, the presets as chips, the rules as a scrolling list, what the selected one does on the right,
  and a FIND box that filters all 64 rules by name / group / description (typing switches the game's keyboard
  input off).
- **The rest**: title (TAP TO START), the rundown (logo left, list right), ONLINE (the code's cells left, a 7 x 4
  letter pad of 44+ px keys right), the record book (tags left; the tag's pages, RENAME / DELETE / CANCEL as
  buttons: they had no click handlers before), options (tabs, the list, what it does; the WebHID row is hidden),
  credits, coming up, Rush's pause box (scaled so each line is 44 px), full time (winner and car left, the table
  right, the four buttons along the bottom).
- **Checks** (tools/uilayout.ts, tools/mobile.ts): the layout check skips text partly scrolled out of a finger
  scroller; `TAP_CHECK` (with `TAP_SPY`, an init script that marks whatever gets a click listener) reports every
  visible tappable under 44 x 44 and any two stacked. `tools/mobile.ts flow` walks 50 screen states by touch on
  844 x 390, 915 x 412, 667 x 375 and 568 x 320 (real finger scrolls of the stage list and the parts panel, the
  turntable's drag and flick, every tab, the keyboards, FIND), both checks on each; `online` does the guest's
  screens against a desktop host. Screenshots runs/mobile/ui/<device>/, contact sheets runs/mobile/ui/sheet-*.jpg.
  The test pages stub `navigator.getGamepads`: a real pad plugged into the build machine was steering them.
- **Not verified**: a real phone (as "Mobile play" above), iOS Safari's handling of `all: revert` with cascade
  layers (Safari 15.4+ has both), the phone keyboard over the FIND box in landscape, a pad-only player on a
  phone beyond the cursor following.
- Pause redesigned (owner, 2026-12-22: "still the OG design, which doesn't fit in"): this overrides "Rush's pause box
  stays" (above). TIME OUT in the broadcast language (docs/style.md "Pause"; src/ui/screens/pause.ts, src/ui/pause.css),
  drawn in the design stage (the 640 x 360 stage0 is no longer used by any screen). Rows that end the match ask twice;
  online only RESUME / OPTIONS / HOW TO PLAY / QUIT (src/ui/pauseGate.ts pauseRows). The pauseGate fix (48c5208)
  stays: Start resumes, B backs out of a sub-panel (resumes from the main one), a key that pauses and confirms confirms.
- Pause by touch (2026-12-23, found by tools/mobile.ts after the redesign). Online on a phone the pause screen could
  not be used at all: an online pause doesn't set `game.paused` (the battle goes on), so the touch controls stayed up
  over the menu and took every tap, and every further PAUSE press reopened the menu. Now the controls step aside while
  a menu is open over the battle (`Game.menuUp`, set by the front end) and `openPause` ignores a pause press while the
  pause screen is open (the gate then reads it as the pauser's resume; another seat's is nothing). Offline on a phone
  the seven 46 px rows didn't fit under the header and the list (no scrollbar) ended exactly at a row's edge: HOW TO
  PLAY and QUIT were out of sight. Phones: RESUME full width, the rest in two columns (all on screen from 568 x 320
  up); OPTIONS and HOW TO PLAY still scroll, with BACK pinned at the bottom. tools/mobile.ts taps pause rows only
  where they are on screen and on top (flow: panels and back, RESTART, QUIT, CHANGE ARENA, CHANGE CARS; online:
  panels, RESUME, QUIT leaves the room).

## Z-fighting and Tundra's snow (2026-12-22)

- Owner: Tundra's river walls flickered. tools/coplanar.ts scans every arena for drawn faces in the same plane (normals
  within ~1 deg, planes within 1 mm) facing the same way and overlapping, skipping faces nobody sees (buried in a
  solid, under the floor, outside the fence facing out). Before: 30-145 pairs per arena (Tundra: the floor slabs'
  ends flush with the bank trim, 20-550 m2 each; everywhere: container rails flush with their box, kicker lip plates
  flush with the wedge's back, ramp edge beams, wall panels on walls, copings on deck tops, Dungeon arch stones).
- Fixed in two ways. In the geometry where it was a modelling mistake: Tundra's bank trim at the basin ends now stops
  under the slab (battle.ts), the kicker lip stands 1 cm proud (kit.ts), container rails 1 cm proud and 2 cm short
  (props.ts). Everything else by the view: src/view/coplanar.ts `drawnTris(arena)` (what the arena mesh, its lightmap
  charts, the bake and the hash use) hides a drawn face that others in its plane cover entirely, and draws the later
  of two partly overlapping faces 1.2 cm proud (a deco face moves, a collision face is drawn by a moved copy; offset
  levels so three never meet). The sim's triangles are untouched (collision, flowcheck, hitbox unchanged); lightmap
  lookups under a car follow a hidden face to the face that shows it. After: 0 pairs over 0.05 m2 in all eight arenas
  (one 0.02 m2 sliver in Atomic); test/surround.ts checks it. All eight arenas and the test arena rebaked. Build
  +40-200 ms at arena load (once). HIRISE is skipped (its agent runs the tool).
- Snow: the old flakes were one box of evenly spaced instances whose positions came from i * 0.618 / i * 0.377
  (a lattice) moving together: dots in diagonal lines. src/view/env/snow.ts: three depth layers (22 / 56 / 120 m boxes
  wrapped round the camera, parallax), hashed random position, size, fall speed and sway per flake (two sines plus a
  gust on the wind), soft lobed sprites, near flakes larger and softer, far ones small; lit by the moonlit sky and
  the arena's banks / lamps (data/lights.json), faded at the box edges (no pop) and next to the camera, hidden under
  anything solid overhead (a 2 m heightmap of the arena's top surfaces). 2200 flakes (800 on phones / ?envlite), one
  draw, game time. Clips runs/env3/tundra-snow/{before,after}/clip.mp4.

## HIRISE: a ninth arena, moving platforms (2026-12-22/23; docs/arenas.md "9. HIRISE")

- Owner: "A new level: HIRISE. A parkade, 3 or 4 levels, ramps up and down per floor, gaps in each floor so you can
  fall down a level, maybe an elevator to the top. No jump ramps. Make it look really polished." First pass rejected
  ("it looks trash": the interior read as grey static, the neighbours were boxes with yellow squares); second pass
  below.
- **Moving platforms in the sim**: `Prim.mover` + `ArenaDef.lifts` -> triangles at the end of the collision world
  that `CollisionWorld.moveTris` shifts vertically (the grid is on the ground plane, so they stay in their cells);
  hits / contacts on them carry the face's speed (`vy`: body contacts resolve against it; the wheels' springs already
  work on the measured compression). `World.lifts` (y, v, stop, dir, wait, blocked) stepped per substep, hashed in
  the `match` section. Vertical only, deliberately: nothing else needs re-binning. test/lift.ts (cycle, ride,
  car underneath, shaft fall, mines, determinism / hash); `tools/online-test.ts --arena=8`: in sync.
- **Layout**: 132 x 88 m x four decks so the drivable area lands by Stadium / Melee. The first plan (corkscrew block
  in the middle of the west end, scissor ramps on the east edge) failed flowcheck: two 25 m pockets beside the block
  were traps and the scissor's top faced a parapet 24 m on. Now the block is in the south-west corner and the three
  ramps run round the edge so every top faces a corner core's diagonal. Parked cars every second bay (6.6 m: the gap
  clears the widest car + 2 m), none in a bay's landing, a ramp's run-out or beside a booth.
- **The interior's "static"** was three things: bake noise (hundreds of small lamps, 48-96 samples, no denoiser:
  fixed by `denoise`, a coverage-normalised gaussian in tools/blender/bake_light.py), RGBM steps at low light levels
  (the bake now runs ~4x hotter with `exposure` 0.33) and flat even light (now a spot per pendant fitting). Generated
  props were black: Blender's smart_project returned garbage lightmap uvs on the decimated meshes (every face its
  own chart at 0, which also cost a fifth of the atlas); hirise_build.py unwraps charts by box projection instead.
- **Materials**: three NB3 sheets (floor / ramp / roof / blockwork; board-marked concrete / soffit / galvanised /
  paint; 4 m wall modules: painted blockwork bay, hose reel, roller shutter, glazed stair lobby) through
  tools/textures.py; the modules clad the cores and the corkscrew block to 4 m through the facade-cell path.
  Floor and wall paint (bay lines and numbers, arrows, hatching, zebra walkways, numerals, STAIRS / LEVEL) is a view
  mesh from one canvas atlas in Big Shoulders Display (src/view/hiriseDress.ts), blended as a recolour of what is
  under it (dst x paint / concrete), so it sits in the baked light; hung signs and the blade signs use the same atlas.
  Decals can scatter over stacked floors (`ArenaDef.storeys`) and scale per arena.
- **Out of bounds**: two facade styles added to the surroundings' shader (src/view/env/kit.ts `Win.OfficeHi`,
  `Win.FlatsHi`): real bays (1.5 x 3.9 m curtain wall with mullions and spandrels; 3.6 x 3.1 m flats with windows,
  balcony doors, sills, courses) and rooms behind the glass by interior mapping (ceiling light grids, back walls,
  desks and screens, sofas, blinds / curtains, TV flicker), averaged far away. The office tower north (14 m off),
  the flats east (balcony slabs and rails, AC units as geometry) and the block south (helipad, rooftop bar) use
  them, as do the blocks within 330 m; the car park's own lower decks are a shell round the footprint (fins, tube
  lights in the openings, shops at the street), since nothing may be drawn under the play space (test/surround.ts).
  Procedural, no paid generation: it lights and fogs with the rest.
- **Models tint and glow**: the arena shader multiplies a generated model by its prim's tint (the white cars) and
  treats alpha under 1 in a model's texture as lit (booth windows, screens).
- Spend: $3.55 of HIRISE's $7 ("hirise:" rows; one lift-cage mesh was generated twice by a retry loop, $0.40).
- Known: the corkscrew's roof (29 m, wings only) is flagged "stranded" by flowcheck's forward graph (you drive off
  any edge); CPU drivers' stuck time is the highest of the arenas with Dungeon's (10.9 vs 9.8 s per bot-minute:
  the corkscrew's walls and the lift's podium); the landing page still shows eight cards (numbers updated).
- **Finishing pass** (owner: the spiral "looks lazy", the lift floor "is just a grey smudge", a black band across the
  lift ride, the decks feel unused, the corkscrew roof strands, bots stuck the most of any arena):
  - Corkscrew as a showpiece: the lane is deck concrete (it was the grooved ramp layer, whose uvs turn with each
    facet: the "wood swirl"), hazard kerbs at the core and the wall, a painted dado with each level's colour stripe and
    a conduit swept along the wall, a tube fitting every 30 degrees (baked), a colour band with the level's numeral on
    the core at each landing, a dashed centre line and arrows that follow the slope. The drum now ends a parapet's
    height over the roof with a steep spire on the core and its ring beam on posts: nothing up there to land on
    (flowcheck: corners only, the "stranded" spot is gone).
  - Lift: its deck is its own plate (one NB3 top-down sheet of chequer plate, frame, hazard bands and wheel tracks;
    LIFT and the load limit stencilled from Big Shoulders by tools/hirise_liftdeck.py), lit in real time by the
    cage's lamp; the cage's beams over the two open sides and its cross beam are dropped from the drawn mesh (they
    barred the top of the chase view for the whole ride), the level display moved to the side beams.
  - Dressing: wheel stops per bay (one instanced draw, their light worked out from the deck's lamps), bollards at
    every stair lobby (collide), convex mirrors, hose reels on columns, a bike bay, more parked cars; generated
    models draw at `modelGain` (data/textures.json, HIRISE 0.95; default 0.4): the parked cars were near black
    beside the lit floor, which was every light-survey spot under target.
  - CPU drivers: columns' chamfered feet beached cars (now a plain block under the drawn chamfer), wider gaps in the
    atrium's rails; stuck time 10.3 -> 8.6 s per bot-minute on the same seeds (Dungeon 9.8, Plaza 7.5), kills 30 ->
    49, loiter 6.3 -> 2.0. They still don't plan with the lift.
  - Out of bounds (started before the owner moved it to a later pass; kept because it is finished and better): the
    backdrop's dark ground plane sat at -25 m, over the street 40 m down (the "black void": `Theme.groundY`); streets
    with lane lines, kerbs, crossings, a planted avenue west, lamps on the grid; the next ring of blocks gets shops,
    a podium, piers, setbacks, plant and signs, and the close-up facades hold their rooms and storeys one LOD further.
  - Light survey on the final bake: 458 spots, 10 under target (2%), p10 of p10 21.3, median p10 37, median 79.

## Z-fighting and Tundra's snow (2026-12-22)

- Owner: Tundra's river walls flickered. tools/coplanar.ts scans every arena for drawn faces in the same plane (normals
  within ~1 deg, planes within 1 mm) facing the same way and overlapping, skipping faces nobody sees (buried in a
  solid, under the floor, outside the fence facing out). Before: 30-145 pairs per arena (Tundra: the floor slabs'
  ends flush with the bank trim, 20-550 m2 each; everywhere: container rails flush with their box, kicker lip plates
  flush with the wedge's back, ramp edge beams, wall panels on walls, copings on deck tops, Dungeon arch stones).
- Fixed in two ways. In the geometry where it was a modelling mistake: Tundra's bank trim at the basin ends now stops
  under the slab (battle.ts), the kicker lip stands 1 cm proud (kit.ts), container rails 1 cm proud and 2 cm short
  (props.ts). Everything else by the view: src/view/coplanar.ts `drawnTris(arena)` (what the arena mesh, its lightmap
  charts, the bake and the hash use) hides a drawn face that others in its plane cover entirely, and draws the later
  of two partly overlapping faces 1.2 cm proud (a deco face moves, a collision face is drawn by a moved copy; offset
  levels so three never meet). The sim's triangles are untouched (collision, flowcheck, hitbox unchanged); lightmap
  lookups under a car follow a hidden face to the face that shows it. After: 0 pairs over 0.05 m2 in all eight arenas
  (one 0.02 m2 sliver in Atomic); test/surround.ts checks it. All eight arenas and the test arena rebaked. Build
  +40-200 ms at arena load (once). HIRISE is skipped (its agent runs the tool).
- Snow: the old flakes were one box of evenly spaced instances whose positions came from i * 0.618 / i * 0.377
  (a lattice) moving together: dots in diagonal lines. src/view/env/snow.ts: three depth layers (22 / 56 / 120 m boxes
  wrapped round the camera, parallax), hashed random position, size, fall speed and sway per flake (two sines plus a
  gust on the wind), soft lobed sprites, near flakes larger and softer, far ones small; lit by the moonlit sky and
  the arena's banks / lamps (data/lights.json), faded at the box edges (no pop) and next to the camera, hidden under
  anything solid overhead (a 2 m heightmap of the arena's top surfaces). 2200 flakes (800 on phones / ?envlite), one
  draw, game time. Clips runs/env3/tundra-snow/{before,after}/clip.mp4.

## Melee's hangar and airfield (2026-12-22)

- Owner: "improve the out-of-bounds area in Melee: you can see it when driving around, like above the arena". Before
  (runs/env3/melee/before/, 12 views from the floor, decks and the air): the flat black roof plane with five strip
  lights and box beams, flat dark upper walls, a band of window boxes, a black void past them, a low-detail airfield.
- After (src/view/env/hangar.ts, melee.ts; deco only): eleven arched long-span trusses (chords, verticals, Pratt
  diagonals) carry purlins and a corrugated roof deck with two glazed skylight strips onto the night sky; lateral
  ties, end-bay X bracing, two yellow-railed catwalks and two galvanised ducts with diffusers hung from the chords;
  25 high-bay fixtures (housings on drop rods, lenses, soft light cones) exactly where the baked grid lights are, so
  no rebake; clad upper walls (corrugation, panel joints, streaks drawn in the env shader), columns at each truss
  with crane-runway corbels under the existing rails, girts, a cable tray, the clerestory with mullions and glass
  (reflections), three lit workshop bays a side (racks, tool chests, benches, people) behind glass, the FLIGHT OPS
  control room on the west wall (sloped glazing, consoles, monitors, people), sliding door leaves pulled apart on the
  east wall onto the apron's floodlit haze; signage and the AEROVANCE FLIGHT WORKS livery lettered from our fonts.
  Outside: apron with lead-in lines, stand boxes, hold bar; the arena's jet model parked on four stands (instanced)
  and one taxiing past with nav lights and strobes; tugs, a fuel bowser, a stairs truck, baggage carts with
  beacons; runway edge / centre / approach strobes, taxiway edges and centreline; terminal with jet bridges; tower
  with lit cab and beacon; flood masts with cones; hangars; a moonlit sky.
- Over the play space only above 23 m (wing flights top out ~18 m: sim probe; test/surround.ts SURROUND_CLEAR); light
  cones are air, not things. Light baked into the vertices (fixtures as downlights, the floor's bounce falling off
  with height). Phones (?envlite / coarse pointer): every other truss web, no ducts, cones, bay contents. No fal spend.
- Cost (tools/env3shots.ts melee, 4 views 1080p, shown vs hidden): +0.20 ms, +13.8 draws a view (was +0.12 / 7.8).

## Weapon models, clean-up pass (weapons 5, 2026-12-22)

- **Audit** (runs/weapons5/before-close.png, armoury close-ups on the Monarch): the Tripo weapons built with Tripo's
  own UVs had the cars' old defects: decimated as hundreds of UV islands, so edges tore and smeared (the gatling's
  barrels and spin cage, the grenade drum's side plates, the missile pod's tray and fins, the mine dispenser's box,
  the plasma coils), splinters of the cut base plate floating round the turret ring (gatling, grenade, plasma's pink
  pad on the roof), lumpy flat panels from smooth normals; the three already rebaked (pea, landmine, RPG) were dark
  and muddy because the bake (linear) was stored as if sRGB; the repair spanner was a flat procedural greybox.
  Projectiles (grenade, RPG round, missile, casing): already welded and rebaked by tools/blender/proj_build.py, clean;
  left as they are. Ram plough: procedural with crisp drawn stripes, clean; kept.
- **Fix: the car_build treatment for every Tripo weapon** (tools/blender/weapon_build.py `REBAKE`, now all but the
  ram): weld, cut the base, drop loose crumbs (< 0.4% of faces), decimate as one piece (same budgets), hard edges at
  32 deg + face-area weighted normals, fresh packed UVs, the Tripo colour baked on with a 16 px margin and gutters
  filled coarse-to-fine, converted to sRGB. Atlas cells 512 -> 768 px (3072 x 3072, GLB 1.0 -> 1.6 MB); the mask at
  half size gains b = bare metal (unpainted bright steel / chrome) which the weapon material turns into a stronger,
  tighter highlight (the PBR-ish split the cars get from their paint shader, kept in Phong: no new textures / draws).
  Repair spanner regenerated through the pipeline (sheet 6 + Tripo, $0.54). Muzzles, pivots, part names, sizes and
  triangle counts unchanged (plasma / sonic cut 2 cm higher than the drop to lose a skin of the pad, origin kept).

## Polish pass: Stadium (2026-12-23)

- Visual only (docs/handoff/polish-stadium.md): lattice floodlight masts that carry the heads, cloud + moon sky and
  no skyline boxes, rim pennants, bigger framed video screens with a broadcast layout, suites / press box as lit
  glazing with fins, concession stands on the concourse, seamless bowl weathering, posts and lamps on the sponsor
  band, a finer mid-distance crowd, and a floor dressing layer (src/view/stadiumGround.ts: grime skirts from the
  arena's triangles, worn track paint; blended dst * (1 + src) so it sits in baked and dynamic light).
- Stadium trim is concrete (was shared steel: white under the foot strip), wrecks and hoop riveted steel (was
  corrugated); textures.json gains per-arena `shared` layer overrides and `bomb: "v"` (second sample shifted along the
  grain: planks keep their seams). 4 players 1080p: 390 fps uncapped, 929 k tris.

## Tundra polish (2026-12-23; docs/handoff/polish-tundra.md)

- Snow is blended, not butted: the arena shader's `uSnow` (textures.json `snow`: layer, drift height, ice-edge
  feather, rime) lays drifts at the foot of everything standing on the ground, rime under tops and snow over the
  edges of ice. Additive and off by default; `aEdge.z` now carries the height above a face's true lowest point.
- Every Tundra lamp has a fitting (src/sim/arenas/tundraDeco.ts, deco); a fitting's lens layer sets `bakeGlow: 0`
  so the bake doesn't count its light twice. The light banks are luminaires in a frame standing on the wall
  (src/view/env/tundraBanks.ts). Pines, domes, huts, spires and the arch got their own layers from one new sheet
  (tundra_c, cut alone: `T.seamless(img.crop(box))` per quadrant of `T.cells(img)` from tools/textures.py, then
  `--pack`), so the existing layers' files are byte-identical.
- The snowfields outside draw with their own shader (three fetches of the shared noise texture); surroundings cost
  +0.52 -> +0.24 ms over four views.

- **Atomic polish (2026-12-23, docs/handoff/polish-atomic.md)**: the surroundings are textured from the arena's own
  layers (eight new ones: panel, shell, asphalt, gravel, tank, clad, liner, scrub) and the out-of-bounds ground is a
  shader-laid disc (road with lines, gravel, slabs, scrub, analytic lamp pools) instead of 15 m vertex-colour cells;
  the shaft got a liner, ring lights, a gallery, risers and a glowing pool (the theme's dark ground plane sat at -25,
  17 m above the pool: `groundY` -47); the yard wall's baked lamps got fixtures and lenses, the towers uplights and
  ladders; floor and wall paint comes from one canvas atlas in our typeface (src/view/atomicDress.ts). All deco /
  view: collision, pickups and spawns untouched.

## Polish pass: Plaza (2026-12-23)

- Surroundings rebuilt in src/view/env/plaza.ts (street shader, instanced cars with their lamps, lamp posts, a
  galleria with real gallery depth, skybridge truss, interior-mapped near facades, lettered rooftop signs, wall-top
  floodlights); in-arena flush dressing in src/view/plazaDress.ts (tower curtain wall, wall packs, paint, stair
  tower); wrecks draw HIRISE's sedan over the unchanged collision; clean shared concrete; granite dado; overcast sky.
  Surroundings cost +0.24 ms over 4 views at 1080p (was +0.21). Details: docs/handoff/polish-plaza.md.

## Melee polish pass (polish-melee, 2026-12-23)

- Owner: "fix across every map anything ugly, sloppy, lazy, unfinished, procedural, out of place or just generally
  unpolished"; visual work only (collision, pickups, spawns untouched). Audit from the floor, decks and air
  (tools/meleeshots.ts, runs/polish/melee/): a bare teal floor with no markings; 540 m of one 4 m riveted texture on
  the 12 m walls; crates wrapped in the shared tyre-tread layer (black cubes with a white band), wall tops / ramp
  sides in the old courtyard's sandy stone and stucco; containers near black (saturated paint x teal light); the jet
  a pale studio grey; baked lamps with nothing carrying them (22 under the mezzanines, two blue ones under the
  gantry); the east doorway a white blob on a black sky; the high-bay fixtures' lenses were never drawn.
- **Floor paint** (src/view/floorPaint.ts + meleePaint.ts; the arena shader samples it on the ground floor): a
  top-down 4096 x 2864 map (2048 on phones), premultiplied, drawn once on a canvas from our fonts. The aircraft stand
  round the jet (nose-wheel line, stop bar, red / white restraint line, STAND 2), a hazard border along the pool with
  arrows at the ramp ends, hazard boxes round the columns, numbered bays N01-S30 under the mezzanines on the leg
  grid, a walkway with zebra crossings under the gantry, zone letters A1-B4, fuel and cargo outlines, stencils; under
  it grime along the wall feet, oil under the engines / in the bays / by the tanks, rubber at the pool ramps and the
  wall ramps' feet. Paint is worn through by world noise and by the tile texture's own joints and cracks and takes
  the baked light, headlights, fog and grade like the floor; dark colours count as stains (no wear). Generic: an
  arena registers a painter in floorPaint.ts. The scattered blob decals lost their oil / drain kinds here (they read
  as shadows of nothing).
- **Walls** (data/textures.json melee; two NB3 sheets melee_c / melee_d): 4 m steel bay modules through the existing
  facade-cell system: a wall-foot band (kick plate, hazard bumper rail; plain / junction box / cabinet + extinguisher
  / louvre + pipes) and three plate variants above, picked per cell, so no two neighbours repeat. perimRect gained
  `ribGrid`: Melee's ribs now stand every 8 m on the bays' joints (deco, no collision). Wall tops and ramp sides:
  shared concrete / the riveted steel instead of sandy stone and stucco (layers brick, paving, stucco dropped).
- **Props**: crates are wooden shipping crates (sheet melee_e: one face per side, planks on top, a weathering tint
  per crate; the steel band prim is not drawn); fuel tanks painted steel plate with JET A-1 placards; containers in
  paint that survives the light; the pool's ramps checker plate (pool() `rampMat`), not bare steel; deck plate a
  little darker. The jet's albedo is graded (tools/jetgrade.py: contrast about the mid grey, panel lines, the orange
  livery; raw kept in assets/env/jet/albedo_raw.webp) and drawn at modelGain 0.32.
- **Dressing** (src/view/env/meleeDress.ts, deco, flush or out of reach): batten fittings on a conduit at every
  under-mezzanine lamp, blue tube cradles under the gantry (the lamps moved from 2 m to 4.5 m, under the slab),
  hooded lamps on every other end-wall rib and a bulkhead lamp over each office door (28 new baked lamps in
  data/lights.json: sources you can see), three service pipes round the hall on brackets at the ribs with valve
  wheels, six offices a side on the mezzanines' back walls (steel door, a lit window with the blinds down: no painted
  interior), roller shutters on the store rooms, bay stencils E1-W4 and safety plates. kit.ts box() draws an
  underside ("y"): the hangar's high-bay lenses and the ops room's ceiling lights now show.
- **Out of the doorway**: a band of lit air round the horizon (strongest east), opaque behind the ridge, replaces
  the haze board (whose 46 m label also made the label atlas 2208 px tall).
- A black square that hung over the south-east mezzanine from some angles was a NaN: kit.ts cones() took pow() of
  an interpolated value a hair under zero at a light cone's lower edge, and one NaN pixel in the HDR target comes
  out of the bloom as a black square. Clamped.
- Lightmap rebaked (geometry: the ribs; lights). fal: three NB3 sheets, $0.44 (SPEND.md "polish-melee").

## Polish: Downtown (2026-12-23)

- Owner's polish brief (docs/handoff/polish-pass.md). What a player saw before: shopfronts that were flat paintings
  of detailed interiors; an office "glass" strip above them (an AI swatch of lit rooms, cut at 3 m); every retaining
  wall, ramp side, garage column and soffit in the same tenement brick; the roofs you drive on a visibly tiled sheet
  of vents; no road paint at all; garage and street lights with nothing carrying them; a cone "pine" and a lathe
  statue in the square; one red brick for 500 m of perimeter; the nearest blocks outside as speckle-window boxes.
- **Shops have rooms.** `public/textures/shoprooms.ktx2` (tools/shoprooms.py; the front atlas's grid): rgb = each
  shop's interior repainted by NB3 as a one-point-perspective box room from the existing front (same fittings and
  light), alpha = where the front is glass (NB3 edit of the same sheet with the glass flat green, so frames, grilles
  and doors stay). The arena shader's shop branch (`facade()`, vr < 0) interior-maps the room behind the glass: 4.5 m
  deep (`uRoom`), a little sky in the glass at glancing angles. Only an arena whose own walls carry the shop band
  loads it (Downtown); the surroundings' shops and Plaza are untouched. The front atlas itself is unchanged.
- **Materials by what things are** (data/textures.json; one NB3 sheet, runs/gen/downtown_c.png): terraces and bastions
  are rough granite ashlar (`retain`; their boxes are Mat.Wall now, the perimeter stays Mat.Brick), ramp sides, the
  garage's slab, columns and soffit board-marked concrete (`concrete`, also `ceil`), roofs bitumen felt in strips
  (`roof`: the vents sheet is gone), Union Square granite setts in fans (`setts`, a floor zone; `zone.c` = its
  centre), a flagged pavement along both shop rows with a kerb course and a dirty gutter (`strips`: flush rects,
  texture only). The glass strip is gone: the blocks are brick with sash windows above their shops (Mat.Metal side =
  `brick`). 16 layers: the arena's slots are full (texTable throws on a 17th).
- **A wall is a row of buildings** (`blocks: [bays, min wall m]`, arenaView.ts `bldg()`): on facade walls over 40 m
  each ~5 bays is one building with its own brick (red, yellow stock, grey render, cream paint, purple), share of lit
  rooms, a shadow line at the party wall and (walls of 3+ storeys) its own height with a dentil cornice, the blank
  party wall of the one behind above it. Off unless an arena sets `blocks`.
- **Street paint and fittings** (src/view/downtownDress.ts, drawn only): lane dashes, zebra crossings and stop lines
  at every street ramp, STOP / SLOW / KEEP CLEAR in Big Shoulders, parking ticks along the kerbs, bays under and on
  the garage and along the north wall, a helipad and a cross on the bottom roofs, edge lines on the rooftop run, a
  stone border round the square; multiplied into the baked light, worn by noise. Twin-tube battens on the garage
  soffit and bracket lamps on the fronts at every data/lights.json lamp, lenses on the street lamps.
- **Statue and trees** are generated (tools/dtprops.ts = HIRISE's pipeline: greybox -> NB3 sheet -> Tripo H3.5 ->
  tools/blender/downtown_build.py; src/sim/arenas/models/downtown.ts, public/models/arena/downtown.webp): a bronze
  racing driver holding a steering wheel aloft on a granite plinth, four plane trees in the planters. Their collision
  is the old pieces', undrawn (statue base / plinth / figure boxes, the trunks).
- **Out of bounds**: the blocks within 330 m use the interior-mapped `OfficeHi` / `FlatsHi` styles (bays, mullions,
  rooms) instead of the speckle grid; `hiGain` (new uniform on the env material, default 1) holds their rooms at 0.45
  here so the skyline doesn't outshine the street. Phones keep the grid and skip the bracket lamps.
- Collision triangles, spawns and pickups are identical to before (compared triangle by triangle), so flowcheck /
  hitbox / pickups are unchanged. Full rebake. Spend: $2.38 ("polish-downtown:" rows: 8 shop sheets, 1 texture
  sheet, 2 concept sheets, 2 meshes).
- Left: the awnings are still thin slabs; the far towers (beyond 330 m) keep the speckle grid; the El and the sky
  are as they were; shop bays (6.25 m) and the brick bays above them (4 m) don't line up.

## Polish: Downtown, pass two (2026-12-23; docs/handoff/polish-downtown2.md)

- **Shop fronts are built things** (src/view/downtownFronts.ts, drawn only). Per bay, for the shop the shader draws
  there: its sign with depth (box signs a lit box 30 cm proud; neon as tubes standing off a tray; channel letters as
  cans off a painted panel: the atlas's own lettering lifted off the wall in layers, keyed from the panel colour),
  an additive wash of its light on the wall, a blade sign off the pier (lettered from the shop's own font), and its
  awning: wall rail, arms, front bar, canvas sagging between ribs, cheeks, a scalloped valance, stripes in the
  shop's colours; shops without one get a flat steel canopy on tie rods with downlights. The thin Mat.Canvas slabs
  are gone (props.ts `building({ shopBay })`). Everything dithers out within 2.6 m of the camera (the chase camera
  passed through the old slabs).
- **The shader's shop pick moved to the CPU** (src/view/shopPick.ts -> `aShop`): geometry that belongs to a shop
  has to agree with the front drawn on it, and a float hash recomputed in JS would not be bit-exact.
- **The upper facade follows the shops** (data/textures.json `facade`, arenaView.ts `uFac`, off elsewhere): brick
  bays are a whole number to a shop bay (6.25 m -> two 3.125 m bays), buildings' party walls and the 3D piers stand
  on shop lines; storeys are the layer's own 4 m counted from the foot, never squeezed; a wall with under 3.4 m over
  its shops (the 8 m blocks: 3 m) gets no windows but a brick parapet with a sunk panel per shop, so the one-storey
  rows read as one-storey shops with a parapet, not as a squashed floor.
- **Billboard tower**: an LED wall (our sponsors' ads from the ad atlas cycling with a wipe, a slogan ticker from
  Big Shoulders, lamp pixels, module seams) instead of the repeating shared screen texture.
- **Sky** (themes.ts `sky.dusk`, backdrop.ts DUSK, only Downtown): the horizon runs from embers under a rose band
  on the sun's side round to the earth's blue shadow under the pink belt opposite, up through violet to a dark
  zenith; cloud undersides take the city's light, high wisps catch the last sun; stars only overhead and away from
  the afterglow. (Sky theme colours are decoded twice on the way to the shader; the dusk colours are written with
  that in mind.)
- **Surroundings rebuilt** (src/view/env/downtown.ts; env/city.ts keeps only the generic building for Plaza /
  HIRISE) on the shared street kit, which learned a hillside (`StreetPlan.height`, `vehicles(..., lift)`,
  `sparks(..., lift)`: a GLSL height function the instanced cars and lights ride): a 150 m grid stepping up the
  hill (level benches at the cross streets), sodium lamps on posts with pools, signals, trees, bus stops, traffic
  on the green wave and parked cars (no more bare light pairs); buildings cut into rows so none falls more than a
  storey, shop rows stepping up the avenues; towers with podium / shaft / setbacks / crown; the new `Win.Tower`
  style (three wall types, lit by tenancy, dark floors, the afterglow in west-facing glass) replaces the speckle
  grid beyond 330 m; roof signs are open letters of brands.md names on steel frames; the two sponsor boards stand
  on roofs built for them. Builder light brought down so the near blocks are lit walls, not black under their
  windows, and roofs are dark felt, not purple slabs.
- **The El** runs over the street behind the north wall (it was 110 m further out on stilts 18 m tall): steel bents
  with knee braces, plate girders, ties and rails, walkway railings, signals; a station over the junction
  (platforms, canopies, tube lights, UNION SQUARE boards, stairs to the pavement); the train is four cars with lit
  window bands, doors, a stripe, roof units, cab lamps and collector-shoe flashes, and it brakes, stands 9 s at the
  platform and pulls out (110 s cycle).
- **The black square** in up-facing shots was still there: the pickup beams' shader took pow() of an interpolated
  1 - v a hair under zero at the top rim (fx.ts), the same class of bug as Melee's cones. Clamped; the Hi facades'
  normalize() of a possibly-zero derivative guarded too.
- Collision is untouched (the changed prims are deco: piers moved onto shop lines, awning slabs removed). Full
  rebake. No fal spend. Perf, 4 players 1080p on the dev server: 344 fps, 278 calls, 1.49 M triangles.
- Left: sponsor banners on the tower walls still hang across windows (billboards.ts wall panels); the perimeter
  wall's windows start at ground level on the top terrace; deflector wedges at shop corners are plain stone; phones
  get the lighter branches (no blades, signals, trees, parked cars; fewer traffic) but were not measured on a device.

## Dungeon polish (2026-12-23; docs/handoff/polish-dungeon.md)

- **Every light has a fixture.** The hall's lamps were points in mid-air (data/lights.json). They are now declared
  with their fixtures in `src/sim/arenas/dungeonDress.ts` (deco prims + `def.lights`): six iron wheel chandeliers with
  pale crystals and three big violet lanterns on chains under the ceiling beams, amber caged lanterns under the
  gallery soffits, on iron brackets off the wall ribs and under the standing arches, and four carved guardians on the
  bridge-head plinths holding crystals (they replace the abstract statues; the plinths, the collision, are the same
  prims). The under-gallery and wall light turned from pale green to amber: warm pools against the green hall.
- **The hall reads as a place**: a coffered ceiling (stone beams both ways under the flat roof, corbels at the
  walls), violet banners on iron rods between the wall ribs, iron-bound doors off the galleries, moss and damp grown
  over the stone in patches (thicker at wall feet and floor edges), puddles in the floor.
- **The chasm** was a glowing rune plane 43 m down between walls that were rune glow from top to bottom (the wall's
  1.4 m glow band measured its height from the ground, and these walls end below it). Now: dressed stone under the
  lip, bedrock below (ledges and outcrops down both faces, rock footings round the stepping columns), a slow slime
  river at the bottom, mist in sheets between, slime running from three drains; the rock is lit from below by baked
  green lamps. The kerbs along the lip were near-black (a dark tint on dark stone): now stone.
- **Shared code, additive**: `grow` in data/textures.json (moss layer, amount, puddles, streak strength) -> `uGrow` in
  the arena shader, off unless an arena asks for it. Fal: $1.77 of the $3 (three concept sheets, a texture sheet,
  three Tripo meshes). Perf, 4 players 1080p: 435 fps, 193 calls, 557k triangles.

## HIRISE polish pass (2026-12-23; docs/handoff/polish-hirise.md, runs/polish/hirise/sheet.jpg)

- Owner: the street below was "a flat purple-red gradient", "the floating headlights are stupid", bases were flat
  slabs, a billboard stood on nothing. The ground was vertex colours on a 2.5 m grid; now one shader
  (src/view/env/street.ts `streetGround`) draws the streets from a plan of roads with analytic AA and lights them with
  the same lamps that stand on them as objects. The old layout had a street running under the two neighbours; the
  new one is a 150 m grid with the car park's block two cells each way, the west avenue ending in the car park's
  entrance and service alleys between the car park and its neighbours.
- Traffic is instanced low-poly vehicles; everything drives at 15 m/s on a 20 s cycle with junctions 150 m apart,
  so platoons cross every junction on their own half of the cycle and never pass through cross traffic (seen from
  above that was the tell). Avenue traffic drives into and out of the entrance canopy, which hides where it ends.
- Lighting: lamps warm white, ground bounce neutral and falling off with height (`Bake.groundFall`); the sodium
  wash on every facade is gone. Roofs get pools from their own hut lamps, rooflights and signs.
- No flat slabs: `Surf.*` styles in the surroundings' shader (src/view/env/surfaces.ts: roof felt, precast, brick,
  louvres, lit glazing, timber, and a car park's open decks by interior mapping for the shell under the play decks).
- The corkscrew's concrete cone is now collision only (ghost); drawn over it (deco): a plant drum with a lit band,
  a ribbed metal cone, a lantern, a mast. The hazard-striped crown ring is painted steel and carries HIRISE letters.
- Shared code: `Builder.light` bins lamps on a grid (same results, much faster builds), `shopRow(..., plain)`.
  test/surround.ts unchanged and passing (14 draws, nothing inside the fence).
- Sim: only deco / ghost flags changed (cap, crown material, the covered car's drawn mesh); collision triangles are
  the same. Full bake redone. No fal spend.
- **Road Kill polish** (2026-12-23, docs/handoff/polish-roadkill.md): warehouse windows frosted and every dock door
  shut (no painted interiors); the tanker, pump islands and wrecks are generated models over the old collision; a
  container side texture; lamp bodies for every baked lamp near a wall or soffit (Mat.Glow as a lit lens via
  textures.json `lamp`); worn road paint, wall-foot dirt and drains (src/view/roadkillDress.ts); PULSE signs from our
  fonts; freeway traffic is instanced vehicles (shared src/view/env/traffic.ts), decks on girders with rails.
- **Props pass** (2026-12-23, docs/handoff/polish-props.md): wrecks, tyre stacks / walls, containers, jersey
  barriers, Plaza's planters and fountain, HIRISE's covered cars are generated models from one shared atlas
  (`models/arena/props.webp`, a second model texture in the arena shader; Prim "mesh" takes `scale` / `tilt`); Road
  Kill's scaffold and crane are dressed kit pieces. Collision follows the new shapes: wrecks and Plaza's / Road Kill's
  parked cars on their own hulls, the fountain a solid stepped disc, planters trough + planting bed, the crane a
  square mast. Wrecks are not tinted any more (rust is rust); containers and barriers are.

## Mood: Downtown (2026-12-23; docs/handoff/mood-downtown.md, runs/mood/downtown/sheet.jpg)

- Owner: the arenas were "just globally lit". Downtown is now the city just after sunset: an ember sun low from the
  west (the sky's afterglow side) on the east shop row, east roofs and top terrace; everything the west wall shades
  in blue sky light; each shop spilling its own sign colour on the pavement (bake: `shopSpill`, a spot per shop bay
  from src/view/shopBays.ts); sodium street lamps, cool garage tubes, soft cones under them; a damp street that
  mirrors the shop rows as tall colour streaks (`wet`, arena shader, opt-in, off on phones); the LED wall throwing
  the colour of the ad it shows (`screen`, one unshadowed shader light); blue lift / warm gain, violet haze.
- Readable: light2 21 / 422 spots under target, all in the west roofs' shade (the dark pixels are the shaded wall).
  Light only: no geometry change (same bake hash layout), full rebake, loop + poster redone. No fal spend.

## Tundra lighting mood: polar night (2026-12-23; docs/handoff/mood-tundra.md)

- Owner: "globally lit, no vibes and no mood". Tundra's key is now a low moon in the west-north-west (lights.json
  `moon` 5.6 at 30 degrees, near-neutral; the same direction in the theme's sky, the surroundings and the glint), the
  sky ambient cut from 1.6 to 0.3, the aurora a green area light high in the north (`rects`) that fills the shade.
  The three sourceless area lights over the centre line are gone. The light banks are spots from the frames
  (`spots`, 9 a side) so they pool under the long walls instead of washing the floor. Lamps are sodium amber / warm
  white (river bulkheads and floods, bridge soffits, barrier beacons, the station's mast, doors and hut windows, new
  yard floods on both end walls); the ice arch stays cold.
- Lightmap values are irradiance / pi: a Blender sun of strength S gives S x sin(elevation) / pi on a floor, which is
  why the first moon (2.6) drowned under the old banks. Shade here is about a third of the moonlit floor.
- Arena shader, opt-in per theme (themes.ts): `iceGlow` (Mat.Ice glows along its pale veins, baked too through
  lights.json `emitMats`: the river reads without flat fill), `glint` (a glitter streak toward the key on gloss, and
  sparkles on snow and ice, only where the baked light says the key reaches), `lensTint` (a Mat.Glow lens takes its
  prim's tint, so one arena has amber, white, cold and red fittings).
- Air: a halo per baked lamp in its colour, blinking amber barrier beacons, red beacons on the mast and the bank
  frames, a cone under the mast floods (all in the surroundings' existing sprite draw + one cone draw); flakes take
  each lamp's own colour (snow.ts); thicker, bluer haze toward the mountains.
- tools/light2.ts tundra: 10 of 491 spots under target (was 4%: now 2%), the ones left stand against the tower's
  shaded east face. tools/perf.ts tundra (4 players 1080p, machine busy): 200 fps, p50 4.3 ms, p90 8.4 ms.

## Lighting mood: Road Kill (2026-12-23; docs/handoff/mood-roadkill.md, runs/mood/roadkill/sheet.jpg)

- Owner: "bright now ... but globally lit; no vibes and no mood". Road Kill is the last minutes of sunset: a low
  golden sun baked as a real directional key (long shadows from the decks, piers and blocks; it rakes under the
  flyover and viaduct), violet-blue sky light in the shade instead of the flat 0.7 runtime fill and the grid of
  sourceless lamps, sodium pools where the shade is (under the viaduct, east and south walls), the station as a
  cool-white island, a dusk sky with a sun disc over the refinery. Air: sun-shaft curtains ray-tested against the
  arena (src/view/roadkillAir.ts), lamp cones, and haze that glows toward the sun (`fogSun` in themes.ts: opt-in,
  zero elsewhere). Light survey 11 % -> 2 % of spots under target; 60 fps in 4-player.

## HIRISE lighting mood (2026-12-23; docs/handoff/mood-hirise.md, runs/mood/hirise/sheet.jpg)

- Owner: the arenas "have no vibes and no mood". HIRISE is a car park at 2 a.m.: the key is each deck's own tubes
  (`LEVEL_LIGHT`: P1 sodium amber, P2 cool white, P3 green-white) as 102-degree baked spots, so the floor is pools
  with blue shade between (sky #26387e x 8 at the edges, fill 0.2 in blue); the roof is moonlight (strength 8, a
  2.5-degree disc: hard shadows) with mercury-green pole lamps as spots. You can tell the level by its light.
- Colour only from things you can see: a lit strip on every column's level band, warm stair lobbies, the gantry lamp
  down the atrium, parked cars left with their lights on, red aviation lanterns on the stair cores, and the
  neighbours' light through the open sides (north blue, east pink, south green, west sodium from the street). The
  side spots stand above each opening's head so the soffit cuts them off ~15 m in: from level with the opening they
  flooded the whole deck in pink and green.
- Failing tubes are a dim share in the bake plus a stuttering tube / halo / cone / floor pool in the view
  (src/view/hiriseMood.ts): a baked light cannot flicker and a real-time one per tube is too dear in four views.
  The same module draws halos and light cones for the baked lamps from the arena's light list (`lights[].tag`).
- Glowing faces take their prim's tint where an arena asks (textures.json `glowTint`): amber tubes glow amber.
- The corkscrew's bulkheads are point lamps, every second one lit: downward spots there baked near black, and a
  draft bake of the drum is blotched whatever the lamps (judge it on the full bake only).
- Survey on the full bake: 13 of 458 spots under target (10 before), p10 of p10 21.4 (21.3 before).
- **Atomic mood (2026-12-23, docs/handoff/mood-atomic.md)**: three zones you can tell apart from anywhere: a cool
  moon key (baked sun, long shadows; blue sky fill, so shade is blue), sodium on the outer ring (12 flood spots from
  the wall fixtures plus a small wall wash each, 24 dim amber markers), the shaft's green-cyan glow in the middle (the
  8 unsourced white rim lamps became 8 soft lamps inside the vapour column over the pool, drawn as additive shells in
  atomicDress.ts). Opt-in theme extras in the arena shader (off unless a theme sets them): `corePulse` (baked light
  near the middle breathes), `beacons` (rotating red beams from the coping: one light evaluated per fragment by
  folding onto the nearest of n; off on phones), `lowFog` (denser fog near the floor). Readability (light2): 7 of 497
  spots under target (was 9%).

## Lighting mood: Stadium (2026-12-23; docs/handoff/mood-stadium.md, runs/mood/stadium/sheet.jpg)

- Owner: "bright now ... but it's just globally lit; no vibes and no mood". The Stadium was lit mostly by the baked
  sky (0.9) and the runtime fill (0.6): the six equal floodlights added little and cancelled each other's shadows.
  Now a night event under floodlights: the towers are unequal (data/lights.json `spots`: the two north towers are a
  cool-white key, each a wide wash plus two 17-degree beams; east / west at a third with one beam on their own side;
  the south pair a weak warm fill), so the bunker, hoop, decks and ramps throw long crossing shadows and the floor has
  pools where beams land / overlap; sky down to a dim warm 0.4, fill 0.4 warm, the foot strip 22 -> 12, the bay /
  bunker / wall lamps sodium. Exposure 1.55 -> 1.0 (the floods are ~3x stronger than they were).
- Additive, opt-in per arena: `Theme.show` (two soft unshadowed coloured sources in the arena shader, the video
  screens, walking a palette on the world clock; `showColor` in themes.ts), `Theme.sunDir` (the cars' key comes from
  the key towers), `SkyStyle.haze` (lit air low in the sky). Other arenas: uniforms at zero, one skipped loop.
- Bowl (src/view/stadium.ts): its vertex bake uses the same tower weights (the south stands face the key, the north
  sit under it) in a cool tint, crowd and concrete take the screens' colour near each screen, weaker towers rest
  part of their lamp banks, a row of LED wash lights under each screen burns in its colour, one additive draw of
  haze shafts (a cone down each beam, three thin coloured ones a screen; the four key shafts only on phones), and
  two soft long shadow quads a car pointing away from the key towers (no shadow maps).
- Readability (tools/light2.ts): 2 of 484 spots under target (was 5% before the pass's predecessor), median p10 34.
  Perf (build, 4 players 1080p, vsync off): 423 fps, p90 3.1 ms (polish pass: 390).

## Mood: Plaza (2026-12-23; docs/handoff/mood-plaza.md, runs/mood/plaza/sheet.jpg)

- Plaza is blue hour in a civic square: the sky is the key (blue ambient, a teal last light from the west), warm
  architectural light against it (a strip under the deck's coping, uplit north / south walls, the tower's lobby and
  glass), an amber tunnel, an aqua fountain with caustics, clean white flood pools with blue shade between. The
  floodlights became real spots from the coping (were floating points). Plan in tools/plazalights.py -> data/
  lights.json; fixtures drawn from the same data (plazaDress.ts). light2: 9% under target (8% before). No fal spend.

## Melee mood: the hangar on the night shift (mood-melee, 2026-12-23)

- Owner: "they have no vibes and no mood"; Melee was one even teal wash (25 area lamps on a grid, teal light on teal
  steel, full-bright roof steel). Now (light only; docs/handoff/mood-melee.md): 14 of the 25 high-bays lit as neutral
  white pools with cones in the haze and steel-blue shade between (theme fill, not black), sodium work light under
  the mezzanines and tungsten at the offices, bays and ops room, the pool glowing on its own with no lamp over it,
  moonlight through the skylights and north clerestory and the apron's flood through the east door as long cool
  patches with real shadows, show spots on the jet, red / amber beacons. Walls and roof steel are lit by the pools'
  bounce and fall off toward the roof.
- The lamp light went from teal to near white: the surfaces are already teal, and white light lets crates, the jet
  and the cars keep their colours. `warmNeutral` (Theme, arena shader, opt-in) because warm light x teal albedo is
  olive: the first try read "too green", the Dungeon complaint.
- Bake: `blockers` in bake_light.py (opt-in shadow-only boxes) stand in for the hangar shell, which is not arena
  geometry; data/lights.json melee is generated by tools/meleelights.py. Readability: light2 23 spots under target
  (33 before).

## Dungeon mood (2026-12-23; docs/handoff/mood-dungeon.md, runs/mood/dungeon/sheet.jpg)

- **Owner: "closest to having vibes and mood, but it's too green."** The green came from five places at once (pale
  green chandeliers, the green rune band baked as a 1.4 m emitter round every wall, a green sky / fill / lift / rim,
  a green tint on the floor layer, the guardians' crystals). Now the hall is firelight in stone: the six chandeliers
  are the key (candle gold, baked as wide spots pointing down, so there are pools on the floor and the walls' tops
  and the vault stay in shade), amber lanterns under the galleries and on the walls, a cool blue fill as the shade,
  violet from the three big lanterns and the guardians' crystals, the runes ice blue (still the edge marker), and
  green only from the chasm: the slime's lamps far down plus spots thrown across under each lip (they cannot reach
  the vault), and a faint rising glow just inside the lip.
- **Recolours are a script** (`tools/dunglow.py`, green texels only, so safe to rerun): the rune layer
  (assets/textures/dungeon/glow.webp) and the glowing texels of the guardian / chandelier quadrants of
  public/models/arena/dungeon.webp. Rerun it after rebuilding the dungeon textures or props.
- **Air** (src/view/env/dungeon.ts `hallAir`, light only, 4 draws, 2 on phones): a flickering glow sprite on every
  lamp in `def.lights`, soft cones and dust motes under the chandeliers and violet lanterns, the chasm's glow.
- Readability (tools/light2.ts): 13 of 261 spots under target (was 4 with the flat green light); the ones looked at
  are deliberate shade behind arches / columns where shapes still read, and views with the camera in a wall.

## Pickup placement: one thing per place (2026-12-23; docs/handoff/pickups.md, runs/pickups/sheet.jpg)

- Owner: "too grouped together and some areas are just empty. A POI should have a max of 1 thing at it; the parkade in
  Plaza has 3, the upper overpass on Road Kill has 3." Every arena re-placed by rule (docs/arenas.md "Pickup
  placement"): one item per point of interest (a building's levels count as one), a minimum road distance between
  items (25-35 m by arena size), nothing within 24 m by road of a spawn, power weapons and power-ups on the committed
  spots. Before, 20 places held two or three things and seven arenas had an item 3-19 m from a spawn; now none.
- Counts: Road Kill 10 weapons (a second gatling and mine: half again the others' floor), Dungeon 4 power-up spots
  (half the others' floor); 8 + 5 elsewhere.
- Changed designs: Road Kill's flyover holds only the catwalk repair (missile on the viaduct, rocket on the warehouse
  roof, plasma in the east wall lane); Plaza's car park only the roof missile; Downtown's garage only the tower repair
  (plasma at the top of the middle street); Atomic's apex only the rocket (plasma / gatling half way up the bridge
  ramps, power-ups on the pit rim); HIRISE's atrium only the cradle (no power-up on the lift podium); Stadium's
  bunker roof has no power-up.
- Pickup positions are sim data: old and new builds desync online. No bake depends on them.

## Anti-tiling pass (2026-12-23; docs/handoff/antitile.md, runs/antitile/sheet.jpg)

- Floors are purpose-made jointless / homogeneous materials (fal, $1.14) with the structure drawn by the shader:
  `pave` (joints on the world grid, per-tile variation), `bomb: "hex"` (stochastic sampling), `blend` (macro patches
  of a second state), a per-arena paving plan (`zones`) and a decal scatter (`decals`, src/view/floorDecals.ts). All
  opt-in in data/textures.json. Stadium's infield became packed clay (owner: "a stadium infield is packed dirt/clay").

## Quality pass 2: Stadium (2026-12-23; docs/handoff/quality2-stadium.md, runs/quality2/stadium/sheet.jpg)

- The outer loop's big kickers lost their boost pads and stand 2.4 m, not 2.8. Measured (flat out, five cars): off
  the pad a car left at 39-41 m/s and flew 87 m, into the side of the next deck's ramp 2.6 m up when lined up with
  the kicker and into the perimeter wall 6-7 m up when running the track's tangent; a kicker does not steer a car, so
  the 12 degree aim never helped the tangent line. At 32-35 m/s the flight is 60-65 m and lands at r 83-107 on the
  track. The Stadium has no boost pads now: no place on a 110 m bowl takes 39 m/s into a jump (pads before the small
  kickers and before the bunker's ramps were measured too: the first lands at the wall, the second overflies the roof
  and the far ramp, which kills the roof kicker's hoop line).
- Wear follows use, not a scatter: src/view/stadiumGround.ts draws a second map from the layout's lines (ruts fanning
  into every kicker, ramp foot, ring gap and bunker door, churn at the landings, clay packed pale on the line, dust
  against the wall and whatever stands on the floor).
- `wallWear` (data/textures.json, arenaView.ts; opt-in per arena): a used wall. Per-panel fade, shade toward the
  foot, rubber at bumper height, clay dust along the foot, runs from the cap. Albedo only: the bake's light on the
  wall is even because floodlights 60 m up light it evenly.
- `Theme.beams`: the pickup beams' strength per arena (Stadium 0.5: against a night sky they outshone the show light).
- The floodlight car shadows read the baked light under the car (the lightmap's CPU probe): none in baked shade.
- Quality pass 2, Road Kill (docs/handoff/quality2-roadkill.md): layout judged and left; light rebalanced (sun down
  and paler, sky fill up, lamp colours by place) so nothing sits at the bake's ceiling; lane paint moved from the
  deck / ramp textures to the paint layer; walls are jointless concrete with drawn panel joints. A lightmap chart
  narrower than a texel is stretched to a whole texel (`THIN_CHARTS`, opt-in per arena: lattices were unbaked and
  black). env/roadkill.ts no longer linearises its colours twice.

## Quality pass 2: Atomic (2026-12-23; docs/handoff/quality2-atomic.md, runs/quality2/atomic/sheet.jpg)

- The outer ring's four open quarters get set pieces (owner: map changes allowed; it was a ring road with nothing on
  it): pump houses with a drive-through north / south, sump caps (mounds, sloped all round) east / west. Mine and
  grenade move onto the caps, the north / south power-ups into the drive-throughs (pickup positions are sim data:
  old builds desync online).
- Atomic's trims (`trim`) are steel on top too and the shared steel is tinted down for this arena (`shared.steel`):
  the yellow hazard plate on the wall's cove and coping, the pylons' feet and the towers' kerbs was what bloomed.
- Cars take the theme's moving light (core pulse, beacon sweep) in ArenaLighting, the same maths as the arena shader.
- The arena-select orbit of Atomic starts in the south-east (tools/arenaloops.ts): from the north-east its own
  cooling tower and steam stood in front of the shaft.

## Melee quality pass 2 (quality2-melee, 2026-12-23)

- Layout: service ramps (1.3 m tabletops) on the north-east and south-west floor with the power-up / grenade moved
  onto them; the two crate piles in their landing lanes removed; mezzanine rails closed up to the wall ramps.
  flowcheck: same issues as before (5 corners, 1 air, 1 pinch); bots2 6.0 s stuck / bot-min (6.1 before).
- Light (tools/meleelights.py): the moon lower in the north (dir -0.5, 0.55, 0.88) so the skylight's band lies at
  z -39..-32 and the clerestory's patches at z 30..41; the apron flood from 400 m out so the door's wedge fans to
  +-18 m at the pool: three separate things on the floor instead of one cool band. Site floods on the container stack.
- Containers: Melee-only markings (Prim mesh `mark`) drawn from our fonts into the floor-paint map and laid over the
  shared model's sides by its atlas uvs; props.webp untouched (other arenas' containers are as they were). Navy and
  green tints a stop lighter, propGain 1.5.
- The floor-paint map also carries the mezzanine and gantry decks (FloorPaint.strips).
- env/kit.ts Builder: lamp bins are per bake. Melee swaps bakes on one builder, and the airfield's lamps were never
  binned: the apron's flood masts lit nothing (the black ground round the hangar in the arena select).
- The hangar's outer cladding, annexes and door leaves take the airfield's bake; wall packs round the outside.

## Quality pass 2: Downtown (2026-12-23; docs/handoff/quality2-downtown.md, runs/quality2/downtown/sheet.jpg)

- The black water towers were three faults in the look, not the capture: steel bars drawn with `emit` set (unlit
  near-black), a surroundings ground bounce that was next to nothing above 30 m, and the arena's own tanks on the
  rubber layer. Bars are lit, the bounce is [0.55, 0.42, 0.4] over 60 m, and every tank is `env/waterTower.ts`.
- Roofs have their own material (`felt`); the `centreline` layer is gone, its lines are paint on the slopes.
- Blind ground storeys on the walls (`facade.ground`), blade banners instead of prints across windows, planted
  beds for the deflectors, a hump and lit stair bulkheads on the roofs, occluders for the wet mirror, the LED
  wall's light on cars. Layout otherwise unchanged: it was judged to play well.

## Dungeon quality pass 2 (2026-12-23; docs/handoff/quality2-dungeon.md, runs/quality2/dungeon/sheet.jpg)

- Arches and the broken bridge are carved masonry built from prisms cut in a vertical plane
  (src/sim/arenas/dungeonStone.ts), not generated models: at their size a model atlas gives a tenth of the texel
  density of the hall's tiled stone. Collision is one plain prism per voussoir.
- The gap under each bridge span is a passage with an abutment wall on the chasm's side (it was an unkerbed drop).
- Chandeliers and violet lanterns hang under the beams (19.3 m and up), out of a flyer's way; violet is an accent at
  the fixture (lantern 7000, crystals 2600), the shade is the blue fill (0.46).
- No sponsor panels in the Dungeon. North corner deflectors 14 m. Pillars on the north gallery's railed edge.
- The arena-select orbit for the Dungeon runs over the chasm's east end at 15.5 m.

## Quality pass 2: Plaza (2026-12-23; docs/handoff/quality2-plaza.md, runs/quality2/plaza/sheet.jpg)

- The civic deck is a place now (owner: "just an empty square ... nothing to drive around"): a sunken court with a
  ramp on every side (every lane that reaches it runs through it, nothing dead-ends), planted corner blocks and the
  armillary on one, a drive-through pavilion, a pergola to weave through, the fountain and a mound on the spine. The
  rocket moved into the court's floor (the deck's one pickup), one deck spawn moved to the west lane. **Sim data: an
  old build and this one desync online.** The spine's east end is kept clear on purpose: it is the wing line to the
  canopy's repair. The deck's tops lost the hazard edging (a civic square, and the strips ran along every seam).
- Walls: the perimeter is honed granite cladding in 2.8 x 1.4 m panels (`pave` on a side face) with a rain-streaked
  state in tall patches gathering under the coping (`blend` with a negative amount: upright, never turned); deck /
  ramp sides are cast concrete; the dado is a 1.4 m plinth course (3 m of basalt read as a black band from a car).
- Light: two uplights a bay on the north / south walls, washes on the wall planters, bulkheads on the car park's back
  walls, three lamps on its roof, three more coping floods: 3.8 % of survey spots under target (9 % before the pass).
  The tower's rooms are tinted to the 2700 K they spill (`hiTint` on the env material, 1 everywhere else).
- `pnpm soak wings` also tries a run-up aimed at the spot (and one between that and the lip's drop direction): the
  first direction of a 6 m cluster of edges said "not reached" for a spot several run-ups reach.

## Quality pass 2: Tundra (2026-12-23; docs/handoff/quality2-tundra.md, runs/quality2/tundra/sheet.jpg)

- The snowfields got a yard (drill rig, pipeline with crossings, snowcats and sledges, fuel tanks, drifts, cut ice, a
  mast; src/sim/arenas/tundraYard.ts) so there is something to drive round, over, under and behind and the moon has
  things to throw shadows from. Low things are either a wall you can see (the pipeline's crown is 1.15 m: at 0.67 m
  flowcheck's body-height ray went over it and called its ends traps) or a slope on every side (drifts, mounds).
  Nothing stands in a lane narrower than a turning circle from a wall (a 6 m lane behind the pipeline stranded cars).
- The take-off table's roll-off no longer meets the bank head-on: an ice cutwater (two faces at 41 degrees) under the
  landing hill. A flat-topped one caught short jumps and left them facing the hill's end; it has steep sides to a
  narrow top like the corner deflectors. The low-speed fall off the landing hill onto the table's up-slope stays:
  every fix either blocks the river or lengthens the jump.
- Tundra's three generated props have their own atlas (models/tundra.ts, tundra.webp) rather than the shared props
  atlas: eight agents were editing arenas at once and a shared binary atlas does not merge.
- Out of bounds is lit by the same moon as the snowfield's shader, with pale fills (kit lin() squares its colour).
- 2026-12-23 (b): no setts on any Plaza floor (owner: no brickwork): granite / basalt pavers instead; Plaza's column
  shafts are lathes (one lightmap chart; a cylinder's facet charts baked as stripes); the deck is a grid of blocks
  with one fascia (no joints across the paving).

## HIRISE quality pass 2 (2026-12-23; docs/handoff/quality2-hirise.md, runs/quality2/hirise/sheet.jpg)

- Owner: a second quality pass, map changes allowed, leave what is good. Judged good and left: each deck's light,
  the street / traffic / neighbours / skyline, the orbit, the lift, the dust-cover cars, P1's amber (paints read).
- **Each deck its own things to drive round** (the decks were one empty floor plan with ~9 parked cars each): P1 two
  islands of bays on column lines, P2 a steel bridge straight across the atrium plus the works by the broken bay
  (site hut, store, jersey run, cones), P3 laid-up cars under covers (an island, the east edge) and two tyre walls
  round the plasma, the roof two chiller units and bays on the east edge. Parked cars stand in runs of 1-3
  neighbouring bays with 2+ bays open between (every second bay made 4.6 m nooks CPU drivers nosed into); the slot
  between neighbours is a `gap fill` to roof height; an island collides as one block (saloons only: a flat top).
- **Flow**: ramp 3 moved 3 m west (9 m of deck between ramp 2's top and its foot, was 6); the inner barrier of every
  ramp starts 6 m up with a sloped apron below it (cars cutting the corner stopped on the barrier's blunt end: the
  worst CPU hot spots); the wells' end rails are gone (two stubs with a 5 m gap, a pocket behind them on P3 where one
  bot sat for 28 s); the north row's east column stands at x 36, not 46 (inside the turn onto ramp 2's foot).
  flowcheck: corners only (8, was 10). Pickups: gatling off the new island (-37, 26), mine to the top of ramp 1
  (57, 27), P1's power-up 4 m west (40, 6). **Sim data: old and new builds desync online.**
- **Corkscrew**: its dado and level stripe were buried in the faceted drum wall (never seen); now a dado and each
  turn's level colour on both walls, a white bulkhead every quarter turn and a lit strip in the turn's colour on the
  core between (was six lamps a turn on pale concrete: an even blue-white tunnel).
- **Blade signs**: a 0.7 m fin with lit edge strips, end strips, three braced arms; lit faces dim edge-on (the hung
  signs too). Frame columns outside the parapets: haunches, level-colour bands, collars, downpipes.
- The tube pattern (dead / flickering) is the lighting pass's: the parking's old 151 draws from the arena's rng are
  still made. Light survey 18 of 455 under target (13 before), p10 of p10 13.6 (21.4), median 74 (80): the new low
  spots are views of the corkscrew's dado and of parked cars in dead-tube bays.
- CPU drivers: 10.0-11.8 s stuck per bot-minute over five runs of the same seeds while changing things (11.8 before:
  the 8.6 in the brief predates the pickup move); the figure moves +-1 with any geometry change. Collected per
  bot-minute 1.72 weapons / 0.68 power-ups (1.75 / 0.53). No fal spend.

## Landing page re-shot after the quality passes (2026-12-23; site/README.md)

- Everything that shows the game is new: hero, four beats, nine cards, og.jpg. Hero and Wings stay the Stadium hoop run;
  Rockets is now Road Kill (a rocket chase under the overpass ending in a fireball), Rule roulette is KAIJU at
  Downtown, MOON at Atomic, FLOOR IS LAVA at Tundra with the tide up (it was filmed at 3 s, before any lava), MICRO at
  Melee; Couch or online is HIRISE.
- **The hoop run was failing two ways** and the old search only asked "did it cross the hoop's plane": a car that had
  lost a wheel in the fight rolled off the kicker and hit the ring (the first re-shoot flew through on its side and
  landed on its roof), and at 30 m/s from 5.3 m (below ride height, so it bounced) it crossed 4 m above the hoop's
  middle. The director now puts a repaired car at ride height at 20 m/s (26 at the lip: through 2.5 m above the middle,
  level, down past the north kicker), and a try counts only if it goes through level, ends on its wheels and everyone
  is alive at the first frame (the poster / share image); rivals lying on their roofs cost points.
- Clips start half a second into the page's clock: a hit's red flash fades on that clock, and a lead-in skipped on the
  sim alone left the first frames (and a poster) tinted red.
- Arena cards have a fixed camera each (`CARDS`), chosen from probe sheets, instead of the best-lit of eight orbit
  angles: that picked by brightness, not by what the map is known for. HIRISE is seen from below its decks over the
  street.
- Copy: Couch or online says phones play too with touch controls (the hero's phone note only shows on phones).
  9 arenas / 9 weapons / 52 rules still hold; nothing on the page mentions boost pads.
- Weight: cards at WebP 62 and the hero poster at 60 keep the full scroll at 15.0 MB.

## Boost pads and boost ramps (2026-12-23; docs/arenas.md "Boost pads and boost ramps", docs/handoff/boostpads.md, runs/boostpads/sheet.jpg)

- Owner: "Stadium needs boost pads. I'm pretty sure 0 maps have them now ... add a few small boost pad ramps ... the
  width of the car and length of 1.5x the car at like a 30 degree angle." Audit: three arenas had pads (Atomic 4,
  Downtown 2, Road Kill 1), six had none.
- **The boost ramp sets its launch** (`boostRamp()` in kit.ts, `Surface.Launch`, tuning `boost.ramp`): a plain 30
  degree wedge 3.45 m tall throws a flat-out car 90 m (the Stadium's failure with pads) and a crawling one nowhere,
  and the launch angle came out 17-32 degrees by car and approach. So its strip brings the speed along the slope to
  the ramp's own launch speed (push below, drag above), takes the sideways slide off, holds the car to the slope's
  line until its middle is past the lip and holds that flight 0.12 s over the lip. Landing spread 1.5-2.5 m across
  six cars from 0 to 45 m/s, so a ramp can be aimed (Plaza's canopy, Tundra's arch) and proven safe once. Not Rush's:
  Rush has arrow strips only. Per ramp one number, `launch` (16 m/s = a 24 m hop, apex 7.8 m).
- **Capped arrow strips** (`boostPad(..., cap)`): Stadium's four run-up pads are back, pushing up to 30 m/s and no
  further: a crawl makes the lap's flight, a fast car gains nothing (identical landing with and without the pad from
  30 m/s up). The boosted lap inside the jersey ring was built, measured and dropped (the lap is grip-limited
  without pads; with them cars ran wide into the jersey ends).
- **Road Kill's pad moved to the north span, southbound.** Northbound it flew every car (even from a standstill at
  the pad) the whole 75 m north span into the flyover's end wall, in the air at 23-28 m/s; southbound the flight
  (60-95 m) comes down on the 150 m south span.
- Placements: Stadium 4 capped pads + 2 ramps (bunker roof), Melee 2 (the pool), Tundra 2 (the ice arch, the river),
  Plaza 1 (the canopy's repair), Road Kill 1 (a lot), Dungeon 1 (the chasm), HIRISE 1 (the roof, over the atrium);
  none added on Atomic and Downtown (why: docs/arenas.md). Layout touched for them: Tundra's arch lost the spires on
  its north end and three pines and a barrier run moved; Plaza's canopy has a nose on its west edge; two of HIRISE's
  roof pole lamps stand 5 m west.
- **CPU drivers know both pieces** (nav.ts, bot.ts): no edge against a strip's arrows, cheap edges along; one launch
  edge per boost ramp to where its flight lands; a driver lines up from 16 m behind the foot, steers along the axis
  and keeps its wings shut for the flight (with wings it sailed 6 m over the pickup it was launched at). Stuck time
  65.1 -> 60.0 s per bot-minute summed over the nine arenas; Atomic 6.1 -> 4.5 (the drivers that drove against a
  kicker's pad).
- **Sim data and physics: an old build and this one desync online.**

## Performance pass, lane B: CPU (2026-12-23; docs/handoff/perf-cpu.md)

- **The World keeps each car's tuning between ticks** (`CarTunings`, and `Mutators.tune` / `carTune` under rules)
  and checks every tick that what it was built from still stands: sections by identity, every value of the car
  section, the rules in force. A live tuning edit applies on the next tick as before. Nobody may write into
  `car.T` or `world.T`.
- **Rays skip triangles whose height range they do not reach** (1 mm margin) before the intersection test. Exact
  except for a ray within 1e-12 of parallel to a face, where the old test's answer was rounding noise.
- **The simulation stays on the main thread.** Measured: 0.3% of a desktop frame, ~13% on the CPU x4 profile; moving
  it costs a tick of input latency or a wait. CPU drivers on a worker add no latency and are parked on
  `perf-cpu-worker` until a picture difference is explained.
- **The HUD stays a 2D canvas** until the renderer has a full-resolution final pass to draw it in.

## Performance pass, lane C: loading, memory, phones (2026-12-23; docs/handoff/perf-load.md)

- One fetch per asset: one GLB + Draco loader for the game (src/view/assets.ts), the last arena's bake cached (the
  boot game no longer builds a match the title rebuilds at once), `Game.start(false)` for the front end.
- Car bodies load per battle on the front end's path (the title takes four; the rest when the menus open; the
  loading card waits for its cars, the car select shows an empty stage until a body lands). A dev URL still loads all
  thirteen: the capture tools' pictures depend on how many objects were created before the match (three.js draws its
  UUIDs from Math.random, which the tools seed, and the effects' phases come from the same stream). `&lazycars`
  loads like the menus do.
- public/ files are fetched by content version (`?v=`, `__ASSETS__` from the build) and cached for a year; no service
  worker (a stale index.html is the one failure it would add). Brotli beside gzip.
- data/lightmaps.json: the chart density and packing order per geometry hash, written by the bake; the client packs
  once (the search was 0.4-7 s of main thread per arena build in node on a loaded machine). The bake test compares
  the hinted uvs with the searched ones; `node tools/lighthints.ts` rewrites it without a bake.
- Textures belong to their loaders' caches (`userData.cached`: a match's teardown leaves them): on the GPU across
  rematches, dropped when another arena loads, their RAM copies let go after the upload.
- The MOBILE preset has its own files, made by the build (never committed): `textures/m/*.ktx2` (the largest mip
  cut off losslessly: tools/lib/ktxlod.ts), `light/<arena>.m.webp` (half size, averaged in light over baked texels),
  `models/m/`, `textures/m/*.webp` (images and GLB atlases at 1024 px: tools/litetex.py). Image textures are capped
  at 1024 on upload (was 2048). Target met: under 150 MB of GPU textures an arena. The desktop presets load what
  they loaded.
- MOBILE dynamic resolution steps back up after 20 s at 55+ fps (the wait doubles when a step up has to be taken
  back within 10 s); on a screen over 100 Hz the preset draws every other frame.
- Not done, and why: lossy or near-lossless light maps (RGBM: an error of 1 in the multiplier is 6% at m = 16, and
  HIGH must stay pixel-identical); ETC1S for the normal arrays (not identical); per-arena code splitting of the
  model data (2.6 MB of the 4.7 MB script is base64 collision / deco meshes in src/sim/arenas/models: the sim builds
  arenas synchronously everywhere, a split needs an async arena load through Game, the lockstep and the tools).
- 2026-12-24 Arena geometry is built in a worker (src/view/arenaGeo.ts, arenaPrep.ts), not shipped as files: the built
  buffers are 0.3-2.7 MB an arena after brotli, the worker costs no download and cannot go stale. The sim builds the
  collision triangles only; `Arena.tris` builds the deco when read. docs/handoff/perf2-load.md.
- 2026-12-23: The view draws its random numbers from src/view/rand.ts (seeded per match), not Math.random, and shaders take every derivative before their branches (a derivative inside one is undefined along its edge: that was the shimmer on wall caps and feet). pixdiff has no masks any more: a pixel that changes with nothing stepped fails the save. docs/handoff/perf2-shade.md.

## Performance pass round 2, lane CPU (2026-12-24; docs/handoff/perf2-cpu.md)

- The HUD is drawn by WebGL into its own transparent canvas over the game (src/app/hudGl.ts), not in the game's final pass:
  it stays at native resolution at any render scale and outside the grade. The 2D canvas is the fallback (`&hud2d`).
  The slanted edges of rival markers and damage arcs are the exact covered area now (smoother than the canvas's ~8 samples).
- CPU drivers stay on the main thread; the worker (branch `perf-cpu-worker`) is dropped. The same commands at any frame rate
  would need every bot's state and the nav grid's shared cache and per-tick budget sent back each tick, for at most ~2% of
  the weak profile's frame, and a second core running the whole battle again on phones. Nav fields got 30-44% cheaper instead.
- Blob shadows are not merged into one draw: three.js sorts them between floor decals and skid marks of the same render
  order, and a merged draw would blend in another order.

## Look: realistic light (2026-12-24; docs/handoff/look.md)

- The picture is tone mapped with AgX, not a per-channel ACES fit: strong lights go to white instead of to neon. Emissive
  things sit well above diffuse white, and bloom starts above white as exposed, so only real light sources glow.
- Mood comes from range: less sky fill in the bakes, stronger and narrower lamps, fill shut out of corners by baked AO.
  Readability comes from headlights, the rim light, glowing edges and a small exposure adaptation per view, not from fill.
- Surfaces answer light as metal / roughness (GGX). The bake also stores where its light comes from, because a lightmap
  alone cannot show relief or a highlight; three tilted bakes at half size were cheaper than spherical harmonics (one
  extra texture read, about 1-2.5 MB an arena before compression).
- Reflections are captured from the arena itself when it loads, not from bought HDRIs: they always match the light, cost no
  download, and a change to an arena shows in its floors by itself.
- A lamp's colour reaches car paint at 60%: under sodium or a sunset the four players' colours must still be told apart.
- 2026-12-24: The arena shader is compiled per arena with its still uniforms folded in as constants (`?nofold` for live tuning), after a depth pre-pass, with the moving lights looked up on a CPU-written grid; the sky and the silhouette rings are drawn last. Arena shader 1.50 -> 0.70 GPU ms, pictures identical. docs/handoff/perf2-shade.md.
- 2026-12-24 Culling (docs/handoff/perf2-cull.md): static meshes are drawn per view as the runs of triangles that view can see (frustum, facing, behind the arena's big faces), found at run time with margins, not from baked visibility sets; triangles keep their order, because equal depths are decided by it.
- 2026-12-24 Textures pass 3 (docs/handoff/textures3.md): the surroundings draw 23 shared materials from one array
  (data/envtex.json) instead of flat colours; a colour carries its material (`as()`), untagged ones get one by shape.
  Road Kill's roofs, caps and canopy, Downtown's retaining walls and Plaza's cladding have new layers.
- 2026-12-24 The light direction maps ship lossless (MOBILE: full size in steps of 8): lossy WebP gave chart edges their
  neighbour's light in every release build. A look is checked on a served build, not only on the dev server.
- 2026-12-24 Structure materials (docs/handoff/textures3.md "Round two"): parts and set pieces carry a skin / tag that the
  arena's textures.json maps to its own layer; painted steel is metal only where the paint is gone; normals from painted
  height maps. View only.
- 2026-12-24 Overall brightness down 1.2-1.6 stops an arena (docs/handoff/dim.md): the grade lowers what is lit and leaves
  what shines, instead of a lower exposure, so lamps, signs and fire need no retuning. Visibility comes from headlights,
  retroreflective paint, tail lights and reflector studs on open edges, not from fill. BRIGHTNESS in the options, saved.
- 2026-12-26 Nothing on the way into a battle waits for ever (docs/handoff/freeze.md): every wait behind the loading card has
  a limit and a fallback, freeing the last match cannot stop the next one, and a card that cannot go on says so with a way
  out. Input before the first screen is up is ignored. `tools/marathon.ts` runs with every deploy.
- 2026-12-26 Liveries are laid out per car (docs/cars.md "Liveries"): the old atlas was stretched over each body's box and
  only on zone 1, so roundels ran under windows and designs vanished on doors, roofs and pods in the same colour. Now a
  metric sheet per car drawn to measured anchors; the same sheet carries the thirteen specials.
- 2026-12-26 Specials override team paint; the team shows as a glow under the car (the HUD's colours are unchanged),
  rather than a coloured panel that would break the skin.
- 2026-12-26 The tail lights' red on the road was drawn ahead of the car (sign of the shadow plane's y): now behind it.
- 2026-12-26 The picture is multisampled, drawn at the screen's own resolution (more in split screen) and held to the frame
  rate by the GPU's time (docs/handoff/gfx-image.md): HIGH was one pixel per CSS pixel, a quarter of a 4K screen at 200%.
  What shines comes down with the arena too, under a ceiling, with all its levels in src/view/glow.ts; each arena has one
  or two accent hues, and cars keep their own colours. No temporal AA: it would ghost on fast cars and particles.
- 2026-12-26 Land mines are carried on the rear bumper, as in Rush 2049 (owner), not on the roof: a dropper with a hazard
  plate holds the dropped mine's own model, so what you see is what gets laid (docs/weapons.md "The mine dropper"). The
  mine leaves from that cradle instead of 3.2 m behind the car's centre, kicked out so that a parked car still doesn't
  disarm its own. Held at half size, since a full-size mine is as wide as a car's boot. Builds from before and after
  this desync online (the sim's mine start and data/weapons.json changed): both sides need the same build.
- 2026-12-26 **Live shadows, ambient occlusion, reflections of moving things** (docs/handoff/gfx-scene.md): the key light's
  direct part left the bake (`<arena>.b.*`) and is drawn live through one shadow atlas for all views; each car also has a
  shadow from the lamp that lights it most. Screen-space occlusion and reflections run at half size per view. Three rows in
  OPTIONS > VIDEO, set by the quality preset: all on HIGH, shadows and occlusion low on MEDIUM, none on LOW and MOBILE.
- 2026-12-26 **Boost ramps throw you** (owner: "they should send you flying and be fun. It's fine if you hit a wall";
  docs/handoff/map3-kit.md): the strip adds speed (24 m/s + 0.2 x the approach) and never slows a car, instead of setting
  one modest speed for all. Flights went from 25 m to 52-115 m, so a ramp is aimed at an area, not at a pickup. No hit
  in a wall fails `tools/boostcheck.ts` any more; roof landings and wrecks do. Stadium's capped pads push to 40 m/s (30).
  Flat pads keep Rush's measured push. Old and new builds desync online.
- 2026-12-26 The battering ram's pickup is magenta (owner: "you can't see its glow"): its colour was Rush's black, and black
  light is no light, so it had no beam, ring or glow at all. Every pickup now has a halo behind its model (circle = weapon,
  diamond = power-up, since repair / mine, shield / rocket and invisibility / sonic share a hue) and a steady floor ring.
- 2026-12-26 **Mobile controls 2: the stick drives** (owner: "too many buttons"; docs/handoff/mobile-controls-2.md). The
  default touch layout STICK has two big buttons, FIRE and one that is SLIDE on the ground and WINGS in the air; the left
  stick is gas (forward), brake / reverse (back) and steering. LOOK, DROP and PAUSE are small at the edge; CLASSIC (OPTIONS
  > TOUCH > LAYOUT) is the old set of buttons with its old rules. Commands only: the sim is untouched, so is online.
  - Stick (src/app/touchStick.ts, `STICK` in touchMap.ts): each axis on its own, full gas at 60% and full lock at 90% of
    a 10 mm travel, so both fit under one thumb; the origin is where the thumb lands and follows only well past full travel
    (Kindling's follows at the radius: easing off the gas would have braked). At rest or let go: coast. Rolling from forward
    to the side keeps the gas; the steering dead zone widens with the brake so that a crooked pull still reverses.
  - The button: the bots' flights (8 arenas, 396) are under 0.18 s about 45% of the time, so a flight counts from 0.18 s;
    a slide held into one opens the wings after 0.4 s, a press just before the lip at 0.18 s; wings held into a landing do
    nothing until pressed again (no surprise handbrake); sliding off WINGS onto FIRE keeps them open.
  - Air: the push still held from the ground isn't a dive until it is eased; a pull held through a landing brakes only
    after 0.35 s.
  - AUTO-GAS stays an option, off: with a scripted thumb (tools/touchfeel.ts) it laps like the stick when the thumb is
    tidy, but its rest is right beside the brake, and a thumb that dips as it swings sideways got lost on it. Keeping the
    gas to the side gains little there (gas lost 4% of the time against 4-7%). A model, not a player.
  - Not verified, needs a real phone: whether the travel, dead zones and gas-to-the-side feel right, reach and size of the
    two buttons, whether players notice the label change in time, thumbs covering the hints.
- 2026-12-26 **Atomic: a bowl for a wall, no railings** (owner; docs/handoff/map3-atomic.md, docs/arenas.md "The bowl"): the
  perimeter is a curved bank cars ride at 15-55 m/s. It needed a surface of its own (`Surface.Bank`, tuning `bank`): steep
  faces count as walls elsewhere (0.6 grip), the righting hop fired on cars that were riding it, and a head-on climb at
  45 m/s would have flown some 70 m up. No other arena uses it, so their cars drive as before.
- 2026-12-26 **CPU drivers look for pits**: with the rail gone they drove into the shaft (26 falls in 48 bot-minutes).
  Drive-graph nodes within 4 m of a pit cost double, and a driver steering straight at an enemy looks for one all the way
  there: 9 falls. Every arena with a pit gets this (Dungeon 31 -> 28 between the two steps).
- 2026-12-27 **Melee, map changes 3** (docs/handoff/map3-melee.md): the repair hangs in the gantry gap over a crane pallet, at
  the height every car crosses (8.8-9.6 m from 8 to 40 m/s), because a boost ramp's 50 m of spread cannot be aimed at an
  item. Rails gone, columns 44 -> 6 (brackets and a girder rather than hangers: rods at an open edge are new things to
  hit). Boost ramps run down the hall over the gantry: across the pool their flight ends in a mezzanine.
- 2026-12-27 CPU drivers know items hung in a jump line (`NavGrid.through`: the lip whose launch passes the item) and take a
  shortcut beside a drop only with floor under both sides of the car. A higher path cost along edges was tried and
  dropped: no gain on Melee, more falls in the Dungeon (72 / 96 bot-minutes against 53).

## Map changes 3: Downtown (2026-12-26)

- **Ramps where the run-up is short.** The kit's ramp adds the approach speed, so the two 90 m jumps over Union Square
  start on 27 m wide roofs: nobody arrives fast enough to overshoot by much, and the wall behind drops them on the roof.
- **The lift tower's shaft is the catch** for the repair: a flight 5 m too high still ends on the deck.
- **The bastions keep their open lips**; their faces got wedge beds instead of a prow, which would have shortened the
  kickers' run.
- **The boundary is modelled building by building** instead of cut out of one wall by a hash in the shader: heights,
  party walls, cornices and window grids then agree by construction. Collision stays one plain wall.

## Map changes 3: Road Kill (2026-12-27; docs/handoff/map3-roadkill.md)

- Owner: "remove the railings in some parts of the overpasses so you can fall down off it", fewer barriers and pillars.
  16 rail openings, each over open floor; the middle ones drop from the flyover onto the viaduct. 40 piers became 10.
- The ramps' handrails had no collision: removed, not made solid (dropping off a ramp's side is the same fun).
- The flyover's northbound kicker went from 1.6 to 1.25 m, so that fewer fast cars fly into the end wall.
- 2026-12-26 **Stadium, map changes 3** (docs/handoff/map3-stadium.md): the hoop is a line you drive, not a wing trick. A
  straight run from either side, a strip that lifts any approach to the same speed and a crown on the bunker's roof
  without a crest before it (a flat roof there threw fast cars over the lip and slow ones into the ring's foot). The
  repair hangs in the opening and reaches 6 m (`ArenaDef.powerReach`): through the hoop = the repair. The jersey ring is
  gone; the deck ramps are 16 m wide, since without the ring cars come at them from every angle and slid off a 10 m one.
- 2026-12-27 **Plaza's deck is built round lines, not places** (owner: "too crowded and saps all speed";
  docs/handoff/map3-plaza.md): ten straight lines across it that all 13 cars hold flat out, with everything else beside
  them. The court is now a lower half open at its ramps instead of a pit you drop into and climb out of; ramps are straight
  and longer. The pavilion, mound, planters, seat walls and half the pergola went. No banked turns: with our tyres and
  throttle every car climbed over them. Old and new builds desync online.
- 2026-12-27 **Tundra: a river to race in, a tunnel under the ski jump, walls that are something** (map changes 3;
  docs/handoff/map3-tundra.md). The river's vertical banks were the trap (20 m between walls, 5.3 m at the cutwater,
  dead-end basins): now a 36 m trough with banks you drive anywhere and a banked bowl at each end; the map is 16 m wider
  for it. The banks are a new prim, `patch` (arena.ts: a smooth graded surface). A 13 m tunnel goes through the in-run
  and the landing hill's head stands over the bank lane. The wider river needed a faster jump: a boost strip on the
  in-run and a curved take-off. The random sci-fi panel texture is deleted: the long walls are numbered station modules.
  Old and new builds desync online.
- 2026-12-27 **Menus: hints follow the highlighted row** (docs/handoff/menu-fixes-4.md, runs/menufix/sheet.jpg). The match card's
  A used to mean "pick cars" on some rows and "open" on others. Now PICK CARS is the list's last row, Start (Enter on a
  keyboard) goes there from any row, and A changes or opens the row it is on; on the right keyboard half that is `.`,
  because Enter is Start. One hint bar (src/ui/hints.ts) serves the match card, the rulebook, the options and the records:
  a screen lists only what a button does on this row. Button hints left the ticker (it crawls and went stale).
- 2026-12-27 **An online guest's setup says who is in charge**: the prompts read THE HOST PICKS / SETS and the results offer only
  LEAVE THE ROOM, instead of buttons that did nothing for a guest.
- 2026-12-27 **Records: every weapon on one page** in two columns (15 kinds with the hazards), without the accuracy bars: the
  percentage says the same in a quarter of the width. Rivals show all of them in a scrolling list (it stopped at 8).

- 2026-12-27 A second special livery for every car (docs/cars.md "Special liveries"), livery id `special2`: an older build
  cleans an id it does not know to its default, so saves and online seats are safe both ways, and nothing in the sim changed.
  None repeats a theme of the first thirteen. The art is designed by Nano Banana 3 on the square-on views; only words,
  lamps, signs and props are ours by hand (the owner: "Use fal!!! WHY make it procedural!").
- The Hauler's second was a fireworks stand in navy with stars and stripes; the owner wanted "a Canadiana one that's bold
  and RED AND WHITE and not shy about what it is". Its big top leaves point to the nose, upright from the chase camera.
- Under a special, faces at a front bumper's back take the front view, not the tail's (its words showed there).

## Dungeon, map changes 3 (2026-12-27; docs/handoff/map3-dungeon.md, runs/map3/dungeon/sheet.jpg)

- The hall is laid out from its lines out: a loop of 43 m half circles (the tightest the cars hold at ~33 m/s without
  the brake; above ~38 m/s nothing in the game turns inside this hall), and everything that stands is inside it.
- No gallery legs at all: half arches corbelled off the walls (`galleryRib`), springing over a car's roof. The galleries
  are 16 m deep on the north side, 18 m on the wings (were 22) and lost their railings.
- The wing ramps stand against the side walls and the chasm is 104 m long (was 120): the gap between the two, which every
  lap goes through, is 15 m (was 10). 12 m ramps and 18 m wings are the least that works without railings: at 10 and
  16 m the driving line lay half a metre from the open edge and cars slid off.
- Bridge and wing ramps are straight slopes: the eased ones bottomed cars out at their feet.
- A boost ramp onto the gallery, launch 25: from 27 m/s it lands you up there, slower on the north floor. Stronger, the
  CPU drivers planned every trip to the gallery through it and missed its run-up; the chasm's ends are kerbed (five of sixteen falls were cars clipping the inside of the
  bend), its lips between the kerbs stay open.
- 2026-12-27 **HIRISE map changes 3: a car park you can race** (docs/handoff/map3-hirise.md, runs/map3/hirise/sheet.jpg). Columns
  12 -> 5 a deck, none in a lane (four inside the atrium's corners, one in the west hall). Every rail round the atrium and
  the ramp wells is gone: cars get knocked down a level. The corkscrew's lane is 12 m (10) and its mouths a quarter of the
  turn. P1's dead end behind ramp 1 is a way through under the ramp (its upper half is hollow). Two roof boost ramps, a flat
  pad on each covered deck. `tools/hirace.ts` (13 cars flat out over 14 lines) is the check for "race round it without
  braking or bumping". Old and new builds desync online.
- 2026-12-27 **The underglow means team** (owner): off the special liveries, onto every car when teams are on, none when they
  are off, and 30% weaker than it was (0.8 -> 0.56, "a bit less intense"). It widens with distance instead of being
  brighter, so it still tells teams apart in a quarter view.
- 2026-12-27 **Your own invisible car is a ghost** (owner): drawn alone and solid first, then laid into the view at 40% as one
  picture. See-through materials would show the seats through the doors and sort against smoke and beams; a dither would
  look grainy without multisampling (LOW, MOBILE).
- 2026-12-27 **The shield bubble is fitted to each car** (owner): one size left the big cars' corners and every open wing
  outside. The sim is untouched: the shield is a damage scale on the car's own hit box.
- 2026-12-27 **Results: who destroyed whom** (owner). The standings table is the kill sheet: a column per victim in their colour,
  the row's favourite solid, the diagonal own wrecks, THE ARENA as the last "killer", so rows add up to kills and columns
  to deaths. One table rather than a second page: from the couch nobody turns pages after a match. `src/app/killLog.ts` reads
  the kill events after every tick (a rejoin's replay too); the sim and its hash are untouched. It stops at the deciding
  kill, so deaths in the seconds after the win no longer count in the results. RECORDS already keeps head-to-heads (its
  nemesis); the arena / own-wreck split could go there from the same log.
- 2026-12-27 **RANDOM stage** (owner): `rules.arena` stays "random" and each battle rolls its own arena on the loading card, never the
  one just played (src/ui/setup.ts rollArena). Online the host rolls and the battle's spec carries the arena, so guests
  never roll. `fe.playing` is the real arena; anything about a battle reads that, not the rules.
- 2026-12-27 The special skins' roof props were boxes and cones; the owner: "way, way higher quality". All of them are modelled
  now (docs/cars.md "Solid extras"). The monster truck's yellow roof board with red ends had been read as a pencil: it has
  a real one, strapped across its rear deck, and a proper school-bus header on the roof.
- 2026-12-27 A car has one light bar: the bars that were part of the Interceptor's and the Hauler's bodies are gone. Standard
  colours wear the new bar unlit (the roof weapon's ring needs something to stand on, and a bare roof looked unfinished).
- 2026-12-27 **Phone results fit without scrolling**: the table's rows shrink (34 to 23 px) and the award tiles go to one line by the
  height that is left (container queries), so toolbars and the home bar are covered. Before, the tiles ran under the menu.
- 2026-12-27 **Nothing is assumed about the graphics card** (src/view/caps.ts, docs/deploy.md "Shader limits"): limits are read
  at the start and features fitted to them; the arena waits for its textures in a small shader of its own (the one for all
  arenas needed more uniforms than most browsers allow); a shader that does not link gives way to a plainer one; without
  half-float targets the scene is kept in 8 bits; a lost context starts the page again. `pnpm check --release` links every
  shader on OpenGL.
- 2026-12-27 **No arena loops in the menus on Linux Chromium with OpenGL**, the still pictures instead: its hardware video
  decoding now and then takes the whole graphics process down, and the game with it (9 of 14 test runs; 0 of 16 without).
- 2026-12-27 **Day and night on eight arenas** (src/view/day, docs/handoff/daynight.md): ten minutes a day from the arena's own
  hour, worked out from the world's clock and only drawn. The bake is in layers the game mixes on the graphics card into the
  one light map it had, so no preset's arena shader pays for it; the sun is in no light map, so LOW and MOBILE have a live
  key too, with the shadows of what stands still. Baked keyframes blended over time were the other way: four times the files,
  and shadows that fade into each other instead of moving. Night starts run into the morning, so the dark arenas are light
  for most of a match; Downtown runs into the night. The sky is worked out, not a picture: nothing generated was needed.

## Road Kill's ramp seams and flickering billboards (2026-12-27; docs/handoff/roadkill-fix.md)

- The worn rim on flat tops skips joints where the surface carries on (all arenas); curved ramps have smooth normals.
- Billboard frames are a rim and a back panel, not a box 2 cm behind the art: the depth buffer cannot tell 2 cm apart past
  200 m with the near plane at 0.12 m. Moving the near plane out was not an option (it keeps the camera out of walls).

## CPU drivers fight instead of circling (2026-12-27)

- 2026-12-27 **No turning matches between CPU drivers** (owner; docs/handoff/cpu2.md): steering for a point beside the enemy at
  the speed that makes the arc is a stable circle for two cars. Now attack runs, and when a turn isn't won one car
  brake-turns and the other leaves (opposite answers worked out from the World, seeded). Going round each other 2.7 -> 0.0 s
  per bot-minute. Breaking off sooner was tried: no less circling, fewer kills.
- 2026-12-27 CPU drivers fire on the round's own geometry (src/sim/botAim.ts), brake for edges, and know run-ups to items in the
  air (src/sim/botHints.ts). **Old and new builds desync online.**
- 2026-12-27 Third special liveries (`special3`). The owner dropped a bouncy castle on the van for a bank's cash-in-transit van,
  played straight, and a gift-wrapped pickup for a plain ranch truck: not every special has to be a gag.
- 2026-12-27 The car select's LIVERY row shows a pip for each choice; a car's own three skins are the diamonds at the end.
- 2026-12-27 **Out of bounds: buildings with real facades** (docs/handoff/oob.md). Every backdrop building wears one array of
  twelve facades and eight ground floors / crowns (glass keyed out: sky by day, rooms by night), whole bays and storeys to a
  face, shared by the city arenas; the horizon is towers and mountain strips instead of painted bands. Shop signs and
  awnings hang on bare building walls only: a boost ramp's skirts share the shop walls' material, so each got a shop.

## Day and night: 7 minutes, from a random hour (2026-12-27)

- The owner asked for a 7-minute day and a random start on CYCLE. The start comes from the match's seed (every machine has it),
  uniform over the day's seconds. An arena's own hour only lays the sun's path and the bake.
- Nothing in the light may switch: sun and moon trade places only where both are at nothing. test/day.ts holds that.
- 2026-12-27 Lettering on the special skins is checked against the body's own square-on renders (seams, lights, glass) and sits
  inside one panel. The Vortex's wing words are decals of their own: the sheet printed them on the deck under the wing too.
- 2026-12-27 The cat, the gnome and the longship's figurehead are generated models (tools/skingen.ts, `scan` in
  tools/blender/skin_props.py): code does hard things well and animals badly.

## Landing page re-shot on the new look (2026-12-27; site/README.md)

- Every shot has its own hour, so the page shows day, dusk and night. The arena cards are a car in the air (or on Atomic's
  bank) with the arena round it instead of a view from a fixed camera: the camera hangs on the ride, not on coordinates.
- The clips ran without anti-aliasing (a dev URL without `quality` leaves it off): they are ULTRA now, the menu loops too.
- The search and the film of its pick were different battles: the match ran by itself while the page loaded. It is started
  again before either.
- The hero is 4 s (was 7): straight on after the hoop is the north wall.
- The menus' loops have an hour each instead of the arena's own, which is night on six of them and hid what is outside.
- 2026-12-27 The Freighter's sloped nose takes its paint from two views (the top one where it leans back most), so words there
  go on both at the same place (`Art.nose`, tools/specials.py). Bonnet lettering stays ahead of the scoops.

## Gun Game, random weapons, one spot per weapon (2026-12-27; docs/handoff/gungame.md)

- **Sim change: old and new builds desync online.**
- Gun Game's ladder ends on the hardest kills, not the strongest weapons: gatling, missile, rocket, grenade, sonic, plasma,
  mine, ram, pea shooter. Only a kill with the rung's own weapon climbs (or with the bodywork, but not on the last rung), so a
  late mine or one big blast is never two rungs. Self-wrecks drop a rung (GUN GAME DEMOTION). No teams, as Juggernaut and Tag.
- MYSTERY (ONE WEAPON ONLY) became the RANDOM WEAPONS rule: dealt from a shuffled round of the enabled weapons, not drawn
  independently. Old saves and ?only=random carry over. The spot's model follows its weapon now (it kept the arena's).
- The owner: one spawn of each weapon per map. Road Kill lost its second gatling and mine; the test holds it for every arena.
- Power-ups could start stacked on one spot in an arena with six spots (Tundra); each starts on its own now.

## The rules' effects (2026-12-27; docs/handoff/modfx.md)

- The ring, the lava, the hill and the meteors mark the ground in the arena's own shader, compiled in only for matches with those
  rules: a line that follows every ramp costs other matches nothing. The HUD's circles, drawn through walls, are gone.
- The ring's curtain is red from inside and blue from outside: red is where not to go, blue is the way back.
- Lava is mostly dark crust: all of it glowing read as a flat orange sheet and washed the view out.
- Gun Game is a modifier, not a mode (the owner: "Just have it as a modifier"): a switch in the rulebook, no GAME row on the match
  card. It and the other games, or teams, switch each other off (`swap` conflicts in data/rules.json).

## Landing page: two clips at once at most (2026-12-27; site/README.md "Playing the clips")

- Owner: "too many vids playing at once so it's all choppy", on desktop too. Up to five 1080p60 clips decoded side by side,
  AV1 10-bit first. Now two (one on a phone), stopped clips show their poster and give the decoder back, and there is one
  encode for everybody: H.264 Main at 30 fps at the size shown. The AV1 files are gone: the same weight, and software decoding
  on most phones.
- Phones: the hero is the left half of the split (two whole views); PLAY stays at the bottom of the screen.
- Gun Game is a choice of the rulebook's GAME after all, beside Juggernaut and Tag (the owner: "put it alongside Juggernaut and
  Tag etc."); the separate switch and its swap notices are gone. Still no GAME row on the match card.
- 2026-12-27 The hot potato is a cast-iron bomb chained to the carrier's boot, made in code with the skins' extras. The countdown is on
  it (fuse, cracks from red to white, ticks), so a rival reads it without the HUD. Behind the cab, not over it: the driver sees past.

## Respawns: a random point, and the camera flies there (2026-12-27)

- **Sim change: old and new builds desync online.**
- The owner: "Make the place you respawn at random (with some safety heuristic, but not too strict since maps are kind of
  small)", and the camera travels there "how Rush 2049 does it". Our probe only measured the Stunt arena's respawn, a cut.
- 16 points per arena: the 8 start spawns and 8 more (src/sim/arenas/respawns.ts). Matches still start on the 8; so do the hill's
  places. The old rule drew from the safer half only, 4 of 8, which the players learnt.
- The point is drawn at the wreck, looked at again 0.7 s before the car appears and at the end (src/sim/respawn.ts). A change goes to
  one of the three good points nearest the first, so the camera only has to turn a little.
- The hill rules out its own points: coming back on it was free points.
- The flight ends in the chase camera's own first frame, worked out by a second ChaseCam on a car standing at the point. No blend.
- Under roofs the way is searched through the air on a lattice, not on the bots' nav grid: asking that for a route fills its caches,
  which the bots' choices depend on, and would desync a match.
- A listener follows the camera on the flight; the WRECKED card moves up and the view clears.

## The words (2026-12-27; test/text.ts)

- One word per thing on every screen: ARENA (not stage, venue, map), RULE and RULEBOOK (not mutator; the wheel is RULE ROULETTE),
  CPU (not bot), PICKUP for a weapon on its spot, POWER-UP for repair / shield / invisibility, the short weapon names of
  src/ui/names.ts in the HUD, the menus and the records alike. Code ids (`mutators`, `stage`) stay.
- The arena card's chips come from the arena's data (src/ui/arenaCard.ts): SURFACE, SIZE, LIGHT, WATCH FOR, BOOST RAMPS. No
  weapon or spawn count: it is eight and eight in every arena.
- Tips know the rules (src/ui/tips.ts): a tip that isn't true in this match isn't shown, half of them are about the arena
  loading, and their numbers are read from the tuning. test/text.ts holds words to data: a changed ammo count, a moved
  repair or a new rule fails it until the text follows.

## Menus after the owner's playtest (2026-12-27)

- An arena's line is two lines at the most (test/text.ts measures it with the type's own widths; tools/uilayout.ts on the page), and the
  card's chips are a fixed three and two.
- RANDOM WEAPONS is in the rulebook only (the owner); the match card's RULEBOOK row names a lone rule that is on.
- SHOW FPS (src/app/fps.ts) counts frames drawn, over a second. With three or four views every corner has a panel, so the line lives in
  the margin under the bottom right plate rather than on top of somebody's HUD.
- A highlight with an arrow is one clipped shape: a bar and a border triangle that touch leave a seam at some zooms.

## Fog without a lid, and the arena select's hours (2026-12-27)

- Owner: the pictures of Road Kill, Atomic, Plaza and Downtown looked weird, "the fog clearly has a height ceiling". The arena
  and its surroundings had two fogs: outside the wall it was 0.32 to 0.7 of the density inside, so from above a milky layer
  ended along the wall's top. One density and one formula now (`fogDensity`, themes.ts; no factors in src/view/env), the
  arena's shading into the horizon's colour as the rest does; Atomic's 5 m ground mist (`lowFog`) and Road Kill's `fogSun` are
  gone, the height haze after the scene (`air`) thins over 32 to 52 m instead of 14 to 30.
- The loops' hours suit each arena instead of showing the most backdrop: Road Kill at sunrise, Atomic and Downtown at nightfall,
  Plaza in its blue hour. Melee is seen from inside the hangar.
- 2026-12-27 Car windows are plain tinted glass (docs/cars.md "Windows"); the owner: the seat outlines "make no sense".
- Edge lights are modelled lamps (src/view/edgeLamps.ts, edgeMarks.ts): stud, kerb marker, hazard beacon, drawn at run time with
  a pool of light and a halo, on from dusk. An arena places its own with a `fixture` prim, which is not meshed: no bake to move one.
- Atomic's shaft rim is a painted steel kerb with a segmented light line, beacons and markers on it, lit day and night (it marks a
  deadly drop with no railing). View only, like the strip it replaces.
- 2026-12-27 Cars' headlights and tail lights shine from the lamps the models have (data/carlights.json; the owner: "actually
  emit from the real lights"); the Apex (none) and the Glider (no tail light) got ones that fit their design. Off by day.
- 2026-12-27 Fourth special liveries (`special4`), one on every car. The owner's three: the itasha, the ricer, the crank's Pip;
  a kintsugi porcelain Vortex was dropped by the owner for THE GETAWAY. No lamp lens is painted: the lights are the shader's.
- 2026-12-27 Special skins may change their car's lamps (data/carlights.json `skins`): a dead one on EX-COP, crayon on CARDBOARD
  GP, the brass headlamp as THE 10:49's main light, four more. A test holds every livery to a headlight and a tail light.
- 2026-12-27 Windscreen banners of the specials (Vortex DRIFT MISSILE, Interceptor COMET COCO, Cabbie BOLT-ON BANDIT) are sunstrips cut to
  the pane in the car's zone mask (`sunstrip` in tools/blender/skin_props.py), not flat signs. The vinyl is opaque: props have no blending.
- 2026-12-27 The launch trailer is built from the repo (tools/trailer/, docs/handoff/trailer.md): shots staged in the running game and an
  edit in beats, so it can be re-shot when the game's look changes. Score: Eleven Music v2.5 through fal; for the web, not for TV or cinema.
- 2026-12-27 The announcer is explored, not built (docs/handoff/announcer.md, data/announcer.json): three personas to choose from, voices in
  runs/announcer/. Whole recorded lines, never spliced; view only, so it cannot desync. ElevenLabs' old stock voices end on 31 December 2026: none used.
- 2026-12-27 Announcer pace: calls are two to seven words, recorded unpunctuated in runs on Eleven v4 and tightened by tools/audio/pace.py (about 4 words a
  second; round 1 was 2.7). v4 has no speed setting; v2 has, but goes flat (docs/handoff/announcer.md "Round 2").
- 2026-12-28 The announcer has a voice (ElevenLabs 9rR45HW0vcBmpCbkc4m9 on Eleven v4), a four-step intensity ladder, a chain every line goes through
  (tools/announcer/process.sh) and a writing rule from the owner: the wit is timing against the action, never a description (docs/handoff/announcer.md).
- 2026-12-28 The announcer's system is in, off and hidden until he is voiced (`?announcer`; docs/handoff/announcer-system.md). Lines are recorded whole, once per
  colour; only a line naming two players is two clips, a shouted name and the call. A set-up is finished by its own second half or not at all.
- 2026-12-28 The announcer reads the world after each step and never writes to it: online, every machine has its own and they may say different things.
- 2026-12-28: WATCH 4 CPU CARS on the match card (and `?watch[&arena=plaza&seed=7&kills=5&daytime=night&...]`): a normal
  battle with four views, four HUDs and the saved video settings, the CPU in every car. One press of any pad's or the
  keyboard's button opens the pause menu (Quit, Restart, Options). No tag's stats count. `?players=4&watch` stays the
  tools' bare version without the front end.
- 2026-12-28 Pairing (docs/handoff/pads.md): a Switch 2 Pro / NSO GameCube pad on a cable is silent until woken over WebUSB, and this game only ever
  asked for WebHID, so a pad connected and did nothing. P in the menus and a paused match opens the USB list, P again (or Shift+P) the HID one.
- 2026-12-28 Switch 2 Pro: R 4, ZR 5, L 12, ZL 13 (SDL's driver, and the published report table). Kindling has each pair swapped, from a mislabelled measurement
  in grudge, whose own bindings hide it. The game reads the raw bits (src/app/pads.ts), so it stays right when Kindling is corrected.
- 2026-12-28 Every pad's L / R go through src/app/pads.ts: click or travel, rest and top learnt per pad. Kindling's own reading drops an analog trigger held still for
  10 s, which let go of the gas on a long straight.
- 2026-12-28 Remaps are saved per controller (they lasted until the page closed) and never change the menus' buttons.
- 2026-12-28 Car select: B held for 0.8 s goes back to the match card for everyone (a tap still unreadies / leaves the seat, on letting go); with nobody joined one
  press does. Esc on a keyboard nobody plays on no longer joins it there. The loading card has the same hold; on the results B goes to the way out, B again takes it.
- 2026-12-28 Driving is by position on every pad (the owner): west fires, south wings, east slides, north looks back, the triggers gas and brake. That ends Rush's own
  layout on GameCube pads (A gas, B brake, Z wings): R gas, L brake, B fire, A wings, X slide, Y look back, Z drop. Prompts show the face button for fire, RB / R still does it.
- 2026-12-28 The Couchbox ident before the title (index.html, inline; the logo and jingle are grudge's): the couch drives in, skids, dives on its brakes and
  parks in its box; the network's orange slab hands over at 2.6 s, gone by 2.9 s. Once a visit, any press skips it, loading goes on underneath. Not shown
  under automation or with a query in the URL; `?splash` always shows it.
- 2026-12-28 Rockets are the homing sniper (owner): a direct hit does the plasma bolt's damage by the same function (`boltDamage`; was 50, two hits), splash
  unchanged (50 to 15, a near miss never kills a fresh car), turn 0.9 -> 1.03 rad/s, still 3 a pickup against plasma's 5. A sim change: old and new builds desync online.
- 2026-12-28 One AudioContext for the page, made in index.html before the game's script (src/app/audio/page.ts): the ident had its own, and the game's was only made by a
  press after its script had loaded, so a press on the ident was lost. Any gesture resumes it, always; a pad-only player is told PRESS ANY KEY OR CLICK FOR SOUND.
- 2026-12-28 Road Kill's PULSE station has designed signage (owner; src/view/gasStation.ts): the mark is a disc cut by a heartbeat with a drawn wordmark, on
  the canopy's fascia, the road sign, the pumps, the columns, the shop and the catwalk board. The road sign keeps the old pole board's collision, so the four
  prices stand two by two at its size and the services go on the post. View only, all procedural, no re-bake; strengths `GLOW.station*`.
- 2026-12-28 The announcer never drops below full voice (the owner): three levels, driving / high / peak, nothing quieter. Lines go to the voice without punctuation inside them, which is what makes him fast
  and takes the breaths out; the booth chain gates the rest (docs/handoff/announcer.md).
- 2026-12-28 The announcer is in the game with his voice, FULL by default (OPTIONS > AUDIO, the pause menu). Events without a recording are silent; no line twice within 150 s. `pnpm announcer:pack`
  makes public/voice from the raw takes, so a change to the chain is one command. MP3, because every browser decodes it.
- 2026-12-28 The announcer's booth chain is clean: no echo, no stretch, one gentle compressor (the owner: "too underwatery"). The trailer's lines have a shape (control, A, two lifts, one peak) instead of one level,
  and never count features (docs/handoff/announcer.md).
- 2026-12-28: `tools/perf3400.ts` measures frames on the owner's test machine (docs/perf-rig.md): the same battle frame for frame
  (`Game.every`), the render scale pinned at 0.625, where HIGH settles there. The map of the frame: docs/handoff/perf3-map.md.
- 2026-12-28 The scene is 11+11+10 bits a pixel instead of half floats (caps.packed, src/view/packed.ts); "this is a car" is a second R8 picture of the same target, materials write it as before. Colours are rounded by chance,
  because cards cut each layer down and faint haze lost its blue. All views cleared at once. docs/handoff/perf3-A.md.
- 2026-12-28 The announcer: in a line of two parts only one is loud (the owner). The owner may perform the lines himself: a local page records them (`pnpm announcer:record`), ElevenLabs' voice changer puts them in the
  announcer's voice (`pnpm announcer:convert`). docs/handoff/announcer.md.
- 2026-12-28 The day, the probes and the surroundings cost less (docs/handoff/perf3-C.md; merged by the owner's decision before the test machine could measure it): equal vertices are sent once (src/view/weld.ts) and
  the depth passes go by places alone; glows of lamps that are out leave the scene; clouds are drawn over 120 frames, carried on at their middle's height; reflections are taken again in small pieces.
- 2026-12-28 The arena's and the cars' shaders on few registers: shadow maps and occlusion are read first, colours are 16 bits a number (`mediump`; normals, roughness and places are not), and
  what lights or shadows a spot comes from the light grid, the cars' shadows too. A new value kept from top to bottom costs pixels in flight. Merged on the owner's word before the test machine had measured it: docs/handoff/perf3-B.md.
- 2026-12-28 The announcer is written in plain North American broadcast English (the owner: no Britishisms, nothing cringy); 76 lines rewritten, listed in docs/handoff/announcer.md. The owner may change any wording as he records; subtitles
  follow each recording, never ahead of it.
- 2026-12-28 The trailer has a second cut with the commentator (v2: a title fight, shots built for his lines); v1 is kept frozen (tools/trailer/v1,
  runs/trailer/v1). The voice is clips on a list, so the owner's own recordings can replace the AI's without cutting again.
- 2026-12-28 The Plaza is planted (docs/handoff/plazagreen.md): lawns between the deck's lines, a tree-lined verge round the walls, medians on the parking rows, panels at the deck's corners. Grass drives as the paving
  does (the owner: "not to make it harder to navigate"). Lawns on the ground follow the site's own lines, never "where nothing drives": the first plan did that and the owner threw it out. Trunks are solid: old and new builds
  desync online.
- 2026-12-28 The page's own work a frame is about halved (perf3-D; to be timed on the 3400G): uniform tables sent when they change, three.js edited as it is
  bundled (vite.three.ts), the scene as a list. Everything a battle can show is compiled behind the loading card (tools/lateshaders.ts checks it).
  The render scale finds its size in the first second. Merged by the owner's decision before the 3400G could measure it.
- 2026-12-28 The largest 2D canvases (HIRISE's signs, Melee's floor) are painted by the processor: on the graphics card HIRISE's took 1.2 GB for a
  moment, which cost some browsers the page's WebGL context. Its peak while loading fell from 5.5 to 3.6 GB (whole card, OpenGL).
- 2026-12-28 Tundra's river is crossed without losing speed (docs/handoff/tundrariver.md): the bank's foot turned in 5 m and struck the car's chin; it is one 17 m curve now, 2 m deep. On its ice the engine's pull holds
  (`ArenaDef.rink`, tuning `ice.drive`), steering and brakes slide as before. Other arenas are bit-identical. Old and new builds desync online.
- 2026-12-28 Rocket and plasma sit where they can't be circled (the owner: "rockets are too easy to get on Plaza"). Rush 2049's own placement was read from the owner's cartridge image and written up
  (docs/handoff/rush-pickups.md: a weapon there is gone while held and back at once, so its place is the only brake). On open floor any spot of ours can be had again every 6 s; the one-shots are now
  on decks, stacks, pads and jumps, 12 s and more, or take 12 s to come back (HIRISE, Road Kill's plasma). Plaza's rocket: the far end of the canopy. `tools/pickuploop.ts` measures it. Sim data: old and new builds desync online.
- 2026-12-28 Wheels kick up what they drive on (docs/handoff/wheelfx.md): clay on the Stadium, turf on the Plaza's lawns, snow and ice chips on Tundra; also a splash in Atomic's coolant spills and some grit on its floor and Road
  Kill's. By what the wheel does (power, brakes, slip, landing), never a constant puff. An invisible car's spray shows, as its tyre smoke always has. Melee's pool is lit glass, not water: no splash.
- 2026-12-28 The match card is shorter (the owner): WEAPONS and WHEEL LOSS are set in the rulebook only (WEAPONS and CARS), and its RULEBOOK row names them when
  they are the one change. WATCH 4 CPU CARS shows only with `?watchmenu` in the URL (kept for the tab's session); `?watch...` starts one directly as before.
- 2026-12-28 Pickups by Rush 2049's rules (the owner): a weapon is back the moment nobody holds it (rocket and plasma 3 s; its ghost keeps the place), and the shield and the invisibility are gone for
  everybody for 90-150 s once taken, the repair 5-15 s (all were 12 s). Dungeon's repair hangs in the bridge's break and Road Kill's in the flyover's gap: both were wings only. Numbers and what each rule does
  with it: docs/handoff/rush-pickups.md. Sim change: old and new builds desync online.
- 2026-12-28 The Plaza's fountain and armillary stand on the axis of their panels, each in a paved ring; every lawn has a kerb drawn along the same outline as the lawn, flush (docs/handoff/plazagreen.md). Collision moved with
  them: old and new builds desync online.
- 2026-12-28 Atomic's two round spills are ooze (docs/handoff/ooze.md): irregular pools that wave and splash, stick to the tyres and burn: 2 hp every 0.4 s until 2 s after the last touch, 12 to 14 of a stock car's 100 for a crossing
  (`ooze` in the tuning). They were only slippery. CPU drivers go round them. The wheels' own splash there (wheelfx) gave way to it. Sim change: old and new builds desync online.
- 2026-12-28 Ordinary cars (the owner: "why do they look so bad?"): Plaza's, HIRISE's and Road Kill's parked cars were one white model times one tint, tyres and windows included. Six bodies and an atlas of
  materials built by tools/parkedcars.py, drawn instanced (src/view/parkedCars.ts) in place of the arena's triangles, which still collide and hold the light map: docs/handoff/parkedcars.md.
- 2026-12-28 Rumble and hit feedback (docs/handoff/feel.md). Every pad feels its own car through one vocabulary with priorities, over the browser's gamepads, WebHID and `navigator.vibrate`. A kill, a wreck or a heavy hit holds that view's
  picture for 40 to 90 ms; the sim is never paused, because other views, online play and the input would all feel it. RUMBLE and CAMERA SHAKE are options; an untouched CAMERA SHAKE is off under the system's reduced motion.
- 2026-12-29 (blend): only loose materials thin out over what they lie on (snow, frost, clay, grit, moss); built ones meet at a straight joint or course. src/view/seams.ts, docs/handoff/blend.md. Tundra's river is one painted sheet of ice; asphalt repairs are square.
- 2026-12-29 The Stadium has an outside (docs/handoff/stadium2.md): a ring road, car parks, a city and its own facade, drawn only for cameras that can see over the rim. The crowd is floodlit at night, wears the players' colours in
  sections and answers kills; the screens run a trackside feed with replays (not on LOW or MOBILE). View only.
- 2026-12-28 Photo mode on the pause menu (docs/handoff/photomode.md): a free camera, lens, film and hour over the frozen battle, 4K pictures. Depth of field and edges are the still scene drawn 24 to 128 times through
  different points of the lens and averaged, not a filter. A local battle can be stepped on for the shot: the real battle, noted before and put back to the last bit after (the hash is compared). Online it cannot:
  the match runs on, the picture is the last view of it, and the camera stays within 35 m.
- 2026-12-29 Every arena has its own sound and its own space (docs/handoff/arenasound.md): beds, places and one-shots by the hour, a crowd that reacts in the Stadium, one or two reverbs an arena made from numbers. Ambience has its own
  bus and volume, beside the effects, so turning effects down leaves the crowd; it loads per arena in a match only. Built with ElevenLabs SFX v3 and synthesis.
- 2026-12-28 The broadcast covers the battle (docs/handoff/broadcast.md): a flight over the arena before the first tick (OPTIONS > VIDEO > MATCH INTRO: on, short, off), an instant replay of the deciding kill and the winner's
  moment. The last two live inside the 7 s a battle always ran on after its win, so the results come on the same tick as before; offline a skip gets there early. No opening on a rematch. Online the opening is a number of
  lockstep ticks in the battle's spec that no machine steps its World on. Nothing in the sim changed.
- 2026-12-29 Per-arena fixes and small ambient touches (docs/handoff/arenafix.md). The black thing in Downtown's road (and in every other arena) was a taken pickup: its "ghost" was the weapon's own model painted
  charcoal. It is a see-through outline in the pickup's colour now (fx.ts `place`). Birds, steam, leaves, motes and blown snow are one file, src/view/ambient.ts: instanced, off on LOW and MOBILE, only drawn.
  Tundra's thin charts span three texels (lightmapUV.ts THIN_CHARTS): the day's sky and bounce are baked at half size, and a narrower one fell between their texels and drew black.
- 2026-12-28 Battles leave marks (docs/handoff/battlemarks.md): burns, craters, pocks and glazed floor by weapon and by kind of ground, on floors and walls, for about two minutes; charred pieces, embers and a little smoke where
  a car blew up. Marks are cut from the collision triangles and multiply the floor under them, not sprites lying on it: those hung over edges and had one brightness at every hour. The Kenney debris pieces are gone.
- 2026-12-29 Floors (docs/handoff/floors.md): painted lines are measured in metres by one shader for every arena (src/view/paint.ts) instead of stretched
  pictures with unfiltered noise bitten out of them; wear is chips, thin patches and cracks. The soft black blobs are gone (src/view/decals.ts removed): oil
  with a film, scorches, damp, iron covers, no two alike side by side. Ramps are worn where wheels run (src/view/rampWear.ts), Atomic's orange is a coat over
  steel. Road Kill's lots have a yard's markings, older ones under them, and rubber along the lines the CPU drivers drive (data/rubber.json).
- 2026-12-29 Atomic's column is a reactor vessel (docs/handoff/atomiccore.md): plates, closures, ribs, a gallery, ladders, standpipes and brackets built as
  geometry (drawn only, the plain column is still what is hit), each plate its own cut of a jointless sheet, wear laid once round it. The bridges, struts and
  apex wear old bridge paint. The green lamps over the shaft are the night's: by day they dyed all of it teal.
- 2026-12-29 Atomic's bridge grating and ramp plate are clean drawn patterns (tools/deck_tex.py); their wear lies over the whole deck (src/view/deckWear.ts,
  rampWear.ts): marks painted into a sheet come back with every panel.
- 2026-12-29 Tundra inside its walls (docs/handoff/tundra2.md): every bay of the perimeter is its own (modules, hut, containers, power houses,
  cut snow, bare windbreak) instead of one module repeated 25 times; ramps and bridges are timber under packed snow. The snow is one layer with a map
  of its slopes and of where the CPU drivers drive, not a tyre-track tile; its seams' noise is worked out once. The arena's draws cost 7 to 9% less.
- 2026-12-29 Road Kill's concrete (docs/handoff/roadkill2.md): its tiles are even now and every mark is drawn once where it belongs, by the arena shader (tone a
  bay, runs, damp, soot, by world position) and one draw of marks (src/view/roadkillWalls.ts: runs from joints and broken pipes, scrapes, repairs, graffiti,
  posters, numbers; a list with a look a pier). The perimeter wall is grey, not purple; the containers have seven colours, not three.
- 2026-12-29 Melee's airfield is a busy airbase (docs/handoff/melee2.md): stands with airliners and a heavy lifter at the hall's doors, a marked and lit runway, a terminal, open hangars, a town. Most of it is drawn only for cameras outside the
  hall; what shows through the doorway from the floor was put there on purpose. View only.
- 2026-12-29 Melee's apron and hangar walls have no tiles in them any more: one picture of wear for the whole apron, drawn from where things stand (src/view/env/apronWear.ts), and sheet metal in one coat with weather that runs down it.
  Its "2 to 7% slower" was a comparison of two servers, not of two builds (docs/handoff/melee2.md). View only.
- 2026-12-29 Tundra's roofs are buildings (docs/handoff/tundra3.md): two halls with galleries, trusses and names on the ridge, under snow painted
  once for their whole length, instead of a grid of panels. The ice arch is carved ice round the same collision. Ice in the mass is a draw of its own,
  so the arena's shader does not carry it.

## Arena select and landing page shot again (2026-12-29)

- The nine loops are one set (tools/arenaloops.ts): one encode, a budget of 720 KB each, and one brightness: each picture's mean
  luma is measured and lifted to 76 of 255, by 1.4 stops at the most, so a night arena does not sit dim beside Tundra.
- Hours: Stadium 18:39, Melee 9:00, Tundra 16:18, Atomic 18:39, Downtown 17:36, Plaza 5:18, Road Kill 6:33, HIRISE 18:42.
- The hero's four cars wear no shield: two of the four views were a blue bubble.

## The venue map (2026-12-29)

- The nine arenas share a world: Calgary (the owner's pick, after Rush 2049's map of San Francisco). It is a layer behind the arena
  select's list, not a new layout; src/ui/venueMap.ts, docs/style.md "The venue map".
- Glyphs come from the arenas' collision geometry (tools/lib/venueglyph.ts), are committed, and a test fails when an arena moves on.
- No taps on the map: the list's rows lie over six of the nine venues, so a tap there would pick another arena.

## The venue map is a street map (2026-12-29)

- The first one, lines behind the list, is gone (the owner: hard to make out, cluttered). Now: real streets in the card's lower panel, the
  owner's pick of six (B3 a little further out, with B2's residential streets). No 3D city: he wants to see the streets.
- Streets are OpenStreetMap's (ODbL: credit on the map and in the credits, the baked file stays open), baked by
  `python3 tools/venuemap/mapdata.py --raw=<scratch> --out=assets/map`; raw answers are never committed.
- The streets are drawn once, in a worker, onto five see-through sheets of black and cream; the ground is one colour under them, so a slide
  is a few blits and the colour fade costs nothing. Redrawing the lines each frame would be thousands of paths.
- The loading card says "live from Calgary" in words: its inset would need the map's file on the way into every battle.
- With the system's reduced motion on, the map cuts instead of sliding and RANDOM stands still. (The game did not start at all with it on:
  Feel stilled the cameras before Game had made their list. Fixed.)
- 2026-12-29 A big blow no longer holds the picture (the owner: "just looks like lag and frame drops"; measured, it was four equal frames and a double jump). Now a kill's blast hangs in slow motion in the killer's view while his own car and camera
  stay live, a wreck's camera swings out round it, a heavy hit shoves and blurs. Never the whole view: that shows the steering late. Five ways stay behind `?hitfx` (F8): docs/handoff/feel2.md.
- 2026-12-29 The replay of the winning kill goes on for 2 s after the hit (the owner: "it cuts off as soon as the car dies"): slow through the blast, then back to full speed with the wreck. After a win by a kill the battle runs on
  9 s, not 7, online by the match's settings; skipped, a rematch is as quick as before.
- 2026-12-29 Battle music you can notice (docs/handoff/battlemusic.md): it played but was ducked twice over and crushed at the limiter. One step back at a time now, the effects hold their own peaks, MUSIC defaults to 8. Three new tracks
  and battle3 make a pool, one a match by chance, never the same twice running; battle1, 2 and 4 are gone. The sting comes with the winner's picture.
- 2026-12-29 Station, phase 1 (hidden arena, `?arena=station`): the trains keep no state, they are worked out from the clock and the seed, so there is nothing to desync. A train is one moving box that rays stop at, not collision triangles: nobody may
  stand on it (owner: no riding), so a car needs no contact with it, only an end. The track bed has a floor for shots that the CPU drivers' graph is told to ignore. The nine arenas' sims hash the same as before.
- 2026-12-29 Both trailers shot again in the current game (docs/handoff/trailer.md): same edits, music and voice; the earlier films are kept beside them.
- 2026-12-29 Three ways to make a laid mine easier to see wait for the owner's pick behind `?mineglow` (F9): a beacon, a ring at the distance that sets it off, an aerial in its owner's colour (docs/handoff/mineglow.md). The current look stays the
  default. Up to 64 mines are drawn, not 32: past that they were live and could not be seen.
- 2026-12-29 Laid mines are lit as beacons (A of the three, the owner's pick) on every preset; `?mineglow` still compares. A match holds at most 64 live mines (`weapons.mine.live`), which is also what the view draws: a 65th makes the oldest fizzle out.
  A sim change: builds from before and after it desync online once that many are out. MINEFIELD's own 24 and Gun Game's 4 a car stay under it.
- 2026-12-29 Pixel cost, round 4 (docs/handoff/perf4-gpu.md): on the 3400G at 1200x676 with four views a frame waits for the main thread now, so 1% less GPU time did not show in it. Two changes that are strictly less GPU work went in; four that trade
  reads for branches wait on `perf4-gpu-held` until the machine can measure them one by one.
- 2026-12-29 HUD for a TV across the room (owner: "way too small", then of everything bigger: "way too cluttered"): most small text is gone, not enlarged. No weapon name, shield / invisibility timers, pickup cards, hp number or rules over the
  views; what is left has 24 px capitals at 1080p. The first cut was too lean: the WRECKED card says who, with what and BACK IN, the speed says MPH over a ramp and health is a green bar, so the two are told apart. docs/style.md "HUD".
- 2026-12-29 The rules are shown in the opening (a card top right, one by one; the opening is as long as reading them takes, up to 6.2 s), on the loading card and in the pause, not over the battle. The record book is laid out for the same distance, with fewer columns.
- 2026-12-29 Performance round 4, main thread (docs/handoff/perf4-cpu.md): +10% on the 3400G where the main thread is the limit. No sim worker, no OffscreenCanvas, no WebGPU port, no Rust / WASM: each was looked at, the reasons are there. `tools/instr.ts` counts instructions for whoever changes the frame next.
- 2026-12-30 Performance round 4, geometry (docs/handoff/perf4-geo.md): instances, decals, wheels, parked cars and lamps are culled per view; +0.8 to +2.7% on the 3400G, Plaza -1.0%. Triangles are never reordered where colour or normals are written: at equal depth the later one shows.
- 2026-12-29 The WRECKED card is the old one grown up (owner: "the old one I liked, it just had really small text"; "take that as the baseline to improve"): readable sizes, the killer's shape, the weapon's picture large at
  the left (the owner's pick of three).

## Ten arenas, spread through the city (2026-12-30)

- STATION is on every list (`HIDDEN_ARENAS` is gone); it is still built only when first asked for. Records need no change (counted by arena name; an older
  build that opens a save with STATION chosen falls back to its default arena). Online: builds that differ already refuse each other.
- Where they stand (tools/venuemap/mapdata.py VENUES). The owner's: the Station in the rail yard south-east of downtown, the Dungeon under the
  industrial south-east, the Stadium in the north-west by the university. HIRISE out of downtown to the inner west (ours, he
  approved it), Plaza to the inner south-west, a neighbourhood's own square (his). Downtown has the core to itself.
- Every arena named on the map is one of ours; no real place or company is named anywhere but Calgary.
- 2026-12-29 The render scale on HIGH and ULTRA goes by whether frames come on time (src/view/pacer.ts), not by a GPU budget: the old rule wanted under 7.2 ms to leave
  the floor where the 3400G holds 60 Hz up to 14.5. The game's step is the refresh a frame is for, not when the main thread got to it. docs/handoff/perf4-scale.md.
- 2026-12-30 What the views show is drawn by our own code (src/view/own.ts), three.js only the first time: +5.5% frames in Plaza and +2.0% in HIRISE on the 3400G
  with four views, none in Melee (the graphics card's limit), the same picture. Every arena since its uploads were mended (level in Tundra, 0.3% slower in Station and Dungeon). `?draw=three` goes back. docs/handoff/ownpath.md.
- 2026-12-30 Pixel cost, measured one by one on the 3400G (docs/handoff/perf4-gpu.md): the lift's lamp after a car's other lights (+2.6% in HIRISE in its first version; reworked since for an identical picture), arena samples that weigh nothing not read (+0.6% in
  the Dungeon). The metallic flakes' branch gave nothing and is dropped; the surroundings' grain waits.
- 2026-12-30 The HUD's weapon pictures are flat pictograms in the pickup's colour, oversized and cut off by the plate (the owner's pick of three), one set for the plate, the WRECKED card and the kill feed; drawn anew for it, since the models' own silhouettes are blobs.
- 2026-12-30 Downtown's shop rows stand clear of what meets their walls (src/sim/arenas/downtownShops.ts SHOP_ROWS; test/surround.ts walks along every front): the streets between the
  terraces climbed over three to four fronts on each side and the corner beds stood across the end ones. Whole shops are fitted to the clear stretch, the rest is the building's brick. Street
  lamps stand between two shops. On the street wall no door, painted sign or window row is cut by a stair hut, a bed or a tower any more. Drawn only: the sim is bit-identical.
- 2026-12-30 Posts, trunks and corners no longer snag a car (the owner: "you can get 'stuck' on them ... like a wheel is jammed"; test/posts.ts). The body is six spheres with 2 m of open flank
  between the front and the rear pair and a notch between the front two: a thin post slipped in, and the front and rear spheres stopped the car on it both ways. Now upright convex edges (found in the
  collision mesh: CollisionWorld.posts) also meet the hull round the four low spheres (car.ts collidePosts). A hit still stops the car, but pressed on, the nose or tail moves past at `car.postSlide`, and nothing
  rubs on the edge (`postFriction`). Posts are no fatter: they collide as drawn. Flat walls are bit-identical, car-to-car is untouched. Changes the sim: old and new builds don't pair online.
- 2026-12-30 Station: what stands outside the hall is drawn only where a window shows it (src/view/openings.ts), headlights' depth maps only what is in the beam, the arena's shader back to four waves
  on Raven: 2565 -> 1170 k triangles and 402 -> 315 draws a frame with four views. The town outside is lit as three.js lights it again. Not yet confirmed on the 3400G. docs/handoff/station-perf.md.
- 2026-12-30 `pnpm check --release` also goes from arena to arena in one page (tools/leakcheck.ts): our draw path had drawn a freed arena and held on to its memory, which no check of single arenas could show.
- 2026-12-30 The results screen at the couch's text size (24 px capitals at 1080p, as the HUD and the records): the awards are large tiles with whose they are on their colour and the weapon's flat picture; the segment numbers, SELF / MATE in the grid and the winner's hit % (it is in the table) are gone.
- 2026-12-30 A view that went black for good (Station, two players): a car in the air over a train asked for the baked light under it, and the ray met the train, which is no triangle of the arena. The light came
  back as no number, and as it is eased from frame to frame it stayed so: the car's paint and its view's exposure, through every respawn. The light is now that of the bed under the train (CollisionWorld.ground).
  In general: the cars' light, the grade's numbers a view and the chase camera drop what is not a number and start afresh; in the sim a car whose place or motion is not a possible number is wrecked where it was
  (World.lose). Changes the sim's code, not its results for sound cars; old and new builds don't pair online.
- 2026-12-30 The WRECKED card (and the mode straps) had never shown in the top view of two: they are put under the scorebug where it covers a view's top, and there it lies at that view's foot, so they were put below
  the view and cut off. An odd window width did the same to the top right view of three or four. A driver out of lives now gets the card, too (five seconds, then the strap alone). test/hud.ts draws the real HUD in node.
- 2026-12-30 A team's win on the results screen shows every car of the side (up to three, the top scorer in front) with its driver's name, the headline and totals the team's; drawn at most 30 times a second. The winner's scene before it still follows one car and names them all.
- 2026-12-30 The BOOST rule (off by default, an experiment: docs/handoff/boost.md): one short kick on a timer, three ways of it behind `?boost=a|b|c`. It can shake off a homing shot in the last moments because the shot hardly turns while it lasts; the
  weapons themselves are as they were. Without the rule the sim is bit-identical.
- 2026-12-30 On pads wings and slide are one button (B by position: east), by the phone's rules, and A (south) is the boost (the owner). Always, not only with BOOST on, so the hands learn one layout.
- 2026-12-30 A homing shot on its way to a driver reddens the edge of his view on its side, with a sound (the owner). It only reads the World.
- 2026-12-31 On the car select each driver's right stick (GameCube: the C-stick) spins their own car and leans the view with it, springing back when let go, like Melee's character select; the mouse and a phone's finger do it by dragging (src/ui/spin.ts). A flourish to
  be found: nothing on screen says so (owner).
- 2026-12-31 On the car select each driver's right stick (GameCube: the C-stick) turns their own car, and lifts the view a little; let go it stays for 4 s, then turns by itself again. The mouse and a phone's finger do the same by dragging (src/ui/spin.ts).
- 2026-12-30 A laid mine stands 0.84 m tall (was 0.40) with horns, a double-blinking beacon and lights that run round its rim, so no floor lamp looks like one (docs/handoff/mineglow.md). Only drawn: what sets it off is the same, and
  it folds down under a car it does not go off for.
- 2026-12-31 Rooms behind the windows (src/view/interiors.ts; the owner: "you can finish and merge it"): an empty shell and two cards of furniture a room, dusty glass over them that gives back sky and
  roofs and takes over at a slant, in a small material of its own drawn before the arena's. Downtown's shops and street wall, Plaza's tower, Station's street. The arena shader's own rooms and
  shoprooms.ktx2 are gone; LOW and MOBILE show the walls' flat pictures. owncheck lets floors that mirror each other come to rest before it compares. docs/handoff/interiors.md.
- 2026-12-31 The boost is part of the game (the owner: "Yes, boost should be default, I like it"): on in every mode and preset, BOOST in the rulebook switches it off. Only the third way of it is left (ahead on the ground, any way in the air). Every
  respawn comes with a full one. A shot it slips looks for the car again: 1.8 x its turn for a second, and a missile keeps its lock that long, so a boost pressed early is found again and one close to the hit gets away. Saved rules held only what was
  changed, so they come up with it on. Changes the sim: old and new builds don't pair online.
- 2026-12-31 Battle music, the owner's pick: bigbeat out, dnb2 (dnb.sa3.0) and electro2 (electro.sa3.0) in: five tracks, one a match by chance.
- 2027-01-01 Power-ups: one of each, on its spot or in use, and the wait for the next starts when it is gone from play (run out, or its car wrecked), not when it is taken (the owner: "they should only come back after the
  person who has it dies or it runs out PLUS some time, like 30-90 s"). Repair 30-45 s, invisibility 60-75, shield 75-90, the stronger the longer. FRENZY: back at once, whatever is in use. Why they came back instantly outside FRENZY: it wrote its
  times into the shared tuning, so after one match of it (CHAOS, KING OF THE HILL) every later match in that page had them; the rules now work on a copy, and a test holds every preset to it. A rule that changes mid-match holds from that
  tick: into FRENZY all are up at once, out of it what is running runs out first. GHOST CARS has no invisibility to pick up. Changes the sim: old and new builds don't pair online.
- 2027-01-01 The gatling has 50 rounds a pickup (100) and the pea shooter does 15 every 0.33 s (10 every 0.42): the owner, from the Rush 2049 study (docs/handoff/rush-gatling-shield.md): not far better than Rush's, and a default gun that answers it (the gatling 3.0 times its damage a second, was 5.8; Rush 2.9). Old and new builds do not pair online. The HUD's ammo is amber for the last fifth.
- 2027-01-01 Wired Switch pads (PowerA, PDP, Hori) play as the Switch Pro does. No browser knows them, so they came raw and every face button but X was one off, the d-pad dead (docs/handoff/pads.md has the table). Put in order in
  src/app/wiredPads.ts for Chromium and Firefox on each system, under the browser's own button numbers so saved remaps hold. `?padtest` shows what a pad sends. Input only: the sim is as it was.
- 2027-01-01 Tundra: four concepts for its redesign, grey-boxes behind ?arena=tundra4a..d, in no menu (docs/handoff/tundra4-concepts.md). Measured: the present one has no middle (wrecks spread as evenly as the floor; Stadium and Downtown have 2.8 times their share there), its ice turns five times as wide as snow, and CPU drivers flew the ski jump 0 times in 50 car-minutes.
- 2027-01-01 The Lodge (concept A) is the new Tundra to be, with an avalanche (docs/handoff/lodge.md; hidden, ?arena=tundra4a): every 75 s after a 9 s warning, it wrecks what it meets, and its snow slows for some 40 s, shuts the north porch and makes it a way up on to the roof. Its state follows from clock and seed, as the trains do; the snow is two movers and a new surface, Deep: full grip, only drag.
- 2027-01-01 The sonic throws a car out, upright and rolling (27 m/s at 6 m, 15 at 20), instead of turning it over beside the shooter: the owner: "is there anything I can even do?". The next blast finds it 27% of the time, was 51%. Damage as it was; its share of CPU kills fell from 13.5 to 9.9%, damage 80 would give it back (proposed). docs/handoff/rush-weapons.md. Old and new builds do not pair online.
- 2027-01-02 The sonic: damage 80 (60), and right beside the shooter (5 m centre to centre: bumper to bumper is 4.5) a kill from full health, easing to 75 at 6 m and 55 at 8 (the owner). Its throw tumbles: two rolls close in, one further off, end over end when hit from the front or behind, timed to land on the wheels (the owner: "rolling over yourself a bit"). 15.3% of CPU kills, under grenade and gatling; the next blast finds a car it threw 16% of the time. docs/handoff/rush-weapons.md. Old and new builds do not pair online.
- 2027-01-02 GIANT and TINY: a car has a size and every length round it goes by that: cars meet where they are drawn (giants went through each other), and their rounds, mines, blasts and effects are as big as they are. Damage and the speed of rounds stay, so the time to kill does (docs/handoff/giant.md). Normal size is bit for bit as it was; old and new builds do not pair in GIANT or TINY.
- 2027-01-02 BOOST is OFF / NORMAL / RAPID (the owner asked for a way to "get it back really quickly"): RAPID is 3 s, and charges only on the wheels, or wings and boosts together flew for ever. Homing weapons hold up without a guard of their own. CLASSIC has the boost
  off (the owner), and its line says it is as near as we get to Rush 2049, which it is not in everything.

## Tundra is the Lodge (2027-01-02; docs/handoff/lodge.md, runs/lodge)

- The owner picked concept A of docs/handoff/tundra4-concepts.md and added the avalanche. Same id (`tundra`), so what is saved under it
  (records, win counts, the last arena chosen) carries over: none of it is a time or a distance over the old ground.
- No ice anywhere, no river, no ski jump. `Surface.Ice` stays in the engine (Downtown's and others' spills use it).
- The avalanche wrecks through a shield, as the trains do; its snow is slow but has the road's grip. Numbers: tuning `slide`.
- `ArenaDef.packed` may be a number (the least width of a light map chart); `Prim.dry` keeps the shader's drift off a piece; `snow.dry` off a room.
- The polish checklist every arena is measured by from here on: docs/handoff/arena-checklist.md.
- Round 1 (the owner: signs under a ramp, a barren mountain, snow that did not blend in, a lift that went nowhere): the station's yard is gone, a ski
  village stands there. A wall with snow banked on it carries nothing; two tests hold that (cover, drifts). The lift is scenery: it does not collide.
