# polish-downtown

Owner: the Downtown polish agent (docs/decisions.md "Polish: Downtown" has the detail).

- 2026-12-23 Shared shader / kit additions, all off unless an arena asks (nothing changes for other arenas):
  - arenaView.ts: shop fronts get interior-mapped rooms when `public/textures/shoprooms.ktx2` is loaded (only arenas
    whose own layers use the shop atlas: Downtown). Same grid as `shops.ktx2`: if you add or reorder shops in
    data/shops.json, rebuild both (`python3 tools/shopfronts.py build`, then `python3 tools/shoprooms.py`; the rooms
    need runs/gen/dt/room_<n>.png + mask_<n>.png, which are in the polish-downtown worktree's runs/gen and copied to
    the main tree's runs/gen/dt).
  - data/textures.json per arena: `blocks: [bays, minWall]` (long facade walls as rows of buildings), `strips`
    (flush pavement rects with a kerb), `mats.floor.zone.c` (zone centre). texTable now throws if an arena has more
    than 16 layers (the 17th silently aliased a shared slot).
  - env/kit.ts: `hiGain` uniform on envMaterial (brightness of OfficeHi / FlatsHi rooms, default 1).
- Downtown's arena slots are full (16 layers). Its Mat.Glow sides (the billboard tower's screen) use shared/screen.
- tools/dtshots.ts <tag> [view...]: 25 chase-height views of Downtown into runs/polish/downtown/<tag>/.
- tools/blender/downtown_build.py writes /tmp/opencode/hirise_atlas.png (it reuses hirise_build.py): convert it
  straight away, HIRISE's build writes the same file.
