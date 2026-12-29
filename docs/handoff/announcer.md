# The announcer

2026-12-28. Voice, ladder and 193 lines: `data/announcer.json`. The game's side: docs/handoff/announcer-system.md. Sound: runs/announcer/round4/ in the main tree (README.txt there): all
first 138 lines recorded, 307 files, in the game.

**Superseded:** round 3's ladder and every take that was quiet (deleted), round 1's three personas (Col, Raff, Des) with their 90 lines, and round 2's voices and lines. They are in git at a3a34dd and 0b02f7a. Don't use
those lines: they describe and wink.

## Who he is

A commentator calling a real championship he believes in. Quick, warm, on the drivers' side: he worries, winces, cheers. He is written in plain North American sports-broadcast English, not as a Briton: the AI takes
have whatever accent the voice gives, and the owner's own performances will set it (the voice changer keeps the performer's). A player is
Blue, Red, Yellow, Green or "they", never he or she.

## The writing rule (the owner's)

"There should be some wit, just nothing Claudese ... Saying 'watch out for.... mines' as someone blows up would be good."

- **The wit is timing.** The picture does the joke; he supplies the warning that comes late, the confident call the next second contradicts, the sentence the
  explosion finishes.
- **Never describe what is on screen**, explain a joke, remark on how odd it is, use a simile or stack clauses. Seven words a half at most.
- **Full voice, always** (the owner: "there's never a need to whisper or hold back"). A dry line is thrown away fast and loud, not muttered; fear is shouted. If a joke needs a quiet read, rewrite it.
- **He never talks about the game as a product**: no counting arenas, cars, weapons, modes or players. He sells the night, the title, the rivalry.
- **No Britishisms and nothing cringy** (the owner): no "loads of", "fair enough", "well played", "mind the", "go on", "level" for tied, "team are", "lovely"; no puns, no catchphrases, nothing nobody says out loud. Say it the way a
  North American play-by-play man would.
- **Sincere.** Dry, never sarcastic. No call to action in his mouth ("play", "free", "browser", "join"); the trailer's end card may keep its words.
- **Write with the cut in mind:** before, [hit], after.

## The voice

ElevenLabs voice `9rR45HW0vcBmpCbkc4m9` ("Nathaniel - Live Football Commentator"), Eleven v4 on fal (`elevenlabs/tts/eleven-v4`), stability 0.3, `language_code` en, the rest default. The owner's two
reference takes set the target: round3/ref-bluedoneit.mp3 (`[overjoyed, emotional, voice cracking, laughing] One kill wins it... and Blue's DONE it! Blue's done it on THREE WHEELS!`) and
round3/ref-reddontgo.mp3 (no direction: `Oh no, no no no, don't go in there. Red, DON'T go in there!`).

## Loud and calm (the owner's rule, 2026-12-28)

"If it's a 2-sentence line or 2-part line, only one part should be yelling. The other part should be calm." In every line of two parts exactly ONE is loud; the other is level, relaxed, at normal
speaking volume: never a whisper, never breathy. `dynamics` in `data/announcer.json` says which is which, for every line and trailer line, in the order they are said: WATCH OUT FOR (loud) [mine] mines. (calm).
"Good clean racing, this." (calm) MOSTLY! (a shocked yelp) is the owner's own. Single-part lines stay at B for now. The recordings in the game are older than this rule.

193 lines are written. 56 (`toRecord`: o01 to o55, and g17 with its new ending) have no recording: the game passes over them. g17 was in the game and is silent until it is recorded again.

**The trailer:** re-cut round its lines (v2). t01 to t08 on the recording page are what it uses.

## The owner records: the page and the voice changer

- **`pnpm announcer:record`**, then http://localhost:5290/ (tools/announcer/record.ts, record.html). This machine only; not in the game, its build or its dev server. Kept takes: runs/announcer/owner/ in the main tree,
  `<clip>.<n>.wav` (48 kHz mono 16 bit) and manifest.json. A deleted take goes to owner/deleted. What is happening when a line plays: tools/announcer/moments.json.
- **`pnpm announcer:convert`** says what converting the best takes would cost; `--go` does it (this sends them to fal and ElevenLabs), `--only=g01,n05` some, `--denoise` for a noisy room. Then
  `pnpm announcer:pack runs/announcer/owner/chosen`: the AI takes with the owner's over them. Performed clips keep their pauses. Trailer lines come out finished in owner/trailer.
- **The owner changes the words as he goes**: E on the page (or a click on the line). Every part's words and which part is loud can change; the script's are shown small below, with Reset. Edits are in owner/edits.json; each take
  carries the words it was spoken with (`says`, `edited` in the manifest). `convert` lists what new words touch: the other colours of a line still saying the old ones, parts over the game's limit by their real length, and
  trailer clips (also owner/trailer-words.json; an edited trailer line goes into `data/announcer.json` at once).
- **A subtitle never runs ahead of the sound.** `announcer:pack` puts the new words into `data/announcer.json` as it packs the recording: in `spoken` for one recording, and as the line's own text once all its recordings say the
  same. New words without the colour in them serve all four colours.
- **The voice changer**: ElevenLabs Voice Changer v2 (`fal-ai/elevenlabs/voice-changer`, `eleven_voice_changer_v2`) takes our voice's ID. $0.30 a minute, **whole minutes a call**, so the takes travel together, 0.8 s apart, four minutes
  at most, and are cut apart again (15 clips in one call: no drift). About $1.20 to $1.50 per 100 clips. Tested on another AI voice, not on a person: timing to within 10 ms, the tune of the voice 0.98 alike, 16 of 17 dB
  between loud and calm kept. Its older models do as well on paper and are deprecated.
- **It keeps the performer's accent and manner.** ElevenLabs has a setting that moves the accent to the voice's own (`accent_strength`), but fal doesn't list it. If the result sounds like the owner's accent in his voice and that is
  not wanted, it takes an ElevenLabs key of our own.
- **Colours**: perform all four, one after the other (the page's "all four colours"). Swapping a colour word in by splicing is heard at once, and keeping the AI for the other three makes two different announcers. To save
  time, do it for the lines heard most (streak, revenge, nemesis, lead, catching, win) and leave the rest at the AI's four, not at one of each.

## Rewritten 2026-12-28: before and after

For the owner to veto. Kept as they were: WATCH OUT FOR / Mines., Good clean racing, this. / MOSTLY!, "Blue's done it", "Red, don't go in there", the trailer.

**Already in the game with the old words** (47 lines, `stale`): `dynamics` has the new words; the sound and the subtitle stay as they are until there is a new take.

| id  | before                                             | after                                             |
| --- | -------------------------------------------------- | ------------------------------------------------- |
| g02 | Clear road ahead. / WASN'T CLEAR!                  | Clear road ahead. / NOT CLEAR!                    |
| g03 | They've lost it. / NOT LOST IT! / THEY'VE LOST IT! | They lost it. / NO, THEY DIDN'T! / THEY LOST IT!  |
| g06 | Loads of time. / LOADS OF TIME!                    | Plenty of time. / PLENTY OF TIME!                 |
| g10 | NO CHANCE! / Fair enough.                          | NO CHANCE! / Well, okay.                          |
| g13 | Plenty of room. / LESS ROOM!                       | Plenty of room. / OUT OF ROOM!                    |
| g14 | Here comes Blue. / THERE GOES RED! / And past.     | Here comes Blue. / THERE GOES RED! / Just missed. |
| g15 | Nice clean start, please. / OR NOT!                | Let's have a clean start. / OR NOT!               |
| g16 | All calm out there now. / NEARLY!                  | Pretty quiet out there. / NOT ANYMORE!            |
| g19 | EVENING, EVERYONE! / Here we go.                   | GOOD EVENING, EVERYBODY! / Here we go.            |
| g20 | AND WE'RE RACING!                                  | AND WE'RE UNDERWAY!                               |
| g21 | WITH THAT?! / Oh, well played.                     | WITH THAT?! / Nice shot.                          |
| g24 | And another. / OH, AND ANOTHER!                    | There's another. / AND ANOTHER!                   |
| g26 | And BREATHE, everyone!                             | STREAK'S OVER!                                    |
| g27 | THAT WAS FOR EARLIER!                              | PAYBACK!                                          |
| g29 | THAT ONE WAS THEIRS!                               | DID THAT TO THEMSELVES!                           |
| g30 | OTHER WAY UP, YELLOW!                              | WRONG SIDE UP, YELLOW!                            |
| g31 | Three'll do. / KEEP GOING! KEEP GOING!             | Three's enough. / KEEP GOING! KEEP GOING!         |
| g32 | Still going. / AND DOWN! LOVELY! / Oh. Not lovely. | Still going. / STUCK THE LANDING! / Nope.         |
| g36 | Go on, Yellow. / GO ON!                            | Come on, Yellow. / COME ON!                       |
| g38 | LAST ONE ON THE LADDER! / Easy now.                | LAST WEAPON! / One more kill.                     |
| n02 | CHOOSE WELL! / It's a long night.                  | PICK A GOOD ONE! / It's a long night.             |
| n04 | Get in. Belts on. / LET'S GO!                      | Buckle up. / LET'S GO!                            |
| n07 | MELEE! / Somebody's losing paint.                  | MELEE! / This one gets rough.                     |
| n08 | TUNDRA! / Brakes are optional tonight.             | TUNDRA! / Good luck stopping.                     |
| n09 | ATOMIC! / Nobody look down.                        | ATOMIC! / Don't look down.                        |
| n10 | DOWNTOWN! / It's all downhill from here.           | DOWNTOWN! / Watch those hills.                    |
| n11 | THE PLAZA! / Keep it off the fountain.             | THE PLAZA! / Stay out of the fountain.            |
| n14 | HIRISE! / Mind the gaps. All of them.              | HIRISE! / Long way down.                          |
| n16 | GO ON, THEN! / Thank you.                          | SOMEBODY SHOOT! / Thank you.                      |
| n21 | LEVEL! / We've got a game.                         | TIE GAME! / This is getting good.                 |
| n22 | {a}'S DRAWN LEVEL!                                 | {a} TIES IT UP!                                   |
| n24 | {a}'s got the SCENT now!                           | {a}'S CLOSING IN!                                 |
| n25 | DON'T LOOK ROUND NOW!                              | DON'T LOOK BACK NOW!                              |
| n30 | {a} needs one. / ANY ONE!                          | {a} needs a kill. / ANY KILL!                     |
| n47 | FROM THERE?! / You're joking.                      | FROM THERE?! / No way.                            |
| n54 | Oh, that's been COMING!                            | HAD THAT COMING!                                  |
| n55 | SOMEBODY GIVE!                                     | SOMEBODY BACK DOWN!                               |
| n57 | {a}! / What did we say?                            | {a}! / Not again.                                 |
| n66 | BEHIND YOU! / Never looked.                        | BEHIND YOU! / Never saw it.                       |
| n72 | {a}'S MOVED IN!                                    | {a}'S CAMPING OUT!                                |
| n78 | I SAID IT WAS HOT!                                 | NOWHERE TO GO!                                    |
| n79 | Nobody wants to go first? / THERE WE ARE!          | Nobody wants to go first? / THERE WE GO!          |
| n83 | Somebody's got to GIVE!                            | SOMETHING'S GOTTA GIVE!                           |
| n85 | {a}'S IT! / Everybody after them.                  | {a}'S IT! / Go get them.                          |
| n89 | DON'T LOOK AT IT! / Pass it.                       | DON'T LOOK AT IT! / Get rid of it.                |
| n91 | It's closing. / IN, IN, IN!                        | It's closing. / GET INSIDE!                       |
| n96 | {a} team. / THEY'VE DONE IT!                       | {a} team. / THEY DID IT!                          |

**Not recorded yet:** changed outright.

| id  | before                                          | after                                                 |
| --- | ----------------------------------------------- | ----------------------------------------------------- |
| o02 | LAST ONE RUNNING! / No spares after that.       | LAST ONE STANDING! / That's all that counts.          |
| o05 | One of them's a monster. / GET IT!              | One of these cars is a monster. / GET IT!             |
| o08 | It pays to be it. / ASK EVERYBODY ELSE!         | Being it is good. / STAY IT!                          |
| o10 | DON'T GET ATTACHED TO IT! / You'll be swapping. | DON'T GET ATTACHED TO IT! / You won't have it long.   |
| o13 | Lovely clear sky tonight. / INCOMING!           | Beautiful night out there. / INCOMING!                |
| o14 | One of you gets a present. / PASS IT ON!        | Somebody's getting a bomb. / DON'T GET STUCK WITH IT! |
| o15 | Watch your wheels. / ALL OF THEM!               | Mines everywhere tonight. / WATCH YOUR WHEELS!        |
| o19 | Half a minute. / GO!                            | Thirty to go. / GO!                                   |
| o21 | Dead level. / NEXT HIT!                         | All tied up. / NEXT HIT WINS!                         |
| o22 | {a} TEAM IN FRONT! / For now.                   | {a} TEAM LEADS! / For now.                            |
| o24 | HERE COME {a} TEAM! / Look busy.                | HERE COMES {a} TEAM! / Look out.                      |
| o25 | {a} team, one back. / ONE!                      | {a} team's down one. / JUST ONE!                      |
| o26 | {a} TEAM ARE GONE! / Goodnight.                 | {a} TEAM'S PULLING AWAY! / Good night.                |
| o27 | {a} team were buried. / BURIED!                 | {a} team was buried. / NOT ANYMORE!                   |
| o29 | {a} TEAM! / All of them.                        | {a} TEAM! / That's a team win.                        |
| o30 | Careful now, {a}. / THAT'S YOUR LAST ONE!       | Careful, {a}. / THAT'S YOUR LAST ONE!                 |
| o32 | Comfy up there, {a}? / SOMEBODY SHIFT THEM!     | {a}'s getting comfortable. / KNOCK THEM OFF!          |
| o34 | Plenty of room up there. / THERE ISN'T!         | Room for one up there. / JUST ONE!                    |
| o36 | UP GOES {a}! / Don't look down.                 | {a} MOVES UP! / Keep climbing.                        |
| o38 | DOWN A RUNG! / Unlucky, {a}.                    | DOWN ONE! / Tough break, {a}.                         |
| o39 | Back you go, {a}. / BACK YOU GO!                | That'll cost you, {a}. / BACK ONE!                    |
| o41 | {a}'S GOT IT! / Thanks very much.               | {a}'S GOT IT! / Good luck with that.                  |
| o42 | THERE IT GOES! / Mind the bits.                 | THERE IT GOES! / Right on time.                       |
| o45 | ALL CHANGE! / Don't ask me.                     | CHANGE OF PLANS! / Don't ask me.                      |
| o46 | NOWHERE NEAR THEM! / Lovely driving.            | NOBODY CLOSE! / Great driving.                        |
| o48 | THROUGH THE HOOP! / Casually.                   | THROUGH THE HOOP! / Just like that.                   |
| o50 | HOW?! / Never mind how.                         | HOW?! / I don't even know.                            |
| o53 | Right. / AGAIN?!                                | Okay. / ONE MORE?!                                    |
| o54 | All good things. / GOT THEM!                    | Had to end sometime. / GOT THEM!                      |

## The ladder: driving, high, peak

| level     | for                                           | direction                                                                   |
| --------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| A driving | the floor: the grid, set-ups, throwaway lines | [thrilled, shouting at full voice, extremely fast, words tumbling out]      |
| B high    | nearly everything                             | [ecstatic, shouting at full voice, extremely fast, words tumbling out]      |
| C peak    | the winning kill, the winner, once a match    | [overjoyed, roaring over a stadium crowd, top of his voice, extremely fast] |

Nothing exists below A. How to write a line for him:

- **What the voice gets is not the caption.** `Level! We've got a game!` is sent as `LEVEL we've got a GAME!`: no stops or commas inside, one exclamation mark at the end, capitals on the words that matter. With the inner
  stops he says 1.8 words a second and breathes at each one; without, 2.8. Exception: the fear line (g18), kept as the owner liked it.
- **Never use**: quiet, soft, hushed, under his breath, dry, deadpan, conversational, deflated, sighing, pleading, laughing (it puts loud breaths in the gaps), `...`, a lone full stop.
- **Check every take** for a repeated word (about one short call in twenty; it can be cut out) and for whispering. What breathiness measures as, raw: cepstral peak prominence 15 to 18 dB in the takes the
  owner liked, 10 to 12 in those he called trash; some of those had no voiced sound at all. Pass: 13 or more, 45% voiced, median pitch over 245 Hz at B (215 at A, 265 at C).

## The chain

`tools/announcer/process.sh <booth|pa> in out [--gap s] [--tempo x] [--tick]`, out as .wav, .ogg (q7) or .mp3 (256k). **booth** is the game's: silence trimmed, high-pass at 75 Hz, breaths turned down 14 dB, two small EQ moves, one gentle
compressor, a limiter, -16 LUFS. Until round 5 it sounded "too underwatery": three echoes at 7, 13 and 19 ms were a comb filter, two hard compressors raised mud and hiss by 3 to 9 dB, and the tempo stretch
smeared consonants. All gone. `--tempo` stays for a line that will not fit; use it for nothing else. **pa** (echo and a hall) is an extra, not used in the game.

**Packing:** feed it runs/announcer/round5/chosen-raw/ (main tree): the picked, unprocessed take of all 307 recordings under their final names, repeats already cut out. `for f in chosen-raw/*: process.sh booth f
assets/voice/<name>.ogg --gap 0.12`. Never process round4/game-lines again: those went through the old chain. Lengths without the stretch are up to 15% over the seconds below.

## The game's lines

g01 to g40 are round 3's approved forty, re-punctuated for full voice; g03, g11 and g35 lost a repeat to fit. n01 to n98 are new. Colours ({a}, {b}, or one written out) are recorded in all four. Seconds are measured, the longest
colour, of the first half where there are two. Files: `<id>[.before|.after|.missed|.short][.<colour>].mp3`, `name.<colour>.1` and `.2`.

**For the system:** 37 lines run over their event's `maxSecs`, most by under 0.3 s; the ones to give more room, or to re-take shorter: g06, g08, g14, g31, g33, g38, g40, n32, n45, n60, n73, n84, n85, n94, n95. The names shouted first (`to`) add about a second. g29 now belongs to
`self`, since nobody can be caught by their own blast. g22 still waits for a grenade that knows it bounced.

| id  | event           | level | line                                                                        | s    |
| --- | --------------- | ----- | --------------------------------------------------------------------------- | ---- |
| g01 | mine.ahead      | B     | Watch OUT for [hit] MINES! / missed: Never MIND!                            | 1.05 |
| g02 | mine.ahead      | A     | CLEAR road ahead! [hit] WASN'T clear!                                       | 1.24 |
| g03 | missile.closing | B     | They've LOST it! [hit] NOT lost it! / missed: They've LOST IT!              | 1.09 |
| g04 | missile.closing | B     | Don't look BACK! [hit] SHOULD have looked back!                             | 1.02 |
| g05 | rocket.closing  | A     | That's going WIDE! [hit] That's NOT wide!                                   | 1.3  |
| g06 | bomb.ticking    | B     | LOADS of time! LOADS of time!                                               | 2.69 |
| g07 | bomb.ticking    | B     | Somebody TAKE it! [hit] NOBODY took it!                                     | 1.23 |
| g08 | edge.ahead      | B     | BRAKES! BRAKES! [hit] I said BRAKES! / missed: GOOD brakes!                 | 1.8  |
| g09 | jump.short      | B     | They'll MAKE this! [hit] They WON'T make this! / missed: They MADE it!      | 1.18 |
| g10 | jump.long       | A     | No CHANCE! [hit] Fair ENOUGH!                                               | 1.22 |
| g11 | hoop.approach   | B     | That's TOO HIGH! [hit] That's PERFECT! / missed: It WAS too high!           | 1.21 |
| g12 | lava.rising     | B     | Time to MOVE! [hit] Too LATE to move!                                       | 1.13 |
| g13 | ring.closing    | A     | PLENTY of room! [hit] LESS room!                                            | 1.25 |
| g14 | ram.closing     | B     | Here comes BLUE! [hit] There goes RED! / missed: And PAST!                  | 1.79 |
| g15 | start           | A     | Nice CLEAN start, please! [hit] Or NOT!                                     | 1.48 |
| g16 | quiet           | A     | All CALM out there now! [hit] NEARLY!                                       | 1.72 |
| g17 | brawl           | B     | Good CLEAN racing, this!                                                    | 1.93 |
| g18 | danger.low      | B     | Oh no, no no no, DON'T go in there! Red, DON'T go in there!                 | 4.66 |
| g19 | open            | A     | EVENING, everyone! Here we GO!                                              | 1.81 |
| g20 | first           | B     | And we're RACING!                                                           | 1.23 |
| g21 | kill.pea        | B     | With THAT?! Oh, well PLAYED!                                                | 1.84 |
| g22 | kill.grenade    | B     | Off the WALL! They MEANT that!                                              | 1.85 |
| g23 | kill.sonic      | B     | KNOCK, KNOCK!                                                               | 1.22 |
| g24 | multi.2         | B     | And ANOTHER! Oh, and ANOTHER!                                               | 1.72 |
| g25 | streak.5        | B     | Somebody stop BLUE! ANYBODY!                                                | 2.06 |
| g26 | shutdown        | B     | And BREATHE, everyone!                                                      | 1.49 |
| g27 | revenge         | B     | That was for EARLIER!                                                       | 1.37 |
| g28 | self            | A     | Nobody NEAR them! NOBODY!                                                   | 2.16 |
| g29 | self            | B     | That one was THEIRS!                                                        | 1.38 |
| g30 | flip            | B     | Other way UP, YELLOW!                                                       | 1.38 |
| g31 | wheel           | B     | THREE'LL do! Keep going! KEEP GOING!                                        | 2.83 |
| g32 | air             | B     | STILL going! [hit] And DOWN! LOVELY! / missed: Oh! NOT lovely!              | 1.56 |
| g33 | bowl            | B     | Stay UP there! Stay UP THERE!                                               | 2.56 |
| g34 | repair.low      | B     | Oh, you NEEDED that!                                                        | 1.58 |
| g35 | lead            | B     | That's GREEN in FRONT!                                                      | 1.46 |
| g36 | chase           | B     | Go ON, Yellow! GO ON!                                                       | 1.84 |
| g37 | matchpoint      | B     | One MORE! Nobody BLINK!                                                     | 1.66 |
| g38 | gungame.last    | B     | LAST one on the ladder! EASY now!                                           | 2.45 |
| g39 | win             | C     | One kill WINS it! [hit] And Blue's DONE it! Blue's done it on THREE WHEELS! | 1.98 |
| g40 | loss.close      | B     | Oh! ONE point! ONE POINT!                                                   | 2.63 |
| n01 | setup           | A     | Competitors are getting SET!                                                | 2.01 |
| n02 | setup           | A     | Choose WELL! It's a LONG night!                                             | 2.04 |
| n03 | setup           | A     | They were FRIENDS this morning!                                             | 1.82 |
| n04 | setup           | B     | Get in! Belts on! LET'S GO!                                                 | 2.03 |
| n05 | open            | B     | BIG crowd! BIG night! LET'S GO!                                             | 2.26 |
| n06 | open            | B     | The STADIUM! LISTEN to that!                                                | 1.79 |
| n07 | open            | B     | MELEE! Somebody's losing PAINT!                                             | 2.36 |
| n08 | open            | B     | TUNDRA! Brakes are OPTIONAL tonight!                                        | 1.97 |
| n09 | open            | B     | ATOMIC! Nobody look DOWN!                                                   | 1.83 |
| n10 | open            | B     | DOWNTOWN! It's ALL downhill from here!                                      | 2.23 |
| n11 | open            | B     | The PLAZA! Keep it off the FOUNTAIN!                                        | 2.63 |
| n12 | open            | B     | ROAD KILL! Check your MIRRORS!                                              | 1.76 |
| n13 | open            | B     | The DUNGEON! Stay OUT of the middle!                                        | 2.71 |
| n14 | open            | B     | HIRISE! Mind the GAPS! ALL of them!                                         | 2.35 |
| n15 | start           | B     | Everybody play NICE! [hit] There it IS!                                     | 1.93 |
| n16 | start           | B     | GO ON, then! [hit] THANK you!                                               | 1.12 |
| n17 | first           | B     | That didn't take LONG!                                                      | 1.37 |
| n18 | first           | B     | {a} strikes FIRST!                                                          | 1.84 |
| n19 | lead            | B     | {a} LEADS! Now HOLD it!                                                     | 1.85 |
| n20 | lead            | B     | NEW leader! Now the HARD part!                                              | 2.05 |
| n21 | tied            | B     | LEVEL! We've got a GAME!                                                    | 1.72 |
| n22 | tied            | B     | {a}'s drawn LEVEL!                                                          | 1.86 |
| n23 | catching        | B     | Here comes {a}!                                                             | 1.33 |
| n24 | catching        | B     | {a}'s got the SCENT now!                                                    | 1.92 |
| n25 | catching        | B     | Don't look round NOW!                                                       | 1.38 |
| n26 | away            | B     | {a}'s running AWAY with it!                                                 | 1.96 |
| n27 | away            | B     | Somebody CATCH {a}!                                                         | 1.98 |
| n28 | comeback        | B     | {a}! Where did THAT come from?!                                             | 2.47 |
| n29 | comeback        | B     | NEVER count {a} out! NEVER!                                                 | 2.36 |
| n30 | drought         | A     | {a} needs one! ANY one!                                                     | 2.49 |
| n31 | blowout         | A     | Somebody make a GAME of it!                                                 | 2.06 |
| n32 | matchpoint      | B     | ONE more for {a}! Just ONE!                                                 | 2.33 |
| n33 | matchpoint      | B     | This could be IT!                                                           | 1.33 |
| n34 | kill.gatling    | B     | ALL day LONG!                                                               | 1.48 |
| n35 | kill.missile    | B     | You can't OUTRUN that!                                                      | 1.36 |
| n36 | kill.rocket     | B     | Right on the NOSE!                                                          | 1.72 |
| n37 | kill.mine       | B     | EVERY TIME!                                                                 | 1.28 |
| n38 | kill.plasma     | B     | That's all it TOOK!                                                         | 1.26 |
| n39 | kill.ram        | B     | STRAIGHT THROUGH!                                                           | 1.5  |
| n40 | kill.crash      | B     | Who needs a GUN?!                                                           | 1.35 |
| n41 | kill.forced     | B     | Just a little SHOVE!                                                        | 1.77 |
| n42 | kill.pea        | B     | That COUNTS!                                                                | 0.9  |
| n43 | multi.2         | B     | TWO! Don't stop NOW!                                                        | 1.5  |
| n44 | multi.2         | B     | {a} wants MORE!                                                             | 1.82 |
| n45 | multi.3         | C     | {a}! Leave some for the REST!                                               | 3.02 |
| n46 | trade           | B     | Call it a DRAW!                                                             | 1.33 |
| n47 | long            | B     | From THERE?! You're JOKING!                                                 | 1.7  |
| n48 | pointblank      | B     | COULDN'T MISS!                                                              | 1.03 |
| n49 | clutch          | B     | {a}'s still IN this! HOW?!                                                  | 1.73 |
| n50 | nemesis         | B     | (name!) Not {a} AGAIN!                                                      | 1.87 |
| n51 | nemesis         | B     | This is getting PERSONAL!                                                   | 1.49 |
| n52 | nemesis         | B     | {a} won't leave them ALONE!                                                 | 2.05 |
| n53 | revenge         | B     | {a} never FORGETS!                                                          | 2.06 |
| n54 | revenge         | B     | Oh, that's been COMING!                                                     | 1.5  |
| n55 | duel            | B     | SOMEBODY GIVE!                                                              | 1.35 |
| n56 | again           | B     | SAME MISTAKE!                                                               | 1.25 |
| n57 | again           | B     | {a}! What did we SAY?!                                                      | 2.2  |
| n58 | shutdown        | B     | The run is OVER!                                                            | 1.45 |
| n59 | shutdown        | B     | {a} STOPS the run!                                                          | 1.73 |
| n60 | streak          | B     | WHO is going to stop {a}?!                                                  | 2.23 |
| n61 | streak          | B     | {a}'s UNTOUCHABLE!                                                          | 1.92 |
| n62 | ahead.sights    | B     | (name!) {b}'s got you in their SIGHTS!                                      | 2.32 |
| n63 | ahead.sights    | B     | MOVE! MOVE! [hit] DIDN'T move! / missed: They MOVED!                        | 2.06 |
| n64 | ahead.hunted    | B     | (name!) {b}'s right BEHIND you!                                             | 2.13 |
| n65 | ahead.hunted    | B     | Get OUT of there! [hit] Too LATE! / missed: They're OUT!                    | 1.45 |
| n66 | ahead.missile   | B     | BEHIND YOU! [hit] NEVER looked!                                             | 0.92 |
| n67 | ahead.wall      | B     | That's a WALL! [hit] FOUND it! / missed: MISSED it!                         | 1.24 |
| n68 | phew            | B     | I take it ALL back!                                                         | 1.74 |
| n69 | phew            | B     | Not TODAY!                                                                  | 1.38 |
| n70 | phew            | B     | HOW did they get away?!                                                     | 1.77 |
| n71 | camping         | A     | Any day NOW, {a}!                                                           | 1.44 |
| n72 | camping         | B     | {a}'s moved IN!                                                             | 1.58 |
| n73 | escape          | B     | {a}'s ALIVE! Don't ask me HOW!                                              | 2.7  |
| n74 | low             | B     | HOLD TOGETHER!                                                              | 1.19 |
| n75 | low             | B     | {a}'s hanging ON!                                                           | 1.81 |
| n76 | wheel           | B     | That's not coming BACK!                                                     | 1.4  |
| n77 | fall            | B     | WRONG WAY!                                                                  | 0.92 |
| n78 | burned          | B     | I SAID it was hot!                                                          | 1.7  |
| n79 | quiet           | A     | Nobody wants to go FIRST?! [hit] THERE we are!                              | 1.87 |
| n80 | lasttwo         | B     | Winner takes ALL!                                                           | 1.21 |
| n81 | out             | B     | {a}'s OUT!                                                                  | 1.51 |
| n82 | hill.move       | B     | It's MOVED! GO, GO, GO!                                                     | 1.67 |
| n83 | hill.fight      | B     | Somebody's got to GIVE!                                                     | 1.74 |
| n84 | jugg            | B     | {a}'s the BIG one now! RUN!                                                 | 2.32 |
| n85 | tag             | B     | {a}'s IT! Everybody AFTER them!                                             | 2.09 |
| n86 | clock.60        | B     | ONE minute! Make it COUNT!                                                  | 1.74 |
| n87 | clock.10        | B     | TEN SECONDS!                                                                | 1.17 |
| n88 | overtime        | C     | Next hit WINS it!                                                           | 2.01 |
| n89 | potato.out      | B     | Don't LOOK at it! PASS it!                                                  | 1.85 |
| n90 | lava            | B     | Get UP! GET UP!                                                             | 1.45 |
| n91 | ring            | B     | It's CLOSING! IN, IN, IN!                                                   | 1.7  |
| n92 | meteor          | B     | HEADS UP!                                                                   | 1.01 |
| n93 | final           | C     | THAT'S the match!                                                           | 1.63 |
| n94 | win             | C     | {a} WINS it! {a} WINS IT!                                                   | 3.18 |
| n95 | win             | C     | It's {a}! It's {a}'s NIGHT!                                                 | 2.94 |
| n96 | team.win        | C     | {a} team! They've DONE it!                                                  | 2.49 |
| n97 | close           | B     | By ONE! By a SINGLE POINT!                                                  | 2.04 |
| n98 | results         | B     | Same time TOMORROW?!                                                        | 1.53 |

Still thin against announcer-system.md's wanted numbers: phew, streak, the ahead / pay pairs, tag, hill, hazards, team play, and a mode's opening line, which has none.

## The trailer's lines

The re-cut (v2, docs/handoff/trailer.md) is built round seven of them; they are `trailer` in `data/announcer.json`, in the order they are heard, with loud / calm, the picture and its length. The AI
clips in use: `tools/trailer/voice/`. For calm, the direction that worked was "[level, relaxed, unhurried live sports commentator at normal speaking volume, matter of fact]" at stability 0.5; one-word calls
tend to come out twice.

The trailer's own directions (stability 0.35), a step under the game's:

- **control**: [loud, projected, full-voiced, deep chest voice, commanding title-fight introduction, steady]
- **A**: [loud, projected, full-voiced live sports commentary, quick, confident, smiling]. The fullest he has sounded in any round (about 230 to 290 Hz, against 355 for the game's B): the place to go if
  the game's lines turn out to be tiring.
- **lift**: [thrilled live commentator, full voice, voice lifting, very fast] for the warning; [loud, projected, full-voiced live sports commentary, proud, confident], stability 0.45, for the sign-off.
- **peak**: [overjoyed, loud, projected, full-voiced, delighted live sports commentary]
- Asked to be low pitched, he turns airy at once. Weight comes from projection.

## Round 2: the owner's voices, and the pace

2026-12-27. The owner on round 1: "The line delivery in all the samples that the agent found was way too slow paced". It was: 2.6 to 2.8
words a second. Files, IDs and numbers: runs/announcer/round2/README.txt (main tree). Inputs: tools/audio/announcer2.json.

- **IDs on fal**: it plays shared library voices by ID (Luke, Jett, Jerry B, George, Chris, Nathaniel). It refuses **The Hype Master**
  (`HzAAhauTpDM8BB0dAUgn`) and the one other voice tried from that page, on v4 (Hype Master on v2 too): "Voice not found". They are share-link
  voices; that they must first be added to the calling account is our reading, not something fal says. It needs an ElevenLabs account and API key of our own.
- **Eleven v4 has no speed setting** (ElevenLabs' docs; fal has none either). Multilingual v2 has one: at 1.2 it reaches about 5 words a
  second on a short line but the pitch goes flat. Not used.
- **What makes v4 fast**: the tag "speaking extremely fast without pausing for breath", several calls in one run, low stability and **no
  punctuation at all**. The same tag with full stops or exclamation marks fell from about 4 words a second to 3.1. Then `tools/audio/pace.py`
  (gaps, +8% tempo).
- **Result**: 3.7 to 3.9 words a second at broadcast, 4.0 to 4.5 at peak. A six-word call takes 1.3 to 1.7 s, a four-word one 0.8 to 1.1 s.
- **Hype**: the words "excited live sports commentary" throw the pitch from about 140 to 320 Hz. "Upbeat, grinning" and plain "excited"
  land between 235 and 290 Hz. Use those.
- **For the full script**: two to seven words, no commas, written to be recorded in runs of four to eleven calls and cut apart.
- Not checked: how long each library voice's owner has promised to keep it available.

## What the reference does

The Finals, season 9 launch trailer (110 s). It has no captions: transcribed on this machine from separated vocals, speakers told apart
by pitch, so who says what is a fair guess and not certain. Copies are in vidinspo/, never in git.

- **About 30 seconds of voice in 110**, in some 16 short bursts. Most are 1 to 2.5 s and 2 to 6 words; the longest is about 4 s.
  The delivery runs near three words a second.
- **It is match commentary, not a trailer voice.** No feature is read out, there is next to no joking and no sponsor read. The features
  (arenas, modes) are title cards near the end, with little or no voice over them.
- **One underdog's story holds it together**: a good start, a bad run, a deadline, one last chance. The lines say what is at stake;
  the picture shows the shooting.
- **The outcome is called on the cut**: the short verdicts land within about 0.1 s of a picture change. Longer set-up lines run across several cuts, over
  faces and slow shots.
- **Two voices, a higher and a lower**, swapping every line or two: one calls it, the other says what it means. They don't
  use each other's names or chat.
- **It shuts up.** Nothing for 27-45 s, 53-64 s and 72-92 s: the music and the action have those. The end card is silent too.
- About one cut a second (some 100 in 110 s, flashes included), and the overall level stays near -15 LUFS with or without voice: the music makes room.

## In the game (design, not built)

- **View only.** A `Commentator` in src/app fed each tick's events beside `Sound.handle` and `KillLog`: kill, pickup, land, boost, wheelOff, rule, win. Streaks,
  revenge, lead and air time are worked out there. It never writes to the world and draws its picks from its own random numbers, so it can't desync.
  Online each machine has its own commentator. A rejoin's silent replay is skipped.
- **One voice, one queue.** Each event asks with its priority. 5 (match point, the win) cuts in at the next full stop; 4 waits up to 1.5 s; 3 is dropped if not
  said within 0.8 s; 1 and 2 only after 6 s of quiet. At least 2.5 s between lines, 20 s per event type, a line once a match, rare ones once an evening.
  Several kills inside a second become one multi-kill call.
- **Whole lines, no splicing.** Colour lines are recorded four times. Cars are named only where a livery has its own line. If nothing fits, he says the plain variant.
- **Split-screen:** one commentator for the room, centred, on his own bus. Music to 55% and engines to 75% under him, 80 ms in, 400 ms out; explosions are left alone.
- **Options:** ANNOUNCER off / key moments (4 and 5) / full, a volume, subtitles in the lower third with his name.
- **Files:** mono Opus or Vorbis at 48 kbit/s, about 19 KB a line: 80 lines 1.5 MB, 300 lines 5.6 MB. Nothing before the title; the shared pack and the arena's own load with
  the loading card, and a line not there yet is skipped.

## Cost and licence

- $0.08 per 1,000 characters, directions included: about $0.0075 a call. 100 more recordings with retakes: about $1. From list prices; fal's bill wasn't checked. Spent so far: SPEND.md, "announcer:".
- ElevenLabs' terms let paid users use the output commercially, games and trailers named. Neither they nor fal say whose plan covers a voice bought through fal: ask fal before release, or make the
  final set on a paid ElevenLabs account of our own. Stores such as Steam ask for AI voices to be declared. Not legal advice.
- **He is a shared library voice**: others can use him, and his owner can withdraw him after a notice period we haven't seen. Record the whole set soon after it is approved, and keep the raw takes.
