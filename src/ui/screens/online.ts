// ONLINE (from the rundown): host a room (it opens with a 4-letter code and goes on to the battle setup, which the
// host runs while everyone in the room watches it) or join one by its code: typed on the keyboard, or on the
// on-screen letter pad with a pad (stick / d-pad moves, A types, B deletes, Start joins). Errors and the reason the
// last room ended (the host left, a lost connection, another build) are shown here. The room's glue is
// src/ui/online.ts; the protocol src/app/net.ts.
import type { FrontEnd } from "../frontend.ts";
import { SIGNAL } from "../broadcast.ts";
import { h } from "../dom.ts";
import { ListMenu } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import { uiSound } from "../sfx.ts";

const KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "DEL", "JOIN"];
const COLS = 7;

export class OnlineScreen implements Screen {
  readonly el = h("div", "main-menu online-menu");
  private menu: ListMenu;
  private hint = h("span");
  private status = h("div", "netstatus ml");
  private codeBox = h("div", "netcode blk");
  private cells = Array.from({ length: 4 }, () => h("b"));
  private keys: HTMLDivElement[] = [];
  private code = "";
  private at = 0;
  /** A room code is being typed (the letters are not keys of the menus). */
  typing = false;
  private khint = h("div", "khint");
  private onKey = (e: KeyboardEvent) => this.key(e);

  constructor(private fe: FrontEnd) {
    this.menu = new ListMenu(
      [
        {
          label: "Host a room",
          note: () => "You run the setup",
          activate: () => this.host(),
        },
        { label: "Join a room", note: () => "Type the 4-letter code", activate: () => this.openPad() },
        { label: "Back", note: () => "To the rundown", activate: () => fe.go("main") },
      ],
      "rundown",
      { numbered: true },
    );
    const pad = h("div", "keys");
    KEYS.forEach((k, i) => {
      const el = h("div", k.length > 1 ? "key wide" : "key", k);
      el.addEventListener("click", () => {
        this.at = i;
        this.press();
      });
      this.keys.push(el);
      pad.append(el);
    });
    this.codeBox.append(h("div", "k", "Room code"), h("div", "cells", ...this.cells), pad, this.khint);
    this.el.append(
      h("div", "veil"),
      h("img", { class: "logo small", src: "ui2/logo.svg", alt: "Full Send Future" }),
      h("div", "rd", h("div", "hd", h("span", "", "Online"), this.hint), this.menu.el, this.status),
      this.codeBox,
    );
  }

  enter(arg?: unknown): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 1);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 08", "ONLINE");
    fe.ticker.show(true);
    fe.ticker.set("ONLINE", [
      "Up to four cars across every machine",
      "Each machine plays its own split screen",
      "The host picks the arena and the rules",
      "CPU cars fill the empty seats",
    ]);
    fe.input.joining = true;
    const why = (arg as { status?: string } | undefined)?.status;
    if (why !== undefined) this.setStatus(why);
    this.closePad();
    this.menu.index = 0;
    this.menu.render();
    window.addEventListener("keydown", this.onKey);
  }

  leave(): void {
    window.removeEventListener("keydown", this.onKey);
  }

  setStatus(text: string): void {
    this.status.textContent = text;
    this.status.classList.toggle("on", !!text);
  }

  private host(): void {
    uiSound("select");
    this.setStatus("OPENING A ROOM...");
    this.fe.online.host();
  }

  private openPad(): void {
    uiSound("open");
    this.typing = true;
    // (typing the code must not seat the keyboard halves)
    this.fe.input.joining = false;
    this.code = "";
    this.at = 0;
    this.el.classList.add("typing");
    this.draw();
  }

  private closePad(): void {
    if (this.typing) this.fe.input.joining = true;
    this.typing = false;
    this.el.classList.remove("typing");
  }

  private join(): void {
    if (this.code.length !== 4) {
      uiSound("error");
      return this.setStatus("A ROOM CODE HAS FOUR LETTERS");
    }
    uiSound("select");
    this.setStatus(`JOINING ${this.code}...`);
    this.fe.online.join(this.code);
  }

  private type(ch: string): void {
    if (this.code.length >= 4) return;
    this.code += ch;
    uiSound("move");
    if (this.code.length === 4) this.at = KEYS.indexOf("JOIN");
    this.draw();
  }

  private del(): boolean {
    if (!this.code) return false;
    this.code = this.code.slice(0, -1);
    uiSound("back");
    this.draw();
    return true;
  }

  private press(): void {
    const k = KEYS[this.at];
    if (k === "DEL") this.del();
    else if (k === "JOIN") this.join();
    else this.type(k);
  }

  /** The physical keyboard types the code straight in (its nav is ignored while the pad is open). */
  private key(e: KeyboardEvent): void {
    if (!this.typing || this.fe.current !== "online") return;
    if (/^Key[A-Z]$/.test(e.code)) this.type(e.code.slice(3));
    else if (e.code === "Backspace") {
      if (!this.del()) this.closePad();
    } else if (e.code === "Enter" || e.code === "NumpadEnter") this.join();
    else if (e.code === "Escape") this.closePad();
    else return;
    e.preventDefault();
  }

  private draw(): void {
    this.cells.forEach((c, i) => {
      c.textContent = this.code[i] ?? "";
      c.classList.toggle("cur", i === this.code.length);
    });
    this.keys.forEach((k, i) => k.classList.toggle("sel", i === this.at));
  }

  update(_dt: number, n: Nav): void {
    const fe = this.fe;
    // (nothing is read while a room opens or answers)
    const hh =
      this.typing || fe.online.net.busy
        ? ""
        : fe.touchLive
          ? "Tap to select"
          : `${fe.btn("ok")} select · ${fe.btn("back")} back${fe.pairable ? " · P pair a pad" : ""}`;
    const del = `${fe.btn("back")} ${this.code ? "deletes" : "closes"}`;
    const k = KEYS[this.at];
    const kh = fe.touchLive
      ? "Tap the letters · then JOIN"
      : fe.glyph("ok")?.kind === "key"
        ? `Type the code · ENTER joins · ${del}`
        : `${fe.btn("ok")} ${k === "JOIN" ? "joins" : k === "DEL" ? "deletes" : `types ${k}`} · ${del} · ${fe.btn("pause")} joins`;
    if (this.khint.textContent !== kh) this.khint.textContent = kh;
    if (this.hint.textContent !== hh) this.hint.textContent = hh;
    if (fe.online.net.busy) return;
    if (!this.typing) {
      if (n.back) {
        uiSound("back");
        return fe.go("main");
      }
      this.menu.input({ dx: 0, dy: n.dy, confirm: n.confirm });
      return;
    }
    if (n.handle?.startsWith("keyboard-")) return;
    const rows = Math.ceil(KEYS.length / COLS);
    if (n.dx || n.dy) {
      let r = Math.floor(this.at / COLS) + n.dy;
      let c = (this.at % COLS) + n.dx;
      r = (r + rows) % rows;
      c = (c + COLS) % COLS;
      this.at = Math.min(KEYS.length - 1, r * COLS + c);
      uiSound("move");
      this.draw();
    }
    if (n.pressed.pause) this.join();
    else if (n.confirm) this.press();
    if (n.back && !this.del()) {
      uiSound("back");
      this.closePad();
    }
  }
}
