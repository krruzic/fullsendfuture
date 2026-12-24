# Perf baseline: master c9c54e7 (2026-12-23, quiet machine, Ryzen 7 5700G + RX 5700 XT)

`node --experimental-transform-types tools/perf.ts all --url=<served build> --secs=8` (4 players, 1920x1080, vsync off)

| arena | fps | p50 ms | p90 ms | k tris | GPU tex MB |
|---|---|---|---|---|---|
| stadium | 413.8 | 2.3 | 3.0 | 1033 | 439 |
| melee | 462.9 | 2.0 | 2.8 | 875 | 582 |
| tundra | 388.5 | 2.5 | 3.2 | 741 | 400 |
| atomic | 521.1 | 1.8 | 2.3 | 495 | 363 |
| downtown | 313.0 | 3.1 | 4.0 | 1658 | 431 |
| plaza | 374.0 | 2.6 | 3.3 | 1168 | 503 |
| roadkill | 409.3 | 2.3 | 3.2 | 988 | 422 |
| dungeon | 416.1 | 2.3 | 2.9 | 656 | 320 |
| hirise | 321.8 | 3.0 | 4.0 | 1849 | 639 |

Title-screen download on the live site: ~35-41 MB (one arena lightmap of ~6.8 MB is fetched twice on some loads).
