# Graphics: what the owner asked for after two days of play (2026-12-26)

Their notes from playing: "the biggest issue I felt was it's hard to see people far away but still straight in front
of you when doing split-screen… things aren't as sharp", and "the lighting is too glarey". Asked whether the lighting
feels right for a modern successor to Rush, they wanted every item on this list done:

1. Anti-aliasing (there is none: `antialias: false`, no post AA).
2. Real-time shadows: cars only have a blob; nothing casts on them.
3. Bloom / glare: too many things glow now that the scene is darker (lamps, signs, pickup beams, boost strips, light
   cone sprites). Higher threshold, fewer emitters allowed to bloom.
4. Ambient occlusion where surfaces meet.
5. Reflections that include moving things (cars, explosions) on polished / wet floors.
6. Sharper shadows from the key light (the bake is soft; sunlit Road Kill reads smudgy).
7. Colour discipline: fewer fully saturated colours competing; one or two accents per scene.
8. Texture sharpness at grazing angles (anisotropic filtering: check it is on).
Plus split-screen sharpness (render resolution per view, the 1.5 device-pixel cap on HIGH).

Two lanes: **image** (post chain: AA, sharpness, bloom, grade, emissive calibration) and **scene** (shadow maps, AO,
reflections, the passes they need). Reference for the feel: clean, crisp and readable like Rocket League or
Trackmania, with the moods the arenas already have.

## Later (owner: "though we should get the other stuff better first")

**A day/night cycle on all maps.** Design note for whoever builds the shadow and lighting work now: arena light is
baked (one lightmap set per arena, with direction and AO). A cycle needs either several baked sets per arena blended
over time (memory x N) or the sun / moon as a real-time light with real-time shadows over a baked sky + lamps base.
Build the key-light shadows so a moving key is possible later: don't bake assumptions about a fixed sun into the new
real-time shadow path.
