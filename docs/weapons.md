# Weapon models

Like Rush 2049's battle mode, the weapon you hold is a model on your roof (the ROM stills show chunky turrets on top
of the car: the grenade launcher's drum, the pea shooter's barrel); the battering ram is the exception, a
hazard-striped plate on the nose (the owner's call, Rush's look). Nine weapons and three power-up icons, one
GLB (`public/models/weapons/weapons.glb`, ~2.4k triangles a weapon, Draco), one 2048 x 1536 atlas and a mask
(`weapons_mask.webp`: r = paint, g = glow).

| weapon | model | animated parts |
| --- | --- | --- |
| Pea shooter | stubby blaster: a round red receiver, a glowing energy cell through a top slot and out of the back, two side cells, a short barrel with cooling rings and a flared glowing muzzle bell (sheet 4, Tripo) | `barrel` recoils, the cells flare on a shot |
| Battering ram | on the **nose**, not the roof: a plough plate with yellow / black diagonal hazard stripes, swept-back wings, amber lamps, on two rods (procedural, stripes drawn into its atlas cell) | `ram` (plate + rods) punches forward on a hit |
| Gatling gun | six-barrel rotary gun, ammo box on the left | `spin` spins up while firing, winds down |
| Grenade launcher | revolving drum between side plates, short fat barrel | `drum` turns 60° a shot, `barrel` recoils |
| Guided missile | open pod with 3 missiles side by side | `missile_0..2`: one disappears per shot (the next shot leaves from the next missile) |
| Sonic blaster | tilted dish on a mast, emitter ball at the focus | `dish` sweeps round, pulses (scale + glow) on a blast |
| Land mine | box with a rear chute, caged stack of 3 mines on top | `mine_0..2` disappear as dropped, `hatch` flips |
| Plasma cannon | barrel wrapped in glowing coils, capacitor cells | coils flicker (glow), whole gun recoils |
| Rocket launcher | an RPG like Rush's (a big tube on a post), through the pipeline (sheet 5, Tripo; was procedural): long worn tube with red panels on a yoke, flared muzzle with the warhead poking out, rear venturi, grips, a sight, two spare rockets clamped on the left; glow only on the sight lens and an ember in the venturi | `tube` kicks back along its axis; `warhead` vanishes after a shot, then slides back in (reload) |

Power-ups (pickups only): Repair (spanner), Shield (shield emblem), Invisibility (eye).

The **dropped land mine** is a model too (`landmine`, sheet 4): a squat gunmetal puck with a domed top, a yellow /
black hazard band, trigger prongs and bolts, an owner-coloured ring (mask r) round the shoulder, a lamp on top (mask
g) and six spikes (`spikes`) out of the side wall. src/view/fx/mines.ts draws it: tumbles as it falls, lands flush on
slopes (ground normal) with a squash and settle, the spikes pop out, contact shadow; the lamp ticks amber while
arming, then blinks red, faster as an enemy car closes in (1.4 Hz far, ~9 Hz at the trigger radius). Per view: a mine
that can't hurt the viewer (their own, a teammate's) shows a calm green lamp (`Fx.setViewer(i)` before each view).
Going off: the usual explosion plus a hot column straight up and dark chunks.

## In the game

- **Paint and glow**: the red zone of each model is painted with the car's zone 1 colour (the team colour), the
  glowing parts take the weapon's pickup colour (yellow gatling, green grenade...; pale blue on the black ram).
  Glow strengths (`glowK` in `RoofWeapon.update`) stay around 0.5-1 so the HDR bloom softens them without halos
  (they were 1.6-4: the RPG's and missile pod's rings, the plasma coils and the sonic dish bloomed into big halos);
  a shot or a pulse adds about 1 for a moment. Pickups 1.3 (sonic / invis 0.9).
  The car's local / rim light uniforms are shared, so the weapon is lit like its car.
- **Mounts**: no base plate. Roof weapons are cut at the greybox pad's top (weapon_build.py `CUT`, 0.145 m; 0.19 for
  the missile pod) so their origin is the bottom of the turret ring, and the game seats that ring on the body: a short
  dark cowl (src/view/weapons.ts `RoofWeapon.seat`) runs from the ring down to the body, its bottom edge raycast onto
  the surface all round, so it hugs the roof's curve. data/cars.json `mount: { at: [x, y, z], scale }` per car: x / z
  / scale chosen per car (tools/mountfit.ts `PLACE`), y = the highest point of the body under the ring
  (`node --experimental-transform-types --no-warnings tools/mountfit.ts`, dev server up; armoury.html `roof()`).
  Placement: Pip on top of its roof jet pod (as its cap), Cabbie in front of the taxi sign (behind it the barrels
  would graze the sign), Apex on the engine cover right behind the cockpit (scale 1.05), Hauler on the cab roof clear
  of the light bar, Inferno on the short cab roof behind the exposed engine, Stomper on its roof rack, Sandstorm on the
  cage's top, the rest on the roof. Sheets: runs/weapons2/mounts-chase.png (every weapon on every car, chase view),
  mounts-34.png (3/4 front). The ram goes on the nose instead: `frontMount: { at, scale }` (origin
  where the plate meets the nose), fitted by a Blender pass that keeps the plate in front of the body and the front
  tyres across its whole face, the plate about the car's width; the roof is empty while it is held. Checked from the
  front, side and above on all 13 (runs/weapons/ram-front.png).
- **Muzzles**: data/weapons.json (written by the build) has every weapon's muzzles in its own frame;
  `src/sim/mounts.ts` `muzzleLocal(model, kind, ammo)` puts one in the car's frame. The sim fires shots from there
  (world.ts `muzzle()`; only the spawn position changed, not the rules; mines still drop behind, sonic waves start
  at the car). `fire` events carry that position, so muzzle flashes line up. `RoofWeapon.muzzleWorld()` gives the
  live point for effects that follow the gun.
- **Pop**: a new weapon (pickup, drop, empty, respawn) pops in with an overshoot. **Invisible** cars hide it with
  the car. **Wrecks** fling it off, burnt and tumbling, with the wheels.
- **Pickups**: the floating model in each beam is the same weapon (parts merged into one mesh, in its own colour);
  power-ups are the three icons. `public/icons/weapons/<kind>.png` are 256 px renders for the HUD / menus.
- **Cost**: per car one material and 1-5 meshes (built lazily per weapon kind, geometry shared); pickups one mesh
  each. 4 players at 60 fps (runs/weapons/game-*).

## Pipeline (tools/weapongen.ts, tools/blender/weapon_*.py)

`weapongen` = `node --experimental-transform-types --no-warnings tools/weapongen.ts`.

1. `weapongen grey`: tools/blender/weapon_greybox.py builds every item from named, zone-coloured primitives (paint
   red, glow magenta) with pivots and muzzles, renders 4 views, and montages 3 items a sheet:
   `assets/weapons/sheet_<n>_grey.jpg`.
2. `weapongen concept <n>`: Nano Banana 3 edit at 4K redraws the sheet as finished Rush 2049-style hardware, same
   grid, paint red, glow magenta ($0.15 a sheet, 3 items).
3. `weapongen mesh <item>`: its row's front / left / back cells (+ the left mirrored as the right, except the
   one-sided gatling) to Tripo H3.5 multiview on fal ($0.40). The ram plate is
   procedural (the greybox with flat swatches; its hazard faces map planar onto crisp 45° stripes drawn into its
   cell), see `PROCEDURAL` in weapon_build.py. Sheet 4 (`weapongen grey --sheet 4`, `concept 4`) is the pea
   shooter remodel, the dropped land mine and a twin-barrel pea alternative (concept only, not meshed); sheet 5 is
   the RPG in three takes (row 1 meshed; `rocket2` / `rocket3` are concept only).
4. `blender -b --python tools/blender/weapon_build.py`: (`REBAKE`: every Tripo item) welded, cut, crumbs dropped,
   decimated as one piece with hard panel edges and face-weighted normals, fresh packed UVs and the Tripo colour
   baked onto them (768 px cells, 16 px margin, filled gutters, sRGB), as car_build.py does; the mask (half size)
   adds b = bare metal (stronger, tighter highlight in the game); fit each mesh to its greybox's bounds (so the greybox's
   pivots and muzzles land on it), give every face to the part of the nearest greybox primitive (animated parts
   come out separate with their pivots), decimate, pack the atlas and mask, export, write data/weapons.json.
5. Review with the dev server running: `armoury.html` (`?cars=&weapons=&yaw=&fire`, `?pickups`) and
   `node --experimental-transform-types --no-warnings tools/weaponshots.ts sheet|mounts|ram|rocket|anim|pickups|game|icons`
   (runs/weapons/).

Sheet 6 is the repair spanner (three takes, row 1 meshed). Spend: SPEND.md rows `weapon: ...` (7 concept sheets +
15 Tripo meshes, $7.01; budget $9.98 in weapongen.ts, and
it also stops at tools/fal.ts's $40 total). The atlas is 4 x 4 cells now (13 items).

## Projectiles (the rounds that fly)

Every weapon fires something you can read (owner, 2026-12-21: "make the weapons shoot REAL projectiles"). Numbers
in data/tuning.json `weapons` (notes in the `_` keys); the flight is in src/sim/world.ts, the look in
src/view/fx/rounds.ts (models + their effects) and src/view/fx.ts (peas, tracers, plasma, meteors).

| weapon | round | flight (sim) | look |
| --- | --- | --- | --- |
| Grenade launcher | ribbed canister, fuse light | `ball` 0.22 m under `gravity`; bounces off floors, walls and friendly cars (`bounce` into the surface, `friction` along it); a soft floor contact (< `rollSpeed`) turns into rolling (slopes pull, `rollDrag`); the next hard contact after `bounces` sets it off, so do the `fuse` and an enemy within `proximity` | tumbles in the air, rolls like a can on the floor, the fuse light blinks faster as the fuse runs down, a faint green ribbon, contact shadow |
| Rocket launcher (RPG) | the launcher's warhead round | slow (`speed` 30), locks the nearest enemy in a `lockDeg` cone at launch, homes gently (`turn` 0.9 rad/s, leads the target by `lead`) for `burn` 1.9 s; then the motor dies: no homing, `fall` gravity and `drag`, still explodes on impact | flame, glow and thick smoke while it burns (the motor sputters in its last 0.3 s), backblast puff at launch; at burnout a pop of smoke and embers, then it tumbles down trailing a dying wisp, the nozzle cooling |
| Guided missile | sleek white missile, fins, seeker tip | leaves the pod at `launch` x speed and spools up (`accel`) to 68 m/s, strong homing (`turn` 3.6), re-locks (`relockDeg`) if its target is lost, a wall stops it | long white-hot exhaust, thin smoke, seeker tip blinking in the weapon colour |
| Sonic blaster | a plasma field | the front grows as `sonicRadius` (eases out to `radius` over `grow` 0.4 s; sim and view share it), hits each car as it passes, through walls | a flattened shell of boiling noise and veins with a hot rim, arcs crawling over it, a ring sweeping the floor; faint near the camera |
| Gatling | tracers + brass | as before (spread, slight tracking) | 6 m tracer streaks; mesh shell casings ejected from the right of the breech, bouncing and settling, then shrinking away |
| Plasma cannon | energy bolt | as before (150 m/s) | a 3 m elongated core with crackling arcs, shedding sparks, light on the floor |
| Battering ram | - | as before | a hit: white flash, shock ring, a fan of sparks, chips, a ground shock |
| Pea shooter, land mines | (the weapon-visuals pass) | | |

Models: `public/models/projectiles/projectiles.glb` (per item a mesh and a `_lod1`; the casing flies as its LOD1),
one 1024 x 1280 atlas + mask (r = paint in the weapon's colour, g = glow; blinking by a per-instance glow), ~900 /
1100 / 1300 / 260 triangles (grenade, rocket, missile, casing), one instanced draw per kind (64 / 48 / 32 / 192 in
flight). Pipeline, like the weapons: `node --experimental-transform-types --no-warnings tools/projgen.ts grey`
(tools/blender/proj_greybox.py), `concept` (one NB3 sheet, 4 items x 4 views), `mesh <item> --zoom z` (Tripo H3.5;
`--zoom` crops the long thin rounds the same on every view), then `blender -b --python tools/blender/proj_build.py
-- --preview <dir>` (fit to the greybox, join, weld, decimate, sharp edges by angle, fresh padded UVs, the Tripo
texture baked onto them; LOD1 baked from LOD0). Spend: SPEND.md `proj:` rows ($1.75).

Clips: `node --experimental-transform-types --no-warnings tools/projshots.ts [weapon|all|spam]` (dev server up):
runs/projectiles/<weapon>.mp4 and <weapon>/sheet.jpg; `spam` is 4 players firing rockets / grenades / missiles /
the gatling without end, with the perf overlay. Bots: rockets lead their target inside what the motor reaches,
grenades are also banked at enemies round a corner (no sight needed, close), missiles only with a clear lane out of
the pod.

## Weapons 3 (owner playtest, 2026-12-21)

- **Aim assist** (src/sim/world.ts `aimAssist`, tuning `aim` and each weapon's `aimDeg`): at fire time only, in the
  car's frame. The enemy in front within `aimDeg` of the heading (pea 15, gatling 5, RPG 4, plasma 2.2 deg), picked
  by yaw angle then distance (`aim.tieDeg`), in sight and within `aim.range`, sets the shot's yaw (its lead point)
  and its pitch up to `aim.pitchDeg` (6) either way; with none in the yaw cone, one within `aim.pitchYawDeg` (12)
  still gets the pitch, so a gun high on a Stomper / Freighter hits a low Apex at 5-30 m and doesn't plough into the
  floor. No target: level with the car. Rounds fly straight after (no homing; the gatling keeps its slight tracking).
- **RPG**: 3 rounds a pickup. `rpgLoad(car, time, reloadSlide)` (sim, from the car's state) is the round on the tube:
  gone after a shot, a fresh one slides in over the last `reloadSlide` (0.5 s) of the refire, none when empty; the
  roof view uses it, so remote / online cars show the same, and the armoury fires it at its real refire. The pickup
  model shows the loaded launcher.
- **Guided missiles are small**: 10 a pickup, 33 damage a direct hit (3 hits kill a light frame, 4 stock and heavy),
  2 m splash with less than half a blast's shove, 0.4 s refire (ripple), 56 m/s, 2.6 rad/s homing; the lock is lost
  for good after 0.35 s behind cover or when the target gets 80 deg off the nose (a tight turn past it). The pod's
  three missiles fire in turn and each slot reloads from below while more than three remain; the last three go one
  by one. Smaller model, exhaust and explosion than the RPG's round.
- **Sonic** (Sonic 3, 2026-12-22): Rush's milky icy cyan-white sphere round the car (src/view/fx/rounds.ts: a translucent shell, nearly
  opaque at the rim, seen from outside; a pale wash over the view while the camera is inside, lighter and short for
  the shooter). The sim's blast is a sphere too: it hits below / above, knocks radially in 3D. Fired on your roof,
  side or up a wall (`sonic.rightBelow`) it rights you.
- **Gatling** slowed so it can be escaped: 0.075 -> 0.14 s refire, 115 -> 72 m/s, tracking 1.4 -> 0.6 rad/s.
- **Atomic's sonic** sits on a pylon pad (wing / kicker only) instead of the ring by the spawns, first appears at 20 s
  and returns 25 s after use (tuning `arenaPickups.atomic.sonic`).

Clips: `node --experimental-transform-types --no-warnings tools/projshots.ts weapons3` (runs/weapons3/: rpg, pea, tall,
sonicRival, sonicRight, missiles).
