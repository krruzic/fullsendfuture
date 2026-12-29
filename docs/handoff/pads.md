# Controllers: pairing, layouts, triggers (2026-12-28)

Code: `src/app/pads.ts` (layouts, triggers, the WebHID readers), `src/app/pairing.ts` (the browser's lists), `src/ui/padLive.ts`
(live inputs in OPTIONS > CONTROLS), `test/pads.ts` (made-up reports and Gamepad objects).

## The two lists

| List | Key | Pads | Why |
| --- | --- | --- | --- |
| WebUSB (057e:2069, 2073) | P | Switch 2 Pro, NSO GameCube on a cable | they send nothing until the wake-up |
| WebHID (057e:0337, 2069, 2073, 2009) | P again, Shift+P | GameCube adapter, Switch Pro, the NSO pad's analog L / R | read directly |

Both need a key or a click, and https or localhost. Permissions are per site and are used again on every visit.

## To move into Kindling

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
