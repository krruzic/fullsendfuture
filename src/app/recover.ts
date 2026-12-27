// The browser took the graphics away (a driver reset, the card out of memory, a laptop waking up). What the arena had in
// RAM is freed once it is on the card (src/view/images.ts), so the picture cannot be put back piece by piece: the page
// says so and starts again by itself, back at the menus with everything saved. A second time within ten minutes it
// starts with the lightest picture (no live shadows, occlusion, reflections, extra pixels) for the rest of the visit;
// a third time it waits for the player.
const KEY = "fsf.graphicslost";
const SPAN = 10 * 60 * 1000;

interface Past {
  times: number[];
  light: boolean;
}
function past(): Past {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) ?? "") as Past;
    return { times: p.times.filter((t) => Date.now() - t < SPAN), light: !!p.light };
  } catch {
    return { times: [], light: false };
  }
}

/** This visit has lost its graphics twice: whatever the preset says, keep it light. */
export const playLight = (): boolean => past().light;

/** Goes on once the browser hands out graphics again. After a loss Chromium refuses a page any for up to two minutes. */
function whenGraphics(then: () => void, first: number): void {
  const ask = () => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl || gl.isContextLost()) return void setTimeout(ask, 5000);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    then();
  };
  setTimeout(ask, first);
}

/** The page could not get any graphics at all: says so, and starts by itself when it can. */
export function noGraphics(): void {
  document.getElementById("boot")?.remove();
  const card = document.createElement("div");
  card.id = "gfxlost";
  card.style.cssText =
    "position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
    "gap:14px;background:#0b0c10;color:#f2efe6;font:700 clamp(15px,2.2vmin,26px) sans-serif;text-align:center;padding:8vw";
  const b = document.createElement("div");
  b.textContent = "NO GRAPHICS FROM THE BROWSER";
  b.style.cssText = "font-size:1.6em;color:#ff5b14";
  const d = document.createElement("div");
  d.textContent =
    "The game needs WebGL 2 (hardware acceleration on). After a driver reset the browser holds it back for up to two " +
    "minutes: the game then starts by itself.";
  card.append(b, d);
  document.body.append(card);
  whenGraphics(() => location.reload(), 5000);
}

/** `online`: whether a room was open (its battle goes on without this machine). */
export function recoverFrom(canvas: HTMLCanvasElement, online: () => boolean): void {
  let done = false;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    if (done) return;
    done = true;
    const p = past();
    p.times.push(Date.now());
    if (p.times.length > 1) p.light = true;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      // (private mode: it starts again as it was)
    }
    const to = new URL(location.href);
    // (a dev or shared link to a battle starts that battle again)
    if (!to.searchParams.has("arena")) to.searchParams.set("menu", online() ? "online" : "main");
    const again = () => location.replace(to);
    const card = document.createElement("div");
    card.id = "gfxlost";
    card.style.cssText =
      "position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
      "gap:14px;background:#0b0c10;color:#f2efe6;font:700 clamp(15px,2.2vmin,26px) sans-serif;text-align:center;padding:8vw";
    const wait = p.times.length > 2;
    const say = (t: string, css = "") => {
      const d = document.createElement("div");
      d.textContent = t;
      d.style.cssText = css;
      card.append(d);
    };
    say("THE GRAPHICS DRIVER WAS RESET", "font-size:1.6em;color:#ff5b14");
    say(
      wait
        ? "It keeps happening. Close other tabs and games, then press any button or key to try again."
        : p.light
          ? "Starting again with a lighter picture."
          : "Starting again. Your setup is saved.",
    );
    document.body.append(card);
    if (!wait) return whenGraphics(again, 1800);
    for (const k of ["keydown", "pointerdown"]) window.addEventListener(k, again, { once: true });
    const pads = setInterval(() => {
      if (navigator.getGamepads?.().some((g) => g?.buttons.some((b) => b.pressed))) (clearInterval(pads), again());
    }, 200);
  });
}
