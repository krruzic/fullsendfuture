# The broadcast round the battle

2026-12-28. Three scenes, each one full-screen picture whatever the split, any button skips: the opening, the instant replay, the winner.
`src/ui/scenes.ts` runs them; `src/ui/scenes.css` is the look (phone sizes at the end of `phone.css`).

| scene | when | how long |
|---|---|---|
| opening | after the loading card, before the first tick | 3.8 s, two camera moves; SHORT 2 s, one move. None on a rematch; short when the arena was just played |
| replay | 0.9 s after the win, if a kill decided it | to 4.75 s: 1.5 s of battle, down to 0.28 speed, held 0.13 s after the hit |
| winner | 4.75 s after the win (1.7 s without a replay) | to the results, 7 s after the win as ever (offline without a replay: 2.8 s, so the results come sooner) |

- **Automation** (`navigator.webdriver`) gets none of it, so marathon, smoke and the rest drive matches as before. `?scenes` turns it on there, `?scenes=0` off anywhere.
  A guest under automation still shows an opening the host's spec asks for.
- The hit feedback (src/app/feel.ts) lets go of its held picture and its shake when a scene cuts in (`Game.cut`), and nothing is felt while one is on.
- **MOBILE and LOW**: one move in the opening, a third of the paper and fireworks.
- **GAME SPEED** runs the 7 s faster too: under 6.25 real seconds no replay, under 3.2 no winner's moment.

## The opening

`OPENINGS` in `src/view/sceneCams.ts`: per arena a wide move, then one on its landmark (from, to, looking from, to, lens). test/scenes.ts checks they stay out of walls: after moving scenery, run it.
Offline the battle's loop waits (`Scene.hold`) and the day runs up to its starting hour. The announcer's `open` line is said here instead of on the loading card when the opening is 3 s or more.

**Online** (`src/app/introGate.ts`): the host's option goes into the battle's spec as `intro=<ticks>`. The lockstep starts as ever; for that many ticks no machine steps its World, and a rejoin's replay drops the same ones. A skip
is a command (both shifts at once), so the opening ends on the same tick for everybody. World ticks and hashes are what they are without it.

## The replay

`src/view/tape.ts` copies what the views read of the World after every tick (cars, shots, mines, waves, pickups, lifts, the rules' state, the events) into a ring of 300 ticks (5 s) whose objects are used again, the same ring
match after match. Measured in node on this machine: 0.07 ms a tick. Not re-simulated: a second World would need every private corner of the rules engine copied, and online the real one has to run on meanwhile.

To show a moment, the copy stands in the World's place for the length of one drawn frame (`dress()`, undone in a `finally`), between its ticks; cars, effects, lights and sound draw it as they draw a battle. The World is stepped
before that in the frame, never during it. test/scenes.ts plays a battle with and without all this and compares hashes, and looks for anything the copy shares with the battle: **a new nested object on a car, a shot or a body needs
a line in tape.ts**, and that test says so.

Cameras (`replayCam`): behind the round (rocket, missile, plasma, grenade that flew 0.4 s or more), past the victim toward the killer (gatling, pea, ram, crash), else a long lens at the trackside; each tested for a clear view,
the next one taken when it has none, and a chase camera when nothing has.

## The winner

A low orbit from the side with the most room; `src/view/fx/party.ts` has each arena's paper, fireworks or fountain. If a stray shot wrecks the winner after the win, its last whole moment is taken from the tape.
The announcer's `win` call waits 2.3 s when there is a replay (`Announcer.later`): it falls on the held picture. A skip brings it forward.
