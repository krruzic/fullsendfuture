# Performance round 4 (owner, 2026-12-30): fresh agents

The owner, on their low-end test machine (AMD Ryzen 5 3400G, integrated Vega 11, 1080p, video HIGH with reflections
off, ambient occlusion HIGH, shadows LOW): "Even in 2p splitscreen it was 1200x676 though. I think we need more
optimization passes with fresh agents and every optimization technique ever imagined." Earlier: "+20% more perf…
without any shortcuts like lowering render resolution… deep inspection of frame timing… deep optimization of every
single frame."

What is known:
- 1200x676 is HIGH's automatic resolution floor (src/ui/setup.ts QUALITY high: `over: [1.25, 1.5], least: 0.625`;
  1920 x 0.625 = 1200). `Renderer.pace` / `seek` (src/view/renderer.ts) step the scale by the GPU's time per frame
  against a budget of max(7, min(13, frame x 0.8)) ms; to step UP from the floor it needs gpu x 1.44 < budget x 0.8.
- That it sits on the floor with TWO views as well as four says either the GPU cost barely depends on the number of
  views or pixels (large fixed per-frame costs: shadow maps, probes, day/night, full-screen passes, state churn), or
  the pacer is misreading: its own comment notes that held to 60 Hz the card clocks itself down and "every number
  doubles": on an integrated GPU under vsync the timer query may report inflated times, so it never climbs.
- Round 3 (docs/handoff/perf3-map.md, perf3-A..D.md, docs/perf-rig.md) measured +9.9% from area A on that machine;
  the rest of B, C, D was merged unmeasured. Since then a lot of new per-frame work went in (wheel spray, battle
  marks, material blending, ooze, crowd and screens, edge lamps, car lights and glass, light shafts, replay recorder,
  ambience): on a desktop that cost 2-5%; on the 3400G nobody has measured.
- The measuring rig for that machine exists (tools/perf3400.ts) but is PAUSED (the host file is renamed
  docs/perf.local.md.paused; git-ignored; never put the host, user or key in tracked files): do not contact the
  machine until the orchestrator says it is free.

Rules: the same picture at the same resolution: no lowering resolution, sample counts, texture sizes, draw distance
or effect quality that a player would see; prove equality with frozen frames (tools/lib/still.ts, tools/pixdiff.ts).
The sim stays bit-identical (tools/simhash.ts). Shader uniform budgets (LOW / MOBILE 200 fragment, 240 vertex; 900
elsewhere). One commit per change with the expected gain, in an order that can be measured and bisected on the rig.
Scratch files in /tmp/opencode/<your worktree>/ only.
