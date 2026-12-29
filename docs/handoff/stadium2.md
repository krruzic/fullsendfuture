# stadium2: the Stadium's outside, crowd, screens, flags, wall

2026-12-29. View only: no collision, no sim change, the arena's geometry and its bake untouched. No fal spend. Pictures:
runs/stadium2/ (main tree).

- **Outside**: src/view/env/stadiumOut.ts (a `surround` like the other arenas'). Ground level is 0. Drum: two open
  concourses, club glazing, folded cladding, raking piers, the name in letters, four sponsor gates, four ramp towers,
  footings under the floodlight masts (the masts are still stadium.ts, now down to the ground). Apron, coaches, stalls, the
  FSF LIVE compound (trucks, dishes, crane), ring road, car parks, avenues, boulevard, city, hills, a blimp.
- **Who sees it**: `low` (all that ends under the rim) is drawn only for a camera outside the bowl or over its rim
  (`userData.beforeView`, put on the backdrop by game.ts). A player's camera gets `high`: towers, hills, blimp, a few
  draws. Something new out there that is taller than 50 m belongs in `high`.
- **Parked cars** are plaza.ts's simple instanced ones (some four thousand), not tools/parkedcars.py's: those are 1,050
  triangles each at their simplest. The ground's shader and `parked()` use the same hash, so each has its shade under it.
- **Crowd** (stadium.ts): `seatLight` = the bake by day, plus floodlight spill by night. Three sections in eight wear a
  player's colour (`fansOf`) and stand for his kills. `surge` = a wave both ways round, `thrill` = camera flashes,
  `w.over` = everybody. One shader, no geometry added; the same on every preset.
- **Screens** (stadiumScreen.ts): one canvas for lettering; feed and sponsors laid in by the shader. `Feed`: six fixed eyes
  with a lens that follows the leader, 320 x 180, into a sheet of 20 frames; `Renderer.inset` / `shoot`. None is taken
  while no view has a screen in it. A replay is the sheet run again, and only if the feed had the car in it.
  A second: MEDIUM 4, HIGH 6, ULTRA 8; LOW and MOBILE none (`SCREEN_FEED`, game.ts).
- **Flags**: cloth in the vertex shader, normals from the same function, light through the weave.
- **Wall**: arenaView.ts `wallWear` (joints, screws, tyre arcs, splashes); sponsor boards between rib and corner in a
  steel surround (boardSpots.ts, `Board.trim`). A job that reshapes the wall must look at the boards' `r` and `on`.
- The arena select's orbit is higher and farther out (tools/arenaloops.ts ORBIT.stadium).
- **Cost** (four players, stock HIGH, this machine, tools/abperf.ts against master): GPU 8.08 -> 7.48 ms and frame 16.1 -> 17.3 ms in running
  battles, GPU 8.96 -> 8.18 and frame 14.7 -> 12.7 on one frozen moment (no feed is taken in that mode). The two disagree by
  more than either shows: no loss that can be told from the noise, and none ruled out under some 7%.
