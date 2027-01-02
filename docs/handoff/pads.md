# Controllers: pairing, layouts, triggers (2026-12-28)

Code: `src/app/pads.ts` (layouts, triggers, the WebHID readers), `src/app/pairing.ts` (the browser's lists), `src/ui/padLive.ts`
(live inputs in OPTIONS > CONTROLS), `test/pads.ts` (made-up reports and Gamepad objects).

## Wired Switch pads: PowerA, PDP, Hori (2027-01-01, `src/app/wiredPads.ts`)

The owner: "PowerA Nintendo Switch controller is mapped wrong". Chromium has no layout for any PowerA Switch pad (20d6:a7xx),
so it arrives raw (`mapping` ""), and was read as if it were standard. By what is printed on it:

| Button | Did | Should |
| --- | --- | --- |
| Y | boost; back | fire |
| B | slide / wings; confirm | boost; back |
| A | fire | slide / wings; confirm |
| d-pad | nothing | menus, shifts |
| Home, Capture | d-pad up, down | nothing |

X, L, R, ZL, ZR, -, + and the sticks were right (the right stick not on Windows). The prompts named the wrong buttons with it. HIAH
reads the pad the same wrong way; it only uses two buttons, and they land as on a GameCube pad (the bottom one confirms, the left
one goes back), which feels right. A remap saved for the pad before the fix is kept as it was: OPTIONS > CONTROLS > Reset to defaults.
Firefox on Linux leaves - and + of these pads out altogether: no pause from the pad there.

`/play?padtest` shows what a pad sends and what the game takes it for, with a log to copy. Layouts worked out from SDL,
gamecontrollerdb and Chromium's source, not yet seen with the real pad.

## The two lists

| List | Key | Pads | Why |
| --- | --- | --- | --- |
| WebUSB (057e:2069, 2073) | P | Switch 2 Pro, NSO GameCube on a cable | they send nothing until the wake-up |
| WebHID (057e:0337, 2069, 2073, 2009) | P again, Shift+P | GameCube adapter, Switch Pro, the NSO pad's analog L / R | read directly |

Both need a key or a click, and https or localhost. Permissions are per site and are used again on every visit.

## To move into Kindling

On Kindling's branch `pads-and-page`: 1 (but for GR / GL / C), 2, 3 (`triggerStuck: Infinity`), 5, 6 (by kind; the second pad of one kind is still hidden),
the wired pads and the pad test page. Once that is merged, `src/app/wiredPads.ts` and `src/app/padtest.ts` can go (the manager does the
first by itself, `mountPadTest` is the second), and `src/app/awake.ts` for `@kindling/page`'s `stayAwake`. Left: 4, 7, 8 and
`PadTriggers`, whose travel for a throttle is better than Kindling's `Trigger`.

1. `hid/procon2.ts`: on the Pro (not the NSO GameCube pad) bit 4 is R, 5 ZR, 12 L, 13 ZL. Also decode Home 16, Capture 17, GR 18, GL 19, C 20, and
   give `PadButton` names for GL / GR / C. `test/hid.test.ts` asserts the swapped bits.
2. `profiles.ts`: the same swap in `switch2_usb_pro` and `switch2_bt_pro`; `switch2_bt_gc` wants no 0.95 threshold on R; `mayflash_gc` should be `rawOnly`.
3. `trigger.ts`: an analog trigger held still for 10 s is re-zeroed and reads as let go. Wrong for a throttle.
4. `manager.ts`: `PadState.lt / rt` are always the physical triggers; a game wants the amount of the source an action is bound to.
5. `hid/gcadapter.ts`: `NATIVE_GC` matches an NSO GameCube pad's name and then skips every adapter port.
6. `hid/procon2.ts` `hides()`: one paired Switch 2 pad hides every other one of either kind.
7. `hid/pairing.ts`: a list dismissed late overwrites the state of the one opened after it; a pad opened over HID but asleep reports "ok".
8. `remap.ts`: rebinding a shared button moves the menu actions with it (wings to B left A and B both meaning back).

grudge's `switch2_usb_pro` profile and its ZL / ZR labels have the bits of 1 as well; its WebHID bindings hide it.
