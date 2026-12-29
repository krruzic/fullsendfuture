# What runs next (owner, 2026-12-27)

In order. All three deploys below are approved in advance by the owner; each still has to pass the deploy checks.

1. **Wait for every agent now running to merge:** shader/uniform-limit fix (blocks any deploy), menu fixes (records,
   online menus, rules menu, results screen with who-killed-who, RANDOM arena), car effects (team underglow on every
   car and calmer, own-view invisibility, shield fit), second special liveries (fal-designed, Canadiana, ice cream
   cone, pencil, cruiser light bar).
2. **Deploy and push to GitHub first** (owner, when asked: "yes, deploy before day/night cycle"): release check,
   perf run on all nine arenas, the new GL shader checks.
2b. **Day/night cycle agent.** Owner: "get an agent on the day/night cycle (with proper skyboxes and obviously
   lighting) on all maps (aside from completely indoors ones, which I think is only Dungeon)". Start from the day/night
   notes in docs/handoff/gfx-scene.md and graphics-next.md. Visibility stays a priority at every hour.
3. **Deploy and push to GitHub** (release check, perf run on all nine arenas, the new GL shader checks).
4. **CPU behaviour agent.** Owner: "vastly improve CPU behaviour. One thing they do a lot is drive circling each
   other. It doesn't happen if there's only 1 CPU, so they are influencing each other's behaviour and getting stuck
   driving around in tight circles. Also make them shoot more often when they have a clear shot or are right up
   against someone." Known from the map pass (docs/handoff/map3-*.md): cars pinned against each other in fights are
   most of the remaining stuck time (HIRISE), bots rarely use boost ramps, never go for Stadium's hoop, fall off
   Tundra's open bridge/tower edges, barely use Atomic's bowl.
5. **Deploy and push to GitHub again.**

## Added 2026-12-27: runs alongside the CPU behaviour agent (after the day/night deploy)

**Out-of-bounds texturing agent.** Owner: "Please, finally properly texture everything that's OOB. The tall buildings
in the background of Downtown and Plaza (and one literally in the Plaza map). The big warehouse in the background of
Atomic. And remove the awnings and shop signs around the boost ramps that are on Downtown. I don't know why those were
added, it looks really stupid."
Their screenshot (Downtown, a middle-roof boost ramp seen from behind): at the ramp's lip stand a big dark fascia with
a neon IRON ROSE TATTOO sign, a yellow taco sign on its end, a striped red/orange awning and a black scalloped awning
strip, i.e. shop-front dressing sitting on a roof beside the ramp, in the flight path's view, attached to nothing.
Remove all of that around all five Downtown boost ramps. Background towers behind are flat grids of lit windows.

Also small UI oddities from the 2669704 deploy screenshots (any agent in the menu lane): the car select's "Pick tag"
hint is drawn over tall cars; on phones the enemy direction arrows can sit under the FIRE button.

**Day/night tweak** (owner, same day; starts when the day/night deploy reports, so its bakes don't disturb the deploy's
frame-rate runs): "Make the day/night cycle only 7 minutes long and make it start at a random time of day when on
cycle."

**OOB budget** (owner): "The budget will cover everything: we have textures we can use that we already use other
places, and if not I'm pretty sure the $4 left in fal will be enough. If not, tell the agent to report back that more
money is needed." So: reuse existing textures first, fal within the cap, no cap raise; report if short.

**Landing page re-shoot** (owner: "the website also needs to be reshot"). Runs after the OOB texturing, the day/night
tweak and the CPU work have merged (so it is shot once, on the final look), and before the last deploy so it ships
with it. All clips and stills on the landing page predate: the lighting/AA/shadows build, the map rework (Stadium's new
hoop and run: see docs/handoff/map3-stadium.md, `pnpm site:shots --only=hero,wings`, `--only=arenas --arenas=stadium`),
the new liveries, pickup halos, the results screen, the phone layout, day/night. Also the arena-select loops/posters if
OOB texturing changes what they show.

## 2026-12-27 evening

- Fourth special set (all thirteen cars) is with the livery agent (`liveries4`, $6 on fal, cap $73). Owner's three
  ideas: an itasha, a ricer, the crank's car on Pip; kintsugi rejected and being replaced.
- **When the fourth set has merged:** the owner: "the headlight agent needs to check every special skin because I
  already know some aren't set up properly." Send the car-lights agent over all 52 specials (4 x 13) plus standard
  colours: lamps lit in the right places, nothing else glowing, props and lettering not covering lamps.

## 2026-12-28

- **Trailer re-cut with the announcer's lines: LAST.** Owner: "Just save that for once everything else is done and
  deployed and pushed." Then: cut the approved voice lines into the trailer (the end card keeps "PLAY FREE IN YOUR
  BROWSER"; no spoken call to action), re-shoot shots that have changed since (liveries, lamps, glass, edge lamps, fog,
  rockets), and "make a rendering of the trailer (once finalized) that's under 50MB but is the full length if at all
  possible; if not it's fine."
- Open, waiting on the owner: is the announcer's player naming by HUD colour fine; Gun Game rocket / grenade swap;
  whether CPU rockets feel harsh.

## 2026-12-28 afternoon

- Owner: Plaza greenery ("one last gameplay thing") is with an agent (`plazagreen`). "Once it and every other agent is
  done, deploy and push." Pre-approved. Running at that moment: perf D's merge, the voiced trailer cut (v2; v1 kept),
  the recording page's edit-wording feature. The trailer will need re-shooting for Plaza afterwards: the owner knows
  ("that's a problem for later").
- After the deploy: one combined look at master from all four perf merges; the 3400G is still in the owner's hands
  (rig paused: docs/perf.local.md.paused, git-ignored): measure the merged perf total when it is free.
- Small open: the green blast ring on Plaza is cut off flat at the bottom (seen by perf B, predates its merge).
