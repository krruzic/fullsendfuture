# The landing page

`site/` is FULL SEND FUTURE's front page: static HTML and one stylesheet, no framework and no build step of its
own (as QUICKLORE's and Grudge's); the only script plays the clip in view. In
production it is the front door at `/` and the game is at `/play`
(`tools/server.ts`; an old `/?arena=...` style link is redirected to `/play?...`); on the dev server the game stays at
`/` (and `/play`) and the page is at `/site/`. `pnpm build` copies `index.html`, `site.css`, `img/` and `fonts/` into
`dist/site` (`site/vite.ts`, a Vite plugin).

Short on purpose (the owner: "not a ton of text, simple short key stuff, make it seem fun"): a hero with the four-way
split and PLAY, the paddock ticker, four big numerals, four beats (a line and a loop each), the nine arenas on their
accent colours, the controls in one line, PLAY again. The look is the menus' FSF LIVE broadcast (docs/style.md "Menus"):
the same fonts (`fonts/`, copies of `assets/fonts`, OFL), colours and arena accents (`src/ui/identity.ts`); if an
accent changes there, change it in `index.html` too.

## Art

Every picture is the game itself, taken from this tree's capture server (tools/lib/capture.ts) by `site/tools/shots.ts`, so it can be redone
whenever the arenas, cars or HUD change:

```
pnpm site:shots                                  # everything (~25 min in four runs side by side), or --only=hero,wings,weapons,rules,couch,arenas,art
pnpm site:check                                  # full-page screenshots at 390 to 3840 wide into runs/site/, checks, page weight
```

- **Hours** are pinned per shot (`hour=`; on CYCLE a match starts at any), spread over day, dusk and night, and several
  cars wear special liveries (`seats` in shots.ts). A match is started again from its first tick once the page has
  loaded, so a search and the film of its pick see the same battle.
- `hero` and the second half of `wings` put P1 on the Stadium's bunker's south ramp at speed (a whole car at its ride
  height, 28 m/s): over the roof's crown, wings out, through the hoop, down past the north kicker, while CPUs drive
  everyone else. Several seeds and start times are simulated first without frames; only runs that go through level and
  end on their wheels count, with everyone alive at the first frame (the poster), and the busiest is filmed. The hero
  stops at 3.6 s: after that the car meets the north wall. If the bunker, kicker or hoop move, the run (`DIRECTOR`) needs a
  new start: the log says `MISSED the hoop` / `through, not clean` per try.
- `wings` starts with the boost ramp over Tundra's river, between the station's halls (`RIDES.river`).
- `weapons` (ROCKET ARENA; Road Kill, Downtown, Atomic and Plaza are searched for the window where P1 fires and hits most
  with a wreck by its rocket mid-window; `--weapons=arena,...`), `rules` (KAIJU at Downtown, MOON BATTLE at Atomic, FLOOR
  IS LAVA at Tundra with the tide up, MICRO MACHINES at Melee, cut together: the moon over the core
  while its rule is on the HUD, KAIJU and MICRO MACHINES at the busiest moment of their first 24 s), `couch` (two team-mates stacked against two CPU cars, team light under every car;
  HIRISE and Plaza, a bright busy window; `--couch=arena,...`). A window with P1 wrecked, stuck or on its roof is passed
  over (`view`, `wrecked`). Every clip's lead-in runs its last half second on the page's clock too, so nothing that
  fades on that clock (a hit's red flash) is caught mid-way on the first frame. `--only=peek --q="arena=...&rules=..."
  --at=3,5,7` writes small frames to runs/site/peek/ to choose a cut.
- `arenas`: one still per arena, 1280 wide: a car on a scripted ride (`RIDES`: a boost ramp, the hoop, Atomic's bowl) with
  the camera beside it (`CARDS`: hour, car, seconds into the ride, degrees / metres round the car, `up` for a dark place), so a card follows its
  ride when the arena changes. A dark or blown-out frame is flagged (the Stadium at night and the Dungeon always are).
  `--only=arenas --probe [--arenas=plaza] [--t=2] [--hour=18] [--ride=...]` writes sixteen cameras round the car to
  runs/site/cards/ to choose from (`--cams="x,y,z,lx,ly,lz[,fov];..."`: the cameras given). Nine cards: 3 x 3 on desktop,
  two columns below 1100 px with the ninth running the full width.
- `art`: the share image `og.jpg` and the PNG icons (the mark), laid out in
  `site/tools/art.html` with the page's fonts over the hero's poster.
- Quality: every clip is rendered at 2x the size it is shown (deviceScaleFactor 2, the ULTRA preset: the beats 1920 x
  1080, the hero 2560 x 1440) and stepped at 60 fps on Playwright's virtual clock (the HUD animates on the page's clock),
  saved as lossless PNGs, then encoded once at the size it is shown: H.264 Main, level 3.1, 8-bit 4:2:0, 30 fps, faststart
  (`encode`, `MB`, `WIDE` in shots.ts: hero 1280 wide and 1.6 MB, beats 960 and 1.1 MB, and `hero.tall`, the left half
  of the split, for phones), with a WebP poster of the first frame. `--encode` redoes only the encodes.

## Playing the clips

The script at the end of index.html. At most two clips play at once (one on a phone or tablet): those most in view,
nearest the middle, or under the mouse. The others are stopped with their poster showing, and all but the last one
played give their decoder back (no source, `load()`). Where the browser refuses to start one, a play button shows on it.
The arena cards are pictures, never video. The page used to run up to five 1080p60 clips side by side, AV1 10-bit where
the browser said it could: 89% of the frames dropped in Firefox (owner: "all choppy").

`node --experimental-transform-types site/tools/plays.ts [--url=...]` scrolls the page in Chromium and the installed
Firefox, desktop and phone size, counts clips at once and dropped frames, and tries blocked autoplay with a tap.
