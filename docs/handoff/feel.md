# feel (rumble, camera reaction)

2026-12-28. View and input only: nothing in src/sim changed, and nothing here writes to the world.

## Where

- `src/app/feel.ts`: what the world's events and each car's state do to the pads and views on this screen.
- `src/app/rumble.ts`: `NOTES` (the vocabulary: strength, length, shape, priority, a phone's pattern) and the mixer. The most important note plays, the
  others drop to a third, the road and tyres (the bed) all but stop. `src/app/rumbleOut.ts`: the motors.
- `src/view/camera.ts`: `kick`, `punch`, `addShake`, `wide`; `MOTION.scale` is the CAMERA SHAKE option. `Renderer.render`: a view's `pulse`, `hit` and `time`.
- Options (src/ui/setup.ts): `rumble` 0..2; `shake` -1..2 (-1: never touched: full, or off under the system's reduced motion).

## Big blows

The held picture of the first version is gone (it looked like dropped frames): docs/handoff/feel2.md.

## -> broadcast: the winning kill

- `game.feel.onFinal = (kill) => ...` is called once a match: when the slow motion of the winning kill is over, or on the next frame when there was none.
  `kill` is `{ killer, victim }`, or null when no kill decided it (the clock).
- `game.feel.finalPending`: won, and that is still on.
- `game.feel.release()`: every view is back in the present and its camera is stilled. Call it when a replay takes the views earlier than `onFinal`.
- After the win nothing new is felt. Views drawn through `game.camera` get none of it.

## Pads

| Handle | Pad | How |
| --- | --- | --- |
| `pad-N` | any the browser gives a `vibrationActuator` | `trigger-rumble` where it says so, else `dual-rumble`; Firefox's old `pulse()` |
| `hid-pro-N` | Switch 2 Pro | WebHID report 0x02, both sides apart, SDL's tones and its ceiling (29000 of 65535) |
| `hid-pro-N` | NSO GameCube | report 0x03, on / off, switched for the strengths between |
| `hid-pro-N` | Switch Pro | report 0x10, after the command that turns its rumble on (0x48) |
| `gc-port-N` | GameCube adapter | report 0x11, a byte a port; needs the adapter's second USB plug, no WaveBird |
| `touch-1` | phone | `navigator.vibrate` (Android; iOS has none) |

The packets are SDL's, read from its source; **none has been tried on a real pad**. A Switch 2 pad that plays as a plain gamepad (woken with P, not picked in
the second list) has only what the browser offers it: Shift + P reads it directly. The wake-up already turns its rumble feature on (mask 0x27, bit 5).
