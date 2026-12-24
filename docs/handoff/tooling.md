# tooling

Owner: the build / tooling agent. Files: tools/lib/, tools/agent-worktree.sh, tools/waitfor.sh, tools/check.ts,
tools/testpar.ts, test/select.ts, the bake's speed knobs (tools/bake.ts, tools/blender/bake_light.py), docs/tooling.md.

- 2026-12-22 -> hirise (worktree hirise2) and everyone: master moved, `tools/agent-worktree.sh sync` to rebase onto
  it. What is live now (rules at the top of AGENTS.md, details in docs/tooling.md):
  - `pnpm bake <arena>` runs Cycles on the GPU (HIP on the RX 5700 XT; same 256 samples and the same look as the
    committed CPU bakes), `pnpm bake <arena> --draft` is 16 samples + OpenImageDenoise for iterating (`"draft": true`
    in the json: the freshness test accepts it, `pnpm check --release` and `pnpm build` refuse it, so finish with one
    full bake). HIRISE's `lights.json denoise` blur, `ArenaDef.lights` spots and the lifts go through both; a draft is
    OIDN first, then your blur. Bakes are cached by content in ~/.cache/rushbattle/bake: an unchanged arena copies in
    3 s in any worktree. `python3 tools/bakecompare.py a.png b.png [sheet.jpg]` gives A/B numbers.
  - Bakes, browser tools and long sims queue (two at a time, machine-wide); never `sleep`: background mode or
    `tools/waitfor.sh`.
  - tools/hiriseshots.ts, env3shots.ts, snowclip.ts, pauseshots.ts now launch through tools/lib/capture.ts (GPU
    checked, this tree's capture server instead of :5230); coplanar.ts queues. Their options are unchanged.
  - `pnpm test` runs on six workers, `pnpm test <pattern>` / `@file`, `pnpm check --changed` while iterating.
  - docs/handoff.md is closed: one file per topic here (`tools/handoff.sh new <topic>`). ENVIRONMENT: your two notes
    written there after the move are in docs/handoff/environment.md.
- 2026-12-22: docs/decisions.md had someone's uncommitted hunks in the main tree when this landed, so the decisions
  entry is not in yet. Whoever next commits docs/decisions.md from a clean file: append this section.

    
    ## Agent tooling: worktrees, queue, GPU bake, fast survey (2026-12-22)
    
    - **How agents share the machine** (docs/tooling.md, rules at the top of AGENTS.md): a worktree and dev server per
      agent (`tools/agent-worktree.sh`), a two-slot heavy-job queue built into the tools, browser tools on a per-tree
      capture server with HMR off and Chromium checked to be on the Radeon, `tools/waitfor.sh` instead of sleeps, handoffs
      one file per topic.
    - **Bake on the GPU**: Cycles HIP works on the RX 5700 XT once `libamdhip64.so` is on the loader path (Blender ships
      the gfx1010 kernel). The full bake stays 256 samples, no denoise, now on the GPU (Melee 610 s -> 85 s on a busy
      machine, the same error against a 1024-sample reference as the committed CPU bake); `pnpm bake <arena> --draft` is
      16 samples + OIDN guided per chart (20-45 s, marked `"draft"` in the metadata: fresh for the tests, refused by
      `pnpm check --release` and `pnpm build`). Fewer samples + denoise was not made the full bake: chart borders come out
      5 % off against 2.8 %. Bakes are cached by content in `~/.cache/rushbattle/bake`. Hashes and committed bakes
      untouched.
    - **Brightness survey** 20x faster at the same grid and targets (320 x 180 views read back in the page; Melee 561 s ->
      23 s, 440 of 448 spots agree). `pnpm check` 211 s -> 76 s (workers), `pnpm check --changed`, per-arena caches for
      flowcheck / pickups / hitbox.
