# modfx (what the match rules look like)

2026-12-27. View only: nothing here is read by the simulation. Stills: runs/modfx/ (main tree).

- **src/view/fx/hazards.ts**: the marks on the ground (ring line, wrong side, stop line, lava's light and hot edge, cracks, hill,
  meteor targets) are part of the arena's own shader, so they follow ramps, decks and walls. `withRules` puts in only the
  blocks the match's rules can use: any other match has the old shader to the letter. At most 13 uniform vectors.
  Also the materials: lava, curtain (ring and hill), the shell of light on a car, the halo.
- **src/view/rulesView.ts** sets their numbers from the match state and its clock (a late joiner sees the same), and draws the
  bomb, the rams of EVERYONE'S A RAM, embers, splashes, burns. `glow` lights cars (arenaLights.ts), `edge` is the view's rim and
  `heat` the shimmer (both in post.ts's grade), `floor` keeps a camera over the lava.
- **src/view/fx/lavaMask.ts**: floor / wall / nothing on a 144 x 144 grid, 700 cells a frame from the match's start.
- Brightness is in levels of the finished picture: multiply by `uRuleK.x` (`Renderer.unit`), which follows the hour.
- The lava is seen coming up in the warning's last 1.7 s and sinking in the calm's first 1.8 s. It burns only while the phase is
  "up", as before.
- LOW / MOBILE: the lava's plates come from the noise texture instead of cells, no shimmer, fewer embers. The rest is the same.
- A new ground mark: a block in hazards.ts, its uniform in RULE_U, its switch in `ruleFeats`.

Left: no look of their own for grip (ICE RINK), gravity, MEGA boost pads, SUPER wings, roulette changes; the lava has no
screen reflections in it.

## The hot potato's bomb (2026-12-27, modfx2)

- Model and pictures: `bomb` in tools/blender/skin_props.py (`blender -b --python tools/blender/skin_props.py -- bomb`): `solid` is
  the cradle, `spin` the bomb with its chains. No generation. The coat's channel of `bomb_m.webp` says where the iron glows.
- **src/view/fx/bomb.ts**: `MOUNTS` has each body's place for it (a new car needs a line; without one it is guessed), the fuse
  (laid point by point each frame), heat and ticks from the fuse's clock, the leap, the blast. Levels: `bomb`, `fuse`,
  `bombHalo` in glow.ts. Its light goes through ArenaLighting `lamp`, its shimmer through post.ts `hotAt` (not on LOW / MOBILE).
- A cloaked carrier's bomb is hidden with the car. A special skin with something on its boot has the bomb standing in it.
