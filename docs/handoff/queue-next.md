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
