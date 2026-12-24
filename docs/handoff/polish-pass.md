# Polish pass (queued: starts after the next deploy)

The owner's brief for the next phase, in their words and examples. Not a new art direction: they like the current
look. Polish and improvements on every stage. Budget is not a constraint (fal: use it where it gives a better result).

## What they asked for

- "Polish up stuff that's just weird, like textures that show detailed 3D interiors, because that's nonsense."
  (Read as: flat wall textures with rooms painted on them. Near the play space: real depth or interior mapping; far:
  plain lit glass, blinds, curtains. Confirm the reading with a still before building.)
- "Any untextured / procedural stuff."
- "General improvements to environments on every single stage."
- "ONE EXAMPLE (do not take this as the only thing to do): fix all tiling, and add blending between textures (where
  it makes sense) so everything looks beautiful and realistic (stylized in how we already look, though!)."
- "Everything can easily look good. It's lazy to just make it look like crap for no reason."

## Concrete example: HIRISE, the ground out of bounds (looking down from a deck edge)

Their screenshot: the street 40 m below is a flat purple-red gradient plane with soft orange blobs for lamps; traffic
is pairs of white and red dots floating in space ("the floating headlights are stupid") with no cars, no road, no lane
markings; neighbouring blocks' bases are flat untextured boxes (a pure blue slab, black slabs); a billboard on thin
poles stands on nothing. Wanted: a real street you can believe from above: road surface with lanes, crossings and
kerbs, pavements, street lamps as objects with light pools on the ground, actual (low-poly) cars carrying the head and
tail lights, shopfronts and awnings on the building bases, trees, parked cars, roofs of low buildings with plant and
detail, no flat colour slabs anywhere.

Do NOT hand this to the HIRISE arena agent (owner's instruction); it belongs to this pass.

## Known weak spots from earlier audits (starting list, not the full scope)

- Plaza: the mall and nearest blocks read as dark slabs over the 16 m wall.
- Downtown: nearest blocks dark below their lit windows; awnings clip the chase cam in places.
- Atomic: ground ring and cooling towers still dark after a small lift.
- Tundra: a few dark-albedo props (striped dome, red container, red barriers).
- HIRISE: mid-distance towers are flat boxes with speckle windows next to the two good facades.
- Perf to re-measure: Tundra surroundings +0.52 ms (new snow), Downtown +0.51 ms.

## How to run it (owner, 2026-12-22, replaces the earlier plan)

- "Let the agents work freely without having to verify everything constantly. It's important that meaningful visible
  work is completed; then fine-tuning can happen if needed."
- One agent per map, each in its own worktree (tools/agent-worktree.sh), about $3 of fal each. Before generating
  anything: look at what other agents have already generated (SPEND.md, runs/, public/ textures and models) and at
  the existing textures, and reuse them.
- The goal: "fix across every map anything ugly, sloppy, lazy, unfinished, procedural, out of place or just generally
  unpolished."
- So: no approval stills, no survey / perf tables / clip sets while working. Look with your own eyes (screenshots as
  you need them), build, move on. At the end: a full bake if lighting or geometry changed, `pnpm check` passes, merge,
  and ONE before/after sheet. Don't change gameplay geometry or collision (visual work only), keep 60 fps in 4-player
  (one perf look at the end, fix only if it's clearly worse).

## Queued after the nine map agents land (owner, 2026-12-23)

In this order (lighting goes last so nothing rebakes under it):

1. **Props, one agent, all maps:** "the wrecked cars on Stadium and some others, the props: they are still
   untextured." Every wreck pile, tyre stack, crashed car, container, barrel and other kit-primitive prop on every map
   gets a real model/material (pipeline for hero props, reuse the generated saloon / SUV). Fit the collision to the new
   shapes within the hitbox tool's tolerance (Plaza's wrecks are drawn as the saloon over the old box collision: up to
   0.30 m off; the owner complained earlier about hitboxes bigger than props).
2. **Downtown, second polish pass (parallel with 1):** the leftovers from pass one (awnings are thin slabs, sign boxes
   only in the texture, shop bays 6.25 m vs brick bays 4 m not lining up, the squeezed 3 m upper storey on the 8 m
   blocks, the billboard tower's repeating screen, far towers' speckle windows, the elevated train, the sky), plus a
   hunt for anything that makes no sense as a real street. (The owner's "windows on a tiny pillar" screenshot was
   from BEFORE pass one: the piers are already board-marked concrete. Keep the rule it stands for: every surface is
   the thing it would be in a real street; windows only on walls that could have rooms behind them.)
3. **Lighting mood, one agent per map (after 1 and 2):** "They're all bright now and it's good you can see well, but
   it's just globally lit; they have no vibes and no mood. Dungeon is closest to having vibes and mood but it's too
   green." Give each map its own lighting character (key direction and colour, contrast between pools and shade,
   motivated coloured accents, haze/volumetrics where they fit, grade) while keeping it readable to drive: don't go
   back to the too-dark maps the owner complained about earlier (Road Kill, Tundra's river).
