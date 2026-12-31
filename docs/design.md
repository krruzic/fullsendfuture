# FULL SEND FUTURE: game design

A 2-4 player local split-screen car combat game modelled on San Francisco Rush 2049's Battle mode. Everything is
available from the start (no unlocks). No online. CPU drivers (src/sim/bot.ts) can fill seats behind an option
(off by default) and playtest arenas (`pnpm soak`). **The one difference from Rush: wings
work in battle** (in Rush 2049 the wing button fires the weapon in Battle and wings are disabled), so the arenas are
built for flying: big jumps, launch ramps, gaps, high platforms only reachable by flying, aerial routes.

Priorities (the owner's order): driving and weapons feel, then the stages, then the models, then the menus.

## Driving

Arcade physics in the spirit of Rush, fitted to measurements of the real game (docs/rush-reference.md): fast,
heavy gravity (1.2 g) with big air from speed and ramps, 2.4 g cornering at the grip limit, 2.8 g brakes, a curved
stick (small inputs barely turn), tails that come round when you brake in a turn, spins that persist in the air.
Powerslide button (handbrake), reverse by holding the brake at a stop. The car rights itself slowly from its side;
on its roof it wrecks. A hard landing on the roof wrecks it at once.

**Wings** (hold the wing button in the air): the stick spins the car up like Rush (pitch: up = nose down, roll:
left / right, plus a little yaw; hold too long and you flip, counter to stop), and, as our addition, a centred
stick levels the car toward a shallow glide and the wings give some lift, so you can glide across gaps, climb to
high decks and line up landings. Let go and they fold: you drop. They fold on landing.

## Battle rules

- First to N kills (5-50 in steps of 5, default 10); a kill is a point for whoever dealt the killing blow.
- Teams by colour (red, blue, yellow, green): pick the same colour as another player to team up (2v2, 3v1).
  No friendly fire. Team score is the sum.
- Negative points option: a car that destroys itself (rolls over, wrecks, falls out) loses a point (never below 0).
- Respawn at a random spot with the pea shooter after a short delay (2.6 s), briefly safe. The spot is drawn at the wreck and
  the camera flies there during the countdown, so you arrive knowing where you are.
- One weapon at a time. A weapon pickup is gone from its spot while someone holds it, and returns the
  moment its holder runs out, drops it (drop button), swaps it or dies (rockets and plasma 3 s later). A dark ghost keeps its place. Driving over another weapon swaps yours for it
  (full ammo; yours goes home); the same weapon from another spot reloads to full (PICKUP SWAP off: drop first).
- Each pickup glows with a coloured beam of light visible from anywhere in the arena (Rush's colours).
- Car-to-car hits damage by closing speed; the car being hit takes most of it.

### Rules and mutators (data/rules.json, src/sim/rules.ts + mutators.ts)

The defaults above are the STANDARD preset; the battle setup can change ~50 rules in five groups, alone or from a
preset. **Match:** game (Battle, Last Car Standing, King of the Hill, Juggernaut, Tag, Gun Game with its demotion rule), points to win (0: none),
time limit, lives, teams, friendly fire, negative points, knockouts (on: a wreck, fall or
hazard death within 2.5 s of an enemy's hit or shove is their kill), sudden death, respawn delay, spawn protection, handicap per seat, underdog. **Weapons:** which pickups, one
weapon only, random weapons, spawn weapon, ammo (normal / double / unlimited), pickup return, pickup swap, power-ups (off /
frenzy), damage, one-hit kills, fire rate, homing everything, ricochet, explosive rounds, blast size, minefield.
**Cars:** toughness, cars (as chosen / random / all the same), size (giant / tiny), tyre size, weight, wheel loss
(off / normal / always), wings (on / off / super), ghost cars. **Physics:** gravity (low gravity keeps tyre grip),
car speed, game speed, grip (ice / slippy / sticky), crash damage, rubber world, pinball, boost pads (off / mega).
**Chaos:** mutator roulette, meteors, the floor is lava, shrinking arena, hot potato, everyone's a ram, chain
reaction, vampire. Presets: Standard, Classic (Rush: no wings), Chaos, Snipers Only, Demolition Derby, Moon Battle,
Pinball, Instagib, Rocket Arena, Survivor, Gun Game, King of the Hill, Juggernaut, Tag, Bigfoot, Micro Machines, Kaiju, Ghost
Town, Minefield, Ice Capades, Floor Is Lava. CPU drivers play every one of them.

## Weapons (Rush's, from the manual and FAQ; numbers in data/tuning.json)

| weapon           | colour | ammo      | behaviour                                                                                                                                                                    |
| ---------------- | ------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pea shooter      | -      | unlimited | default; slow refire; 10 hits kill                                                                                                                                           |
| Gatling gun      | yellow | 100       | rapid; slight tracking; ~5 hits kill                                                                                                                                         |
| Grenade launcher | green  | 20        | lobbed; bounces off floor and walls up to 5 times; explodes near a car or on its fuse; 2 hits kill                                                                           |
| Battering ram    | black  | 5 uses    | passive: ram a car faster than it's going (closing speed over 11 m/s) and it explodes; slower hits do double crash damage                                                    |
| Guided missile   | cyan   | 3         | slowish, homes in (turn rate), one hit kills, blocked by walls                                                                                                               |
| Sonic blaster    | white  | 5         | a shock wave round you, through walls: point blank kills, damage falls off to 32 m; flips and barrel-rolls cars (with negative points that costs them a point if they wreck) |
| Land mine        | red    | 3         | dropped behind; arms in 0.8 s; an enemy driving over it is destroyed; your own car disarms it (no ammo back)                                                                 |
| Plasma cannon    | orange | 20        | fast straight shots (the FAQ: "extremely quick"; the brief said slowish: tunable), 2 hits kill                                                                               |
| Rocket launcher  | blue   | 20        | unguided, a little faster than the missile, 2 s refire, splash, 2 hits kill                                                                                                  |

Power-ups (one of each in the match; taken, one is gone for everybody, then up on another random spot: the repair after 5-15 s,
the shield and the invisibility after 90-150 s, as in Rush):

| power-up                 | effect                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------- |
| Repair (red wrench)      | full health; starts in the arena's signature jump                                       |
| Shield (blue)            | 30 s, damage x0.25                                                                      |
| Invisibility (white eye) | 30 s, unseen by the others (no lock-on, no player arrow); firing shows you for a moment |

## Cars, parts, paint (for the car select, later)

13 cars, same stats from the same parts, different shapes and handling feel: Formula 1, Rocket ZX, Magnum, Super GT,
Bruiser, 8-Ball, Venom, Crusher (pickup, nose-heavy), Euro LX, Locust LX, GX-2, Mini XS, Panther. All available.

- Engines (7): stock, 5.0L HP V6, Turbo 400, 7.0L V8, 6.5L HP V8, Turbo 500, 8.0L V10 (heavier = faster, nose-heavy).
- Transmissions (6): auto / manual x standard / sport / pro (manual: the driver shifts; Rush N64: R up, C-down down;
  ours in Controls below, mechanics in docs/decisions.md "Manual gearboxes").
- Tyres (5): stock (radials), all-terrain, slicks, off-road, pro slicks (slicks: more grip and speed on road, hopeless
  off it; off-road the reverse).
- Frames (4): stock, light alloy, standard alloy, heavy alloy (light: faster, flies further, pushed around; heavy:
  slower, less air, stronger).
- Stats shown: top speed, acceleration, handling, strength (from the parts).
- Handling setting (Rush): normal / advanced / extreme (looser and faster).
- Paint: 3 colour zones from ~16 colours, plus ~8 liveries (stripes, flames, checks, camo, number, split, chevrons,
  lightning) that fit any car, changeable before every battle. Rims: ~21-24.

Each part maps onto tuning multipliers (topSpeed, driveForce, mass, grip, hp, wing glide): a data file per part,
applied over the base car when the car select exists.

## Arenas (8, Rush's, rebuilt for wings)

Rush's eight battle arenas as the guide describes them, with what flying adds:

1. **Stadium** (Rush Battle 1): circular, small jumps round the outside, sniping platforms looking in, a hiding
   space inside. Wings: the outer jumps become launch points to the sniping platforms; a central tower top only
   reachable by air holds the repair.
2. **Melee** (Battle 2): two levels, rectangular, ramps on opposite sides, walls and hidden areas. Wings: gaps in the
   upper floor to fly across, skylights to drop through, a hidden loft above the second floor.
3. **Tundra** (Battle 3): icy, two levels, a quarter-pipe, two lakes in an open centre. Wings: the quarter-pipe
   launches you onto the upper ring; glide over the lakes (ice under them is slow to cross).
4. **Atomic** (Battle 4): circular, four ramps up to a central apex, power-ups in the centre. Wings: jump off the apex
   in any direction to reach four floating pads over the outer ring.
5. **Downtown** (Battle 5): streets in a 2 x 4 grid, a platform at the bottom road, building shells. Wings: rooftop
   routes; ramps at street ends launch you from roof to roof.
6. **Plaza** (Battle 6): industrial complex, parking lots, an underground tunnel, high places. Wings: a big drop from
   the car park roof over the tunnel mouth; gantries only reachable by flying.
7. **Road Kill** (Battle 7): the biggest, highways at twilight, three main roads and four side roads. Wings: highway
   ramps over the interchanges, long glides; elevated sections you can only reach from the air.
8. **Factory** (Battle 8): indoor, dark, two levels of tunnels, side branches, high narrow platforms. Wings: short
   hops between platforms under a ceiling, ducts to fly through.

Every arena: pickups placed so that the best weapons (sonic, missile, ram) sit where you have to commit; the repair
somewhere hard (often by air); spawn points spread so a respawn is never in someone's sights.

The **test arena** (phase 1, src/sim/arenas/test.ts) is a greybox with every kind of piece: the launch kicker over a
12 m trench, a 14 m high deck only reachable with wings (repair on top), tabletops in three sizes, a quarter-pipe,
speed humps, an ice sheet, a two-level deck with a tunnel under it, sniping towers, cover walls, all 8 weapons and 3
power-ups.

## Tags (named drivers)

Like Heroes in a Hurry: each player can drive as a **tag** (a saved name) or a guest. On the car select a seat picks
its tag ("who's driving?": saved tags, NEW TAG with an on-screen keyboard, GUEST); the tag brings its last car,
parts, paint, livery, rims and team colour. Tag names show on the HUD, the kill feed, the loading card and the
results. Every finished match adds to each tag's lifetime stats: matches, wins, kills, deaths, K/D, self-wrecks,
points, longest kill streak, airtime and wing time, distance, wheels lost, favourite car / arena / weapon, kills,
shots, hits and accuracy per weapon, the best match, and head-to-head records against the other tags. RECORDS on
the main menu shows them (and renames, deletes, exports and imports tags). Bots never have tags; a match with no
tagged human isn't recorded.

## Controls

Pads drive by position: the same button in the same place on every one. Menus go by label (A confirms, B backs).

|                                                     | GameCube (adapter, NSO)  | Xbox (Switch Pro and Pro 2; PlayStation) | Keyboard 1      | Keyboard 2        |
| --------------------------------------------------- | ------------------------ | ---------------------------------------- | --------------- | ----------------- |
| gas                                                 | R (analog)               | RT (ZR; R2), analog where it is          | W               | Up                |
| brake / reverse                                     | L (analog)               | LT (ZL; L2)                              | S               | Down              |
| steer; pitch / roll with wings                      | stick                    | left stick                               | A D (W S pitch) | arrows            |
| boost                                               | A                        | A (B; cross)                             | C               | M                 |
| wings (hold, in the air)                            | X                        | B (A; circle)                            | Space           | Right Shift       |
| fire                                                | B                        | X or RB (Y or R; square or R1)           | F / J           | .                 |
| powerslide (the same button on pads: on the ground) | X                        | B (A; circle)                            | Left Shift      | /                 |
| look back                                           | Y                        | Y (X; triangle)                          | E               | ,                 |
| drop weapon                                         | Z (NSO: ZL too)          | LB (L; L1)                               | R               | ;                 |
| shift up / down (manual box)                        | C-stick up / down, d-pad | right stick flick up / down, d-pad       | Q / Z           | ' / L (Num 8 / 2) |
| pause                                               | Start                    | Menu (+; Options)                        | Esc             | Enter             |
