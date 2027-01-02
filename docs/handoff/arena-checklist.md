# Arena polish checklist

The owner: "we want it polished and perfect like Station ... everything we've ever sent back for polishing touches" (2027-01-02, for the Lodge). Every point here has been
sent back at least once on some arena. Build to it; answer it point by point before an arena is called done.

1. **Tiling and flat colour.** No visible repeat on a large surface: break it with blending, macro variation, decals, drifts, tracks, wear. No big area of one plain material
   (Station's stone: "one flat grey-green block pattern over everything"). Blend only loose over hard (snow over timber); built edges stay crisp.
2. **Textures follow the form.** Courses, planks, shingles, logs, beams and trim land where the geometry has them and meet at corners (Station's tower: "textures don't even line
   up logically"). Nothing stretched; one shared foot a wall.
3. **Seams.** No steps in brightness between light map pieces, no pale hairlines, no slivers, no trim running on inside walls. After a bake look along every ramp, roof plane
   and long wall, day and night.
4. **Nothing painted that should be built.** Windows are frames in reveals with glass, rooms behind them (interiors.md; flat on LOW and MOBILE); lit rooms agree with the glow
   outside; where the real room is behind a window, it shows.
5. **Nothing cut off, buried or intersecting.** A cover test on every facade element (Downtown: 32 shopfronts cut; posts through awnings; lamps in mid-air). Nothing floats or is sunk.
6. **Nothing unnameable or low-poly where the eye goes** (teal blob finial, box taxis, square balusters). Parked vehicles are varied models.
7. **The undetailed corners.** All round the arena and its surroundings from everywhere a camera gets: over walls, from roofs, through windows, intro, replay, respawn, photo mode.
   Do not build what cannot be seen.
8. **Light at every hour.** Warm inside against cold outside, a golden hour that does not blind, a readable day; signs readable at night; no blotches; nothing glows at noon;
   edges, ramps, pickups, cars and danger readable in a quarter view.
9. **Collision and driving.** Hugs what is drawn; never have to back up; no lip, snag, wedge or perch; posts slide; the camera never inside geometry (two-player views too).
10. **Play rules.** One spawn of each weapon; power-ups one of each; fair spawns; boost reaches nothing it should not; mines readable beside every lamp; cover and sight lines;
    CPU drivers use all of it and do not stall.
11. **Cost.** What is outside is culled from views that cannot see it; shadow maps cut to what they light; the arena's shader keeps its waves on Raven (perf3-B.md); draws,
    triangles, texture memory, download and loading in line; no leaks; LOW and MOBILE look right.
12. **The package.** Intro, replay, respawn and winner cameras in motion; ambience, PA; select picture and loop, site card, card text, tips, loading card, map entry; records carried
    over or reset with a reason; the release check in one run.

Pictures for the review: each face of the building and each corner from the chase camera and from eye height, inside, on the roof, through the windows both ways, four views, LOW and
MOBILE, each by day, at golden hour and by night; close-ups of the three surfaces most at risk of tiling; before and after.
