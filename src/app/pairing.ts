// Pairing the pads a browser can't use by itself (P in the menus, and OPTIONS > CONTROLS), over Kindling's PadPairing.
// There are two browser lists, and a pad needs the right one:
//   wake (WebUSB): a Switch 2 Pro or NSO GameCube pad on a cable sends nothing until it gets its wake-up over USB.
//   find (WebHID): the GameCube adapter, a Switch Pro pad; also the analog L / R of an NSO GameCube pad.
// P opens the wake list; P again, when nothing was picked there or the pad needs the other one too, opens the other.
// Both only open on a key or a click, so a choice made with a pad waits for one. What was allowed once is opened again
// by the readers themselves on every visit (per site: a pad paired on another site has to be paired here too).
import type { InputManager } from "@kindling/input";
import { PadPairing, webHid, webUsb, type PairingOptions, type PairKind } from "@kindling/input/hid";
import type { Action } from "./actions.ts";
import type { GcPads, SwitchPads } from "./pads.ts";

/** How long P stays on the second list, and how long a new pad is announced for. */
const AGAIN_S = 30;
const WATCH_S = 60;
const TROUBLE = /NO ADAPTER DATA|BLOCKED|FAILED/;

export type PairSupport = "yes" | "browser" | "insecure";

export interface PairingDeps {
  input: InputManager<Action>;
  gc: Pick<GcPads, "adopt" | "status">;
  pro: SwitchPads;
  waker: PairingOptions["waker"];
  /** Tests: the browser's pieces. */
  browser?: Pick<PairingOptions, "hid" | "usb" | "active" | "target">;
  secure?: () => boolean;
}

export class Pairing {
  /** What to tell the player ("" when there is nothing). */
  message = "";
  /** The pads this site may use, by name (null: not asked yet). */
  allowed: string[] | null = null;
  private picker: PadPairing;
  private last = "idle";
  private next: PairKind = "wake";
  private nextUntil = 0;
  private known = new Set<string>();
  private watchUntil = -1;
  private trouble = "";
  /** The seat of a Switch 2 pad playing as a plain gamepad: read over WebHID it is a new device, and keeps it. */
  private doubleSeat = -1;

  constructor(private o: PairingDeps) {
    this.picker = this.fresh();
    void this.refresh();
  }

  private fresh(): PadPairing {
    const { gc, pro, waker, browser } = this.o;
    return new PadPairing({ gc, pro, waker, ...browser });
  }

  get support(): PairSupport {
    if (this.picker.supports("find") || this.picker.supports("wake")) return "yes";
    const secure = this.o.secure?.() ?? (typeof isSecureContext === "undefined" || isSecureContext);
    return secure ? "browser" : "insecure";
  }

  get busy(): boolean {
    return this.picker.busy;
  }

  /** Waiting for a key or a click before the browser's list may open. */
  get waiting(): boolean {
    return this.picker.state === "gesture";
  }

  /** The P key: the list that makes sense now. */
  press(now: number, kind?: PairKind): void {
    if (this.busy) return;
    this.request(kind ?? (now < this.nextUntil ? this.next : "wake"), now);
  }

  /** Opens a list: at once from a key or a click (call it from the event itself), else on the next one. */
  request(kind: PairKind, now: number): void {
    const devs = this.o.input.deviceList();
    this.known = new Set(devs.map((d) => d.handle));
    this.doubleSeat = Math.max(
      -1,
      ...devs.filter((d) => /20(69|73)/.test(d.key)).map((d) => this.o.input.seatOf(d.handle)),
    );
    this.nextUntil = 0;
    this.watchUntil = -1;
    this.trouble = "";
    this.last = "idle";
    // (a new one each time: a list closed by the click that opens the next one answers late, and to its own)
    this.picker.cancel();
    this.picker = this.fresh();
    this.picker.request(kind);
  }

  cancel(): void {
    this.picker.cancel();
    this.message = "";
    this.last = this.picker.state;
  }

  private async refresh(): Promise<void> {
    const hid = this.o.browser?.hid ?? webHid();
    const usb = this.o.browser?.usb ?? webUsb();
    const list = await Promise.all([hid?.getDevices() ?? [], usb?.getDevices() ?? []]).catch(() => [[], []]);
    const names = list.flat().map((d) => {
      if (d.productId === 0x0337) return "GameCube adapter";
      if (d.productId === 0x2073) return "NSO GameCube pad";
      return d.productId === 0x2069 ? "Switch 2 Pro" : "Switch Pro";
    });
    this.allowed = [...new Set(names)];
  }

  private after(kind: PairKind, now: number): void {
    this.next = kind;
    this.nextUntil = now + AGAIN_S;
  }

  /** Once a frame, after the poll: true when `message` changed. */
  update(now: number): boolean {
    const was = this.message;
    const p = this.picker;
    if (p.state !== this.last) {
      this.last = p.state;
      this.message = this.told(now);
      if (p.state === "ok" || p.state === "failed") void this.refresh();
      if (p.state === "ok") this.watchUntil = now + WATCH_S;
    }
    if (now < this.watchUntil) this.watch(now);
    return this.message !== was;
  }

  private told(now: number): string {
    const p = this.picker;
    const wake = p.kind === "wake";
    switch (p.state) {
      case "gesture":
        return "Now press P, or click, to open the browser's list";
      case "choosing":
        return "Pick the pad in the browser's list";
      case "unsupported":
        return this.support === "insecure"
          ? "Pairing needs a secure address: open the game on https or localhost"
          : "This browser can't pair pads: use Chrome or Edge (Firefox and Safari can't)";
      case "none":
        if (!wake) return "Nothing selected";
        this.after("find", now);
        return "Nothing selected · P again for the GameCube adapter";
      case "failed":
        if (wake) return "The pad didn't answer: plug it in again, close other games' tabs, then P";
        return p.detail || "It wouldn't open: plug it in again, then P";
      case "ok":
        if (wake) {
          this.after("find", now);
          return "Pad awake: press A on it · nothing? P again and pick it there too";
        }
        return "Connected: press A on it";
      default:
        return "";
    }
  }

  /** After a pad was picked: seats it where a press would, says which player it is, or what is still missing. */
  private watch(now: number): void {
    const { input, gc, pro } = this.o;
    if (TROUBLE.test(gc.status) && gc.status !== this.trouble) this.message = this.trouble = gc.status;
    if (
      this.picker.kind === "find" &&
      pro.asleep &&
      this.trouble !== "asleep" &&
      now > this.watchUntil - WATCH_S + 1.5
    ) {
      this.trouble = "asleep";
      this.after("wake", now);
      this.message = "That pad is still asleep: press P and pick it once more to wake it";
    }
    for (const d of input.deviceList()) {
      if (d.kind === "keyboard" || d.family === "touch" || this.known.has(d.handle)) continue;
      let seat = input.seatOf(d.handle);
      if (seat < 0 && (input.joining || this.doubleSeat >= 0)) {
        seat = input.join(d.handle, this.doubleSeat >= 0 ? this.doubleSeat : undefined);
        this.doubleSeat = -1;
      }
      this.known.add(d.handle);
      const half = d.family === "gc" && /2073/.test(d.key);
      if (half) this.after("find", now);
      this.message =
        (seat >= 0 ? `${d.name}: player ${seat + 1}` : `${d.name} connected: it can join in the menus`) +
        (half ? " · P again for its analog L / R" : "");
    }
  }
}
