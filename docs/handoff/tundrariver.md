# tundrariver

The owner: "the lip around the ice river saps way too much speed ... the ice in the river, same thing". Pictures and the
full tables: runs/tundrariver/ (main tree). **Old and new builds desync online.**

- 2026-12-28.
- **Cause at the lip**: the bank was 27 degrees over 7.5 m, its foot turning in a 5 m radius. A car has 0.26 m of air
  under its chin: at 20 m/s and up the body struck the foot (4-10 m/s gone in a twentieth of a second), then the bank
  threw it 4-6 m up and it coasted through the air. No kerb, seam, prop or draggy surface was involved.
- **Cause on the ice**: no drag or cap (coasting is the same as on road). The engine's pull was limited by the ice's
  0.28 grip: rear-driven cars lost up to a third of their acceleration (2 s from rest: 16 m/s against 22), and more in a
  weave. With the speed gone at the foot on the way through, that read as "lose all momentum".
- **Now**: bank 17 m long, 2 m deep (was 3), 43 m radius at the foot, 29 m at the crest; rim 24 m out (18 at the bridges
  and under the gallery), bowls the same bank, their centres 2 m in. The front of the take-off's table has a rounded foot.
  Bridges crown 2 m. Items keep their x, z; the river's three stand 1.2 m over the new bed.
- **Shared code**: `ArenaDef.rink` (Tundra only) + tuning `ice.drive`: the engine pulls with 0.7 of road grip on its ice.
  tools/simhash.ts: all 26 matches on the other arenas are bit-identical.
- tools/lipcheck.ts: every car over the bank by speed, angle, place, and ice against road; `--props` with what stands
  there, `--trace=place,deg,v,out`.
- **Left**: the ice arch's two legs stand on the banks at x 30 (as before) and are still solid; beside the bridges (within
  17 m) the bank steepens and costs more than elsewhere, about half of what it did; a car over the crest above ~20 m/s
  still leaves the ground for a moment and has no engine there.
