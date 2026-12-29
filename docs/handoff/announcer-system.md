# The announcer's system

2026-12-28. The machine the announcer's lines play through: it finds the moments, picks what to say, plays it. Who he is and how he
is written and recorded: `announcer.md`. **He is in the game and on**: ANNOUNCER (OPTIONS > AUDIO, the pause menu) is FULL by default, subtitles off. An event with no
recording is silent. `?announcer=full|key|off` sets the option from the URL; `?announcer=log` adds the commentary log over the battle, and captions stand in for the missing lines.
A dev URL that skips the menus has no announcer unless it says so.

**New takes or a new chain: `pnpm announcer:pack`** makes everything that changed from runs/announcer/round5/chosen-raw in the main tree (tools/announcer/process.sh booth, then mono MP3 at 112
kbit/s, which every browser decodes) and writes public/voice/ and data/voice.json. Commit both. Now: 138 lines, 307 clips, 9.1 MB; a Stadium match loads 7.8 of it behind the loading card.

With 138 lines the rules are stricter: no line again within 150 s, across matches too, and a small one once a match. A line more than 0.5 s over its moment's `maxSecs` is said only when nothing else waits. He goes by the clips' real lengths.
A miss with no words of its own takes any general "phew". Levels, measured on the buses in a four-car battle: his peaks are 3 to 8 dB over the effects' while he talks.

## The owner's question: do we stitch clips together?

**Mostly no. A line that names a player is recorded whole, once per colour. Only a line that names two players is made of two
recordings, and it is written so the join is a breath.**

He calls players by their HUD colour (blue, red, yellow, green; in a team match the colour is the team). So:

| the line names | whole recordings | example | what we do |
|---|---|---|---|
| nobody | 1 | "One more. Nobody blink." | whole. Most lines should be these: cheapest, and they never sound assembled |
| one colour | 4 | "Go on, Yellow. Go ON!" | whole, four times |
| two colours | 12 | "Watch out Yellow, Green has you lined up" | two parts: "Yellow!" (breath) "Green's got you lined up." Four recordings for the call, and the shouted names are shared by every such line: 8 in all, two takes a colour |
| three things | 48 and up | | never |

Stitching inside a sentence ("watch out" + "yellow" + "green has...") sounds spliced: each clip has its own pitch and pace. A name
shouted by itself, then a sentence, is how commentators talk anyway. The other join that works is the writer's: before, [bang], after.
The explosion hides it.

Cars, liveries, arenas and weapons are **not slots**. A line may be about one ("needs", below) but is then its own line, whole.

**The full set: 630 lines, 1,019 recordings, about 29 minutes, about 10 MB** (48 kbit/s mono, the game's .ogg format). At Eleven v4's list
price on fal ($0.08 per 1,000 characters, some 70 with the direction) that is about half a cent a take, $6 for one take of everything and
$17 for three. Estimates: nothing was generated for this.

**Loading.** Nothing with the title. The recordings are packed into one file per group (tools/announcer/pack.ts) and fetched only with the
announcer on: the menu's (0.2 MB) at the car select; the shared pack (6 MB), the arena's (0.15 to 0.4 MB) and the mode's (0.2 to 0.8 MB)
with the loading card, which does not wait for them. A line that isn't here yet isn't picked. Packs stay compressed in memory; a clip is
decoded as it is said. His code and lines are a separate download too, also only when he is on.

## How it works

`src/app/announcer/`: `moments.ts` (what is happening) -> `director.ts` (what to say) -> `announcer.ts` (caption, log, clock) and
`voice.ts` (recordings). `script.ts` reads the two data files. The first two have no DOM and run in node.

- **View only.** It reads the world and its events after each step, like the kill log, and never writes. A test plays the same battle with and
  without it and compares the world's hash. Online, each machine has its own and may hear different lines; a rejoin's replay is counted
  but not spoken about.
- **Predictions.** Ten times a second each car is looked at: its curve ahead, its flight off an edge, what has it lined up. A warning needs two looks
  that agree, and is checked again as he opens his mouth.
- **The director.** One voice for the whole screen. It scores what is waiting: priority, freshness, warnings about to come true first.
  He never talks over himself; only a peak moment, or the second half of the line he is in, cuts him off. Quiet before a line: 0.4 s for the
  biggest, 7 s for small talk. 10 lines a minute on FULL plus rushes, 5 on KEY MOMENTS (priority 4 and 5 only). A kill gets one line, whatever it was at once. A
  small line is said once a match; a big one may come back after two minutes; the least recently heard goes first, remembered
  between sessions. Too late, no longer true, nothing fresh: silence.
- **Pairs.** A set-up written with an `after` is only ever finished by that `after`; with none, he says nothing. It starts about 0.25 s after the
  hit and is dropped when more than 0.6 s late.
- **Sound.** A `voice` bus. Music goes to 55% and effects to 78% while he talks (data/audio.json `underMusic`, `underSfx`). The
  broadcast processing is in the files.
- **Options** (OPTIONS > AUDIO and the pause menu): ANNOUNCER off / key moments / full, its volume, SUBTITLES.

## Tuning it

`node --experimental-transform-types tools/announcersim.ts [arenas] [presets] [seeds] --timeline [--drops] [--mode=key]` plays CPU matches headless and
prints what he would say, what was dropped and why, silences, repeats and how often predictions came true. `--write` puts the counts in the
event file. Numbers to turn: GAP and BUDGET at the top of director.ts; priority, cooldown, delay and wait per event in the data.

81 matches (nine arenas, nine rule sets, one seed each, stand-in words for most lines): about 12.6 lines a minute, talking a third of the time, a typical longest
silence of 10 s, 8 s in a fight (the worst: 19 and 17).

| prediction | came true | ahead |
|---|---|---|
| hunted (hurt, someone right behind) | 91% | 2.0 s |
| jump cleared | 96% | 1.3 s |
| missile or rocket | 86% | 0.9 s |
| bomb | 74% | 2.3 s |
| lined up on a sitting car | 73% | 0.7 s |
| lava, ring, meteor | 72% | 1.3 s |
| mine | 61% | 0.8 s |
| wall in the way | 50% | 1.2 s |
| ram | 35% | 0.5 s |
| over an edge | 29% | 1.5 s |
| the hoop | 3 of 3 | 1.2 s |

CPU cars brake and dodge well; people will make more of these come true. A miss is not wasted: it is what "Good brakes." is for.

## Writing for it (-> announcer)

Put the lines in `data/announcer.json` `lines`. Your 40 are read as they are: `before` / `after` / `ifMissed`, a written colour as the example, your
event names (the alias table in script.ts). For new ones use the event names below, and:

- `{a}` and `{b}` for the colours, **one per recording**. For two: `"to": "a", "text": "{b}'s got you lined up"` plays "Yellow!" first.
- `needs`: tags that must be true. On every moment: `arena:<id>`, `hour:dawn|day|dusk|night` (not in Dungeon), `car:<id>` and `skin:<special livery id>` (of {a}). On kills:
  `weapon:<id>`, `fall`, `again`, `wall` (one between them). Elsewhere, as the table says. The more a line needs, the likelier it is picked when it fits.
- `when` is for people: the game doesn't read it. Exception by hand: your win's second sentence is only said of a winner missing a wheel.
- **Waiting for something the game can't tell yet:** g22 (a grenade that bounced). **g29** (caught by their own blast) can't happen: the rules have no self-damage, so its event does not exist.
- Two-part lines need no run-up or tail: the hit is between them. Keep `before` under the table's max: he must be half done when it lands.
- **Files**: raw takes as `<id>`, or `<id>.<colour>`; halves are `<id>.before`, `<id>.after`, `<id>.missed` (the win's first sentence alone is `<id>.short`); the
  shouted names `name.<colour>.1` and `.2`. `pnpm announcer:pack --dry` lists what is missing.

**Record first**: start, first, multi.2, streak, revenge, nemesis, lead, catching, matchpoint, final, win, and the pairs for hunted, missile, sights and mine. The
one-weapon kill lines come up in one match in four each, because something better is usually true of the same kill: four each is plenty.

Every event. "Lines wanted" is by how often it is said, so nobody hears one twice in an evening's few matches. Counts are per match of the kind it can
happen in; stand-ins can't finish a "fixed" pair (start, quiet, air, jump, win), so those show 0 said until written.

| event | fires when | colours it knows | level | max s | pair | lines wanted: plain / one / two | a match: fired / said |
|---|---|---|---|---|---|---|---|
| setup | The car select opens: the match is about to start, competitors getting set | none | routine | 3.5 |  | 8 / 0 / 0 | not seen |
| open | The loading card: welcome to the arena. Tags: arena, hour | none | notable | 5 |  | 3 / 0 / 0 x9 | 1 / 1 |
| start | The first tick of the match | none | big | 1.8 | before pay.start | 9 / 0 / 0 | 1 / 1 |
| mode.stock | 3 s into a match of Last Car Standing: what the game is, in a line | none | notable | 3 |  | 3 / 0 / 0 | 1 / 0.9 |
| mode.koth | 3 s into a match of King of the Hill: what the game is, in a line | none | notable | 3 |  | 3 / 0 / 0 | 1 / 1 |
| mode.juggernaut | 3 s into a match of Juggernaut: what the game is, in a line | none | notable | 3 |  | 3 / 0 / 0 | 1 / 1 |
| mode.tag | 3 s into a match of Tag: what the game is, in a line | none | notable | 3 |  | 3 / 0 / 0 | 1 / 1 |
| mode.gungame | 3 s into a match of Gun Game: what the game is, in a line | none | notable | 3 |  | 3 / 0 / 0 | 1 / 1 |
| rule.lava | 3 s into a match with Floor Is Lava on | none | notable | 3 |  | 2 / 0 / 0 | 0.3 / 0.3 |
| rule.ring | 3 s into a match with the closing ring on | none | notable | 3 |  | 2 / 0 / 0 | not seen |
| rule.meteor | 3 s into a match with meteors on | none | notable | 3 |  | 2 / 0 / 0 | not seen |
| rule.bomb | 3 s into a match with Hot Potato on | none | notable | 3 |  | 2 / 0 / 0 | 0.3 / 0.3 |
| rule.mines | 3 s into a match with the minefield on | none | notable | 3 |  | 2 / 0 / 0 | not seen |
| first | The first kill of the match | {a} the killer, {b} the wreck | big | 2.2 |  | 6 / 1 / 0 | 1 / 0.8 |
| lead | The lead changes hands (another car led before) | {a} the new leader, {b} the old one | big | 1.8 |  | 4 / 2 / 0 | 1.8 / 0.9 |
| tied | Two level at the top, one of them came from behind | {a} the one who caught up, {b} the one caught | notable | 1.8 |  | 3 / 2 / 0 | 1.7 / 0.2 |
| catching | From three or more behind the leader to one behind | {a} the chaser, {b} the leader | notable | 1.8 |  | 1 / 3 / 2 | 1.1 / 0.6 |
| away | The leader's gap reaches four, then seven | {a} the leader | notable | 2 |  | 2 / 3 / 0 | 0.7 / 0.3 |
| comeback | Level with or past the leader after being four or more behind | {a} the one who came back, {b} the one caught | big | 2.2 |  | 2 / 2 / 0 | 0.5 / 0.3 |
| blowout | The leader is near the target and nobody is close, once a match | {a} the leader | notable | 2.4 |  | 3 / 1 / 0 | 0.2 / 0 |
| drought | No kill for 70 s while the others score. Tag zero: none all match | {a} the dry one | routine | 2.2 |  | 2 / 2 / 0 | 1.3 / 0.3 |
| pay.start | The first hit lands, within 6 s of the start line | none | routine | 1 | after start | 3 / 0 / 0 | 0.4 / 0 |
| pay.quiet | A kill within 4 s of a quiet line | {a} the killer, {b} the wreck | routine | 1 | after quiet | 4 / 0 / 0 | 1.7 / 0 |
| pay.air | It comes down again | {a} the pilot | routine | 1.5 | after air | 3 / 0 / 0 | 2.2 / 0 |
| pay.jump | It lands on the far side | {a} the pilot | routine | 1.2 | after ahead.jump | 3 / 0 / 0 | 1 / 0 |
| pay.win | That shot won the match | {a} the winner, {b} the last wreck | peak | 3.5 | after ahead.win | 0 / 3 / 0 | 0.1 / 0 |
| ahead.jump | In the air over a drop, and the arc just clears it | {a} the pilot | routine | 1.2 | before pay.jump | 3 / 0 / 0 | 1 / 0.1 |
| ahead.win | On match point, with a wreck about to happen (hunted, missile, ram) | {a} who can win it, {b} who is in the way | big | 1.8 | before pay.win | 3 / 0 / 0 | 0.2 / 0.1 |
| danger | Under 30% health and driving at a mine or a drop, once a match a car | {a} the one in danger | big | 5.2 |  | 1 / 2 / 0 | 0.2 / 0 |
| chase | Last place closing on a badly hurt leader | {a} the chaser, {b} the leader | big | 2.4 |  | 1 / 2 / 0 | 1.1 / 0.4 |
| brawl | Three or more cars trading hits within 2 s | none | routine | 1.8 |  | 5 / 0 / 0 | 2.7 / 0.2 |
| flip | On its roof for 0.7 s and still alive | {a} who is upside down | notable | 1.8 |  | 3 / 2 / 0 | not seen |
| streak | 3, 5, 7 kills without being wrecked. Tag: n:3, n:5, n:7 | {a} the one on the run | big | 1.8 |  | 3 / 2 / 0 | 3.2 / 1.2 |
| matchpoint | One more kill wins it. Tag both: two can win it | {a} the one on match point | big | 1.8 |  | 4 / 1 / 0 | 0.4 / 0.4 |
| nearly | King of the Hill, Tag: at nine tenths of the target | {a} the one about to win | big | 1.8 |  | 3 / 1 / 0 | 0.3 / 0.2 |
| clock.60 | A minute left on the clock | none | notable | 1.6 |  | 3 / 0 / 0 | 1 / 0.3 |
| clock.30 | 30 s left | none | big | 1.6 |  | 3 / 0 / 0 | 1 / 0.4 |
| clock.10 | 10 s left | none | big | 1.6 |  | 3 / 0 / 0 | 1 / 1 |
| overtime | The clock ran out level: sudden death (any hit kills) | none | peak | 2 |  | 3 / 0 / 0 | 0.2 / 0.2 |
| team.lead | A team takes the lead from another | {a} the new leaders, {b} the old ones | big | 2 |  | 1 / 1 / 0 | 0.6 / 0.4 |
| team.tied | The teams are level, one came from behind | {a} the ones who caught up, {b} the ones caught | notable | 2 |  | 2 / 0 / 0 | 1.1 / 0.1 |
| team.catching | A team closes to one point | {a} the chasers, {b} the leaders | notable | 2 |  | 0 / 2 / 0 | 0.2 / 0.2 |
| team.away | A team's gap reaches four, then seven | {a} the leaders | notable | 2 |  | 2 / 1 / 0 | 1.4 / 0.7 |
| team.comeback | A team level or ahead after being four behind | {a} the ones who came back, {b} the ones caught | big | 2 |  | 1 / 1 / 0 | 0.1 / 0 |
| team.matchpoint | One more wins it for a team | {a} the team on match point | big | 2 |  | 2 / 1 / 0 | 1.1 / 0.9 |
| kill.pea | A car is wrecked by the pea shooter | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 1.7 / 0.2 |
| kill.gatling | A car is wrecked by the gatling | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 3.9 / 0.3 |
| kill.grenade | A car is wrecked by a grenade | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 3.8 / 0.3 |
| kill.missile | A car is wrecked by a missile | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 2.2 / 0.2 |
| kill.sonic | A car is wrecked by the sonic blast | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 2.6 / 0.2 |
| kill.mine | A car is wrecked by a mine | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 1.5 / 0.2 |
| kill.plasma | A car is wrecked by the plasma bolt | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 3 / 0.3 |
| kill.rocket | A car is wrecked by a rocket | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 1.7 / 0.1 |
| kill.ram | A car is wrecked by the ram | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 0.9 / 0.1 |
| kill.crash | A car is wrecked by plain bodywork, no weapon | {a} the killer, {b} the wreck | routine | 1.8 |  | 4 / 1 / 0 | 1 / 0.1 |
| kill.forced | A knockout: hit, then it fell, burned or crashed. Tag fall | {a} who hit it, {b} the wreck | notable | 2 |  | 4 / 1 / 0 | 0.8 / 0 |
| multi.2 | Two kills in 4 s | {a} the killer | big | 1.6 |  | 4 / 1 / 0 | 3.4 / 1.1 |
| multi.3 | Three or more in 4 s each | {a} the killer | peak | 2 |  | 4 / 1 / 0 | 0.1 / 0.1 |
| trade | They wreck each other | {a} one, {b} the other | notable | 2 |  | 4 / 0 / 0 | 0.4 / 0 |
| long | A kill from over 75 m | {a} the shooter, {b} the wreck | notable | 1.8 |  | 4 / 1 / 0 | 0.1 / 0 |
| pointblank | A rocket, plasma, grenade or gatling kill inside 7 m | {a} the shooter, {b} the wreck | notable | 1.8 |  | 4 / 0 / 0 | 3 / 0.4 |
| clutch | A kill with under a sixth of its health left | {a} the killer, {b} the wreck | big | 2 |  | 3 / 1 / 0 | 1.6 / 0.5 |
| nemesis | The 3rd, 5th, 7th time A wrecks B, at least two more than back | {a} the bully, {b} the victim | big | 2.4 |  | 2 / 1 / 3 | 2.9 / 1 |
| revenge | B wrecked A twice or more and last; now A gets B. Tag nemesis: it had it badly | {a} the avenger, {b} who had it coming | big | 2 |  | 3 / 2 / 0 | 3.9 / 0.9 |
| duel | A and B trade hits for 7 s and nobody else is in it | {a} one, {b} the other | notable | 2.2 |  | 3 / 0 / 2 | 0.4 / 0.1 |
| again | The 3rd, 5th death to the same thing. Tags: weapon:<w>, fall, self | {a} who never learns | notable | 2.2 |  | 4 / 2 / 0 | 3 / 0.6 |
| shutdown | Someone on four or more without dying is wrecked | {a} who stopped it, {b} who was flying | big | 2.2 |  | 4 / 2 / 0 | 1 / 0.4 |
| ahead.mine | About to drive over an armed mine, 0.4 to 1.8 s off | {a} who's driving | notable | 1.3 | before pay.mine | 5 / 2 / 0 | 1.5 / 0.6 |
| ahead.fall | Heading over an edge with nothing under it, 0.4 to 2.5 s off | {a} who's going | big | 1.5 | before pay.fall | 5 / 2 / 0 | 0.9 / 0.3 |
| ahead.missile | A missile or rocket is homing in, 0.4 to 2 s off | {a} the target, {b} the shooter | notable | 1.3 | before pay.missile | 5 / 2 / 0 | 7.3 / 1.6 |
| ahead.sights | Someone loaded and lined up on a car that is slow or camping | {a} the sitting duck, {b} the shooter | notable | 2.2 | before pay.sights | 2 / 3 / 4 | 2 / 0.8 |
| ahead.ram | The ram at speed, under 1.6 s from someone | {a} the one in the way, {b} the ram | notable | 1.2 | before pay.ram | 3 / 1 / 0 | 2.3 / 0.6 |
| ahead.hunted | Under 40% health with someone loaded right behind | {a} the hunted, {b} the hunter | notable | 2.2 | before pay.hunted | 3 / 2 / 2 | 12.6 / 1.8 |
| ahead.bomb | The Hot Potato has under 2.6 s left | {a} who has it | big | 2 | before pay.bomb | 5 / 2 / 0 | 5.3 / 1.7 |
| ahead.wall | In the air at speed with a wall in the way | {a} the pilot | notable | 1.4 | before pay.wall | 4 / 1 / 0 | 1.1 / 0.2 |
| ahead.hoop | In the air on a line through the Stadium's hoop | {a} the pilot | big | 1.3 | before pay.hoop | 4 / 1 / 0 | 1 / 0.7 |
| ahead.hazard | The lava is seconds away, or outside the ring. Tags: lava, ring, meteor | {a} who's in the way | notable | 1.6 | before pay.hazard | 8 / 1 / 0 | 14.5 / 3.1 |
| pay.mine | It went off. Finishes the set-up | {a} who hit it | big | 1.3 | after ahead.mine | 5 / 0 / 0 | 0.9 / 0.3 |
| pay.fall | Gone over | {a} who fell | big | 1.5 | after ahead.fall | 5 / 1 / 0 | 0.2 / 0 |
| pay.missile | It hit | {a} the target, {b} the shooter | notable | 1.3 | after ahead.missile | 5 / 0 / 0 | 6.3 / 1.2 |
| pay.sights | The shot landed | {a} the sitting duck, {b} the shooter | notable | 1.6 | after ahead.sights | 5 / 1 / 0 | 1.4 / 0.6 |
| pay.ram | It connected | {a} who was hit, {b} the ram | big | 1.3 | after ahead.ram | 4 / 0 / 0 | 0.8 / 0.1 |
| pay.hunted | Wrecked | {a} the hunted, {b} the hunter | big | 1.6 | after ahead.hunted | 4 / 1 / 0 | 11.3 / 1.4 |
| pay.bomb | It went off on them | {a} who had it | big | 1.6 | after ahead.bomb | 4 / 1 / 0 | 3.9 / 1 |
| pay.wall | Straight into it | {a} the pilot | notable | 1.3 | after ahead.wall | 4 / 0 / 0 | 0.5 / 0 |
| pay.hoop | Through it | {a} the pilot | peak | 2 | after ahead.hoop | 5 / 1 / 0 | 1 / 0.7 |
| pay.hazard | It got them | {a} who was in the way | notable | 1.4 | after ahead.hazard | 6 / 0 / 0 | 10.3 / 2.1 |
| phew | A set-up was said and it missed. Works after any of them | {a} who got away | notable | 1.5 | after any | 9 / 0 / 0 | 6.4 / 1.4 |
| camping | Within 12 m for 9 s. Tags high, pickup | {a} the camper | routine | 2.2 |  | 4 / 2 / 0 | 1.7 / 0.2 |
| escape | Under 22% and hit, then lived 8 s or reached the repair (tag repair) | {a} the survivor | notable | 2 |  | 3 / 2 / 0 | 2.2 / 0.4 |
| low | Drops under 22% health. Tag leader | {a} who's low | routine | 1.8 |  | 3 / 2 / 0 | 16.5 / 0.9 |
| wheel | A wheel comes off | {a} who lost it | routine | 1.8 |  | 4 / 1 / 0 | 18.9 / 1.1 |
| air | 3 s off the ground. Tag wings | {a} the pilot | notable | 2 | before pay.air | 6 / 1 / 0 | 2.2 / 0.2 |
| hoop | Through the Stadium's hoop with no set-up said | {a} the pilot | peak | 2 |  | 4 / 1 / 0 | 1 / 0.3 |
| bowl | 2.5 s round Atomic's wall | {a} the rider | notable | 2 |  | 4 / 1 / 0 | not seen |
| fall | Falls out with nobody to blame. Tag arena | {a} who fell | notable | 2 |  | 4 / 1 / 0 | 0.3 / 0.1 |
| self | Wrecks itself: on its roof, stuck, a hard crash | {a} who did it | notable | 2 |  | 6 / 1 / 0 | 0 / 0 |
| burned | Killed by lava, the ring or a meteor with nobody to blame. Tags lava, ring, meteor | {a} who burned | notable | 2 |  | 4 / 0 / 0 | 6 / 0.6 |
| quiet | Nothing for 7 s. Tags arena, skin:<special livery>, car, hour | {a} a car on screen | routine | 4 | before pay.quiet | 4 / 0 / 0 x9 | 2.8 / 0.6 |
| out | Last Car Standing: out of lives | {a} who's out | big | 2 |  | 3 / 1 / 0 | 3 / 0.6 |
| lasttwo | Two left | {a} one, {b} the other | big | 2 |  | 4 / 0 / 0 | 1 / 1 |
| lastlife | Down to one life, first time | {a} who's on it | notable | 2 |  | 2 / 1 / 0 | 3.9 / 0.4 |
| hill.move | The hill moves | none | notable | 1.8 |  | 4 / 0 / 0 | 5.3 / 1.3 |
| hill.held | Held alone for 5 s | {a} who holds it | notable | 1.8 |  | 3 / 2 / 0 | 1 / 0.3 |
| hill.fight | Two sides on it for 2.5 s | none | notable | 1.8 |  | 4 / 0 / 0 | 2.9 / 1.3 |
| jugg | A new Juggernaut | {a} the Juggernaut, {b} the old one | big | 2 |  | 4 / 2 / 0 | 4.1 / 1.3 |
| tag | A new IT | {a} who is it | notable | 1.6 |  | 7 / 2 / 0 | 23 / 4.2 |
| tag.long | IT for 15 s and scoring | {a} who is it | notable | 2 |  | 3 / 1 / 0 | 0.3 / 0 |
| gungame.up | Past half the ladder. Tag weapon:<next> | {a} who climbs | routine | 1.8 |  | 3 / 1 / 0 | 10.6 / 0.2 |
| gungame.down | Wrecked itself: a rung down | {a} who slipped | notable | 1.8 |  | 3 / 1 / 0 | 0.1 / 0 |
| gungame.last | On the last weapon: one kill wins | {a} who is on it | big | 2 |  | 5 / 1 / 0 | 2.1 / 1.8 |
| potato.out | A bomb is handed out | {a} who has it | notable | 1.6 |  | 3 / 1 / 0 | 5.4 / 0.6 |
| potato.pass | It changes hands | {a} who has it now | routine | 1.5 |  | 3 / 1 / 0 | 8.3 / 0.3 |
| potato | It goes off, no set-up said | {a} who had it | big | 2 |  | 4 / 0 / 0 | 4.2 / 1 |
| lava | The lava starts to rise, 5 s of warning | none | big | 2 |  | 5 / 0 / 0 | 2.1 / 1.6 |
| ring | The ring starts to close | none | big | 2 |  | 3 / 0 / 0 | 0.3 / 0.3 |
| meteor | The first meteor lands near somebody | none | notable | 2 |  | 3 / 0 / 0 | 0.7 / 0.2 |
| roulette | The roulette picks a new rule. Tag spell:<name> | none | notable | 2 |  | 6 / 0 / 0 | 5.1 / 0.8 |
| final | The kill that decides it | {a} the winner, {b} the last wreck | peak | 2 |  | 6 / 1 / 0 | 0.7 / 0.6 |
| win | The winner, after the final kill | {a} the winner | peak | 2.2 |  | 0 / 5 / 0 | 0.9 / 0.9 |
| team.win | The winning team | {a} the winners | peak | 2.2 |  | 0 / 3 / 0 | 1 / 1 |
| close | It ended with one point in it | {a} the winner | notable | 2.2 |  | 4 / 0 / 0 | 0.2 / 0.2 |
| rout | Won by more than half the target | {a} the winner | notable | 2.2 |  | 3 / 0 / 0 | 0.1 / 0.1 |
| results | The results screen | none | routine | 3 |  | 6 / 0 / 0 | not seen |

## Not checked, not done

- Counts are from CPU cars. They never flip, and rarely camp or ride Atomic's wall (the wall, a mine and an edge have tests of their own).
- Not run: an online match with it on, a real phone.
- He calls the HUD's colour. Players can paint their car any colour, and CPU cars come in random paint: "Red" may be in a white car. The HUD's
  marks agree with him; whether that is enough is worth a look.
