# photomode (PHOTO MODE on the pause menu)

2026-12-28. Pictures: runs/photomode/ (main tree), made by `node --experimental-transform-types tools/photoshots.ts [plan] [--ui]`.

- **Files**: src/app/photo.ts (the mode), photoCam.ts (the camera and what it may not pass), photoPaper.ts (name tags, frames), rewind.ts (a battle put back), src/view/develop.ts (many drawings into one picture, the film
  looks), src/ui/screens/photo.ts + src/ui/photo.css (panel, hints, pad / keys / mouse / touch). Loaded when the pause menu first opens.
- **Who draws**: while `Game.photo` is set, Game.frame() stops at it. Nothing updates the scene but `lightStill` (another hour), `stepStill` (a tick on) and `syncStill` (after a rewind). **Anything new that is updated in
  Game.frame() or fed events in Game.step() must be in these too**, and what it remembers in `Game.rewindable`, or a step leaves it behind.
- **Stepping on** (local only, 5 s at most): the real `World.step` on the last commands held, events to the scene alone (no sound, HUD, score or stats). `Rewind` notes the world and the views once, before the first step, and
  writes everything back in place on leaving or on STEP ON's left; `worldHash` is compared and a difference is a console error. test/photo.ts plays on 500 ticks after it against a twin.
- **Online**: the lockstep goes on in the same frame; Game.step() does not touch the scene. The mode asks a stand-in for the world (`freeze()`: cars, clock, lifts, who is invisible, as they were), never the live one.
- **The picture**: `Renderer.still` (its size) and `Renderer.paper` (where a finished picture goes). Pictures are averaged after the grade, in linear light. AA is off for the print: the drawings are its edges.
- **Size**: the screen's shape, 2160 rows and 3840 columns at least on a computer (the screen's own if larger, 34 MP at most); 1080 rows on a phone or on MOBILE. Halved, twice at most, if nothing comes out.
- **Presets**: SHADOWS, AO and REFLECTIONS go to HIGH while the mode is up (not on a phone / MOBILE) and back after. Car textures stay the preset's.
- Wheel blur is the tyres' own tread blur, on or off. Spray and smoke have none.
