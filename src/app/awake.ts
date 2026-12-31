// Pads do not count as activity for the screen saver: a couch game played with controllers lets the display blank.
// So the page holds a screen wake lock for as long as it is visible, on every device (phones also ask for one while a
// battle runs: src/app/mobile.ts). The browser drops the lock when the tab is hidden; it is asked for again when the
// tab comes back, and on the next input if the first request was refused.

type Sentinel = { released: boolean; release(): Promise<void>; addEventListener(t: "release", f: () => void): void };
type WakeLock = { request(t: "screen"): Promise<Sentinel> };

let held: Sentinel | null = null;
let asking = false;

async function ask(): Promise<void> {
  const wl = (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
  if (!wl || asking || document.hidden || (held && !held.released)) return;
  asking = true;
  try {
    const s = await wl.request("screen");
    held = s;
    s.addEventListener("release", () => {
      if (held === s) held = null;
      void ask();
    });
  } catch {
    held = null;
  } finally {
    asking = false;
  }
}

/** Keep the display awake while the game's page is showing. */
export function stayAwake(): void {
  if (typeof document === "undefined" || typeof navigator === "undefined") return;
  void ask();
  document.addEventListener("visibilitychange", () => void ask());
  document.addEventListener("fullscreenchange", () => void ask());
  for (const k of ["pointerdown", "keydown"]) window.addEventListener(k, () => void ask(), { passive: true });
  window.addEventListener("gamepadconnected", () => void ask());
  // a refused first request (no gesture yet, a power saver) is tried again now and then; pads make no DOM events
  setInterval(() => void ask(), 20000);
}
