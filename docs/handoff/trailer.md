# The launch trailer (tools/trailer/)

Two cuts. **v1** (1:02, no voice, with two 17.8 s cut-downs; `tools/trailer/v1/`, its own copy of the shot list, edit, graphics and sound) and
**v2** (1:29, the commentator; one folder up), described first. Rig and render script are shared. Films: runs/trailer/v1 and v2.

**Both were shot again on 2026-12-29** in the game of e8f9df0; the films before that, their takes and work files are in `old-2026-12-27/` and
`old-2026-12-28/` beside them. Edits, timings, music and voice are unchanged. What had to change:

- Plaza is staged anew: over the lawn, under the vines, four cars past the armillary (the old camera looked along an empty deck).
- The hoop run is at night, seen from lower, so the stands and a video screen are behind the car (the screen says THROUGH THE HOOP! by itself).
- Cars that wait stand on the handbrake: the brake alone backs them away now. Idle cars go to the spawns farthest from the shot
  (`Ctx.park`), after they turned up in the background. The Dungeon's camera is lower: beams were in the way.
- The four-way split slides in over the shot before it, not over black. A few shots came down in brightness.
- `director.ts` sends its staged events through `Game.show`, and steps the ooze: anything new that Game.step or Game.advance updates must be there too.

## v2: a title fight

One night on FSF LIVE, played straight. The champion (the 88: Vortex, ZAPRA GT) and the crank's Pip (THEY KNOW) run through it: side by side
on the grid, first and last in the roll-call, the Pip makes the jump, gets rid of the bomb, lays the mine, and meets the champion head on.

| time   | picture                                                | line (loud in capitals)                                  | its beat                   |
| ------ | ------------------------------------------------------ | -------------------------------------------------------- | -------------------------- |
| 0:00   | the Couchbox ident, from the game's own page           |                                                          |                            |
| 0:02.6 | signal lock; Downtown, Tundra                          |                                                          |                            |
| 0:06.8 | the grid under floodlights; the 88; the Pip            | t01 "Saturday night. And the title is on the line." 7.04 | with the grid              |
| 0:12   | title                                                  |                                                          |                            |
| 0:15.2 | six venues                                             |                                                          |                            |
| 0:24.8 | four cars two by two past the PULSE station, very tidy | t06 "Good clean racing, this." 28.24                     | while it is true           |
| 0:31.2 | all four go up inside a second                         | "MOSTLY!" 32.01                                          | the fourth, 31.95          |
| 0:34.4 | thirteen drivers; 52 liveries                          |                                                          |                            |
| 0:44   | the Pip, roof to roof over Union Square                | t03 "That's not enough speed." 44.20                     | the ramp                   |
| 0:49.2 | it lands                                               | "THAT'S ENOUGH SPEED!" 49.24                             | wheels down, 49.20         |
| 0:51.6 | the bomb on the 88, the clock large                    | t04 "Loads of time. Loads of" 54.10                      | cut off by the bomb, 56.40 |
| 0:56.4 | weapons                                                |                                                          |                            |
| 1:01.4 | the Pip leaves a mine; it arms; the newlyweds come     | t05 "WATCH OUT FOR" cut at 63.63                         | the blast, 63.60           |
| 1:03.6 | the wreck turning over                                 | "Mines." 64.56                                           |                            |
| 1:06   | ram, lava, four-way split, ring, respawn               |                                                          |                            |
| 1:11.2 | the 88 and the Pip, nose to nose                       | t08 "This is for the title." 72.28                       | the 88's face              |
| 1:17.6 | they meet; the Pip drives out through the fire         | "THAT'S THE TITLE!" 78.16                                | the hit, 77.60             |
| 1:21   | end card                                               | t07 "Full Send Future. Same again Saturday." 82.04       |                            |
| 1:25.6 | the van (no voice)                                     |                                                          |                            |

About 20 seconds of voice in 89. Dropped from the earlier set: "No chance / Fair enough" and "Too high / That's perfect" (one jump line is enough, and
"not enough speed" is a doubt the picture can answer), "All calm out there now / Nearly" (the van is funnier with nobody talking).

### The voice

- Each line is a clip: `tools/trailer/voice/<id>[.before|.after].flac` (AI takes, ElevenLabs v4; every take's prompt is in `voice.json`). `say` in `edl.ts`
  places them: `at` a beat, or `to` a beat it must end on, or tied to an event in a take; `cut` is where he is cut off.
- **The owner's own takes:** `pnpm announcer:record` (trailer lines, t01 to t08; t02 is gone), `pnpm announcer:convert --go`, then
  `render.ts --voice=owner --mix --small`: only the sound is made again, under the same picture. A line he hasn't recorded keeps the AI's. Lengths may
  differ: silence at the ends is trimmed, "WATCH OUT FOR" is laid to be cut off by the blast, and a line that runs into the next one is reported.
  To move a line or give it more picture, change its `at` or the cuts round it in `edl.ts` and render without `--mix`.
- No echo or room on him, on purpose (docs/handoff/announcer.md, "underwatery"). Music and effects make room under him.

### Commands (from any worktree; runs/ is the main tree's)

    node --experimental-transform-types tools/trailer/render.ts --all --master --small     # v2 from nothing
    node --experimental-transform-types tools/trailer/render.ts --voice=owner --mix --small # v2, new voice, same picture
    node --experimental-transform-types tools/trailer/render.ts --cut=v1 --all --master --small   # v1 and its cut-downs from nothing

`--small`: `<film>-under50mb-1080p30.mp4`: 1080p, 30 frames (each the mean of two), x264 two-pass veryslow, AAC 160k; `--fps=60` for 60. What gives is grain and
fine ground texture in the static and the fireballs. Stems (`stems/`: music, effects, voice) add up to the mix before its limiter.

---

Everything below is v1's, and still true of v2 where it isn't said above.

2026-12-27. About a minute, 1080p60, cut to its own score. Everything in the picture is the game's own engine, type and brands.

## Treatment

**The feed comes up five seconds before air.** A channel finds its signal over three arenas at dusk, a small ON AIR clock runs
down to nothing, and on zero the music drops and the network's logo is built out of timing-tower bars. From there it behaves
like a sports open that loses its composure: venues, drivers, one held breath, then a highlights reel that gets faster until
it stops dead on the end card. Then the feed comes back when it shouldn't.

What the study said (vidinspo/, looked at for pacing only; nothing in it is used or copied):

- Three of the four use under ten words before the address. Type is one or two huge condensed words, never a sentence.
- Cuts hide in movement: the camera leaves one picture fast and arrives in the next at the same speed.
- The long one holds eight seconds a shot for its first third, then goes to two cuts a second after the drop. The slow part pays
  for the fast part.
- They all end on a still card with the address alone, and one more joke or a loop after it.

From racing television and racing games in general: the driver roll-call on one repeated camera move; the timing tower and lower
third as rhythm, not information; a slow-motion hang before the last act; impacts that stop the picture for a few frames; a
button after the end card.

## Score

`tools/trailer/audio/score.mp3`: made for this with **Eleven Music v2.5** on fal (`elevenlabs/music/v2.5`, 2026-12-28, $0.60), from the
section plan in `tools/trailer/music.json`. Instrumental electronic rock, exactly 150 BPM: a beat is 24 frames, a bar 96. The
cut starts two bars in. Bars below are of the cut. Two Lyria 3.5 takes ($0.10 each) were the runners-up: weaker endings.
Lyria 4 is out at Google but was not on fal. Judged by ear through tools/audio/judge.ts and by numbers with
`tools/trailer/listen.py`. No resemblance to a known theme was reported.

**Licence.** fal lists the model for commercial use, and claims no rights in what it makes. ElevenLabs' Music Terms (9 October 2026) allow "all online and offline commercial use" on its self-serve plans **except film, TV, radio and Studio Games**. A trailer
on the web, on social media, on a store page or as an online ad is inside that. Broadcast television, cinema or radio is not
without an enterprise licence, nor is putting the track in the game itself once the game earns more than their Indie Game
limit ($500,000). Which plan's terms bind a track bought through fal is not spelled out by either: worth one question to fal before paid
advertising. Purely generated music may also not be protectable by copyright.

## Structure (150 BPM, 60 fps)

| time      | beats   | music            | picture                                                                                         |
| --------- | ------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| 0:00-0:09 | 0-24    | ticking, a riser | COLD OPEN: signal lock; Downtown into neon, Tundra's aurora, the Stadium's lights; lamps        |
| 0:09-0:12 | 24-32   | drop             | TITLE: four cars at the lens, the logo out of timing bars                                       |
| 0:12-0:22 | 32-56   | groove           | VENUES: HIRISE, Road Kill, Atomic's bowl, Plaza, Melee, Dungeon, a slate each                   |
| 0:22-0:35 | 56-88   | lift             | DRIVERS: thirteen cars on one orbit that never stops; the 52 liveries; the parade               |
| 0:35-0:41 | 88-104  | engine, silence  | THE HANG: the hoop in slow motion; the hot potato ticking                                       |
| 0:41-0:54 | 104-136 | everything       | HIGHLIGHTS: each weapon, Gun Game, lava, the ring, four-way split, a respawn flight; four stops |
| 0:54-0:58 | 136-147 | last hit, tail   | END CARD                                                                                        |
| 0:58-1:02 |         | (ours)           | STINGER: the ice-cream van                                                                      |

Supers, all of them: the logo, venue names, car names, SLO-MO, PLAY FREE IN YOUR BROWSER, the address, WE'LL BE RIGHT BACK. The rest
is the channel's furniture (bug, clock, ticker, kill feed). The cut-downs (17.8 s) are the lamps, the title, two venues, the
weapons and the end card.

## How it is made

- `shots.ts` the shot list: arena, cars, hour, what they do, where the camera is. `lanes.ts` finds clear ground to stage on.
- `director.ts` films a shot in the running game: the battle is stepped in pieces of a frame (slow motion is simulated, not
  stretched), 4 to 14 of them averaged in linear light (motion blur; depth of field on the lamps and the roll-call), at 2304 x
  1296 so the edit can punch in and shake. It writes a log of what went off in which frame.
- `shoot.ts` runs it (three browsers through the queue, about half a minute a shot; `--peek=12` for a quick look).
- `edl.ts` the edit: cuts in beats, with hits placed by event ("the first kill in this take lands 1.5 beats after the cut"),
  so a re-shot take falls back into sync by itself. `gfx.ts` the graphics, `compose.ts` the picture's effects.
- `engines.ts`, `sound.py` the sound: the score, the game's own effects and engine synth driven by the takes' logs, and whooshes,
  risers, hits, crowd, static and the van's chimes synthesised there. -14 LUFS, true peak under -1 dBTP.
- `render.ts` puts it together. Takes, stills and films go to runs/trailer (not in git).

Everything from nothing (takes are about 10 GB; on this machine with the queue free the wide shoot took 9 minutes and the three films 14, masters on top):

    (see "Commands" above)

Only the edit again: the same without `--all`. One shot: change it in shots.ts, `shoot.ts <id>`, `render.ts`. Only the sound: `--mix`.
A look at every cut without rendering: `--sheet`. `--home=` says where runs/trailer is (from a worktree: the main tree's).

## Where it could go on the landing page (not done)

A WATCH THE TRAILER button beside PLAY in the hero, opening the film over the page on a click (nothing loads before it). The
hero's silent loop stays. It needs a web encode (about 1080p30 at 6 Mbit/s, 45 MB, or a YouTube embed). The upright cut is for
feeds, not the page.

## Left

- The picture flashes: the signal lock, the blast after the bomb, the four stops at 0:53. No photosensitivity test was run (the
  Harding test is what broadcasters and some ad platforms ask for).
- The CPU drivers play the four-way split; a filmed battle between people would be better.
