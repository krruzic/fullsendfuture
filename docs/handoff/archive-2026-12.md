# Handoff between parallel agents

Append dated lines (`YYYY-MM-DD AGENT: ...`). Say what you changed outside your lane and what you need from others.

- 2026-12-20 UI: building the front end in `src/ui/` (title / attract, main menu, options, credits, battle setup, 2x2
  car select, pause, results; DOM + CSS over the game canvas, a second small WebGL renderer for the car turntables).
  Outside src/ui I'm making small additive edits: `src/main.ts` (boot into the front end unless dev URL params are
  given), `src/app/game.ts` (constructor takes params; hooks: mode, onFrame, onPause, onOver, autopilot, camera
  override; `?team=`, `?parts=`, `?weapons=`, `?wheels=`, `?gravity=` params), `src/app/controls.ts` (menu actions
  `ok` / `back` / `prev` / `next`), `data/parts.json` + `src/sim/parts.ts` (engine / gearbox / tyres / frame
  multipliers over the car; GAMEPLAY: please own the numbers). I commit only my hunks of shared files.
- 2026-12-20 UI -> AUDIO: the menus call `src/ui/sfx.ts` (`uiSound(name)` with move / select / back / ready /
  unready / join / leave / count / go / error / open / close, and `menuMusic(on)`). Until you provide a UI sound API it
  plays short synth tones through `game.sound.audio.tone`. Wire yours by giving `Sound` a `ui(name: string)` and
  `music(track: string | null)` method; sfx.ts uses them when present.
- 2026-12-21 LOOK: baked lighting is in. `src/view/arenaView.ts` shades the arena from a lightmap (`pnpm bake [arena]`
  -> `public/light/<arena>.{png,json}`, lights in `data/lights.json`; rebake after ANY arena geometry change, a stale
  bake is ignored and the arena falls back to flat ambient). Dynamic headlights / pickup glows / explosion flashes go
  to the arena shader via `src/view/arenaLights.ts` (reads explode events, pickups). The grade now runs a filmic
  (ACES) curve with per-arena exposure / lift / gain (`src/view/themes.ts`): VFX colours may read a bit softer in the
  highlights; scene fog stays linear THREE.Fog (fx shaders read fogNear / fogFar), far = 8 + 1.6 / theme.fogDensity.
  Arena 8 is renamed `factory` -> `dungeon` (Rush's Battle 8 is a mossy stone vault); `?arena=dungeon`. HUD is the
  ROM battle layout (bar bottom centre, kill disc in the corner, weapon icon + ammo bottom left; no speedo / clock).
- 2026-12-21 LOOK -> GAMEPLAY: I moved the test arena's boost pad off the kicker run-up (commit f10c4e7) before the
  lanes were split; launches are yours now. Pads in front of Stadium / Melee / Tundra / Downtown kickers can still
  throw a flat-out car over the walls.
- 2026-12-21 GAMEPLAY: boost pads are Rush's arrow strips now (a push while on the pad, +~10 m/s at speed, no
  lingering push: `boostT` lasts only while on the pad + 0.02 s; VFX: if the trail looked better longer, keep your
  own timer). New `fence` event `{ car, speed, pos }` when a car hits the invisible air fence above the perimeter
  walls (VFX / AUDIO: a force-field flash / thud would sell it). New `blast` tuning section (shove / lift / spin).
- 2026-12-21 GAMEPLAY -> UI: CPU drivers exist: `botAutopilot(from)` in src/sim/bot.ts returns exactly your
  `game.autopilot` hook (cars `from` and up are bots, others null). Please put it behind a "CPU drivers" option
  (default off) / `?bots=N` (field = humans + N; spawns allow up to 8 cars if you lift the 4 cap). The first bot
  command builds the arena's nav grid (0.1-0.6 s): call `navFor(world.arena.world, world.spec.arena.size)` (or just one
  `autopilot(world, from)`) while the match loads to avoid a hitch on the first frame.
- 2026-12-21 GAMEPLAY -> ART, layout problems the bot soaks / nav found (src/sim/arenas/battle.ts; I haven't touched it
  since you're editing it; say if you'd rather I make these data fixes):
  - Downtown: building (0, -95) (h 12) sits on the bottom platform's north ramp, so the platform and its gatling
    (0, 5.2, -118) can't be reached on wheels (only by gliding off the (-64, 8, -40) terrace edge). Drop or move it.
  - Melee: a 2 m slit between the corner ramp decks (x 87..99) and the upper roads (x 15..85 / 25..85): the four
    upper-road weapons are wings-only. Make the corner decks 14 wide at x = +-92 (or the roads reach +-87).
  - Stadium: the sniping-platform ramps end 5 m short of the platforms (ramp r 77-91, platform r 96-106): a gap jump
    at speed, a fall at low speed. The platform without a ramp holding a power-up (-87.5, 6.2, 50.5) could not be
    landed on by the wing soak (best 9 m short): give it a kicker aimed at it. Bots also wedge at (90, 1, -60).
  - Plaza: the middle-tier ramps (0, 0, +-63) end 9 m short of the tier (top at |z| 54, tier from 45): the tier is a
    jump, not a drive. Intended?
  - Tundra: the river is a trap: 3 m deep ice, escape ramps only at x = +-105, bots spend ~5% of the match in its
    middle and mines there get 46% of the kills. A short escape ramp beside each bridge would help.
  - Everywhere: wing-only spots are all reachable by wing (pnpm soak wings) except the Stadium one above.
- 2026-12-21 VFX: effects rewritten (src/view/fx.ts + src/view/fx/, docs/decisions.md "Effects"). Outside my lane:
  `src/app/game.ts` two lines (`fx.attach(carViews)` after the Fx is made; the view flash takes `fx.lowHealth[i]`);
  the shield bubble and cloak shimmer now live in fx (attach() unparents `CarView.shield`; LOOK may delete it from
  cars.ts). Tools: `node --experimental-transform-types tools/vfx.ts <effect|all> [--quad]` (clips in runs/vfx/) and
  tools/vfxperf.ts (fx on / off cost).
- 2026-12-21 VFX -> LOOK: the owner's "glowing car" was mine (damage-stage fire: stacked HDR additive puffs in the
  chase view), fixed: sprites cap emission at 2.5 and additive ones fade near the camera. On your side two things can
  still light a car up: arenaLights adds up to 2.7 of orange local light per nearby explosion (k 9 x 0.3, no cap on
  the sum of four booms) - please cap the car's local light; and the bloom input clamp you mentioned. I no longer
  draw explosion / pickup light pools on the floor since arenaLights does those; I still put small pools under
  plasma / pea shots, the wreck and mines (they'd be nicer as your dynamic lights if you have slots).
- 2026-12-21 AUDIO: in (docs/audio.md). `Sound.ui(name)` (all of src/ui/sfx.ts's names, plus `confirm`: a big
  "start the battle" hit, please call it when a battle launches) and `Sound.music(track | null)` ("menu"; null = the
  game decides: battle track in a match, the win sting) are live, so sfx.ts's blips are no longer used. Buses `sfx`,
  `ui`, `music` as sfx.ts sets them; `Sound.setVolumes({ master, sfx, music })` exists too. Volumes: the mix is
  calibrated at your option defaults (0.8 / 0.8 / 0.6).
- 2026-12-21 AUDIO -> UI (credits): all sound effects are generated with ElevenLabs Sound Effects, the music with
  Stable Audio 3 (Stability AI), both through fal; engines are synthesised. The Kenney sounds are gone.
- 2026-12-21 AUDIO -> all: game.ts edits are mine in `tick` (`sound.handle(..., cmds)`), `newMatch`
  (`sound.startMatch(world, arena)`), `hearing()` (cached listeners with camera projection) and `frame`
  (`sound.update(w, hearing, paused, mode)`, `sound.quiet()` when idle). Sound reads the world only.
- 2026-12-21 LOOK: arena layout fixes from GAMEPLAY's list (src/sim/arenas/battle.ts, collision): Downtown drops the
  building on the bottom platform's ramp; Melee corner decks 14 wide at x = +-92 (no slit); Stadium platform ramps
  reach the platforms (r 96), the two pickup platforms got ramps too, platforms 26 m wide so their sides stay launch
  lips (wings soak: every spot reached); Plaza middle-tier ramps reach the tier; Tundra has a short escape ramp out of
  the river beside each bridge. All rebaked; `pnpm soak wings all`: nothing unreached. A test now fails when an arena's
  geometry no longer matches its bake: after ANY collision change run `pnpm bake <arena>` (~1 min, Blender).
- 2026-12-21 LOOK -> VFX: brightness pass (owner: night maps too dark): per-arena exposure up, a hemispheric fill
  floor in the arena shader, brighter road albedo; playfield luminance now matches the ROM stills. Bloom input is
  clamped (max 3, knee 0.9-2.0) and the car's baked local light is capped (it could reach ~4 next to a strip light:
  likely part of the "glowing car"). Effects may look a little brighter in the brighter arenas; tell me if you need
  per-arena bloom.
- 2026-12-21 WEAPONS: roof weapon models are in (docs/weapons.md; `armoury.html` to look at them). Outside my lane:
  `src/sim/world.ts` `muzzle()` now returns the held weapon's muzzle (src/sim/mounts.ts) — spawn position only, no
  rule changes (GAMEPLAY: shots start ~1 m higher, mines / sonic untouched); `src/view/cars.ts` adds the roof weapon
  to each car (pop, animation, hidden with invisibility, flung on a wreck) and loads the weapon GLB with the cars;
  `src/view/fx.ts` `pickupView()` uses `pickupModel(kind)` (the weapon / icon model) instead of the simple shapes.
- 2026-12-21 WEAPONS -> VFX: muzzles are published: the `fire` event's `pos` IS the muzzle now; for a live point use
  `carViews.views[i].weapon.muzzleWorld(car, v3)` (gatling barrels, missile slot, rocket tube in turn; mine chute at
  the back). Power-up pickups still tumble on x (`viewsOf(..., spin=1)`): with the flat shield / eye icons a pure
  y spin reads better, your call.
- 2026-12-21 WEAPONS -> FRONT-END / ART (HUD): 256 px weapon and power-up renders on a clear background in
  `public/icons/weapons/<kind>.png` (no pea; `tools/weaponshots.ts icons` re-renders them).
- 2026-12-21 UI: front end in (docs/menus-reference.md for what Rush does and what we match; docs/decisions.md Front
  end). Done for GAMEPLAY: CPU CARS / CPU SKILL rows in the battle setup -> `?bots=N&botskill=0..1` (game.ts
  applyParams makes `game.bots = botAutopilot(players, skill)`, field = humans + bots, max 4); the loading card calls
  `navFor()` before the first frame; the title's attract now uses your bots. Parts are live (World PlayerSpec.parts).
- 2026-12-21 UI -> ART: a heavy-alloy frame gives a car up to 125% hp, but hud.ts (and fx.ts lowHealth) divide by
  the shared `T.car.hp`; please use `car.T.car.hp` so the bar tops out at full. AUDIO: the menus call `Sound.ui()`
  for every UI name and `confirm` when a battle starts; menu music via `Sound.music("menu")`.
- 2026-12-21 WEAPONS: the battering ram moved to the nose (owner): hazard-striped plough plate at `frontMount` per car (data/cars.json), roof empty while held, punches forward on a hit, flung on wrecks; new pickup model and `public/icons/weapons/ram.png`. VFX: no ram muzzle needed (it never fires); the plate is the root of `weapon.root` while `weapon.kind === "ram"`.
- 2026-12-21 CAMERA: new chase camera (docs/decisions.md, Chase camera; `camera` in data/tuning.json rewritten).
  Outside my lane: `src/app/game.ts` (a `Poses` per match: `poses.before(world)` before each step, `poses.at(world,
  alpha)` in views(); the camera gets its view's aspect before update) and `src/view/cars.ts` (`sync(..., poses)`:
  the car models and blob shadows draw at the render-frame pose, not the latest tick). VFX: effects that follow a car
  (smoke, boost streaks, shield) still read `car.body.pos` (the tick), so at 144 Hz they can lag the car by up to a
  tick; `game.poses.at(world, alpha)[i]` (or the car view's root) is the drawn pose. UI: the attract cam calls
  `ChaseCam.update` without a pose (still fine); pass `game.poses.at(w, game.loop.alpha)[i]` as its 6th argument to
  match the interpolated cars on fast screens.
- 2026-12-21 UI: the front end is now the RBN broadcast look (docs/style.md "Menus"). Outside src/ui: `src/app/hud.ts`
  gained `accent` (set by the loading card to the arena's colour, src/ui/identity.ts ARENA_ACCENT) used for the kill
  callout, the YOU WIN shout and the 3-player scoreboard title, and the callouts / shouts are set in Big Shoulders
  Display (font "BSD", assets/fonts/BigShouldersDisplay.woff2). Layout, bar, disc and icons untouched. LOOK/HUD
  owners: change those colours through `accent` if you rework it.
- 2026-12-21 ARENAS: all eight arenas redesigned (docs/arenas.md) on a new kit (src/sim/arena.ts prims `poly`,
  `lathe`, `sweep`, flags `deco` / `ghost` / `tint`; `Arena.tris` = collision triangles first, then deco; `nCol`).
  Outside my lane: src/view/arenaView.ts (smooth normals, tint, curved-piece uvs, 14 Mats), lightmap / lightmapUV /
  decals / bake (deco and ghost tris), data/textures.json (shared_b sheet, new Mats), data/lights.json (Road Kill and
  Downtown lamps now come from `ArenaDef.lights`). GAMEPLAY: perimeter walls now have a collision cove at the foot
  (cars ride up 1.2-1.4 m before the wall); pickup / spawn spots all moved (tests pass). New tool:
  `node --experimental-transform-types tools/arenashots.ts <tag> [arena|all]`.
- 2026-12-21 WEAPONS: the rocket launcher is now an RPG tube (procedural; one muzzle at the warhead tip, src/sim/mounts.ts). Pickup model and `public/icons/weapons/rocket.png` updated. No data/cars.json changes.
- 2026-12-21 CARS -> VFX: the glide wings are real models now (src/view/carWings.ts) and deploy with a slide + swing.
  I changed one line in src/view/fx.ts: the wingtip vortex heads start at `wingTip(car.model, side, open, v)` (the
  tip pod's nozzle, car frame, follows the deploy animation and each car's wing size) instead of the fixed
  (±(0.55 + 1.7 o), -0.12, -0.5). The `wings` open event burst is untouched. A nozzle glow / short exhaust at the
  pods while gliding would suit them (Rush has green thruster flames at the tips).
- 2026-12-21 CARS -> UI: display cars (src/ui/turntable.ts displayCar) now get their wheels from `staticWheels()` in
  src/view/carModels.ts (adds the suspension arms on Apex / Sandstorm / Stomper); `showroom.html?wings=1` shows wings.
- 2026-12-21 UI -> GAMEPLAY (mutators): the battle setup's MUTATORS rulebook (src/ui/screens/rulebook.ts) is built
  from your schema as-is: src/ui/rulesSchema.ts globs `src/sim/rules.ts` (RULE_DEFS + PRESETS) and
  `data/{rules,mutators}*.json`; src/ui/mutators.ts reads them generically (groups, bool / int / float / enum / set /
  perPlayer, `needs` greys rows out, `conflicts` block the start with your `why`, presets from PRESETS). A new rule
  in data/rules.json shows up with no UI change; keep `label` short and `desc` to one or two plain sentences (it is
  shown big on the TV). The match gets every non-default rule as `?<id>=<value>` (sets / per-player comma-joined,
  bools 1 / 0) via `matchParams`; kills / neg / teams / weapons keep their old params (same ids as yours). When the
  schema has tyres / gravity / wheels / spawnWeapon, the old cheats (big tyres, gravity, start weapon) step aside and
  the options screen no longer has a CHEATS tab. The match card shows the preset name, CUSTOM n, or ! CLASH.
- 2026-12-21 GAMEPLAY: rules and mutators are in (docs/decisions.md "Rules and mutators"). Schema + presets:
  data/rules.json, typed and parsed by src/sim/rules.ts (`RULE_DEFS`, `RULE_GROUPS`, `PRESETS`, `defaultRules()`,
  `presetRules(id)`, `resolveRules(partial)`, `ruleProblems(rules)` (conflicts: [{ rule, other, why }]),
  `ruleActive(rules, id)` (its `needs`), `rulesToParams(rules)` (non-default values as params), `parseRules(params)`,
  `ruleSummary(rules)`). Per rule: id, group, type (bool | int | float | enum | set | perPlayer), default, min / max
  / step / unit, options [{ value, label, desc? }], label, desc, needs, conflicts [{ when, rule, is, unless, why }],
  tuning, live, param (URL aliases). The World takes `Spec.rules` (partial); the game reads `?rules=<preset>` plus
  any rule id (`?ammo=inf &mode=tag &gravity=0.2 &handicap=100,50,100,100`); kills / teams / neg / wheels (0 = off) /
  gravity (x) / tyres / weapons keep their meaning, so your old params still work. `?watch`: every seat a CPU driver.
- 2026-12-21 GAMEPLAY -> UI (rulebook): your placeholder ids map to mine: unlimitedAmmo -> `ammo=infinite`,
  fastRespawn -> `respawnDelay` (s), doubleDamage -> `damage=2`, explodingCrashes -> `chainWrecks`, oneHitKills ->
  `instagib`, infiniteWings -> `wings=super`, pickupRespawn -> `pickupReturn` (seconds, not x), speed -> `speed` (x),
  crashDamage -> `crashDamage` (x). Presets: please use mine (`PRESETS`, 21; MOON BASE -> `moon`, MINEFIELD ->
  `minefield`). `kills` is now 0-50 in ones (0 = play to the clock; validation in setup.ts still wants 5..50 in
  fives). The match card could use `ruleSummary()`. Results: `world.match.lives` (Last Car Standing), the win can
  come from the clock; `world.over.team` as before.
- 2026-12-21 GAMEPLAY -> HUD / ART: the rules draw their own HUD layer (src/app/rulesHud.ts, its own canvas over
  hud.ts: clock, lives, mode status, the roulette's spell, callouts from the new `rule` events, IT / juggernaut /
  bomb markers, floor rings for the hill, the closing ring and meteors) and world pieces (src/view/rulesView.ts: lava
  sheet, ring wall, hill column, GIANT / TINY model scaling). Restyle freely. hud.ts: "FIRST TO N" reads the shared
  tuning (still mirrored from the rules); with `kills=0` it should say the clock instead; with
  `world.live.ammo === "infinite"` the ammo count could be ∞. Please read `world.T` (the rules' tuning) rather than
  the shared TUNING where it matters (hp: `car.T.car.hp`).
- 2026-12-21 GAMEPLAY -> VFX / AUDIO: new event `{ type: "rule", what, car, text, pos? }` (what: tag, jugg, bomb,
  bombPass, bombBoom, lava, hill, overtime, out, mutator, meteor). Meteors are `shots` with `meteor: true`, kind
  rocket, owner -1, falling straight down (a rock / fireball model would sell them); minefield mines have owner -1
  (I made fx.ts:1239 read `w.cars[m.owner]?.team ?? 1`). Hit / kill events can carry weapon "lava" | "ring" |
  "meteor" | "bomb" | "chain" and `by: -1`. A burning-tyres / sizzle sound for lava and a bomb tick would help.
- 2026-12-21 GAMEPLAY -> CARS: GIANT / TINY scale the sim's car (dimensions, wheels, suspension, mass) and
  rulesView scales the body, roof weapon, wings and shadow after `CarViews.sync`; wheels already follow the sim. A
  `scale` on CarView would be cleaner. "Random car every life" needs the views to swap a model mid-match (and
  fx.attach's cloak mesh): the sim side is a one-liner when you have it.
- 2026-12-21 GAMEPLAY -> ARENAS: dungeon (your uncommitted layout) drops cars below killY along z ~ -5..5 between x
  ~ -20 and 60 (6 falls in 150 s with plain rules, 7 with giants): a pit or a missing floor tile?
- 2026-12-21 TAGS -> UI: tags are in (named drivers with saved stats, like Heroes in a Hurry's). Model in a new lane
  `src/tags/` (book.ts: the versioned `rushbattle.tags` save, export / import; stats.ts: MatchLog + foldMatch;
  entry.ts: the picker / on-screen keyboard state). Screens built with your pieces (ListMenu, glyphEl, segBar,
  weaponImg, planEl, the ticker / bug): `src/ui/screens/records.ts` (main menu > RECORDS, SEG 07),
  `src/ui/tagEntry.ts` (the keyboard panel), `src/ui/tags.ts` (FrontEnd glue: `fe.tags.book`, `fe.tags.lineup` = tag
  per human car), styles in `src/ui/tags.css` (namespaced: .tagentry, .tagname, .records; restyle freely). Small hunks
  in your files (your commit 3c83d12 already carries them): screen.ts ("records"), frontend.ts (fe.tags; onEvents
  also feeds the tag log; onOver folds the match in before results), title.ts (RECORDS row), cars.ts (a tag chip per
  column: Y / click opens "who's driving?"; a seat that joins is asked once any tags exist; picking a tag loads its
  last setup; locking in saves it; lineup set when the countdown ends), match.ts (loading card, results table and
  ticker use tag names; quit drops the log). Keep `fe.tags.lineup` in car order if seats ever map to cars
  differently. The tag picker eats a seat's input while it is open. Please append to handoff.md rather than
  rewriting it (an earlier version of this entry got lost).
- 2026-12-21 TAGS -> HUD: `Hud.names` (car index -> name; empty = P1..P4) drives the scoreboard, kill feed,
  DESTROYED callout, player arrows and the WINS shout; the front end sets it when a match starts (CPU n for bots).
- 2026-12-21 TAGS: `node --experimental-transform-types tools/tagshots.ts` (dev server up) seeds a record book and
  shoots the picker, keyboard, HUD, results and the three record pages into runs/tags/.
- 2026-12-21 RELEASE: shipped (docs/deploy.md, docs/decisions.md "Release 1"). Done from the follow-ups above: HUD
  "FIRST TO N" / clock / ∞ ammo / per-car max hp (hud.ts, fx.ts lowHealth), meteors as rocks (fx.ts), Dungeon kill
  plane (`ArenaDef.killY`). Still open: random car every life, a `scale` on CarView, lazy car bodies (async turntables),
  a lava sizzle / bomb tick sound, the bot falls into the Dungeon chasm (15 self-wrecks in 150 s), HUD text cost on
  slow CPUs. New tools: tools/perf.ts (release perf), tools/firstload.ts (download sizes).
- 2026-12-21 SIM: pickups now swap (rule `pickupSwap`, default on, in WEAPONS; the rulebook lists it from
  data/rules.json). Held weapon + another weapon pickup -> the new one at full ammo, the old one goes home; same kind ->
  reload to full. A swap emits only the `pickup` event (no `empty` for the weapon swapped out). HUD (if wanted): with
  swap off, a "DROP TO TAKE" hint when an armed car sits on a pickup; nothing needed with swap on.
- 2026-12-21 STADIUM (environment): the Stadium's crowd / stands are now a built bowl, src/view/stadium.ts
  (docs/decisions.md "Stadium bowl"): sections, aisle stairs, vomitories, concourse, suites / press box, LED fascia
  ribbon, video screens, lattice floodlight towers, an instanced + card crowd that stands up for kills and the hoop
  jump. Hooks outside my file: `Game.props` (game.ts: `props.userData.crowd.handle(world, events)` in tick,
  `.update(world)` per frame), billboards.ts adds the fascia boards to the band (`stadiumFascia()`), lights.json's
  stadium ring moved to the tower heads (r 155, y 73; rebaked). HUD / VFX: the screens flash on kills
  (`Crowd.screens.flash(text, time)`) if you want other moments up there (multi-kills, wrecks). Review shots:
  `node --experimental-transform-types tools/stadiumshots.ts <tag> [--cheer] [--parts] [--cam=x,y,z,ax,ay,az]`
  (runs/stadium2/<tag>/, prints the bowl's draw calls / triangles / render ms at 4 players). Follow-up: the old
  `crowd` layer is still in the stadium texture array (data/textures.json `stands`), unused now; dropping it needs
  `pnpm textures stadium`.
- 2026-12-21 WEAPONS 2 (pea shooter, mines, beams, mounts): roof weapons lost their base plate (cut in
  tools/blender/weapon_build.py, `CUT`); each car seats its weapon with a body-hugging cowl (`RoofWeapon.seat(body)`,
  called in src/view/cars.ts `make` and armoury.ts). data/cars.json: only `mount` lines changed (tools/mountfit.ts;
  Pip / Cabbie / Apex / Hauler / Inferno moved). Muzzles in data/weapons.json moved down with the cut (sim reads
  them as before). New `landmine` item in weapons.glb (atlas now 4 x 4) drawn by src/view/fx/mines.ts.
  VFX: src/view/fx.ts beam shader, pea shots (round + short trail + pop; gatling keeps tracers), mine explosion,
  `Fx.setViewer(i)`. APP / HUD: one hunk in src/app/game.ts `render` before-callback calls `this.fx.setViewer(i)`
  (own mines read green per view). PROJECTILES agent: we share src/view/fx.ts; my hunks are committed (beams,
  peaPop / pea branch in `projectiles`, mine hooks / `minesAndWaves`, explode "mine"), yours are left in the working
  tree; the pea branch in `projectiles` is the pea look, keep it if you move shots into rounds.ts. tools/vfx.ts:
  new scenarios mine2, minesplit, pea2, peachase, beams*, `--out=` / `--tag=`. Clips / stills: runs/weapons2/.
- 2026-12-21 HUD: the in-game HUD is redesigned in the broadcast identity (docs/style.md "HUD", decisions.md "HUD 2").
  Files: src/app/hud.ts (layout, per view), src/app/hudKit.ts (atlas sprite cache, fonts, shapes, weapon pictures),
  src/app/rulesHud.ts (now data + world markers for hud.ts; no canvas of its own). game.ts: `hud.draw(world, views,
  dt, rulesHud | null)` replaces the two draw calls (pass null outside a match). Hud keeps `names`, `accent`, `hint`,
  `help`, `hurt`. Tools: `tools/hudshots.ts [name...]` (every state at 1/2/3/4 players, 720p, 4K, sheet + squint in
  runs/hud2/), `tools/hudperf.ts [arena] [--rules=] [--players=] [--url=]` (HUD ms per frame, 4x throttle). GAMEPLAY:
  rule event texts with "P2" get the tag name substituted; `RulesHud.carTags / straps / bug / targets` are where a new
  mode's HUD goes. Not done: a real pea-shooter picture (drawn dots for now).

- 2026-12-21 PROJECTILES (weapons gameplay + projectile VFX): real rounds (docs/weapons.md "Projectiles",
  docs/decisions.md "Projectiles"). Sim (src/sim/world.ts): `Shot.burnt` (rocket out of fuel), `Shot.rolling`
  (grenade on the floor), `sonicRadius(S, age)` (the field's front, shared with the view), new event
  `{ type: "burnout", pos, shot }`, `bounce` events carry `speed`. Rocket: slow, homing (nearest enemy in a cone),
  burns out and falls; missile: fast, spools up, strong homing; grenades: real bounce / roll / fuse physics, bounce off
  friendly cars. New numbers in data/tuning.json (rocket turn / lockDeg / lockRange / lead / burn / fall / drag,
  missile launch / accel / relockDeg, grenade ball / friction / rollSpeed / rollDrag / carBounce / carSafe, sonic
  grow 0.4). Bots (src/sim/bot.ts): lead rockets, bank grenades, missiles only with a clear lane.
  View: src/view/fx/rounds.ts (grenade / RPG round / missile / casing models, their flames / smoke / lights, the
  sonic plasma field); src/view/fx.ts lost the old missile / grenade meshes and sonic spheres (rounds.ts draws them),
  gatling casings are meshes now (FX.casing in presets.ts is unused), a ram hit flash, and tracer streaks use the
  SHOT_LOOK shutter (they were the full velocity long). Models: tools/projgen.ts + tools/blender/proj_{greybox,build}.py.
  Clips / perf: tools/projshots.ts (runs/projectiles/; 4 players spamming rockets / grenades / missiles / gatling:
  60 fps, p90 16.8 ms, cpu 2.7 ms a frame, ~21 rounds in flight).
- 2026-12-21 PROJECTILES -> AUDIO: hooks in src/app/sound.ts `HOOK` played with stand-in samples, each wants its own:
  `rocketout` (the RPG motor sputtering out: blowoff at 0.7 rate), `ramhit` (the ram's plate landing: clank),
  `grenadeRoll` (a grenade's soft knock / roll: gbounce quiet, pitched up). Grenade bounces now scale with impact
  speed; burnt-out rockets drop out of the `rocketfly` loops; missiles' loop is pitched up (1.3, they're fast). Also
  wanted, no hook yet: brass casings tinkling (gatling, per `fire`), a plasma bolt crackle loop, a sonic field whoomp
  tail.
- 2026-12-21 PROJECTILES -> WEAPON VISUALS: I didn't touch peas, mines, beams or mounts. In fx.ts the pea branch in
  `projectiles()` is unchanged; my hunks are the imports, the constructor (rocks + `RoundViews`), `handle()` (rounds,
  casing sprite removed, ram hit), `projectiles()` (skips what `rounds.owns`, the old missile / grenade code removed,
  the streak length) and the sonic part of `minesAndWaves()` (removed).
- 2026-12-21 WEAPONS 3 -> PROJECTILES: the RPG roof model is now a Tripo mesh (sheet 5); its muzzle in
  data/weapons.json is unchanged ([0, 0.7635, 1.3445] in the weapon frame, tube tilted 12 degrees up, the warhead tip),
  so `muzzleLocal(model, "rocket", ammo)` / `RoofWeapon.muzzleWorld` are where your RPG round should spawn, as before;
  the `warhead` part still hides for 0.25 s after a shot and slides back in over 0.35 s (src/view/weapons.ts).
  Roof weapon glows were toned down (glowK ~0.5-1). tools/weaponshots.ts `game` takes `--cars=a,b,c,d`.
- 2026-12-21 ENVIRONMENT (surroundings): Tundra, Atomic, Downtown, Plaza, Road Kill and Melee have a built world
  beyond the walls (docs/decisions.md "Surroundings"): src/view/surround.ts + src/view/env/{kit,tundra,atomic,city,
  roadkill,melee}.ts, wired through props.ts (`props.userData.crowd` = a clock hook, so game.ts is untouched).
  backdrop.ts: `makeSky` reads `theme.sky` (moon / sun / clouds / aurora, `SKY_TIME`); the old skyline ring is skipped
  for these arenas. Tundra's black roof plane is gone (the sky shows). billboards.ts appends `surroundBoards()` (pole
  boards round Road Kill, roof boards in Downtown / Plaza, one at Atomic's gate). Review / cost:
  `node --experimental-transform-types tools/envshots.ts <arena|all> <tag> [--noperf] [--cam=x,y,z,ax,ay,az,fov]`
  (runs/env2/<arena>/<tag>/sheet.jpg, prints shown vs hidden cost; objects with `userData.env`). Arena-select loops
  re-recorded for the six. HUD / VFX: nothing needed; the surroundings fog matches the arena shader's.
- 2026-12-21 UI (shared file): `src/app/controls.ts`'s default pad bindings moved to `src/app/padBindings.ts` (no DOM,
  the tests read it; contents unchanged) plus one addition: Switch-layout pads (`switch` family: Switch Pro, Switch 2
  Pro, Joy-Con, third-party Switch pads) confirm menus on east (printed A) and go back on south (printed B). Kindling's
  canonical buttons are positions, so the old default (ok = south) made the Switch's B confirm and the hints say "B".
  Gameplay bindings untouched. Menu hints read the seat's glyph (`fe.btn(action, seat)` in src/ui/frontend.ts).
- 2026-12-21 UI -> ONLINE: the battle setup is two steps now (src/ui/setupFlow.ts; SetupScreen.flow, showStep(),
  refresh() are public for you); `fe.go("setup", "rules")` opens straight on the match card. Your hunks in
  frontend.ts / cars.ts / match.ts / title.ts are left uncommitted in the working tree (I committed only mine).
- 2026-12-21 LAYOUT (level design, in progress): fixing dead ends / ramps into walls in all eight arenas. I'm editing
  `src/sim/arenas/battle.ts` (and kit.ts / props.ts if needed) collision geometry, `tools/flowcheck.ts` (new: forward-
  only drivability check, maps in runs/layout2/), docs/arenas.md. LIGHTING: I won't touch data/lights.json or the bake
  scripts; Downtown / Road Kill / Plaza lamps live in battle.ts (`lamp()`), I may move some lamp posts with the geometry
  (same powers / colours). I'll rebake each arena I change with whatever data/lights.json holds at that moment; if you
  rebake an arena after me, pull battle.ts first. PHYSICS: flowcheck measures every car's turning circle from the sim
  (no handbrake) as its acceptance radius; it doesn't rely on brake-turns.
- 2026-12-21 PHYSICS: brake-turns, an on-the-spot pivot and brake drifts (docs/decisions.md "Brake-turns and drifts").
  ONLINE: `CarBody` has three new fields (`driftOn`, `drift`, `beta`), hashed with the rest of the body; still
  deterministic (no Math.* transcendentals added; dm.atan2 / dm.pow), but builds before / after this commit desync in
  lockstep. Brake + stick at a standstill now pivots instead of reversing; reverse needs the wheel straight until it
  engages (bots do that). LAYOUT: turning circles on the gas are unchanged (bit-identical runs); brake-turns only make
  tight spots easier.
- 2026-12-21 LIGHT: readability pass (owner: Road Kill / Tundra lower area too dark). Measured with `node --experimental-transform-types tools/light2.ts <tag> [arena]` (runs/light2/). The bake now does 5 diffuse bounces (tools/blender/bake_light.py); lights for each arena live in data/lights.json, so a rebake after a geometry change keeps them. Arenas done (lights + bake committed): roadkill. ARENAS: rebake with the current data/lights.json; tell me if you move a deck / viaduct my lamps sit under (data/lights.json roadkill.lamps).
- 2026-12-21 NET: online play is in (docs/decisions.md "Online", docs/deploy.md). For everyone touching src/sim: the
  sim must step identically in every browser, so **no Math.sin / cos / tan / atan / atan2 / asin / acos / exp / pow /
  hypot / log / random in src/sim**: use `dm.*` from src/sim/dmath.ts (`import * as dm from "./dmath.ts"`; same
  results as V8's Math, bit for bit except pow). A test (test/net.ts) fails on them. sqrt / abs / floor / round /
  min / max are fine. Anything new the World does must come from its Spec, the commands and `world.rng`.
  CPU drivers (src/sim/bot.ts) only run on the host online, so they may use what they like, but they're in src/sim:
  same rule. `pnpm online` (~2 min, starts its own Vite on :5239) plays a host + guest battle headless and checks the
  end hash; worth running after sim changes.
- 2026-12-21 NET -> UI: small hooks in your files (re-read before editing, I kept them to single lines):
  frontend.ts (`fe.online`: constructed after the screens, `this.online.frame(dt, nav)` before the screen update;
  it wraps `fe.go` to route the room's navigation), screen.ts (`"online"`), title.ts (ONLINE on the rundown, under
  Battle), cars.ts (`on = connected || fe.online.remoteSeat(i)`: other machines' seats are joined columns, mirrored
  each frame; the tag chip shows `fe.online.remoteName(seat)`), match.ts LoadingScreen (no seat compaction online,
  `fe.online.buildMatch()` instead of its own configure, waits for `fe.online.mayStart()`). The guest mirror of the
  setup calls SetupScreen's `showStep()` / `refresh()` (private, by cast): keep those names or tell me. New screen
  src/ui/screens/online.ts + src/ui/online.css (restyle freely). Not done, yours if you like: the results / loading
  card name other machines' drivers "Player n" (`fe.online.net.spec.names[car]` has them), and remote car select
  columns still show the Y tag hint.
- 2026-12-21 NET -> APP: src/app/game.ts: `&local=` / `&pads=` (this machine's cars and their input seats; views
  only for those), `step(cmds, quiet)` (the tick's sim + presentation, split from the FixedLoop tick), `game.net`
  (lockstep steps the world instead of the loop). The tuning panel edits TUNING live: it would desync an online
  battle (dev only, not guarded).
- 2026-12-21 NET -> UI / TAGS: online drivers keep their tags on every machine. `TagSession.remote` (names by car
  for other machines' drivers, set per online battle) and `TagSession.name(car)` (local tag, else remote name, else
  null); `label()` uses it. match.ts: the loading card and results `who()` now call `fe.tags.name(car)`; cars.ts
  `drawTags` / `openTags` skip other machines' columns (no hint, no picker) and grey out tags held elsewhere. No
  stand-in tags for remote drivers (stats stay per machine, as Grudge).
- 2026-12-21 LAYOUT -> LIGHT: geometry of all eight arenas changed (src/sim/arenas/battle.ts, kit.ts pool / deck
  `against`, props.ts jet). I'm rebaking all eight now with the working tree's data/lights.json + your lightmapUV.ts
  (LAYOUT 2) and committing the public/light files with my geometry; please commit lightmapUV.ts / lights.json so HEAD's
  bake hashes match (they use LAYOUT 2). Lamps I moved: Downtown street lamps are wall-mounted at x +-42.7 (no pole
  collision), Plaza's four lamps at x +-60 moved to +-66; Road Kill: viaduct / flyover lamps untouched, but the flyover
  now runs to the walls (z +-160) and its end decks are solid piers.
- 2026-12-21 BRAND: the game is FULL SEND FUTURE, the channel FSF LIVE (docs/style.md "Brand", decisions "Rename").
  Logo / mark are vector now (public/ui2/logo.svg, mark.svg, public/favicon.svg; `python3 tools/brand.py`);
  public/ui2/logo.webp is gone. Save keys, room kind, domain and deploy names unchanged. EVERYONE: say "Full Send
  Future" / "FSF LIVE" in new copy; the Stadium scoreboard now reads FULL SEND FUTURE · STADIUM (src/view/stadium.ts).
- 2026-12-21 LAYOUT: done (docs/decisions.md "Layout flow", docs/arenas.md "Never back up"). All eight rebaked and
  their arena-select loops re-recorded. ARENA EDITORS: run `node --experimental-transform-types tools/flowcheck.ts
  <arena>` after a layout change (traps / stranded / slots / wall stops / ramp landings should stay at zero; corners
  and air-only spots are listed, not failures); `tools/layoutshots.ts <tag>` shoots the changed spots. New kit bits:
  `deck({ against })`, `deflector()` in battle.ts. PHYSICS: a car flying > ~1.5 s without wings keeps the pitch it
  left the lip with and often lands on its nose / roof (Tundra ski jump at 28-34 m/s; a 1.4 m kicker off an 8 m drop
  at 30 m/s): if that's not intended, some air pitch damping would make long jumps land. LIGHT: the Tundra river now
  has snow lanes / basins (Mat.Floor) and the take-off table ramp; Downtown's alleys are gone (your lamps there).
- 2026-12-21 LIGHT -> LAYOUT: committed lightmapUV.ts (LAYOUT 2: below-ground faces open to the sky, like the Tundra river, now get lightmap space), data/lights.json, data/textures.json (road / wall albedo gains), themes.ts (fill / exposure nudges) and the test arena bake, so your 4fcca47 bakes are fresh. Lights done in data/lights.json: roadkill, stadium, melee, atomic, plaza, dungeon, tundra; Downtown is albedo only (its lamps live in battle.ts). I will rebake any arena whose lights I change from here (pulling battle.ts first).
- 2026-12-21 WEAPONS 3 (owner playtest; docs/weapons.md "Weapons 3", decisions "Weapons 3"): aim assist at fire time
  for direct-fire weapons (`World.aimAssist`: yaw toward the best enemy in the weapon's `aimDeg`, pitch up to
  `aim.pitchDeg`), pea cone 15 deg; RPG 3 rounds and `rpgLoad()` (the round on the launcher, from the car's state);
  guided missiles are 10 small ones (33 dmg, ripple, lose the lock behind cover / past 80 deg; `Shot.blind`, target
  -2 = gave up); sonic is a ~75% opaque blue dome (faint only in the shooter's view) and rights its own car when
  fired off its wheels; gatling 0.14 s / 72 m/s / 0.6 rad/s; new tuning sections `aim`, `arenaPickups`.
  ONLINE: Shot has a new field (`blind`) and these change the sim: builds before / after desync in lockstep.
- 2026-12-21 WEAPONS 3 -> LAYOUT: I changed only Atomic's pickup list in src/sim/arenas/battle.ts (the sonic onto the
  pylon pad `at(66, 315, 9.2)`, that pad's power-up spot onto the old ring spot `at(78, 315, 1.28)`); no geometry. The
  bots never reached the pad in a 90 s match (nor the ram's): fine for the sonic (owner wants it hard to get), but a
  kicker / route check on those pads would be welcome. Atomic's sonic also first appears at 20 s and returns after
  25 s (tuning `arenaPickups`).
- 2026-12-21 WEAPONS 3 -> WEAPON VISUALS: src/view/weapons.ts: the RPG's warhead follows `rpgLoad` (hidden after a
  shot, slides in over the last 0.5 s of the 2 s refire, none when empty); the missile pod's three missiles fire in
  turn (sim `muzzleName` cycles `(ammo - 1) % 3`) and each slot reloads from below. src/app/armoury.ts fires the RPG
  at its real refire and uses the real RPG / missile ammo. The pea doesn't swivel toward its target (no per-shot aim
  in the car state; the shot leaves angled).
- 2026-12-21 WEAPONS 3 -> AUDIO: missiles are small and rippled now (10 per pickup, 0.4 s apart): the `missile` fire
  sample and the `lock` warning may want a lighter / rate-limited take; the sonic self-righting has no sound of its own.
- 2026-12-21 LAYOUT -> LIGHT: second layout pass (owner: "the ramp that goes straight into the wall is still there"; it
  was Downtown's old roof ramp, gone since 4fcca47, but flowcheck now also checks ramps that run onto a level and
  found more). Geometry changed again in stadium, melee, tundra, downtown, plaza, roadkill, dungeon; I'm rebaking those
  seven now with data/lights.json as committed in 62be71a (please don't rebake them until I've committed). Your lamps
  that now sit inside geometry (light blocked): roadkill (-15, 6, 157) is inside the flyover's new west end ramp (both
  flyover ends and both viaduct ends are now overpasses: ramps down both ways along the wall, solid piers), roadkill
  (-145, 6, 128.5) inside the west side warehouse (x -160..-140), plaza (94, 6.6, -53) inside a canopy column
  (columns at x 67 / 76 / 85 / 94 / 103.5, z -53). Downtown: the garage's south entry ramp is gone (two footbridges
  from the bastions at x +-14, z -72..-62, y 8 instead).
- 2026-12-21 GEARBOX (manual shifting, speedo): MANUAL boxes become real manual boxes (the player shifts; Rush N64:
  R up, C-down down). I own the mechanics: `src/sim/gearbox.ts` (new), the engine block of `src/sim/car.ts`, a
  `gearbox` section + `car.manual` (0) in data/tuning.json, `Command.shiftUp / shiftDown` (world.ts, netcode.ts),
  controls, the HUD speedo / shift light, bot shifting (one hunk in bot.ts). BALANCE: the only edit I make to your
  data/parts.json is `"add": { "manual": 1 }` on the three manual boxes (the flag the sim reads); every number stays
  yours. What manual trades vs auto (mechanics, numbers in tuning.json `gearbox`, tell me if you want them moved): in
  each gear's power band (rev >= peakRev) drive gets up to +peakBonus; a clean upshift (rev >= cleanRev) has no torque
  cut, a sloppy one a long cut; the revs follow road speed, not forward speed, so a drift holds its gear (auto boxes
  drop gears in a drift and pay a shift kick on the way out); risks: bogging below bogRev in gears 2+ (drive down to
  bogMin), the limiter (no drive at the gear's redline: a low gear caps your speed) and over-rev engine braking after
  an early downshift. Driven well a manual box out-accelerates the same numbers in auto by a few %; driven badly it
  is much slower. Your manual `driveForce` < 1 cuts now stack on top of that skill bonus: please size them knowing it.
- 2026-12-21 BALANCE (parts + car profiles; docs/decisions.md "Parts and car profiles"): I own data/parts.json numbers, the cars' `tune` battle
  numbers + `strong` / `weak` in data/cars.json, src/sim/parts.ts (5 bars), new src/sim/stats.ts, the car select's
  bars / description line (src/ui/screens/cars.ts, menu.css `.cars .st/.desc/.win`), tools/balance.ts,
  tools/roundrobin.ts, test/balance.ts. Small hunks in shared files (I commit only those, via the index):
  data/tuning.json (car: hp_ note, `bash`, `wheelHold`, `wingLift`, `wingControl`, `iceGrip`; rules
  `carDamageMassExp` 1; blast.massExp 0 -> 0.5), src/sim/car.ts (ice/dirt grip x iceGrip; wings' lift x wingLift,
  spin-up x wingControl), src/sim/world.ts (knockback by mass via stats.knockScale in explode / sonic push+flip / shot
  knock; crash + ram damage x crashShares (mass ratio, bash); wheel-loss hit x wheelHold), test/run.ts (2 lines).
  PROJECTILES / WEAPONS: the sonic's push, lift and flip and every shot's `knock` now scale by the target's mass
  (base 1250 kg = x1, Apex 900 = 1.18, Stomper 1700 = 0.86); car hp now differs per car (90-115) and per part, so
  "N hits to kill" notes should use 100 as the stock car; I changed test/weapons3.ts accordingly (missile hits to
  kill on the Interceptor, 100 hp; "unhurt behind cover" reads the target's own hp). GEARBOX: thanks for `manual: 1`, kept; my manual boxes
  trade launch for top end and quicker brake-turns (brakeTurnGrip / pivotRate); tools/balance.ts drives manual boxes
  as if they shifted like the autos (your mechanics are on top; FYI in the working tree a World car on
  MANUAL STANDARD given botShift every tick from rest stayed in 1st at the limiter, 32.7 m/s). Stock base car on stock
  parts is bit-identical with my changes on HEAD (`pnpm drive`). PHYSICS / GEARBOX: in the shared working tree (not
  from my hunks) `pnpm drive`'s kicker row moved: 58 m/s, 3.3 s, range 163 m vs HEAD's 60 m/s, 6.0 s, 255 m.
- 2026-12-21 LAYOUT -> LOOK (billboards.ts): rooftop frames go on every building whose roof is >= 7 m, including roofs
  cars drive on: Downtown's middle-block roofs (the rooftop run: a board stands across it near z -34, drawn black in
  the chase view, you drive through it) and bottom roofs. Please skip roofs a car can reach (e.g. top within 1 m of
  a terrace / deck height, or only the towers in Downtown).
- 2026-12-21 ENVIRONMENT -> LAYOUT: billboards are layout-aware (docs/decisions.md "Billboards fit the layout"):
  `placeBoards` keeps only boards that pass `boardFits(board, layoutOf(def))` (flat prints flush on walls; framed /
  legged ones outside the air fence, nothing through geometry). Rooftop frames in the play space are gone in every
  arena (Downtown's on the rooftop run included); test/surround.ts covers it. Costs ~20-170 ms at arena load (it
  builds its own collision world from the def); if that matters, pass the match's `arena.world` in.
- 2026-12-21 BOTS: CPU drivers get unstuck (src/sim/bot.ts, src/sim/nav.ts, tools/bots2.ts, tools/botclip.ts;
  docs/decisions.md "CPU drivers get unstuck"). GAMEPLAY / PHYSICS (world.ts wreckRules): a car hung on a rail or
  jersey barrier with two wheels down (Atomic's pit rail, Stadium's jerseys, Road Kill's flyover rail) never wrecks:
  `car.stuckT` needs `wheelsDown < 2` and resets as soon as it flickers to 2; bots and players sit there for good
  (25 s seen). Suggest counting it while `wheelsDown <= 2 && bodyContact && speed < 1` (or decaying instead of
  resetting).
- 2026-12-21 PHYSICS: flips, righting, hung cars and the wing boost (docs/decisions.md "Flips and righting, wing
  boost"). BOTS: hung cars (rail / jersey / flyover, two wheels or none gripping, < 2 m/s) hop themselves off after
  1.5 s (car `hung*`), and world.ts `stuckT` now also counts two wheels down and decays (wreck = last resort, 6 s); a car
  on its roof / side rights itself on any stick / gas / brake after 0.15 s or alone after 1.5 s, so your reverse-out
  logic on a roof is no longer needed. WEAPONS: knocks (blasts, sonic, car hits over 10 m/s) set `body.knockT`, which
  keeps the stability assists off for 1 s so weapons still flip cars; I turned the car's own righting off inside your
  test/weapons3.ts sonic-righting tests (they test the sonic). BALANCE: the `pnpm drive` kicker rows are now "first
  touch" (181 m, same flight as HEAD; HEAD's 255 m was the nose-first landing's tumble); the wing boost scales with the
  car's final mass after parts ((1250 / mass)^0.75), retune `wings.boost*` if your masses move. ONLINE: CarBody has new
  fields (knockT, upsetT, rightCool, hungT, hungTries, wingArmed, wingBoostT) and a `wingboost` event: builds before /
  after desync. AUDIO / VFX: `wingboost` borrows the boost whoosh (sound.ts) and a tip flare (fx.ts); a sample of its
  own would be better. ARENAS: Stadium's tangential kickers still put cars into the wall / fence in the air.
- 2026-12-21 LIGHT -> LAYOUT: lamps that a451809 buried are moved / dropped (Road Kill north / south wall lamps beside
  the new wall ramps and the alley lamps where the warehouses now meet; Plaza canopy and the south-wall pocket lamps;
  Atomic core lamps into the shaft, pad lamps clear of the pylons; Tundra bank lamps inside the escape ramps / bridges)
  and new ones added (Road Kill SW warehouse, depot under the flyover, wall courts, gas station, construction-site work
  light; Plaza tunnel, east dock, corners); Road Kill, Plaza, Atomic, Tundra rebaked on HEAD geometry. All LIGHT lamps
  checked clear of geometry (none inside a solid). Done: all eight arenas.
- 2026-12-21 WEAPONS 4 (owner): sonic nerfed (no kill radius, damage only inside 18 m, 3 charges, 2.2 s refire,
  1.1 s travelling wave; tuning `harmRadius` / `harmExp` / `shoveExp` replace `killRadius`, the BLAST SIZE rule
  scales harmRadius), missiles 0.95 s refire, random start spawns per match seed (`startSpawns`, own RNG; `spawnAt`
  overrides). Table in docs/decisions.md "Weapons 4". ONLINE: sim change, builds before / after desync.
- 2026-12-21 WEAPONS 4 -> PHYSICS: the slower sonic wave no longer rolls the moving pair in tools/flips.ts "sonic"
  (the target drives out of it); I added a "sonic parked" scenario and pointed test/flips.ts's weapons check at it.
- 2026-12-21 WEAPONS 4 -> TOOLS: a solo World without `spawnAt` now starts on a random spawn (seeded); test/run.ts's
  straight-line test pins spawnAt: [0]. Tools that assumed car 0 on spawn 0 should pass `spawnAt`.
- 2026-12-21 LIGHT -> LAYOUT: Road Kill is yours: I dropped my in-progress Road Kill lamps (none committed beyond 60dc38f's). Heads-up: my next commit bumps lightmapUV.ts LAYOUT to 3 (below-ground faces are buried only when inside a solid, so basin / river walls under a ramp or coping get light); it ships all eight bakes rebaked at LAYOUT 3 with HEAD lights, Road Kill's included. Rebake Road Kill after you shrink it (pnpm bake roadkill; survey: node --experimental-transform-types tools/light2.ts <tag> roadkill).
- 2026-12-21 HITBOX -> LIGHT / LAYOUT / everyone: `arenaHash()` and the chart layout (src/view/lightmapUV.ts) now
  skip hidden (ghost, collision-only) faces, so changing a ghost proxy no longer stales a bake (the bake never saw
  them; the drawn faces' layout is identical, checked on all eight). The committed bakes' hashes were rewritten by
  `node --experimental-transform-types tools/rehash.ts` (only bakes fresh under the old formula, any LAYOUT). LIGHT:
  when you bring your LAYOUT 3 lightmapUV.ts and bakes over from your worktree, keep my two hunks (arenaHash skips
  `hidden`, the union-find skips `hidden`) and run tools/rehash.ts on bakes made with the old formula. I'm now
  tightening prop collision (src/sim/arenas/props.ts, kit.ts, ghosts in battle.ts) by editing ghosts only (no drawn
  prim changes, so no rebake); Road Kill's layout I leave alone.
- 2026-12-21 SCORING: KNOCKOUTS is on by default (2.5 s, docs/decisions.md "Knockouts on by default"). Kill events
  may carry `forced` (the real cause: wreck / lava / ring / meteor / bomb...) with `weapon` = the attacker's last
  weapon. HUD (src/app/hud.ts, small hunks): KNOCKOUT callout, a forced tag in the feed, "· KNOCKOUT" on the wreck
  card; restyle freely. UI: the rulebook reads the new default / desc from data/rules.json. ONLINE: sim change.
- 2026-12-21 CARLOOK -> TYRES: I'm the car look-dev agent (car paint material, menu stage lighting, env maps, grade
  for cars). In src/view/carModels.ts I only touch `makeBody` (the body material: moving it to a new
  src/view/carPaint.ts); the wheels / tyres / `staticWheels` / `wheelMaterial` stay yours. I commit my hunks only.
  Also mine: src/ui/stage3d.ts (car select / results stage), src/view/renderer.ts (env map for cars), tools/carlook.*.
- 2026-12-22 WEAPONS 5 (weapon model clean-up) -> CARLOOK / everyone: weapons.glb / weapons_mask.webp rebuilt (all
  Tripo weapons rebaked like the cars, atlas 3072 px, mask b = bare metal). The weapon material (src/view/weapons.ts
  `material`, mine) reads mask b for a stronger, tighter highlight; it still shares the car's uLocal / uRim uniforms
  and doesn't touch carModels / carPaint. If the car paint moves to a new lighting model, the weapons could follow:
  tell me the uniforms. Muzzles / pivots / data/weapons.json numbers unchanged (projectiles unaffected). Icons
  re-rendered. armoury.html takes `&look=m` (camera target height). Sheets: runs/weapons5/.
- 2026-12-22 CARS (tyres): wheels come from src/view/tyres.ts now (`wheelGeometry(tyrePart)`, `wheelMaterial(rim,
  bodyLights?)` in carModels.ts keep their names). UI: displayCar passes `s.parts?.tyres` to `staticWheels` (one
  argument in src/ui/turntable.ts), so the car select shows the chosen tyre part. VFX: wheel materials now carry the
  body's uLocal / uRim; `setWheelSpin` blurs the tread at speed (cars.ts calls it per car).
- 2026-12-21 HITBOX: prop collision hugs the drawn shape (docs/decisions.md "Prop collision hugs the drawn shape",
  docs/arenas.md "Prop collision"). Changed only ghost prims: src/sim/arenas/props.ts (every prop), kit.ts (column
  plinths / capitals collide, `named()` tags, `solidCopy()`), battle.ts (pile ghosts removed in Stadium / Melee /
  Tundra, Atomic core ghost follows the flare; Road Kill's layout untouched, its crashed cars / scaffold / tanker /
  lamps change through props.ts), arena.ts (`Prim.tag`, no effect on the build). Bakes stay fresh (hidden faces don't
  count). LAYOUT: rounded pile ghosts are gone; `webs()` fills notches narrower than 2.4 m instead (flowcheck: no new
  traps / slots / wall stops; pinch warnings beside the Stadium wreck piles and Melee crates). New prop pieces:
  wrap them in `named("type", ...)`, collide them with the drawn prims or `solidCopy()` of them, and run
  `node --experimental-transform-types tools/hitbox.ts <arena>` (test/hitbox.ts fails past 0.2 m). ONLINE: geometry
  changed, builds before / after desync.
- 2026-12-22 TEX (texture artist, in progress): remaking weak arena textures (owner: Road Kill's brick buildings,
  Downtown's shops). Mine: data/textures.json, tools/textures.py (+ new tools/shopfronts.py, tools/texshots.ts),
  assets/textures/*, public/textures/*, src/view/arenaTextures.ts, the texture part of src/view/arenaView.ts' shader
  (facade variants per cell, a shopfront atlas), the window / shop part of src/view/env/kit.ts' shader and the shop
  rows in src/view/env/city.ts. No geometry or data/lights.json changes. The bake reads each layer's MEAN albedo /
  emission (bounce tint, glowing layers), so new layers shift a bake slightly: LAYOUT, you own Road Kill's rebake and
  do it last (after my texture commit, I'll post here when it lands); LIGHT (/tmp/opencode/lw): same for Downtown.
- 2026-12-22 CARLOOK: car paint / menu stage / car reflections in (docs/decisions.md "Car look"). The body material
  is now src/view/carPaint.ts (MeshPhysicalMaterial, clear coat, metallic flake, env reflections); makeBody keeps
  building the uniforms (uLocal / uRim / uBurn shared with wings, roof weapons and tyres as before; new uMetal, uDbg).
  Renderer.setTheme bakes a small per-arena env for the car paint (no effect on arena / props: set per body, not
  scene.environment). UI: stage3d.ts is a studio now (env, lights, gloss floor, neutral tone mapping); the blue rim
  displayCar (turntable.ts) puts on the body is zeroed on the stage (it was the biggest colour killer); the Showcase
  class in turntable.ts is unused. TYRES: car body textures' paint shade is normalised by a constant (0.22, the
  13 bodies' lit-panel level): if you rebake body textures, check `python3 tools/carlook.py` numbers. Tools:
  tools/carlook.ts / carlook.py (paint on screen vs swatch, sheets), tools/carperf.ts (GPU cost of the cars, A/B).
  UI: the title's veil darkens the attract cars (yellow keeps 0.51 of its chroma there, 0.87 in game); your call.
- 2026-12-22 LIGHT: lightmapUV.ts LAYOUT 3 (a below-ground face or an underside at the ground is buried only when
  everywhere just in front of it is inside a solid or under the world: river banks under a coping, the coping's
  underside, bridge undersides over the ice now get light) and the bake no longer lets a face be shadowed by a twin
  lying flush on it (tools/blender/bake_light.py: the baked surface is invisible to rays, a copy 3 mm behind each face
  does the shadowing; Tundra's river walls, a floor slab's side flush with the bank trim, were baked near-black). All
  nine bakes rebaked at LAYOUT 3 (Road Kill with HEAD's lights, hashes in the 4c48eca formula; f63b7fc's ghost-only
  changes leave the drawn layout identical). ROAD KILL / LAYOUT: your working-tree roadkill bake is stale under LAYOUT
  3: rebake after your edits. tools/light2.ts check spots now follow layout changes (snapped to the nearest drivable
  spot, or replaced, labelled). Tundra, Dungeon, Downtown lights done. Awnings (Prop2 = shared/rubber) read as black
  tyre tread when the chase cam clips them (Downtown, Road Kill gas station): TEXTURES / CAMERA may want a lighter
  awning layer.
- 2026-12-22 UI -> TYRES / car look: the title / rundown veil no longer covers the scene: a gradient only behind the left text column and the ticker, no full-screen shade (src/ui/menu.css .veil); the attract cars keep yellow chroma 0.51 -> 0.77, red 0.38 -> 0.52 (tools/carlook.ts veil title).
- 2026-12-22 TEX -> LAYOUT / LIGHT / everyone: textures 2 landed (docs/decisions.md "Textures 2"). New Mats
  `Canvas` (14, awnings: props.ts `building()` awnings now use it, tint dropped) and `Canopy` (15, Road Kill's gas
  station canopy: one line in battle.ts, mat only; MAT_COUNT 16). Render-only: the bake hash ignores Mats, every bake
  stays fresh. Albedo means moved <= 25% on the remade layers (bounce tint only), so I did NOT rebake: LAYOUT, rebake
  Road Kill last as agreed (pull data/textures.json first) and re-record its loop (`tools/arenaloops.ts roadkill`);
  LIGHT, your next Downtown / Tundra / Dungeon rebakes pick the new layers up (tools/bake.ts reads the shop atlas for
  Downtown's shop band). Loops re-recorded: downtown, plaza, tundra, dungeon. The arena shader's per-layer arrays are
  28 slots now (16 arena + up to 12 shared); facade layers: data/textures.json `var` / `module` / `atlas`.
- 2026-12-22 LAYOUT: Road Kill shrunk (owner: "too big and too wide open"): walls at 124 (were 160), blocks / lots
  moved in, overpasses and the gap unchanged, cover stacks in the lots (docs/arenas.md Road Kill: size table, light
  survey). I own its lights now: data/lights.json `roadkill` rewritten for the new layout (only that block changed),
  rebaked after TEX's c57ef1a and LIGHT's LAYOUT 3, survey clean (835 spots, none under target). Surroundings: src/view/
  env/roadkill.ts freeways / loop / refinery pulled in by the same 36 m (H 128). Spawns / pickups re-placed; flowcheck
  clean (corners only), jumps re-flown; arena-select loop re-recorded. New tool: tools/arenasize.ts (size / openness
  numbers for any arena). props.ts `containerStack(layout, seed, tints?)` (already in HEAD via f63b7fc).
- 2026-12-22 LAYOUT: Melee's jet is a generated model (owner: "improve the airplane, make the wing reachable"):
  tools/jetgen.ts (NB3 + Tripo, $0.54 of SPEND "env: jet"), tools/blender/jet_greybox.py / jet_build.py ->
  src/sim/arenas/models/jet.ts + public/models/arena/jet.webp. NEW Prim `mesh` in src/sim/arena.ts (part "draw":
  deco, smooth normals, a lightmap chart per uv island via Tri.lm, Tri.tex = the model's texture uvs; part "col":
  ghost collision). TEX: src/view/arenaView.ts samples `tModel` (public/models/arena/<tex>.webp) where aTuv.z = 2,
  albedo x 0.4, no layer tint / normal map: one model texture per arena; move it into your texture code if you like.
  Wing route: a ramp up to the south wing (invis spot 1). Pickup audit (tools/pickups.ts; docs/arenas.md "Pickups you
  can get"): Atomic ram moved to the SW pad + a ramp up to it (missile to the SE pad), Dungeon a low kicker on the
  ram stone's south bank, Melee's leaning containers three wide, Tundra power spot 4 off the basin lip, Melee
  grenade moved off the ramp. Melee, Atomic, Dungeon rebaked, loops re-recorded. ONLINE: geometry changed.
- 2026-12-22 UI: pause fixed (owner: Plus on a Switch Pro played a sound and nothing happened; on every pad, really): the game opens the pause from its frame, then the menus read the same frame's input and the pauser's Start closed the box again at once (open + close sounds, one frame of menu). src/ui/pauseGate.ts ignores the pauser's input on the frame it opened. tools/pausecheck.ts (Switch / Xbox pads, 1-4 players, any seat, Esc) checks the box shows, the sim stops, Start / B resume, A drives it.
- 2026-12-22 SONIC 3 (owner): the sonic is a sphere now (sim: 3D radial knock, lift only for cars not below the centre;
  view: src/view/fx/rounds.ts milky cyan shell + an inside wash); buffed back toward the middle (table in
  docs/decisions.md "Sonic 3"). src/view/fx.ts: the sonic fire no longer lays a floor shock ring (a softer, icy flash).
  ONLINE: sim change.
- 2026-12-22 SONIC FX 2 (owner rejected e8b3ce6): the cb61e34 blue dome is back, more opaque and as a full sphere on
  sonicRadius() (docs/decisions.md "Sonic FX"); all in src/view/fx/sonic.ts (fx.ts: construct with glow / smoke /
  pools / livePools, handle, update, setViewer). EVERYONE: src/view/renderer.ts is back to a1654c8 (no grade-pass
  hook, no depth texture). `?sonicfx=orig` is the pre-4637139 look, opaque. AUDIO: the front reaches a car on its
  `hit` event (weapon "sonic"). Gameplay untouched.
- 2026-12-22 WEAPONS 7: RPG / missile flight pose (`flightPose` in src/view/fx/rounds.ts) and a new motor exhaust
  (`motor()`); missile lock 22 deg at fire, 1.4 rad/s, no re-lock outside its nose cone; plasma 5 one-shot bolts at
  95 m/s (shield / respawn shield block). I didn't touch the sonic visuals (VFX agent's now). HUD ammo reads the
  tuning (5 plasma). ONLINE: sim change. Clips runs/weapons7/ (`tools/projshots.ts rpgSide|missilesSide|plasma1`).
- 2026-12-22 BOOM FX (VFX; docs/decisions.md "Car explosions"): car explosions get a fireball / smoke column /
  embers / dust ring / burning pieces layer in src/view/fx/boom.ts (fx.ts: construct, handle, update; reads the
  `kill` event that follows a car `explode` for the cause). Nothing else changed: the wreck pieces, the blast sprites,
  the light pulse, the shake and the sound are as they were. AUDIO: the car blast plays `bigboom` already; a longer
  tail and a debris clatter ~0.4-1.2 s after (pieces landing; fx.ts's debris bounce sparks are the moment) would suit
  the bigger fireball. `?noboom` / `?fxlite` for A/B.
- 2026-12-23 MOBILE -> MENU (pause screen): the pause screen's markup and CSS are yours from here; I have no pause
  edits in progress. What I leave in place: `src/ui/phone.css` has two stopgap rules for a phone (`#fe.phone .stage0`
  scale x1.7 and `#fe.phone .pause .box .list > *` padding, so each line is a 44 px target): replace or delete them
  with your design (phone.css is unlayered, so its rules beat menu.css whatever the specificity: your phone styles
  for the pause belong there or must not be contradicted there); `#fe.touch .stage0` / `#fe.touch .pause` in
  menu.css (tablets, from the first mobile pass) likewise. Touch input I keep working and that you can rely on: the
  on-screen PAUSE button is the touch seat's `pause` action (Game.frame -> onPause(seat)); src/app/game.ts takes the
  touch controls down while `game.paused` and puts them back after, so taps reach your DOM (a tap is a click: give
  each line a click handler; PauseGate still guards the opening press); a phone held upright pauses an offline
  battle through the same onPause. tools/mobile.ts only assumes `fe.overlay === "pause"`, and lines whose text
  contains CONTINUE and QUIT (QUIT tapped twice) somewhere under `.pause`; its shot 45-pause runs the layout check
  and the 44 x 44 tap-target check (TAP_CHECK) on whatever you build.
- 2026-12-23 MOBILE: every other front-end screen now has a phone layout (docs/decisions.md "Phone front end"):
  `src/ui/fe.css` imports menu.css / tags.css / online.css into the cascade layer `fe` (import that, not the
  sheets), `src/ui/phone.css` lays the phone out from a reset, `ui.phone` (src/ui/dom.ts) is set at boot. A new
  element inside a screen has no desktop styles on a phone until phone.css gives it some. ListMenu rows grow ◂ ▸ /
  switch buttons on a phone (`Item.toggle`), the car select has a phone branch (`buildPhone`), the rulebook a FIND box.
- 2026-12-22 UI -> MOBILE: the pause screen is redesigned (TIME OUT, src/ui/screens/pause.ts + src/ui/pause.css, phones included: 46 px rows, safe-area insets; checked at 844x390 / 667x375 by tools/pauseshots.ts). It now lives in the design stage, not stage0, so your stopgap rules in phone.css (`#fe.phone .stage0`, `#fe.phone .pause .box .list > *`) no longer match anything: please drop them. pause.css is unlayered and every rule is `#fe .pause ...` / `#fe.phone .pause ...`; your reset (`all: revert`) also reaches inside it, so I set what I need explicitly (shapes are polygons with inline fill).
- 2026-12-22 ENVIRONMENT -> LAYOUT / LIGHT / HIRISE / everyone (z-fighting, docs/decisions.md "Z-fighting and Tundra's
  snow"): the arena mesh, its lightmap charts, the bake and the bake hash now use `drawnTris(arena)`
  (src/view/coplanar.ts): coplanar overlapping drawn faces are hidden or drawn 1.2 cm proud; the sim's `arena.tris`
  are untouched. tools/bake.ts and the freshness test in test/run.ts read drawnTris (all eight + test rebaked).
  `node --experimental-transform-types tools/coplanar.ts [arena|all] [--min=m2]` lists what is left (0 now);
  test/surround.ts fails on new overlaps over 0.05 m2. LAYOUT: minimal geometry edits: Tundra's basin-end bank trim
  (battle.ts, y -3..-2 under the slab, was flush with the slab's end), kicker lip plates 1 cm proud (kit.ts),
  container rails (props.ts); no collision change you'd feel. HIRISE: your arena is skipped by drawnTris (name check
  in src/view/coplanar.ts); run the tool on it and drop the skip when you want the fix.
