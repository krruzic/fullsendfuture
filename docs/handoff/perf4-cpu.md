# Performance round 4: the main thread and the architecture round it

Worktree and branch `wt/perf4-cpu`. Method: `tools/instr.ts` (new) counts user-mode instructions with Linux `perf` over the same
600 frames of the same battle; one build repeats within 1 to 2% on the main thread. **The other columns (other threads, graphics
process, cycles) are not that steady: one run said +20% for the graphics process, three runs said -3%.** Use `--runs=3` for them.

## Result (3400G, owner's settings; the merged work 83ac81e against master before it, fe07622; two pairs of runs each)

**With four views the gain is frames, with two it is headroom.**

|                                     | plaza             | melee          | hirise         | all                               |
| ----------------------------------- | ----------------- | -------------- | -------------- | --------------------------------- |
| four views, 1200x676, no vsync      | 13.97 -> 12.89 ms | 13.51 -> 13.07 | 14.39 -> 13.68 | **+5.6% +-0.9 frames**            |
| two views, the same                 | 9.90 -> 9.96      | 11.07 -> 10.94 | 10.53 -> 10.55 | +0.1% +-0.4: the GPU is the limit |
| main thread's own limit, four views | 12.34 -> 11.16    | 11.59 -> 10.63 | 12.61 -> 11.43 | +10.0% +-0.7                      |

With vsync all of it holds 59.6 to 60 fps before and after. The script's part of a frame: four views 11.62 -> 10.44 ms (Melee), 12.72 -> 11.30
(HIRISE); two views 8.00 -> 7.53, 8.09 -> 7.74. Late refreshes: 0.2 and 0.8% before and after with four views.

- **Without vsync the worst frames got longer** (four views: HIRISE p99 22 -> 64 ms, Melee 21 -> 45), most likely the main thread running further
  ahead of the GPU and waiting in one go when the browser's queue is full. With vsync it does not show: p99 23.7 -> 23.0 and 19.9 -> 18.8, worst the
  same. HIRISE's frame of 34 to 37 ms with two views: "Lost frames" below.
- GC (one trace each, Plaza and HIRISE): four to eight small collections in some 3.6 s, 2 to 2.7 ms each, no large one, before and after.
- The machine stayed up all night (30 December, 45 s of rest between runs, 53 to 74 C). When it switched itself off the evening before,
  perf4-gpu's run was on it.

Instructions, development machine: four views -16.8 to -17.7% (Dungeon, Stadium, Melee; Station -16.8%), two views -15.8% (Plaza, Melee, HIRISE).

## The profile before (million instructions a frame, four views)

Since round 3 the main thread had grown again: Plaza 17 -> 26.9. (Counted with the replay recorder and the announcer on.)

| part of the frame                       | Plaza              | note                                                                                 |
| --------------------------------------- | ------------------ | ------------------------------------------------------------------------------------ |
| the views' drawing (three.js)           | 17.7               | 2.6 of it only V8 searching objects of too many shapes (megamorphic loads)           |
| trees, small plants                     | 3.0 + 0.4          | half of it `Math.hypot`; Plaza only                                                  |
| sim / bots                              | 1.1 / 0.7          | HIRISE 1.8 / 1.1; bots' worst ticks are ten times the middling one (a new nav field) |
| shadows and stand-ins                   | 1.3                |                                                                                      |
| poses, cameras                          | 0.6                | HIRISE 1.4: the cameras' rays                                                        |
| HUD                                     | 0.57               | WebGL, no layout or style work a frame                                               |
| moving lights, edge lamps, day, effects | 0.3 to 0.45 each   |                                                                                      |
| replay recorder / sound / announcer     | 0.30 / 0.25 / 0.15 | the recorder is about 1%                                                             |
| rumble and hit feedback, input          | 0.02 / 0.09        |                                                                                      |

**The audio thread, which nobody had counted, costs as much as two thirds of the main thread**: 16 to 20 million a 60 Hz frame; on the
3400G 6.5 to 7.1 ms of CPU a 60 Hz frame, 39 to 43% of a core. Plaza, by unplugging: two reverbs about 5, limiter and
clipper 2.6, filters recomputed every sample 2.2, panners 1.6, engines 1 to 2. The page's culling worker is another 5.

GL calls a frame: 3620 (Plaza): 440 the camera's matrices, 640 textures, 360 vertex arrays, 360 draws, 310 state switches.

## Merged

| commit (title begins)    | what                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| tools/instr.ts           | the counter; `--calls`, `--profile`, `--callers=`                                                                                              |
| Trees and the light grid | squares instead of `Math.hypot`; signed integers                                                                                               |
| Sim: a ball looks only   | rays and balls skip triangles whose box they miss: sim -7%, simhash identical                                                                  |
| The views' passes        | uniforms sent once a draw, not twice                                                                                                           |
| Sound: a loop            | silence not scheduled again every frame                                                                                                        |
| three.js: objects of one | the largest: one shape per kind of object, a card per material, uniforms by place, typed caches                                                |
| The arena's own tables   | compared once a frame, sent when changed                                                                                                       |
| Capture server           | **it did not notice edits to vite.three.ts and served the old three.js**: earlier A/B runs of such edits may have compared a build with itself |

Photo mode's rewind no longer writes back what three.js believes the card was sent (left over from round 3).

Proof: simhash 30 of 30; 428 tests; before the rebase seven arenas identical or within tolerance, Stadium and Tundra differ from
master by as much as master differs from itself; after it Plaza and Atomic identical. Station cannot be compared: `pixdiff` never settles there, on master too.
Not done: online, phones in hand, marathon, `lateshaders` (it did not finish in 15 min).

## After the first merge

| what                                                             | on the 3400G                                                                                 |                                            |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------ |
| the camera in one uniform block (-380 GL calls)                  | main thread's limit +1.5% +-0.3 (plaza 1.2, melee 1.9, hirise 1.3)                           | **merged**                                 |
| shared textures keep a unit of their own (-160 to -220 GL calls) | +0.1% +-0.3                                                                                  | **dropped**: fewer binds alone buy nothing |
| filters and panners worked out once in 128 samples               | audio thread 7.1 -> 6.3 ms a frame (HIRISE), 6.6 -> 5.8 (Stadium): -12%; frame rate the same | **merged** on the owner's word             |

The recordings are in the main tree's `runs/perf4/audio/` (before.wav, after.wav, README.txt): the same 22 s of a Stadium fight, no music. Up to 10 kHz the
two are alike within 0.3 dB; **from 10 to 16 kHz the new one is about 2 dB louder**, in both of two takes, some 25 dB under the rest. On a
bare 200 Hz tone a filter closing leaves artefacts 37 dB under it at worst.

## Lost frames with vsync (3400G)

The lost frame in HIRISE was not this round's: the build before it (fe07622) has it, too. The main thread is idle in it; the graphics process is stuck in
one command (trace categories `disabled-by-default-gpu.service` and `disabled-by-default-gpu.decoder` name it). Two causes, both older, both mended:

- **The culler's index buffers grew in the battle**: `bufferData` of 2 to 3 MB, 5 to 8 ms each, in HIRISE with two views at 17.1 and 17.4 s. In every arena,
  2 to 18 times in 100 s, as late as 95 s, more often with four views. Each player's and each inset's view now has its full room (1 to 6 MB) while loading.
- **Canvases drawn anew in the battle** (the Stadium's screens; the Station's boards are made the same way, not measured): `CopySubTexture`, 16 to 19 ms each. They
  are kept in ordinary memory now (`willReadFrequently`).

Frames over 24.5 ms in 1500: Stadium, four views, 11, 7, 9 -> 1, 2, 3. HIRISE, two views, four runs: none left at that moment.
(Measured on 6555402, before the rebase onto perf4-geo's work; not run on the machine again after it.)

Left, not mended:

- HIRISE, two views: now and then a single frame of 33 to 34 ms at no fixed moment, the script at 8 ms in it (two in four runs of 25 s). Cause unknown.
- A `bufferSubData` of 8 to 9 ms at about 16.9 s in three of six traces of HIRISE. Cause unknown.

## The firsts of a battle

The first kill was 30 to 36 ms of script in one frame on the 3400G, later ones 18 to 25. No shader, texture or sound came late: it was some dozens of functions
called for the first time (blast, wreck, scorch, respawn choice, kill feed, WRECKED card, announcer), 0.3 to 2 ms each. `tools/firsts.ts` compares the first of
every kind of event with the later ones, by function with `--profile=`, and prints a mark of the battle to show that it is the same one.

- **`Game.tryOut` (src/app/tryout.ts)**, behind the loading card: 45 ticks of a staged fight in a World of its own, drawn unseen three times, then put back
  with photo mode's `Rewind`. Not the battle's own World rewound: `NavGrid` counts what it has searched in a tick, and the CPU drivers then drove differently.
- **`CarViews.makeReady`**: the weapon models and shield sizes of the weapons this arena has, for each car (first shield: 26 -> 9 ms on the desktop).
- `Rewind` had three faults, photo mode's too: its one line for all arrays turned a thousand matrices into arrays of objects (every later frame
  +0.7 ms on the desktop); textures of numbers were not sent again; nor all of a vertex buffer that was hidden just then (old scars came back).

| 3400G, four views, vsync, 1500 frames, three runs each, 5ff8de3e against 7f0a9932 | before           | after            |
| --------------------------------------------------------------------------------- | ---------------- | ---------------- |
| Stadium, script in the first kill's frame                                         | 33.7, 35.8, 32.3 | 24.1, 23.7, 25.0 |
| Melee, the same                                                                   | 31.6, 30.6, 32.9 | 21.2, 21.1, 20.3 |
| Melee, the frame at 26.1 s (a pickup)                                             | 34, 35, 34       | under 24.5       |
| Launch to the battle's first counted frame, both arenas, middle                   | 17.9 s           | 18.1 s           |

So the first kill still takes more than one refresh in Stadium, as later kills do. Loading: +0.15 to 0.25 s on the desktop. Steady frames: -2.5% instructions.
**Measured before the rebase onto the own path**; since then on the desktop only (first kill 37 -> 23 ms, middle of five; pictures and battles the same as master's).

Not confirmed, or open:

- All three new Melee runs lost one frame (33 to 35 ms, script 7 to 9) at 14.5 to 14.7 s of the battle, no old one did. On the desktop nothing else is uploaded
  or compiled there. It looks like HIRISE's lone frame above; whether it is this change's is not known. A trace with the decoder's categories would tell.
- Not covered: the crowd, sounds, rumble, the slow motion of a big blow, the results' first frame (some 140 ms on the desktop, at the cut). The first train, meteor and
  winning kill were looked at on the desktop only.

## The catalogue

| technique                                      | verdict                                                                                                                                                                                                              |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| object shapes, megamorphic reads               | **done**, the largest gain. Left: geometries (seven classes)                                                                                                                                                         |
| per-frame allocation                           | 0.14 MB a tick from the sim, the rest small. A scavenge took up to 21 ms on the busy desktop, 0.8 on the 3400G in round 3. Scratch vectors in car.ts would halve it: risk to bit-identity for no measured gain. Left |
| sim and bots in a worker                       | **prototyped, no**: below                                                                                                                                                                                            |
| rendering in a worker (OffscreenCanvas)        | **no** for now: below                                                                                                                                                                                                |
| audio graph                                    | **worth more than the sim**. Next: reverb in mono or at half rate, one limiter fewer, unplugging silent loops. All need ears                                                                                         |
| announcer in a worker                          | no: 0.15 M, and it reads the whole World                                                                                                                                                                             |
| texture decoding, geometry, culling in workers | there already                                                                                                                                                                                                        |
| uniform blocks                                 | camera: done. One per material would save some 200 more calls and touches every shader                                                                                                                               |
| vertex arrays, redundant binds                 | cached already; textures: tried, dropped                                                                                                                                                                             |
| state switches (310)                           | come from drawing in material order; another order changes pixels at equal depth                                                                                                                                     |
| matrices, sorting, scene walk                  | once a frame since round 3; the walk now reads one shape of mesh                                                                                                                                                     |
| own path for static draws                      | left to perf4-geo                                                                                                                                                                                                    |
| replay recorder                                | 1%: `Object.assign` on some sixty objects a tick. Typed arrays would halve it                                                                                                                                        |
| tuning compared every tick                     | 1%; a version number would do, but tools write into the tuning directly                                                                                                                                              |
| WASM / SIMD                                    | no: below                                                                                                                                                                                                            |

**Sim in a worker** (plain copy of what the views read, node). Main thread per tick: Plaza 1264 k -> 723 k instructions, Stadium 1210 -> 733,
HIRISE 1661 -> 754: 2 to 4% of the frame, as unpacking the copy costs half of what it saves. It does take the slowest ticks
(p99 1.6 to 3.6 ms on the busy desktop) off the main thread. Against it: a tick more input delay; lockstep, rejoin, replay, photo mode, sound, HUD and
rumble all read the live World; the moving lifts and trains would have to be kept in step in both threads. Flat shared memory would cut the copy,
and needs `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. We can set those: it is our own node server
(tools/server.ts), on `/play` only, provided the proxy passes them on.

**OffscreenCanvas** (assessed, not prototyped). It moves some 80% of the main thread, saves none, adds messages. On a machine bound by its GPU the frame
rate stays; what improves is that input, sim and menus never wait for a draw. 42 of 174 view files use `document` or `window`, the views read the
live World (so the sim must move along or be copied), and the picture is a frame later unless input goes straight to the worker. Worth another
look only if a trace shows input waiting on submission.

**WebGPU** (assessed). Its savings are in what costs here: bind groups and render bundles would take out most uniform, texture and vertex array
calls. But three.js's WebGPU renderer takes no GLSL: 142 `ShaderMaterial`s and the `onBeforeCompile` patches would be written again, as well as
vite.three.ts, the packed target, the culler's index buffers and the resolves, and WebGL kept beside it for who lacks it. With pixel equality to prove for
ten arenas. The GPU's own work stays the same. Not for this machine.

**Loading and memory.** Card to battle with the CPU at half speed varied from 7 to 24 s between runs of the unbundled dev server: no verdict,
and nothing here was aimed at it. Seen: 0.93 to 1.02 GB of textures at HIGH while the title's arena and the next are both there, 190 to 235 MB of heap.
On 8 GB shared with the GPU that is the number to work on.

## The owner's questions

**Port the game to Rust and WASM? No; what you were told is right.** On the 3400G the GPU needs 11 to 13 ms a frame with four views and 9 to 10 with two, the script 10 to 11 and under 8. Of those, sim and bots are 6 to 13%, over half is three.js and the browser's WebGL calls, which WASM makes through the same JavaScript door. One hot
loop would be a candidate: rays and balls against the arena, 5 to 14% before this round and less now. Halving what is left gives a few per cent of a thread that is not the limit. The sim runs identically in
node and the browser today, and a port would have to prove that again.

**Electron? Right as well: not faster by itself, same engine.** It gives a fixed Chromium, chosen flags, a shippable app and controllers without the
browser's first-press rule. One correction: a shared-memory sim worker does not need it, our own server can send those headers. Worth trying
on the 3400G, each with `clean` and `vsync`, none of them tested:

- `--use-angle=gl`, `gl-egl` and `vulkan` (the last with `--enable-features=Vulkan`): the only one that may matter for the GPU's or the driver's share;
- `--in-process-gpu`: saves the way between two processes (the graphics process takes 7 ms of CPU a frame there); less stable;
- real full screen with the HUD in the game's own canvas: the browser's compositor thread takes 4.4 to 5 ms of CPU a frame there.

All of them can be tried in plain Chromium first, without building an app.
