# Perf 4: the resolution pacer, frame pacing, fixed costs

**State (2026-12-30): merged, measured on the 3400G.** `runs/perf3400/p4-*.json` in the main tree. One 30 s run a cell unless it says
otherwise, owner's settings.

## What it does now, against master

|                                                          | Plaza                       | Melee      | HIRISE                       |
| -------------------------------------------------------- | --------------------------- | ---------- | ---------------------------- |
| 2 views: settles at                                      | 1440x810                    | 1440x810   | 1440x810 (3.5 s at 1680x946) |
| 2 views: master                                          | 1440x810                    | 1200x676   | 1440x810, then 1200x676      |
| 2 views: late after 3 s, new / master                    | 0.1 / 0.1%                  | 0.4 / 0.2% | 0.6 / 0.3%                   |
| 2 views: size changes, new / master                      | 0 / 0                       | 1 / 0      | 2 / 1                        |
| 4 views: settles at                                      | 1200x676 (11 s at 1440x810) | 1200x676   | 1200x676                     |
| 4 views: late frames of 1800, new / master, same session | 4 / 3                       | 7 / 5      | 14 / 15                      |
| 4 views: size changes, new / master                      | 1 / 2                       | 0 / 0      | 0 / 1                        |

(p4-tuned2g and p4-tuned4h; master with two views is from p4-tuned2, some hours before.) Four views: 25 late frames against 23 of
5400, which this cannot tell apart: Melee stood at one size on both sides and still differs by 2. With two views it is a little later
than master where it draws 44% more pixels. Plaza with two views gains nothing: earlier tunings held 1680x946 there, 0.2% late.

It took seven tunings on the same three arenas and the same seed. Other arenas have not been tried on that machine.

- **The game's time by the refresh** (two runs a side, Melee and HIRISE, four views): on-time frames whose step was over 1 ms off,
  3.7 to 6.5% before, none after. Late frames 0.4 against 0.5%.
- **Reflections and still shadows apart** (one GPU run a side, Plaza and HIRISE): the two together, dearest frame in a hundred, 2.8 ->
  2.1 and 3.1 -> 2.1 ms. Late frames unchanged (0.45 against 0.4%).
- **Backends** (master, Melee, four views at the floor): GPU ms 12.13 default (ANGLE on GLES), 12.15 GL, 12.13 GLES, 12.03 Vulkan;
  Vulkan's frame 13.4 ms against 13.0. None is better.

## Why it sat at 1200x676 with two players

**The pacer, not the card.** To leave the floor the old rule asked for a GPU time under 7.2 ms (`gpu x 1.44 < 13 x 0.8`). With two
views master's card needs about 10 ms there, while 60 Hz holds up to about 14.5 (round 3's vsync runs):

| GPU ms a frame (1 s windows, vsync) | 13.5 | 14.5 | 15  | 15.5 | 16  | 17   | 18   |
| ----------------------------------- | ---- | ---- | --- | ---- | --- | ---- | ---- |
| late refreshes, %                   | 0.1  | 0.7  | 1.7 | 4.4  | 7.0 | 12.6 | 19.8 |

## Measured on the 3400G (owner's settings, 30 s of battle, one run each)

Master fe07622. `runs/perf3400/p4-settle2.json`, `p4-master4.json`:

|                          | Plaza                 | Melee      | HIRISE     |
| ------------------------ | --------------------- | ---------- | ---------- |
| 2 views, where it stood  | 0.75 (never at 0.625) | 0.625      | 0.625      |
| 2 views, GPU ms there    | 11.5                  | 10.0       | 9.8        |
| 4 views, GPU ms at 0.625 | 11.2                  | 11.7       | 13.3       |
| late, 2 / 4 views        | 0.2 / 0.2%            | 0.1 / 0.2% | 0.1 / 0.8% |

The first pacer (341dc5c), two views; late frames without the first 3 s:

|                           | Plaza            | Melee           | HIRISE              |
| ------------------------- | ---------------- | --------------- | ------------------- |
| mostly at                 | 0.875 (1680x946) | 0.75 (1440x810) | 0.75, 12 s at 0.875 |
| GPU ms there              | 14.3             | 12.9            | 12.4, 15.4          |
| late                      | 0.4%             | 1.3%            | 1.9% (at 0.875: 4%) |
| changes of size after 3 s | 3                | 2               | 4                   |

It climbs, but HIRISE hunted and stuttered, so it is not proven. The start (1 to 2 s, 18 to 67% late) is partly the rig's: its query was
silent until the measured part began. Fixed in the last commit.

**The clock**: a udev rule on that machine pins the card at its top clock (1400 MHz), whoever plays; every sample at a run's start and
end said 1400. So clocking down is not the cause there. My half-second log of the clock during a run failed to start.

**Backends** (default, Vulkan, GL, GLES): no result, the machine was off before my turn came. The default is ANGLE on OpenGL ES 3.2.

## 1. The pacer (src/view/pacer.ts)

- Goes by the intervals between frames against the display's refresh. GPU time only says whether a late frame was the card's
  and foretells the next size; how much of a frame is not pixels is learned from each step.
- Up: 5 s of calm and a forecast under 83% of the refresh, made from the dearest window of the calm or the mean at this size,
  whichever is more. One that fails is left alone for 20 s, then 40, up to 320; one that had held for 20 s, first for 8.
- Against a forecast that says no: one trial, after 20 s without a late frame, ended by its fourth. If it fails there are no more
  until the page is loaded again.
- Down, only if the card was busy: two windows of 0.75 s with 12% late, one with 25%, 2.5% that goes on for some 10 s, or a mean over
  80% of the refresh once a few frames have been late.
- Each number of views has its own size. Times of frames drawn at the old size are dropped. One frame in three is timed, not all.

## 2. Fixed costs

GPU ms on the 3400G, mean of nine arenas, four views, **before** round 3's changes (base-passes.json):

| cost                      | ms   | follows         | now                                                                            |
| ------------------------- | ---- | --------------- | ------------------------------------------------------------------------------ |
| resolve                   | 0.99 | pixels          | round 3 halved the colour; the depth half is left (GPU agent)                  |
| grade, edge, bloom        | 1.22 | pixels          | GPU agent                                                                      |
| clouds and panorama       | 0.44 | nothing         | round 3: 120 strips, panorama on change                                        |
| clears                    | 0.34 | pixels          | round 3: one clear                                                             |
| cars into the shadow maps | 0.33 | nothing         | 203,000 triangles, two maps a car even if one is unused: geometry agent has it |
| output to the canvas      | 0.32 | the screen      | GPU agent                                                                      |
| probes                    | 0.23 | nothing         | in pieces since round 3; commit 3                                              |
| still shadows             | 0.19 | nothing         | 0.4 to 0.8 every fourth frame; below                                           |
| light map strips          | 0.11 | nothing         | on change since round 3                                                        |
| HUD, headlight maps       | 0.13 | HUD: the screen | headlight maps: geometry agent                                                 |

About 1.7 ms follow neither views nor scene pixels, 2.6 ms follow pixels alone. **Two views have as many pixels as four**, so
only the per-view work (triangles, draws, culling) halves. Draw counts on this desktop agree: views' draws and triangles halve
from four to two, all of the above stay.

Looked at and left: the ooze's waves sleep when nothing moves; the Stadium feed draws 6 small pictures a second and none out of
sight; no pass runs for a view that is not there.

- **Tried, dropped:** not redrawing the HUD when it is the same as last frame. It never was, in 1,164 frames, twice.
- **Next, not done:** the still shadows drawn over four frames into a second map (round 3's idea): 0.4 to 0.8 ms off every fourth
  frame, 8 MB more. It touches shadows.ts, which the geometry agent is changing.

## 3. Frame pacing

The game's step came from when the main thread got to a frame, not from the refresh it was for. In the 3400G's vsync runs 2 to 22%
of the on-time frames (Melee worst) were more than 1 ms off the refresh, so motion was uneven though the pictures came on time.
Commit 2 uses the browser's own frame time. After a missed refresh the sim runs two ticks, as it should. Garbage collection:
0.8 ms every nine frames (round 3), not worth work.

## Round 3's notes: where I agree

Agree: the GPU is the limit at four views, garbage is not a cause, the day's work is thin now. Disagree: that the floor is where the
pacing "settles" on its merits (above), and perf3-D's "same final size, reached sooner": its search ended on the floor for the
same reason.

## When the machine went off

My last run on it ended at 22:58:16 (master, four views, HIRISE). My backend runs were queued behind others' and saved nothing. The rig
was last seen starting a browser at 23:08:26, for perf4-gpu's `all2` run (two views). Nothing recorded says why it went off: the
card pinned at 1400 MHz, card and processor 70 to 82 C in the last runs, no page errors in mine. The udev rule's own comment pins
the clock "see the display-clock / atombios hangs", so that machine has hung before. Power is not recorded.

## Checked, and not

- `pnpm check` passes on the whole stack.
- pixdiff at night, over=0.625, 21 pictures of Plaza, Melee, Stadium against master: 14 the same or within 2 levels, 7 with 2 to
  292 pixels over. I put that down to commit 3 and did not test it apart.
- pixdiff also says "not still" for these scenes; Plaza does the same on master (815,867 pixels in quad-b).
- Not checked: Firefox and Safari (no timer), a 120 or 144 Hz screen (made-up machine only), online, phones, ULTRA.
