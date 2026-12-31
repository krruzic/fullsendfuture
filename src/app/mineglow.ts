// With `?mineglow` in the address: F9 goes through the ways a laid mine can be lit (src/view/fx/mineGlow.ts), the name of
// the one on showing for a moment. `?mineglow=a`, `b`, `c` or `current` (the plain model) starts on one. Without it: no key, no label.
import { askedLook, MINE_LOOKS, MINE_PICK, mineLook, type MineLook } from "../view/fx/mineGlow.ts";

export function mineSwitcher(): void {
  if (askedLook() === null) return;
  const el = document.createElement("div");
  el.style.cssText =
    "position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:99;padding:3px 10px;background:#0a0b0f;color:#f2efe8;" +
    "font:700 13px 'JetBrains Mono',monospace;pointer-events:none;transition:opacity .4s";
  let gone = 0;
  const say = () => {
    el.textContent = `MINES ${MINE_LOOKS[mineLook.now].name}${mineLook.now === MINE_PICK ? " *" : ""} · F9`;
    el.style.opacity = "1";
    clearTimeout(gone);
    gone = window.setTimeout(() => (el.style.opacity = "0"), 2500);
  };
  say();
  document.body.append(el);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "F9") return;
    e.preventDefault();
    const all = Object.keys(MINE_LOOKS) as MineLook[];
    mineLook.now = all[(all.indexOf(mineLook.now) + 1) % all.length];
    say();
  });
}
