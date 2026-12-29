# The broadcast round the battle

2026-12-28. Three scenes, each one full-screen picture whatever the split, any button skips: the opening, the instant replay, the winner.
`src/ui/scenes.ts` runs them; `src/ui/scenes.css` is the look (phone sizes at the end of `phone.css`).

| scene | when | how long |
|---|---|---|
| opening | after the loading card, before the first tick | 3.8 s, two camera moves; SHORT 2 s, one move. None on a rematch; short when the arena was just played |
| replay | 0.9 s after the win, if a kill decided it | 5.4 to 5.7 s: 1.5 s of battle before the hit (up to 2.5, to see the shot fired), 0.28 speed through it, 2 s after it back at full speed |
| winner | after the replay (1.7 s after the win without one) | 2.4 s, then the results: 8.7 to 9 s after the win, online always 9 (without a kill: 7 online, 4.5 offline) |

- **Automation** (`navigator.webdriver`) gets none of it, so marathon, smoke and the rest drive matches as before. `?scenes` turns it on there, `?scenes=0` off anywhere.
  A guest under automation still shows an opening the host's spec asks for.
- The hit feedback (src/app/feel.ts) lets go of its held picture and its shake when a scene cuts in (`Game.cut`), and nothing is felt while one is on.
- **MOBILE and LOW**: one move in the opening, a third of the paper and fireworks.
- **After a win by a kill the battle runs on 9 s** (`AFTER_KILL`, in ticks, whatever GAME SPEED), not 7. Online it is the host's word in the spec (`after=540`), and whether a kill decided it is the World's: the same tick on
  every machine. A driven page doesn't ask for it: 7 s as ever, and a guest with scenes in such a room gets a replay with a short aftermath.
- Without a kill GAME SPEED still runs the 7 s: under 3.2 real seconds no winner's moment.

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

After the hit (`Aftermath`): the camera goes on with the wreck itself (view-only physics, `carViews.views[i].root`) and further out; at the trackside it pans and widens. Behind a round it would look through the fireball's smoke, so
0.24 s of battle later it cuts to the side, once; the same when a wall hides the wreck. The victim stays a wreck to the end even with a short RESPAWN DELAY. Marks and pieces are taken back at the cut and laid again as it
plays (docs/handoff/battlemarks.md). The battle's own slow blast (feel2.md) is over by the cut at 0.9 s, and `Game.cut` lets go of what is left of it.

## The winner

A low orbit from the side with the most room; `src/view/fx/party.ts` has each arena's paper, fireworks or fountain. If a stray shot wrecks the winner after the win, its last whole moment is taken from the tape.
The announcer's `win` call waits for the replay's hit (`Announcer.later`). A skip brings it forward.
