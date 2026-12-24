# Quality pass 2 (one agent per map; overnight, then deploy)

Owner, 2026-12-23, before going to sleep. Starts when the anti-tiling and pickup-placement agents have merged.

## What they asked for

- "I want a quality pass again on every map. But the agents need to know: if things are already quite good, it's
  okay, don't change stuff just because."
- "This time map changes are allowed." (Geometry, layout, collision, props, pickups if a change needs them.)
- "One area I want fixed specifically is the raised plaza area in Plaza: it's just an empty square, there's nothing
  there, nothing to drive around or whatever; it's so boring."
- "I also want more work on OOB stuff: some stuff is still shoddy, and some stuff, particularly on Downtown OOB: the
  water tower thingies are rendering as all black, at least in the level select recordings."
- "Do not make the agents stingy on budget; they need to prioritize quality work." (They added $10 to fal.)
- "Once all this is done, deploy."

## Rules for this pass

- Judge first. Go round your map (floor, every level, in the air, looking up, out and down; the arena-select orbit
  too) and sort what you see into: good (leave it alone), weak (fix), broken (fix first). Change nothing that is
  already good. Say in your report what you looked at and left.
- Map changes are allowed where they make the map better to play or look at: add things to drive around, over,
  through and behind; break up dead space; fix awkward spots. Keep what plays well. After any geometry change:
  the owner's rule still holds ("I should never have to back up unless I drove straight into an obvious wall"):
  tools/flowcheck.ts clean, tools/hitbox.ts within tolerance, tools/pickups.ts passes (one item per point of
  interest: see docs/handoff/pickups.md), spawns not facing walls, bots still drive it (a short tools/bots2.ts run).
- Out of bounds: anything still placeholder, flat, black, floating or shoddy beyond the walls, from every place a
  player can see it AND in the arena-select orbit.
- Keep the art direction, each map's lighting mood (docs/handoff/mood-<map>.md) and the anti-tiling materials
  (docs/handoff/antitile.md).
- Quality over thrift: use fal (Nano Banana 3 / the Tripo pipeline) wherever generated art gives a better result;
  reuse what exists first only when it is as good. Lettering always from our fonts; no real brands.
- **Bakes run on the CPU now** (GPU bakes were resetting the GPU and crashed the owner's desktop: do not re-enable
  them). A draft is about a minute, a full bake 3-10 minutes. Iterate on drafts; one full bake at the very end, in
  the foreground. Heavy jobs queue two at a time across all agents: expect to wait, and never end your turn while
  a job is queued or running.
- Own worktree; finish = full bake, loop + poster re-recorded, `pnpm check --release` passes, merge, a note in
  docs/handoff/quality2-<map>.md, ONE before/after sheet at runs/quality2/<map>/sheet.jpg in the main tree.
