# feel2: showing a big blow

2026-12-29. The owner, of the first version (the view's picture held for 40 to 90 ms): "just looks like lag and frame drops". What other games do, why ours read as lag, what
was tried, what is on now. View side only. Clips and strips: `runs/feel2/` in the main tree (`kill-A.mp4`, `kill-A-solo.mp4`, `kill-A-strip.jpg`; `old` is the held picture).

**To compare**: `?hitfx` in the address (with the menus, or on a dev URL), then F8 goes through the five; `?hitfx=a` .. `e` starts on one. `*` marks the one that is on for everybody.

## What other games do

1. **The hit bodies stop, not the picture.** In Smash both fighters freeze *and tremble*, the one hit more, dying away; the pose still blends over some 4 frames and the attack creeps on; only the two are
   held, their particles run on. Sakurai, "Eight Hit Stop Techniques" (youtube.com/watch?v=tycbMSjDDLg); ssbwiki.com/Hitlag. Jason de Heras (God of War 3): hit pause slows the two animations, "the world around them isn't
   affected" (threadreaderapp.com/thread/1385104062157254660).
2. **A global freeze is the known mistake.** "The most common mistake" is time scale 0: it stops the spark, the shake, the flash too (vfxsmith.com/guides/hitstop-frame-hold). Sparks and sound go on "so the game looks like it hit something
   and not like it stuttered" (gamedevsuperpowers.com/handbook/hit-stop, which also says it hurts games of momentum and physics: "feels like lag"). Even God of War III's small pauses were taken for slowdown by some players
   (psuni.com/sony-we-intentionally-slow-gowiiis-framerate-down-2763).
3. **A projectile does not stop its shooter.** Capcom on Street Fighter V: projectiles "do not cause any hit/block stop for the attacker" (game.capcom.com/cfn/sfv/column/131545). Nearly every kill here is one.
4. **Car games use slow motion, a camera move and wreckage.** Burnout 3's takedown camera and Impact Time (en.wikipedia.org/wiki/Burnout_3:_Takedown); by a third party's analysis of the binary, a hard crash runs at a fifth
   and a sixth of full speed, *after* a short delay, with the camera still live, and Impact Time only with one local player (github.com/lolz0r/reb3 docs/RE_TAKEDOWN_FX.md: not verified, read for the idea only). Destruction AllStars: a "dramatic
   slow-motion cut to the destruction" (traxion.gg/revisiting-destruction-allstars), directional haptics for every hit (blog.playstation.com, 2021-03-30). Shift 2: a crash desaturates and blurs the edges "like a grenade" (digitalfoundry.net,
   The Making of Shift 2). Rocket League flies the camera to the respawn point, as we do; its camera shake was so disliked that it was turned down (patch of March 2020).
5. **Everything on one frame, and rarely.** Flash, spark and sound that start together read as one blow; a small ladder by strength; the big treatment for kills (blog.makko.ai/2d-hit-effects). A study of action games
   finds hit stop, sound that fits, and camera control the three that matter (arxiv.org/abs/2208.06155).
6. **Drawn impact frames**: one or two frames, never more than three flashes a second, a softer version for who wants it (gamelooks.dev/effects/impact-frame; WCAG 2.3.1).

Corrected on the way: Nijman's 20 ms "sleep" (The Art of Screenshake) is meant *not* to be noticed; a longer bare one falls between unnoticed and deliberate. Not found: anything first-hand on Twisted Metal's, Wreckfest's,
Forza's or Mario Kart's timing.

## Why ours was lag

Measured on the frames (mean change of the picture from one to the next, the view of a kill at full speed): 11, 19, 22, then **1.6, 1.1, 2.0, 1.0**, then **22.7** and on at 17 to 20. Four equal pictures and a jump of two frames' worth: that is what a
dropped frame is. In detail:

- the whole picture stood, the driver's own car and the road with it, while the speedometer went on counting;
- nothing moved in it: no trembling, no sparks, no camera;
- it began two frames after the blow, on the white ball of the flash: the least there is to see of a car blowing up;
- the way out, easing the camera after the car, was a second hitch;
- a wreck had the WRECKED card and 42% of black laid over it at once;
- it came often: 15 times in 25 s over four views of a CPU match (measured when it was built).

## What was tried

All five also have the thud under the blow with the music and engines held back, and the kill's mark (four strokes slamming in on the victim).

| | | reads as |
| --- | --- | --- |
| A | no slowing: shove, wider lens, blur out of the blow, colours parting | a blow. Best for a hit you take: the drive goes on. A kill is over before it is enjoyed |
| B | the whole view at a quarter speed for 0.14 s | the game slowing down. Smooth, but still "lag", and one's own car is shown up to 169 ms late |
| C | two drawn frames: white cars and streaks on black, then the negative | unmistakable, and tiring: a strobe over a quarter of the screen at every kill, and the Stadium's crowd turns to noise |
| D | wrecked only: the camera swings out and round, the blast hangs, then the flight | an event. Hits and kills as A |
| **E** | D's wreck, A's hit, and for a kill **the blast alone in slow motion** while one's own car and camera stay live | a kill you see: wheels hang in the air as you drive under them. No delay, no stall |

**E is on.** Slowing starts late (0.17 s, a wreck 0.28 s): slowed from its first frames it is a white ball that stands still, the old fault again. It lets go when the driver gets within 9 m of the blast.

CAMERA SHAKE: OFF has none of it but the kill's mark and the sound; LOW shorter slow motion, 40% of the movement, no swing, no drawn frames.

## How it works

- `src/app/hitfx.ts`: the variants' numbers, `PICK`. `src/app/feel.ts` `blow`: which moments (35 hp or a crash at 20 m/s; at most two a second), and each view's `lag` behind the present.
- `src/view/past.ts`: a blast in one view at another time than in the next. Particles, fireballs and litter are placed by a clock in the shaders: that view gets an earlier one. The wreck, its wheels and weapon are
  remembered from the blow on, put back for that view's drawing and taken out again (`Renderer.render`: a view's `time`). **A new effect that keeps its own clock or moves by the processor stays in the present
  unless `Fx.behind` or `Past` knows of it.** Live shadows are of the present.
- Measured, four views, HIGH: drawing 2.9 ms before and 2.8 during; the stick to the first picture 12.5 ms and 12.2; one's own car never late (B: 169 ms).
- Not done: sounds are not slowed; a special skin's roof prop flies at full speed; not looked at on a phone, online or outside the Stadium.
