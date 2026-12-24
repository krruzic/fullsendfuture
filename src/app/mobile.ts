// Phones and tablets in the browser (as HEROES IN A HURRY's src/app/mobile.ts): what a page has to do for a game to
// feel like an app. Detection (a coarse main pointer, or ?touch to try it with a mouse), the safe-area insets
// (notches, the home bar; ?safe=l,t,r,b pretends), fullscreen + a landscape lock from inside the first tap where
// the browser lets a page (not iPhone Safari: there "Add to Home Screen" gives the fullscreen app), a wake lock
// while a battle runs, and the "turn your phone" card when it is held upright (the game is landscape only).
import type { Insets } from "./touchMap.ts";

const Q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
/** ?touch: the touch controls with a mouse, on any machine. */
export const TOUCH_PARAM = !!Q?.has("touch");
const FAKE_SAFE = Q?.get("safe") ?? null;

/** A phone or tablet (the main pointer is a finger), not a laptop that also has a touchscreen. */
export function handheld(): boolean {
  if (typeof window === "undefined") return false;
  if (TOUCH_PARAM) return true;
  return !!window.matchMedia?.("(pointer: coarse)").matches;
}

/** A touchscreen to play on. */
export function touchCapable(): boolean {
  if (typeof window === "undefined") return false;
  return handheld() || (navigator.maxTouchPoints ?? 0) > 0;
}

let probe: HTMLDivElement | null = null;
/** The safe-area insets (CSS px). */
export function safeArea(): Insets {
  if (typeof document === "undefined") return { t: 0, r: 0, b: 0, l: 0 };
  if (FAKE_SAFE) {
    const [l, t, r, b] = FAKE_SAFE.split(",").map(Number);
    return { l: l || 0, t: t || 0, r: r || 0, b: b || 0 };
  }
  if (!probe) {
    probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
      "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
    document.body.appendChild(probe);
  }
  const cs = getComputedStyle(probe);
  const px = (v: string) => parseFloat(v) || 0;
  return { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
}

type Doc = Document & { webkitFullscreenElement?: Element };
type El = HTMLElement & { webkitRequestFullscreen?: () => void };
type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> };
interface Sentinel {
  release(): Promise<void>;
}

export function canFullscreen(): boolean {
  const el = document.documentElement as El;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}

export function isFullscreen(): boolean {
  const d = document as Doc;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

/** Fullscreen and landscape, from inside a user gesture; refusals are silent (the page keeps its bars). */
export function goFullscreen(): Promise<void> {
  const el = document.documentElement as El;
  const lock = async () => {
    const o = screen.orientation as Lockable | undefined;
    await o?.lock?.("landscape");
  };
  try {
    if (isFullscreen()) return lock().catch(() => undefined);
    const p = el.requestFullscreen?.({ navigationUI: "hide" }) ?? el.webkitRequestFullscreen?.();
    return Promise.resolve(p)
      .then(lock)
      .catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}

/** A phone: a handheld whose short side is a phone's (a tablet keeps the desktop layouts); ?phone forces it. */
export function isPhone(): boolean {
  if (typeof window === "undefined") return false;
  if (Q?.has("phone")) return true;
  return handheld() && Math.min(window.innerWidth, window.innerHeight) <= 520;
}

export function portrait(): boolean {
  return window.innerHeight > window.innerWidth * 1.05;
}

export class Mobile {
  private first = true;
  private wake: Sentinel | null = null;
  private wantWake = false;
  private card: HTMLDivElement | null = null;

  constructor() {
    // the first tap: fullscreen where a page may (every later one too, after the player left it with a gesture,
    // would be a nag: the options' FULLSCREEN row does it again)
    window.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerType === "mouse" || !this.first) return;
        this.first = false;
        if (canFullscreen() && !isFullscreen()) void goFullscreen();
      },
      true,
    );
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && this.wantWake) void this.lock();
    });
    // no pinch zoom (iOS ignores user-scalable=no), no long-press menu; double-tap zoom and scrolling are off in
    // index.html (touch-action: none on the page)
    if (handheld())
      for (const k of ["gesturestart", "gesturechange", "contextmenu"])
        document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
  }

  /** Keep the screen awake (a battle is running) or let it sleep. */
  keepAwake(on: boolean): void {
    if (on === this.wantWake) return;
    this.wantWake = on;
    if (on) void this.lock();
    else {
      void this.wake?.release().catch(() => undefined);
      this.wake = null;
    }
  }

  private async lock(): Promise<void> {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: string): Promise<Sentinel> } }).wakeLock;
    if (!wl || this.wake) return;
    try {
      this.wake = await wl.request("screen");
    } catch {
      this.wake = null;
    }
  }

  /** The "turn your phone" card while a handheld is upright; returns whether it's showing. */
  rotateCard(): boolean {
    const on = handheld() && portrait();
    if (on && !this.card) {
      const c = document.createElement("div");
      c.id = "rotate";
      c.innerHTML =
        '<svg viewBox="0 0 120 120" width="96" height="96" fill="none" stroke="#f2efe8" stroke-width="5">' +
        '<rect x="38" y="14" width="44" height="80" rx="6" opacity="0.35"/>' +
        '<rect x="14" y="62" width="80" height="44" rx="6" stroke="#ff5b14"/>' +
        '<path d="M92 30 a34 34 0 0 1 14 26 m0 0 l-9 -7 m9 7 l7 -9" stroke-linecap="square"/></svg>' +
        "<b>TURN YOUR PHONE</b><span>FULL SEND FUTURE plays in landscape</span>";
      c.style.cssText =
        "position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
        "gap:18px;background:#0a0b0f;color:#f2efe8;font:900 30px 'Big Shoulders Display',HudBS,sans-serif;" +
        "letter-spacing:0.04em;text-align:center;touch-action:none";
      const s = c.querySelector("span")!;
      s.style.cssText = "font:700 12px 'JetBrains Mono',HudJB,monospace;letter-spacing:0.16em;color:#9aa3ad";
      document.body.appendChild(c);
      this.card = c;
    }
    if (this.card) this.card.style.display = on ? "flex" : "none";
    return on;
  }
}
