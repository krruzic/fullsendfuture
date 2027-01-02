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

## 2026-12-28 evening: saved for after everything else (owner: "save this until everything else is done")

**Boundary wall lips.** Owner, with a picture of Dungeon's wall foot (a rocky curved skirt, about a car-height tall,
rising steeply from the floor into the blue rune wall): "A lot of maps have like a curved lip on the edges of the
boundaries, which I like, but I think it should be a gentler curve so you can actually use it to your advantage. Right
now it just sends you crashing basically. […] Like, pull it out more and make it curve not so steeply."
So: on every arena that has a curved skirt at the foot of its boundary walls, extend it further out onto the floor and
make the curve gentler (a wider radius, a shallower start), so a car can ride up it and carve back down, or use it to
turn, instead of being pitched over. Atomic's full bowl (docs/handoff/map3-atomic.md) is the reference for a bank that
rides well; Tundra's river bank fix (0dd32a8) shows what a too-sharp foot does to a car (0.26 m nose clearance).
Collision must match what is drawn; check props, pickups, spawns and lanes that sit at the wall foot; bots; bakes.

Running when this was written: pickup rules (held weapons vanish, power-up timers, Dungeon repair route), Atomic ooze,
ground material blending + ice tiling, Plaza lawn landmarks + kerbs. The 3400G rig stays paused until the owner says.

## 2026-12-29: after the quiet-machine check of master (12e517e) reports

Owner: start four art agents, "then deploy and push" (pre-approved; fix anything the check found that a player would
notice first).
1. **Melee out of bounds:** "vastly improve the OOB of Melee (I like what was done for Stadium, it looks awesome)".
   Reference: docs/handoff/stadium2.md, runs/stadium2/high-day.jpg.
2. **Tundra in bounds:** "vastly improve the inbounds look of Tundra, particularly the boundary walls: the new textures
   with the orange stuff is okay but a bunch of it is nonsense still, and don't just do that: look at all the inbounds
   stuff, just make it look better basically."
3. **Road Kill concrete:** "make the overpass walls and pillars and stuff like that in Road Kill not look so tiled and
   boring: like, no overpass wall is perfectly identical across the whole thing."
4. **Atomic's centre column:** "fix the center column in Atomic: it just looks strangely textured and repetitively
   tiled."
Reference for all: "the walls of Dungeon are really good: they have the irregular markings and stuff that make it look
real."
Still saved for last after these: the boundary wall lips (gentler curve), the trailer re-cut for Plaza etc.

## 2026-12-29: owner's conditions on the four art agents and the deploy

"When they're done please verify the work, especially Tundra, and if there's any bad tiling or things that I'd say
look bad, send it back to fix. And before deploy, reshoot the stage select stuff and website stuff."
So, in order:
1. As each of the four reports (Melee outside, Tundra inbounds, Road Kill concrete, Atomic column): LOOK at its
   pictures myself at full size (not thumbnails), by day and night, with the owner's eye: repeated tiles, stretched or
   nonsense surfaces, flat single colours, hard blobs, things that float, glow or look pasted on. Tundra hardest.
   Anything like that goes back to the same agent with specifics. Repeat until clean.
2. Then a re-shoot agent: every arena-select loop and poster (several arenas changed since they were last recorded:
   Stadium, Tundra, Atomic, Melee, Road Kill, Dungeon, HIRISE, Plaza), and the landing page's clips, cards and share
   image (Plaza planted, new exteriors, car lights, marks, spray, etc.).
3. Then deploy and push.

## 2026-12-29: venue map on the arena select (after the current deploy)

Owner, with a picture of Rush 2049's battle stage select (a blue line-art map of the city with each arena's outline
drawn on it as its icon): "Ours is much better, but one idea I like from it is how you can see the stages all laid out
over the city. WITHOUT ruining our menu and UI design, is there any way we can get something similar? Like, just the
vibes of it is neat: knowing all the stages exist in a shared world in the stage select screen." Agreed plan ("yes"):
a quiet venue-map layer in the existing arena select: a stylised regional map in our colours, nine markers that are
each arena's real top-down outline generated from its geometry, the selected one lit with a leader line to the card,
RANDOM pulsing all nine; layout otherwise unchanged; drops out on phones if it crowds.
Region: the owner wants a REAL region, not an invented name ("it would end up being corny"); not yet chosen: asked.
Region chosen by the owner: **Calgary and the Rockies** ("Do it, Calgary is good"). Real geography only (the city's
name, the Bow and Elbow rivers, the foothills, the Rockies to the west); no real landmarks, teams or company marks;
made-up brands stay. Layout agreed: Downtown / Plaza / HIRISE in the core, Stadium just south, Road Kill on a highway
interchange, Melee at an airfield on the edge of town, Atomic out on the prairie (fiction: Alberta has no nuclear
plant), Tundra in the mountains to the west, Dungeon under the old town. The announcer may say "live from Calgary".

## 2026-12-29 evening: owner's order, pre-approved

"The final kill cam: very cool. But it cuts off as soon as the car dies; it needs to continue for a sec or 2 after.
Once this is fixed: deploy, reshoot trailer v1 and v2, and push to GitHub."
1. Replay holds through the aftermath (agent `broadcast2`, running).
2. Deploy master (carries hit-feedback variant E, chosen by the owner, and the replay fix) and push.
3. Re-shoot BOTH trailer cuts in the current game: v1 (no voice: the owner called it "really good": same edit, new
   footage) and v2 (the voiced title-fight cut; voice stem swappable for the owner's own recordings later). Both keep
   their sub-50 MB renders. Then push (the trailer tooling / edit lists; the films themselves live in runs/).
Still parked: boundary wall lips (gentler curve); announcer line recording by the owner; a tenth arena (skatepark or
oil rig suggested); 3400G measurement; Tundra's download size; Stadium clay blotches; camera inside a wedged car; the
weakcheck console errors.

## Overnight (owner went to bed, 2026-12-30)
Owner: "Please, accomplish everything we discussed once the two agents are finished." (the two: perf4-geo, Station exterior)
- **Own drawing path** (owner: "yes lets do it, but lets let the current agents finish"): arena, surroundings and cars drawn by
  our own WebGL2 code instead of three.js (docs/handoff/webgpu-plan.md, spike on wt/webgpu-plan: 3.45 -> 1.23 M instructions a
  frame). Start when perf4-geo has reported. Second stage (owner: "all four views in one submission yes"): each object sent
  once for all views (instancing + clip distances), on top of the own path.
- **Not** per-view resolution scaling (owner: "even if its logical it can still be annoying, people will notice").
- WebGPU: parked; spike ready for the 3400G.
- 3400G: off (owner suspects its power brick); rig paused; held for it: tuned pacer (wt/perf4-scale), perf4-gpu-held (4),
  wt/perf4-cpu stack (3; the audio one needs the owner's ears), backend comparison, webgpu spike.
- **Venues** (owner: "The station map looks good, so integrate it to the menu. I don't really want it downtown, the CP railyard
  would be good. And move dungeon to somewhere in foothills industrial (or somewhere like that, I just want stages more spread
  through the city) and put stadium where McMahon is."): in progress.
- No deploy without the owner's word.

## After the deploy (owner, 2026-12-30)
- **Fake 3D interiors behind windows** (owner: "explore making proper false 3d indoor environments? For the shop windows on
  downtown and station and maybe elsewhere. Like how SimCity 5 and Spider-Man 2018 does it. But it needs to be efficient and
  cheap, it doesn't need to look perfect, just better than what we have."): interior mapping in the window shader (a room
  ray-cast per pixel from a small atlas / cubemap of rooms, no geometry), Downtown shop windows and Station's street blocks
  first, then elsewhere. Explore = prototype + cost on the 3400G-class budget + before/after pictures, then the owner decides.
  Note Station's street-block rooms were built as real geometry in the exterior rebuild: this could replace them and help
  Station's GPU cost.
- Deploy waits on: Station speed fix (ses_d36cb1ec8ffeHG2OVr89DFumZq), post-snag fix (ses_d368bb586ffeVWD54OCKmS0h8H).
- Jam (joinaigamejam.com): research in ~/Projects/jam2027/research/trailers.md; no game-specific design before Jan 1 CT.

## Owner, 2027-01-01
- Running: power-up respawn rules (one per type in the world or in use; clock starts at expiry / holder's death + 30-90 s;
  frenzy instant); study of Rush 2049's gatling and shield against ours (research, proposal only).
- **Next, after those:** Tundra radical redesign. Owner: "Tundra map still sucks, the ice is just super annoying and the ski
  jump is just boring. Once these other things are done I want a radical redesign of the tundra map, still snow themed (no
  ice) but something totally different that ideally reuses all the stuff we built for it."
- Live: 597380a4 (screen wake lock on every device; the owner confirmed the TV stays awake). Rollback images only on the host.
- Parked: 3400G runs (Station confirm, interiors, held perf), music track change mid-match, mine height verdict,
  slow-line loading wait (LONGEST_FILES 8 s: owner has not answered), jam (joinaigamejam.com; game-specific work allowed
  from 2027-01-01 Central).
