# The freeze on the loading card (2026-12-26)

**Cause.** Teardown of the last match threw, the card's build was a promise nobody caught, so `ready` never came.
`WheelBatches` keeps one buffer per view in a list indexed by view. The reflection capture draws the scene too, with
`Renderer.view` still at the *previous* match's last view. After 3 or 4 split-screen views, a match (or the title's battle)
with at least two fewer views got entries 0 and 3 and a hole between; freeing it read `undefined.geo`. So the hang came one
match later: e.g. 4 players, then 1 or 2, then any next match. Same on Chromium (GL, Vulkan); not tied to an arena.

**Fix.** The capture draws as view 0; the list is freed with its holes in mind.

**The load path** (src/view/limit.ts: `limit`, `settled`, `twice`):

| step | limit | then |
|---|---|---|
| arena worker | 20 s | built on the main thread |
| arena geometry / car bodies / made textures | 30 / 20 / 10 s | main thread / a body that is loaded / main thread |
| a texture, model or image file | second try after 0.4 s | drawn without it |
| scene build | a throw | once more, then the card's error |
| textures, probes, shaders of the arena | 8 s on the card | the battle starts, the rest comes in behind it |
| the card | 75 s | error with a way out (car select; a guest leaves the room) |
| WebGL context lost | at once | error, a press reloads the page |

Freeing an object never throws past it; a frame that throws no longer ends the frame loop; the title shows without its
battle if that fails.

**Left.** A context lost in the middle of a battle leaves it without a picture until the next loading card. A model file that
neither arrives nor fails can still block in arenaGeo's synchronous request. One of my GL runs, beside two other browser jobs, lost its
contexts twice; no GPU reset in the kernel log, not seen again in later runs, cause not found. It does not hang the card.
