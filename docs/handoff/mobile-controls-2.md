# Mobile controls 2 (queued: starts with the map-fix agents, after the graphics SCENE lane has merged and deployed)

Owner (2026-12-26): "Make mobile controls simpler and more intuitive." What felt wrong: "too many buttons. I was
thinking just the stick can be gas and brake basically. And slide and wings can be the same button, since you can
only do one or the other based on whether you're in the air or not."

So:
- **The stick drives.** Left thumb: left/right steers; pushing it forward is gas, pulling back is brake (and reverse
  per the current rules: brake with the wheel straight until reverse engages; brake + steer still does the brake-turn
  180 and starts a drift). Analog: how far forward = how much throttle. Work out the feel properly: a dead zone, what
  the stick at rest does (coast), whether a light auto-gas makes it nicer, how braking while steering hard stays easy
  on a thumb. In the air the stick still pitches with wings out.
- **One context button for SLIDE / WINGS**: on the ground it is the slide (handbrake); in the air it opens the wings.
  Its label and icon change with the state.
- **FIRE** stays a big button. That should leave the right thumb with two main buttons.
- Everything else gets out of the way: LOOK BACK, DROP WEAPON and PAUSE small and at the edges (or folded into
  PAUSE / a long-press where that is natural); manual shift buttons only with a manual gearbox, as now.
- Keep the existing options (left-handed mirror, size, opacity) and add a choice to go back to separate GAS / BRAKE
  buttons for players who prefer them.
- The HUD must stay clear of the thumbs; update the car select hint, the HOW TO PLAY panel and the pause menu's
  controls list for touch; update tools/mobile.ts so the flow test drives with the new layout.
- Not verified on a real phone before: say plainly what still needs one.
