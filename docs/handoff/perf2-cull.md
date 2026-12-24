# Performance round 2, lane CULL

Brief: docs/handoff/perf-pass.md "Round 2". Worktree `perf2-cull`.

## How it works (src/view/cull.ts, cullTree.ts, occluders.ts)

- Every static mesh over 600 triangles gets a bounding volume tree over **runs of consecutive triangles**, in the order
  they were made. Never reorder: where surfaces meet at equal depth the later triangle shows (reordering changed 61 of
  63 pictures). The arena's tree and occluders are built in its worker (`ArenaGeo.cull`), the rest during the match build.
- Per view a walk drops what is outside the frustum, faces away, or lies wholly in the umbra of the arena's 24
  biggest-looking faces (deck slabs, walls), several together if need be. It runs in a worker (cullWorker.ts) and answers with runs of triangles; the
  view's index buffer is put together from them on the GPU (copyBufferSubData out of one buffer of everything), and each
  mesh is **one ordinary indexed draw**: no extra draws, no shader changes. The depth pre-pass draws the same part.
- A walk is made for a capsule along the camera's way and a slightly wider frustum, and kept while the camera stays inside
  (checked every frame). The next is asked for 3 frames before the camera leaves it; a cut is walked on the main thread.
- Whole cars behind walls and decks are hidden for that view (`cull.follow`).
- `?nocull` or `rb.renderer.cull.on = false` draws everything. A render outside Renderer.render always draws everything.

Rules for the other lanes: a mesh that moves needs `userData.moves` if it starts at the origin (culltest checks);
`polygonOffset` and `depthTest: false` meshes are left alone (they show through what is in front of them).

## Tools

- `tools/culltest.ts [arena] [--drive= --free= --orbit= --chase= --glide=]`: on against off, bit for bit, in one page.
- `tools/cullperf.ts [arena] --url=`: on against off in alternating windows on a served build (holds on a busy machine).
- `tools/vis.ts`: triangles total / in the frustum / submitted / visible per view. `tools/meshlist.ts`: what is in a scene.

## Known

- Never draw a mesh as many short ranges on this card (multi-draw or a loop of drawArrays): RADV on Navi 10 (NGG) then hands
  the shader garbage for a few pixels now and then. At the pose that showed it: 26 bad frames of 4000, as one indexed draw 0.
- CPU x4 profile: frozen frame -1.9% on average (Stadium -14% to Downtown +8%), phone preset -2.3%: both wait for the main
  thread, and culling mostly saves GPU time. Downtown and HIRISE there swing by +-8% from run to run.
- Traffic (Downtown and HIRISE, 61 k instanced triangles a view): tried in four groups by street, each hidden when out of
  sight. 20-30% fewer triangles, GPU 1.69 -> 1.67 ms, but the extra draws made the frame 2.5% slower (6-20% at CPU x4).
  Dropped: all of the traffic is worth ~0.05 ms of GPU time, and these arenas now wait for the main thread.
