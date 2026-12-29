# rush-pickups: how Rush 2049 places its weapons, and ours after it

Owner of this note: weapon and power-up placement on all nine arenas (`src/sim/arenas/battle.ts` / `hirise.ts`: the
`weapons` and `powerSpots` lists; `arenaPickups` in data/tuning.json). The earlier pass and its rules: pickups.md.

## Where the original's data comes from

- **Positions, floors and start points: read from the owner's own cartridge image**, all eight battle arenas. The file
  layout is documented by the [nviewer format notes](https://dsll32.github.io/nviewer/wiki/SAN_FRANCISCO_RUSH_2049.html);
  a script of ours unpacks an arena's placement list, collision floor and start nodes and plots them. First-hand: the
  plots close into sensible floors with every pickup resting on one, and match the stills of the eight arenas.
- **Ammo: read from the cartridge image too.**
- **Return times: from the game's own machine code** (2026-12-28: the constants 5 / 10, 90 / 60 and 15 / 45 s stand in the
  pickup routines), so first-hand. **What happens around them, and damage: from the notes and C of a public decompilation**
  ([endtwist/san-francisco-rush-2049-decomp](https://github.com/endtwist/san-francisco-rush-2049-decomp)), read for
  behaviour only. Not checked in a running game.
- _Corrected 2026-12-28:_ the first version of this note called the third power-up "armour", after the decompilation. It is
  the invisibility: its record carries the INVS icon and it fades the car. The damage cut (x 0.2) belongs to the shield.
- **Read off the plans by us, not measured:** sightlines and which way people drive.
- The script, the plots and the tables stay in `~/Projects/ref/rush-maps`, outside this repository. Below are only our
  own words, rounded distances and sketches.

## The rules around a pickup in the original

| what                 | the original                                                                                                              | ours                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| weapons              | eight kinds, exactly one spot each, fixed                                                                                 | the same                                                            |
| coming back          | hidden while anybody holds that weapon; back **at once** when nobody does (spent, dropped, wrecked). No timer             | the same since 2026-12-28; rocket and plasma 3 s, some spots longer |
| ammo                 | cannon 20, gatling 100, grenade 20, mine 3, missile 3, ram 5, rocket 20, sonic 5                                          | rocket 3, plasma 5, ...                                             |
| one-hit kills        | missile, mine, a grenade's direct hit, the sonic close up. The rocket takes two hits                                      | rocket, plasma                                                      |
| power-up spots       | 6 to 9 an arena, shared by three things; never the same spot twice running for the same thing                             | 4 to 6, three things                                                |
| repair               | full health. First after 5-15 s, then 5-15 s after it is taken, at a random free spot                                     | the same since 2026-12-28                                           |
| shield, invisibility | first after 15-60 s (one of the two 45 s later still), then 90-150 s after it is taken, random free spot; each lasts 30 s | the same since 2026-12-28                                           |
| start points         | four                                                                                                                      | eight, and eight more to respawn at                                 |

So the original has no clock against farming a weapon. What it has is: one of each in the world, and where it lies.

## Arena by arena

Sketches, not to scale, north up as the original's map has it. Capitals: `R` rocket, `M` missile, `S` sonic, `C` cannon,
`G` gatling, `N` grenade, `I` mine, `B` ram, `+` a power-up spot, `^` a start, `=` raised ground.

**Battle 1** (our Stadium), a flat oval, about 350 x 245 m, one long block across the middle.

```
      +     N     +          M  inside the hollow block in the middle: the four starts surround it, about 45 m each,
   G      ==B==                 and all four have to come in by its ends
 +  +  I [ ^M^ ] =+= S +     R  on top of the block's south arm, 3.5 m up its ramp: the only raised weapon
          [^ ^]              S  behind the gantry at the east end, on the way to nothing else
          ==R==     C        the rest, and eight power-up spots, round the wall
      +           +
```

**Battle 2** (Melee), a hall round a row of pits, a gallery along the west and north walls.

```
        [ + C ]              C  the annexe behind the north wall, a dead end
   ======  I  ======N=       S  on the west gallery, 8 m up; R on the floor right under it, against the wall
   =  ^           ^   +      M  on a raised tray at the east wall, up its own ramp
 S=R + o   B   o +    M      N  the gallery's far corner, the end of the longest climb
   =  ^           ^          B  on the narrow floor between the pits
        ===G===              G  the south stand, 5 m up
```

**Battle 3** (Tundra), long and mirrored: a river of ice, a ledge at each end, high side walks.

```
        R                    R / M  the north end: the rocket on the floor under the ledge's lip, the missile on the
      ==M==                         ledge 7 m above it. C / N the same at the south end. 135 m from the nearest start,
 +=^    B    ^=+                    280 from the farthest: the far ends are for the big guns
 = + G  +  S + =             B / I  on the islands between the ramps, in the jump line
 +=^    I    ^=+             S / G  in the middle bridge's two halls
      ==N==                  +      on the high side walks: four of the seven
        C
```

**Battle 4** (Atomic), a flat clover with a crossed ramp in the middle. The simple one: no weapon is gated at all.

```
 ^C    +    B^               one weapon in front of each start (5-17 m), one in each angle of the cross
     R   N                   (about 110 m from any start)
 +     +     +               +  on top of the cross, 8.5 m up: the one thing worth a climb, and under it another
     G   I
 ^S    +    M^
```

**Battle 5** (Downtown), three terraces.

```
 =+       I      ^ |         M  on the loft over the west yard, 8 m up; a power-up lies right under it
 =   ^  | +        |         R  in the bottom street under the footbridges: low, walled, watched from both sides
 =M(+)  |          S         S / C  the top terrace, 21 m over the bottom one, over 100 m from any start
 =    R | ^==+  +            +  four of nine on the bridge roofs, 23 m up: the highest things in the arena
 =    ^ | N==+  + C          N / I  the middle terrace
      B |
      +
```

**Battle 6** (Plaza), a raised round square over a tunnel cross, buildings in three corners.

```
   N        |                R  **the roof in the south-west corner, 23 m up: the highest floor there is.** Only the ram
  ^    ^  ___                   and a power-up share the building, 14 m below
 =+[S] ==| C |               S  in the short passage under a bridge, a power-up on the bridge
   ^  (=+=)                  M  out on the curve of the south-east wall, 80 m from the nearest start, nothing near it
  G== I ==+   ^              N  the far end of the north-west yard, a dead end
 ==B=   ^                    C  alone on the raised terrace in the east
 ==R+        M               I / G  in and over the tunnel crossing: the busiest place gets the weak ones
```

**Battle 7** (Road Kill), a street grid whose south half is a storey higher.

```
  I   ^  +  ^   B            S / G / I / B  the four corners, 60-80 m from a start, along the straight between them
       ==M==                 M  on the plateau in the middle of the low half, 9 m up
    N   |  + |               R  in the sunken court of the high half: down into it, up out of it,
        |  C |                  everybody on the rim over you
 =+==============+=          C  under the block with the power-up on it
 =====+= R =======
 =S===^==+==^====G=
```

**Battle 8** (Dungeon), a vault on two floors with galleries.

```
 =S+                  +      R  on top of the tomb in the middle, 12.5 m over the cannon
 =B      ______     ^        S  the north-west gallery, 16 m up, the ram under it
 = ^     [R/C]               M  the west gallery, 16 m up, open side to the hall
 =M +               I        +  four on the floors, two on galleries, one on a pillar 20 m up
 =  + ^
 =+    +        N^
 = G                +
```

## What it comes to

1. **Raised, but not always.** Of the 24 spots of the three big ones (rocket, missile, sonic) 13 are 2.5 m or more over
   the lowest start; of the 32 of the four common ones (gatling, grenade, mine, ram) 10 are. The highest drivable floor of
   an arena tends to carry one big weapon, or a power-up,.
2. **You go there for it.** Big weapons sit where the road ends or bends away: an annexe, a ledge, a court, a roof corner,
   a passage. The crossings and the middle of the floor have the mine, the ram, the gatling, or a power-up.
3. **Far from the start and far from each other.** The nearest start is 75-100 m from the typical big weapon (3-4 s flat
   out, straight), the next weapon typically 80 m. The exception is Battle 4, where four weapons lie in front of the starts.
4. **Stacked, when they are close.** Six pairs share a place on plan, always 7-14 m apart in height, the bigger one
   usually on top: you choose one by the way you came. (Our rule is one thing per place; it is ours, not Rush's.)
5. **The holder is the timer.** One of each, gone while held, back at once. Farming needs you to be on the spot when you
   are spent, so a spot you are thrown off, or have to climb back to, is enough.
6. **Power-ups are spread wide and random.** Twice as many spots as things, over half of them raised, a shield about every
   two minutes: they pull people out of a loop instead of rewarding one.

Read off the plans, not measured: most raised spots have an open side to a bigger floor below, so whoever fetches it is seen,
and has to slow down where he is seen.

## Our arenas against that

Measured with `tools/pickuploop.ts` (a CPU driver alone, that spot the only pickup): seconds from the eight start spawns
(median), and the **loop**: collect, throw it away at once, seconds until it is collected again (3 s of that is the return).
Firing the shots comes on top. A person is quicker than the CPU, so read it as a comparison.

The finding: **on open floor every spot loops in about 6 s**, whatever lies round it: 3 s of return and a turn on the spot.
Only a spot you are carried off (a deck, a stack, a jump) costs more, 12 s and up. Distance from the spawns does nothing
against farming.

Worst first (rocket and plasma):

| arena     | weapon | was at                             | spawns s   | loop s | fault                                                      |
| --------- | ------ | ---------------------------------- | ---------- | ------ | ---------------------------------------------------------- |
| Plaza     | rocket | middle of the deck's north lane    | 5          | 6.2    | on the fastest line in the arena, the shortest way for all |
| Stadium   | plasma | infield, foot of the bunker's ramp | 5          | 6.2    | flat open floor in the middle                              |
| Downtown  | plasma | top of the middle street           | 7          | 7.2    | on the main way down                                       |
| Tundra    | plasma | north bank                         | 8          | 6.0    | on the bank's lap                                          |
| Plaza     | plasma | north-east lot                     | 8          | 6.2    | a corner, but flat and wide                                |
| Atomic    | rocket | the apex                           | 9          | 6.3    | every bridge leads to it                                   |
| Dungeon   | plasma | the bridge's south half            | 9          | 7.2    | on the bridge everybody drives                             |
| Road Kill | plasma | lane behind the east ramps         | 10         | 6.6    | out of the way, and nobody sees you circle there           |
| Melee     | plasma | the gantry                         | 4 (2 of 8) | 6.5    | the CPU drivers hardly ever got there                      |
| HIRISE    | plasma | P3 east                            | 17         | 6.0    | far, but flat                                              |
| HIRISE    | rocket | the roof, south-east               | 16         | 7.4    | far, but flat                                              |

Already right: the rocket on Stadium's south deck (14 s), Melee's north mezzanine (16), Tundra's landing hill (27), Downtown's
west roof (13), Road Kill's warehouse roof (16) and Dungeon's gallery corner (15); the plasma on Atomic's bridge ramp (14).

## What moved (2026-12-28)

Position first: a one-shot weapon goes where collecting it carries you off or costs a climb. Everything is a swap or takes
over a power-up's place, so each arena still has one of each and one thing per place. **Pickup and respawn positions are sim
data: old and new builds desync online.**

| arena     | weapon  | old place -> new place                                    | spawns s | loop s      | CPU, from 8 spawns |
| --------- | ------- | --------------------------------------------------------- | -------- | ----------- | ------------------ |
| Plaza     | rocket  | deck's north lane -> far end of the canopy, by boost ramp | 5 -> 16  | 6.2 -> 16.5 | 8 -> 7             |
| Plaza     | plasma  | north-east lot -> car park roof, at the dive's run-up     | 8 -> 36  | 6.2 -> 18.9 | 8 -> 7             |
| Plaza     | missile | car park roof -> north-east lot                           | 21 -> 8  | 6.8 -> 6.2  | 8 -> 8             |
| Stadium   | plasma  | infield -> west deck                                      | 5 -> 11  | 6.2 -> 13.0 | 8 -> 8             |
| Melee     | plasma  | gantry -> top of the container stack                      | 4 -> 8   | 6.5 -> 29.6 | 2 -> 6             |
| Melee     | ram     | container stack -> gantry                                 |          |             | 6 -> 2             |
| Tundra    | plasma  | north bank -> the ice arch                                | 8 -> 14  | 6.0 -> 15.8 | 8 -> 7             |
| Atomic    | rocket  | apex -> the south-west pad (one ramp up)                  | 9 -> 10  | 6.3 -> 12.6 | 7 -> 8             |
| Atomic    | ram     | that pad -> south bridge ramp; gatling from there -> apex |          |             |                    |
| Downtown  | plasma  | top of the middle street -> the garage's lift tower       | 7 -> 14  | 7.2 -> 18.5 | 8 -> 8             |
| Road Kill | plasma  | east wall lane -> viaduct, **12 s to come back**          | 10 -> 13 | 6.6 -> 30.0 | 8 -> 8             |
| Road Kill | missile | viaduct -> east wall lane                                 | 13 -> 10 | 5.4 -> 6.6  | 8 -> 8             |
| Dungeon   | plasma  | bridge's south half -> gallery, north-west corner         | 9 -> 10  | 7.2 -> 16.6 | 8 -> 8             |
| HIRISE    | rocket  | stays (roof), **12 s to come back**                       | 16       | 7.4 -> 16.9 | 8                  |
| HIRISE    | plasma  | stays (P3 east), **12 s to come back**                    | 17       | 6.0 -> 19.3 | 8                  |

- Power-up spots took the places left: Plaza's canopy -> the middle of the deck (the repair starts there: a fight over a
  repair, not over a rocket), Stadium's west deck -> the east infield, Tundra's arch -> the north bank, Downtown's lift tower
  -> the top of the middle street, Dungeon's gallery corner -> the bridge.
- Two of Plaza's respawn points moved off the canopy and the car park's roof: you would have come back beside the rocket or the plasma.
- **The clock** (`arenaPickups`, 12 s) only where no reachable spot would do: every HIRISE deck is flat floor (six places tried,
  all about 6 s or out of the CPU's reach; the cradle, the obvious one, is reached by no CPU driver), and on Road Kill the viaduct
  has room to turn. The flyover would have been the place, but the owner wants one thing up there.
- Tried and dropped: Dungeon's plasma on the chasm's stone (never taken in 48 bot-minutes), Road Kill's in the flyover's gap
  (1 of 8), HIRISE's rocket on the cradle (0 of 8), Tundra's plasma on the tower (4 of 8, and a 6 s loop).
- Left alone: sonic everywhere (short range), the common weapons, ammo.

CPU matches (four drivers, 48 bot-minutes an arena, before -> after; one set of seeds, so +-10% is noise; Tundra after: on its
new river):

| arena     | kills a bot-minute | driving unarmed | rocket taken / kills | plasma taken / kills |
| --------- | ------------------ | --------------- | -------------------- | -------------------- |
| Stadium   | 2.56 -> 2.15       | 31 -> 30%       | 4 / 4 -> 7 / 7       | 30 / 23 -> 11 / 13   |
| Melee     | 2.42 -> 2.40       | 31 -> 36%       | 14 / 18 -> 18 / 12   | 20 / 11 -> 12 / 14   |
| Tundra    | 1.92 -> 1.98       | 34 -> 39%       | 8 / 5 -> 8 / 9       | 21 / 21 -> 13 / 7    |
| Atomic    | 2.38 -> 2.10       | 39 -> 41%       | 17 / 18 -> 9 / 11    | 21 / 15 -> 23 / 15   |
| Downtown  | 2.29 -> 2.52       | 26 -> 29%       | 6 / 3 -> 11 / 14     | 23 / 10 -> 10 / 2    |
| Plaza     | 2.25 -> 2.06       | 33 -> 36%       | 29 / 42 -> 6 / 6     | 18 / 15 -> 5 / 3     |
| Road Kill | 2.35 -> 2.27       | 36 -> 38%       | 13 / 12 -> 14 / 11   | 15 / 19 -> 5 / 1     |
| Dungeon   | 2.50 -> 2.69       | 31 -> 38%       | 16 / 17 -> 15 / 22   | 25 / 4 -> 12 / 4     |
| HIRISE    | 1.69 -> 1.50       | 26 -> 26%       | 14 / 15 -> 13 / 13   | 12 / 9 -> 10 / 8     |

Known: the CPU drivers turn in too early at the foot of Melee's south wall ramp and seldom get onto the south mezzanine and the
gantry (missile, ram); older than this change, a fault of the driver, not of the ramp's place. Atomic's sonic and missile pads and Dungeon's ram
stone are out of their reach as before. Not tried by people yet: whether Plaza's rocket is now too much trouble.

## The rules since 2026-12-28 (the owner: "the shield and invis and repair timers like in Rush 2049")

**Weapons.** Ours already emptied a spot while its weapon was held; only the 3 s wait after it differed. Now it is back at once when
the weapon is used up, dropped, swapped or its holder is wrecked. `arenaPickups` adds: rocket and plasma 3 s everywhere (`any`), 12 s
on HIRISE and for Road Kill's plasma, Atomic's sonic 25 s. A car has to get 6 m away (`pickupLeave`) before it can take the weapon it
let go of there: dropping one with a single round left on its own spot would be a free reload. The empty spot shows the weapon as a
black ghost over a faint ring.

| rule                      | what it does                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| RANDOM WEAPONS            | empty while its weapon is held, then deals another; two of a kind can be out, as before  |
| ONE WEAPON ONLY           | every spot its own: empty while its own weapon is held                                   |
| SPAWN WITH, start weapons | a weapon you were given came from no spot and empties none                               |
| Gun Game                  | no spots, no drop, as before                                                             |
| switched-off weapons      | no spot, no ghost                                                                        |
| PICKUP RETURN             | extra seconds on top of "at once" (default 0, was 3); the longer waits above still count |

**Power-ups.** One of each in the match. The times are Rush's own (`powerups` in data/tuning.json), counted from the moment it is
taken, for everybody. They move, as Rush's do, to a random free spot, never the one just used. At the CPU drivers' rate a match to
10 kills runs a few minutes: about two shields and two invisibilities, which is what makes them worth a fight, so the numbers stand
unshortened. Rush shows nothing on an empty spot; ours closes a faint ring in on the coming one for the last 5 s. FRENZY: all up at
the start, 2 s to come back. A repair is full health and all wheels, with no other limit in Rush or here.

**Can every power-up spot be had without wings?** (three weights of car, wings shut)

| spot                        | before               | now                                                                                   |
| --------------------------- | -------------------- | ------------------------------------------------------------------------------------- |
| Dungeon, high beam          | wings only           | gone: the repair hangs in the bridge's break; 108 of 108 crossings take it, both ways |
| Road Kill, catwalk          | wings only           | gone: it hangs in the flyover's gap, on the line of every jump across                 |
| Atomic, north-east pad      | the kicker, at speed | the same, with a wider reach (4 m)                                                    |
| HIRISE, cradle              | a slow roll          | the same, wider (4 m): off the roof's edge under about 14 m/s; the tip says so        |
| Melee, gantry gap           | the jump             | the same, wider (3.6 m)                                                               |
| Stadium's hoop and the rest | a line or a road     | unchanged                                                                             |

The beam and the catwalk keep their empty plinths: taking them out would cost two bakes. CPU drivers have run-ups for Dungeon's, Road
Kill's, Melee's and Atomic's (botHints.ts) and no longer swap between the two ends of a run half way along it (an older bug). HIRISE's
cradle they only get by luck.
