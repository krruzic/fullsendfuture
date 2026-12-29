# Rush 2049's menus, as measured (reference for src/ui)

Captured from the owner's ROM through the recomp's desktop build (v0.1.82, `--players 1|2|4 --input <script>`, the
window grabbed every 0.35 s at 1280x960 with the recomp's hi-res font). Stills and contact sheets are in
`ref/rom/menus/` (gitignored: never commit them): `mn_*` main menu -> sign-in -> mode -> battle track select -> 2P car
select -> battle, `cs_*` 4P car select (every row) -> GET READY -> 4P battle -> pause, `op_*` main menu rows, sign-in
and the cheats list. `*sheet_*.jpg` are the contact sheets. Sound wasn't captured (the recomp can `--dump-audio`).

## The kit every screen is built from

- **Backdrop**: one bright royal-blue printed-circuit pattern, with a big dark-blue disc behind the centre (on the
  main menu and the mode select the disc is the frame the column of rows sits on).
- **Title pill**: a long chrome-rimmed blue pill top centre with the screen's name (START GAME, SELECT MODE, SELECT
  TRACK, PLAYER 1). Left of it a green **B** orb with a green arrow pointing left (back), right of it a blue **A**
  orb with an arrow pointing right (forward). Every screen has them; on the car select each player's panel has its
  own pill and orbs.
- **Rows**: chrome-rimmed blue pills, white bold rounded caps with a dark outline. Two-column rows: a label pill and
  a value pill side by side (TRACK | BATTLE 4, POINTS | 15, NEG POINTS | ON, CAR | ROCKET ZX). Colours show as a flat
  colour bar inside the value pill. The PLAYERS row has an inline `◄ 1 2 3 4` selector with the chosen digit bright.
- **Selection**: the selected row turns yellow (label and value pill), dark text, with a small silver ball at its left
  end. Changing selection is animated: the old row and the new one each flip like a drum (squash to a line, come
  back in the other colour), ~0.2 s. Left / right on a value just swaps the text (no arrows drawn on values).
- **Lists scroll in a window**: the track select shows 3 rows, the car select 3 rows per player; moving past the end
  rolls the list (rows above / below the window fade out, partly visible). Down from the last row doesn't wrap.
- **Screen changes**: rows collapse to thin lines and the next screen's rows grow out of lines; title pill text
  swaps. No slides, no fades to black inside the menus.
- **Type**: one bold rounded, slightly wide face for everything (rows, titles); small caps for notes (SCORES WILL NOT
  BE SAVED). The cheats list is plain text on the backdrop, white labels / values, the selected line green / yellow.

## The flow

1. **Title**: key art + logo, PRESS START blinking. Start -> main menu.
2. **Main menu (START GAME)**: a column of rows on the disc: PLAYERS `◄ 1 2 3 4` (left / right), RECORDS, OPTIONS,
   AUDIO, VIDEO, CHEATS. A on START / PLAYERS starts; CHEATS opens the plain cheats list (ALL TRACKS, ALL PARTS,
   RESURRECT IN PLACE, FRAME SCALE, TIRE SCALING (the big-tyres cheat), FOG COLOR, CAR COLLISIONS, CONE MINES, CAR
   MINES, TRACK ORIENTATION, AUTO-ABORT, SUPER SPEED, INVINCIBLE, INVISIBLE CAR, INVISIBLE TRACK, BRAKES, BATTLE PAINT
   SHOP; earlier: SUPER TIRES, MASS, SUICIDE MODE).
3. **Sign-in (PLAYER n)**: per player, stacked (2P) or 2x2 (4P) small panels: JUST PLAY | CONTROLS, CONTROLLER PAK |
   n, NO PLAYERS, CREATE PLAYER; "SCORES WILL NOT BE SAVED". Each player confirms on their own pad; the screen says
   WAITING FOR PLAYER 2 over a panel until everyone has.
4. **SELECT MODE**: SINGLE RACE, PRACTICE, STUNT, BATTLE (one column on the disc).
5. **SELECT TRACK** (battle): left half: a dark-blue stylised map (the San Francisco peninsula) with the eight arena
   icons (white line plans) placed on it, the chosen one larger / inverted; right: a round porthole with a live
   fly-through of the arena, the arena's icon tilted into its lower half and a chevron under it. Bottom left, a
   3-row window: TRACK | BATTLE n, POINTS | 10 (5-steps), NEG POINTS | OFF/ON, MIRROR | OFF, WIND | slider. Left /
   right on TRACK changes the arena (porthole and highlighted icon follow at once). A -> car select, B -> mode.
6. **Car select**: one panel per player, all at once (2P stacked top / bottom, 4P a 2x2 grid of equal panels, no
   centre element). Each: the PLAYER n pill with its B / A orbs, the car on a chrome cradle pedestal (car seen 3/4
   from above, slowly turning), a 3-row window: CAR | name, TRANS. | AUTOMATIC (battle: BATTLE), HANDLING | NORMAL /
   ADVANCED / EXTREME, ENGINE | 3.2L HP V6..., TIRES | RADIALS..., FRAME | HEAVY / LIGHT, WINGS | SMALL / LARGE
   (stunt), COLOR 1 / 2 / 3 | colour bar (battle: only with the BATTLE PAINT SHOP cheat), then rims. No stat bars.
   Each player scrolls on their own; A on any row = done: the rows fold away and a GET READY TO RACE plaque sits on
   the pedestal; B takes it back. When everyone is done, the battle loads.
7. **Battle**: 2P stacked, 4P quadrants; centre logo strip in 2P.
8. **Pause (PLAYER n PAUSED)**: a dark translucent box over the paused views, the title in purple-blue caps, a plain
   text list: CONTINUE, OPTIONS, CONTROLS, AUDIO, VIDEO, RUMBLE PAK, RESTART, QUIT. Only that player drives it.

## Our screens against it

The flow and the controls below still follow Rush; the look is now our own (FSF LIVE broadcast, docs/style.md "Menus"),
so the "match" column is about the flow, not the kit.

| Rush screen | ours | match | where we differ, and why |
| --- | --- | --- | --- |
| title | title | logo + PRESS START over the art | the art is the live attract battle (the game's own render) |
| main menu | main menu | disc + row column, title pill, orbs, yellow drum-flip selection | rows: BATTLE / OPTIONS / CREDITS / QUIT (we only have battle); players join by pressing a button instead of a PLAYERS selector |
| sign-in | (none) | - | no profiles / controller paks: a pad joins its seat by pressing A on the title or the car select |
| select mode | (none) | - | one mode |
| select track | select arena | map with the 8 arena icons on the left, live porthole fly-through with the icon tilted in, rows window bottom left: ARENA / POINTS / NEG POINTS + our extras (TEAMS, RULEBOOK, CPU CARS; weapons and wheel loss are in the rulebook) | the map is a plain blue board (no San Francisco), and the rows window is taller (6 visible) because we have more rules |
| car select | car select | per-player panels all at once, 2x2 for 3-4, stacked for 2; PLAYER n pill with orbs; car on a cradle pedestal; 3-row scrolling window; A = done -> READY plaque on the pedestal; B undoes | stat bars (the brief asks for them; Rush shows none); paint, livery and rims always on (Rush hides paint in battle); TEAM row when teams are on; no handling setting, no wings row (wings are always on) |
| pause | pause | PLAYER n PAUSED, translucent box, plain list, only the pauser drives | CONTINUE / RESTART / QUIT only |
| (results: battle just ends) | results | the same kit | a podium and a stats table: the brief asks for kills / deaths / accuracy |
