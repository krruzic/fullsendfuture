# FULL SEND FUTURE (repo rushbattle): notes for agents

## Speed (owner's rule, 2026-12-27: overrides any brief that asks for more)

The owner: "They don't need to be micro-verifying everything and constantly checking the fps or running tests or sims.
Progress is so slow. I want it to be fast. Make many, many changes, then verify." An audit of 23 agent sessions found
59 hours of agent time, of which under a tenth was thinking or editing: the rest was waiting on sims, browser captures,
marathons, bakes and the queue behind them.

- **Make all your changes first, then verify once.** Do not run a sim, capture, bake or test after each edit. Read the
  code, reason, edit in large batches; typecheck (`npx tsc --noEmit`, seconds) is the only thing to run as you go.
- **One verification pass at the end:** `pnpm check --changed`, ONE look at the result (a single capture run covering
  what you changed), ONE full bake if geometry or lights changed (no draft bakes, no re-bakes for small tweaks: batch
  them), then `finish`. If that pass finds a fault, fix everything it found and run it once more.
- **Not your job unless your brief is about exactly that:** frame-rate runs, bot runs (`bots2`, `flowcheck`, `hitbox`,
  `pickups` sweeps), marathons, online and phone flows, brightness surveys, before/after sheets, multi-size or
  every-arena sweeps, `pnpm check --release`. The deploy runs the release checks once for everybody.
- **No "before" captures.** The owner compares against the live game. One "after" picture per item is enough, saved
  under `runs/<name>/` in the main tree.
- **Don't build new measuring tools** to prove a change. Use what exists, once.
- **Short reports:** what changed, what you didn't check. No tables of measurements nobody asked for.

## Working alongside other agents (read first; details in docs/tooling.md)

- **Your own worktree.** `tools/agent-worktree.sh new <name>` gives you `~/Projects/rushbattle-wt/<name>` on branch
  `wt/<name>` with its own dev server (the port is printed; `list` shows all). Work and commit there;
  `tools/agent-worktree.sh finish` rebases onto master, runs `pnpm check`, fast-forwards master and removes the
  worktree (`sync` just rebases). The main tree and **:5230 are the owner's playtest server on master**: don't edit
  there, don't restart it.
- **Scratch files go in a folder of your own**: `/tmp/opencode/<your worktree name>/`, never loose in `/tmp/opencode`
  (two agents once shared `/tmp/opencode/ed.py` and one's edit script ran in the other's tree).
- **Never `sleep` to wait for a job.** Start long commands with your shell tool's background mode (you are told when
  they end) and keep working, or `tools/waitfor.sh <pid|pidfile>` / `tools/waitfor.sh <log> <regex>`, which return the
  moment the job ends or prints its line.
- **Heavy jobs queue by themselves**: browser captures four at once, sim tools six at once, a GPU bake alone (it
  holds up captures, not sims). Don't work around it; `node tools/lib/queue.ts status` shows who holds what.
- **Draft bakes while iterating**: `pnpm bake <arena> --draft` (under a minute, the tests accept it); one full
  `pnpm bake <arena>` at the end. `pnpm check --release` and `pnpm build` refuse a draft.
  Bakes run on the GPU, ONE at a time: a bake holds the whole queue (two at once reset the GPU and killed the
  owner's desktop). Never start a bake or Blender GPU job outside `pnpm bake`, and never run two in parallel.
- **Check what you changed while iterating**: `pnpm check --changed` (seconds), `pnpm test <pattern>` / `pnpm test
  @<test file>`; the whole `pnpm check` once before `finish`. Browser tools shoot this tree's capture server, never
  :5230; sim tools replay unchanged arenas from their cache.
- **Evidence**: see "Speed" above.
- **No `git reset` / `stash` / `checkout` / `clean` on files that aren't yours**, in any tree. Handoff notes go in your
  own `docs/handoff/<topic>.md` (`tools/handoff.sh`); `docs/decisions.md` and `SPEND.md` are append-only (add lines at
  the end of a section, never rewrap others').

## The project

- Read docs/design.md (the game), docs/decisions.md (why things are as they are) and docs/rush-reference.md (the
  measured Rush 2049 behaviour our physics is fitted to).
- Stack: pnpm, TypeScript, Vite (dev server **:5230**, `pnpm dev`), three.js. Engine pieces from Kindling
  (`../kindling`, linked `@kindling/*`: core, input, three, audio). Don't modify Kindling or grudge: if a Kindling
  change is truly needed, say so.
- Layout: `src/sim` (deterministic battle: no DOM, no three.js, no Math.random / Date; seeded RNG; runs in node),
  `src/view` (three.js: renderer, arena, cars, fx, camera; reads the world, never writes it), `src/app` (game loop,
  controls, HUD, sound, tuning panel), `data/tuning.json` (**every** gameplay number, notes in `key_` entries),
  `data/render.json` (the look), `tools/` (drive, shots), `test/` (node tests).
- Checks before every commit: `pnpm check` (typecheck, tests on workers, prettier at 120 columns). After a physics change:
  `pnpm drive` (our model vs Rush's numbers; keep them close or say why in decisions.md). To look at feel:
  `pnpm shots jump|wings|slide|weapons|split4|all` with the dev server running (runs/shots/<name>/sheet.jpg, clip.mp4; arena-<name> and solo-<name> per arena),
  and look at the frames. After an arena or weapon change: `pnpm soak [arena]` (CPU drivers fight: kills by weapon,
  stuck spots, pickups never taken, spawn kills), `pnpm soak wings [arena]` (air-only spots reachable by wing),
  `pnpm soak perf`. After moving a boost pad / boost ramp: `node --experimental-transform-types tools/boostcheck.ts
  [arena]` (every one flown by light / stock / heavy cars at every approach speed; docs/arenas.md "Boost pads and
  boost ramps").
- Camera: `node --experimental-transform-types tools/camaudit.ts [arena|all] [secs] [--old] [--hz=60] [--snap]` (CPU
  drivers, every camera frame checked; per-issue counts by situation) and `tools/camclips.ts <case|all> [--old]`
  (scripted cases, before / after clips in runs/camera/; dev server running). Run both after a camera change.
- Match opening, replay, winner (src/ui/scenes.ts, docs/handoff/broadcast.md): off under automation, `?scenes` turns them on.
- Menus (src/ui, docs/menus-reference.md): `node --experimental-transform-types tools/uishots.ts [1080|4k]` screenshots
  every screen into runs/ui/ (dev server running); the art kit is rebuilt from runs/gen/ui sheets by
  `python3 tools/uikit.py`; `python3 tools/uisquint.py` is the 25% legibility sheet; `?menu=cars` opens a screen.
- Venue map (src/ui/venueMap.ts): its glyphs are drawn from the arenas; `pnpm glyphs` after an arena geometry change. Its streets
  are OpenStreetMap's: `python3 tools/venuemap/mapdata.py --raw=<scratch folder> --out=assets/map` (SOURCES.md).
- Mobile (touch controls, src/app/touch.ts + touchMap.ts + touchStick.ts + mobile.ts; `tools/touchfeel.ts` compares the stick's rules with a scripted thumb; `?touch` tries them with a mouse, `?safe=l,t,r,b`
  fakes a notch): `node --experimental-transform-types tools/mobile.ts [flow|online|perf|all] [--device=iphone14|pixel7|se]`
  drives the menus and a battle by touch events in Chromium's device emulation with the layout checks (runs/mobile/);
  run `flow` after a menu or HUD change. A phone has its own front-end layouts (src/ui/phone.css, unlayered over the
  desktop sheets in the cascade layer `fe`; `ui.phone`; the car select's phone branch): a new screen element needs a
  phone rule too, and `flow` checks layout and 44 px tap targets on four phone sizes (runs/mobile/ui/sheet-*.jpg).
- A pad mapped wrong: `?padtest` shows what it sends and what the game takes it for (docs/handoff/pads.md).
- Long commands under `timeout`. Don't stop other dev servers (quicklore's vite is on :5220).
- Add a line to docs/decisions.md for every change that matters. Sparse comments; a header per file.
- Assets: every downloaded file gets an entry in SOURCES.md (source, licence). No paid generation without the owner.
  Paid generation goes through `pnpm fal` (tools/fal.ts: logs every call to SPEND.md, stops at the budget). Arena
  textures: data/textures.json + `pnpm textures [arena]` (tools/textures.py, needs PIL, numpy and KTX-Software's
  toktx in ~/.local/opt); billboard atlas: `python3 tools/ads.py` (brands in brands.md). Raw fal sheets live in
  runs/gen/ (gitignored). docs/textures-plan.md has the per-arena materials.
- Rush 2049 itself: clean room. Never copy the game's code, the recomp's generated code or anything extracted from
  the ROM into this repo; measurements only (the probe and its data stay in `~/Projects/ref`).
- Audio: docs/audio.md (mix, split-screen hearing, engines, how to rebuild). Paid audio goes through
  `node --experimental-transform-types tools/falaudio.ts tools/audio/{sfx,music}.json` (SPEND.md, $8 audio cap);
  `python3 tools/audio/build.py` makes the assets; `tools/audio/soundcheck.ts` measures the live mix (dev server up).
- Release: `pnpm build` (dist/ ready to serve), `node --experimental-transform-types tools/perf.ts [arena|all]
  [--rules=chaos] [--scale=0.5 --cartex=1024 --throttle=4]` (perf of the build served on --url) and
  `tools/marathon.ts [url]` (matches back to back through the menus: run it after a change to loading or match teardown) and
  `tools/firstload.ts [url] [--battle=all] [--profile=phone]` (download sizes, load times, memory); deploying to rushbattle.couchbox.games: docs/deploy.md.
- Brand: `python3 tools/brand.py` rebuilds the vector logo / mark (docs/style.md "Brand").
- Landing page: `site/` (site/README.md; `/site/` on the dev server, `/` in production with the game at `/play`):
  `pnpm site:shots` redoes its pictures from the running game, `pnpm site:check` screenshots it into runs/site/.
- Commit with `git commit --no-gpg-sign`.
