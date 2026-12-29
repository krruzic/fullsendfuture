# battlemarks (what a battle leaves behind)

2026-12-28. The owner: "scorch marks where things explode, and debris from wrecks that stays for a while." Pictures: runs/battlemarks/ (main tree), made by
`node --experimental-transform-types tools/markshots.ts`. View only: nothing in src/sim changed; clients may differ a little.

- **src/view/fx/marks.ts**: the marks. Each is cut out of the arena's own collision triangles by a box turned to the surface, so it follows slopes and steps and ends where the surface ends. A blast marks each face it
  reached (floor, wall, up to three), each with the slice of the blast that face cut, and nothing goes through a wall. No mark on: faces that are not drawn, liquid, lamps, pads and boost ramps, lifts, parked cars.
- **It multiplies** what is there (a share of the lit floor), so day, night, shade and headlights need no work and lane paint shows through. Glow and wet shine are a second draw of the same triangles that adds, only while
  something is hot, or lies on snow or ice.
- **The ground's kind** comes from fx/ground.ts, a face at a time: the tables SOOT, OPEN, BITS, MELT in the vertex shader. A new kind of ground wants a line in each.
- **src/view/fx/marksPixels.ts**: the atlas (1024 px, no files, art worker): soot, broken, hot, bits. `MARKS` in marks.ts: tile, size, life, heat by weapon. `Fx.scorch` picks.
- **src/view/fx/litter.ts**: the wreck's pieces, one instanced draw with a spot of shade each from the pools' batch; a special skin's own roof prop is a mesh of its own (as many as there are such cars). Asleep until a car
  drives through. It took the place of the Kenney debris (16 meshes, files deleted). Two of the wreck's real wheels stay where they lay when the car respawns.
- **LEVELS** in both files: the caps by preset. Buffers have one size, made with the match and freed with it.

## The instant replay (docs/handoff/broadcast.md)

The tape tells `Fx.handle` the recorded events once more. So `Fx.cut(to)` first takes away every mark, piece and smoking place made after battle time `to` (each remembers its `when`), and the replay lays them again as they happen.
They are not the same to the inch (random turns), and what a full ring had recycled in those seconds does not come back. What fell between the replay's end and its beginning (a second after the win) is lost.
Photo mode's rewind (src/app/rewind.ts) needs nothing: it finds the buffers and lists by itself.
