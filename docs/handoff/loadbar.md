# The loading card's bar

It was a CSS animation of 1.6 s that knew nothing of the loading: full 1.8 to 7.3 s before the battle on the desktop, up to 21 s on a slow
processor, a minute on a slow line. Now it is the time gone by as a share of the time the loading will have taken.

- **Who says what**: `src/view/loadSteps.ts` names the twelve steps the loading waits for, in order; whoever does the work reports (`step`, `pieces`): the
  arena worker by message after each of eight stages, the build after each slice, every texture, the shaders the driver has finished, every car of the
  try-out. Nobody listening: nothing happens. **A new long piece of loading needs a report**, or it looks like the step before it taking long.
- **`src/ui/loadBar.ts`** (no DOM; `test/loadbar.ts`): what is left = the steps to come, by this device's last load of the arena (localStorage
  `rushbattle.load.v1`), else by `data/loading.json` and how fast the device has been so far; downloads by bytes and the line's rate. The first
  battle's bar knows the device from the title's battle (`SpeedTest`). It never goes back and is full only with the battle's first frame.
- **It moves while the page is busy**: the way ahead goes to the browser as a `transform` animation (119 frames in two seconds of a blocked page).
- **`tools/loadbar.ts`** loads arenas and fails (`--check`) on a bar that is full over 0.3 s early, goes back, stands still over 1.5 s (a tenth of a long
  load) or is short of 80% when the battle comes. `--cpu=4`, `--mbit=5`, `--phone`. After a change to loading, on a quiet machine and a release build:
  `--cases=cold,learned,learned --runs=2 --learn`, then prettier. Curves and tables: the main tree's `runs/loading/`.

| ten arenas, two loads each | full before the battle, s (worst) | furthest from the truth (mean, worst) |
| -------------------------- | --------------------------------- | ------------------------------------- |
| desktop                    | 7.3 -> 0                          | 67, 83% -> 8, 24%                     |
| processor 4x slower        | 21.3 -> 0                         | 85, 92% -> 6, 11%                     |
| 5 Mbit/s, first visit too  | 64.9 -> 0                         | 88, 98% -> 6, 14%                     |

## Loading itself

- Not slower: 0.1 to 0.4 s faster in the four arenas compared (three pairs, old and new in turn).
- **Station's extra 3 s**: 3.0 of its 6.4 s are its geometry in the worker (0.8 to 2.1 elsewhere), 1.7 the scene, 0.3 what comes in after it. Its faces
  below the ground were each tested against all faces of an 8 m square; now 2 m (`lightmapUV.ts`, `arenaGeo.ts`): the worker's work -17% Station,
  -36% Atomic, the geometry the same byte for byte. Left: `drawnTris`, the triangles built twice (`arena.tris`), the light map's charts.
- The car select starts the chosen arena's geometry (not with RANDOM, not online): 1.0 to 1.2 s less on the card after a second there.
- On a slow line the worker's own files and the cars come before the textures: at 5 Mbit/s the geometry had timed out after 30 s and was built again
  on the page. First battle after some 20 s instead of 31 to 66.
- **Unchanged, the owner's call**: the card waits 8 s for files and then starts the battle without them (`LONGEST_FILES`). At 5 Mbit/s the first
  battle in an arena therefore starts without its textures, as before; as it starts some 40 s sooner, they come in later in the battle.

Phones: `all: revert` in phone.css clears every desktop rule inside a screen; the card's hour (dial, gaps) and the bar are written out there in full.
