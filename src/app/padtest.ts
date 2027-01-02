// ?padtest: what the browser reports for every pad (id, mapping, each button and axis) beside what the game takes it for,
// and a log of the presses in order to send on. No game is loaded. Kindling has the same page for every game
// (mountPadTest, branch pads-and-page): this one goes once that is in.
import { ACTIONS, Controls } from "./controls.ts";

export function padTest(): void {
  const controls = new Controls();
  // (a press that takes a seat does nothing else: the log would say the first button is dead)
  controls.input.joining = false;
  document.getElementById("splash")?.remove();
  document.getElementById("boot")?.remove();
  const page = document.createElement("div");
  page.id = "padtest";
  page.style.cssText =
    "position:fixed;inset:0;z-index:9999;overflow:auto;padding:20px;background:#101216;color:#e8e6df;" +
    "font:15px/1.45 monospace;white-space:pre-wrap;user-select:text;cursor:auto";
  const copy = document.createElement("button");
  copy.textContent = "COPY REPORT";
  copy.style.cssText = "font:inherit;padding:6px 14px;cursor:pointer";
  const live = document.createElement("div");
  page.append(
    "PAD TEST\nPress A, B, X, Y, L, R, ZL, ZR, -, + and the d-pad, one at a time. Then COPY REPORT.\n\n",
    copy,
    live,
  );
  document.body.append(page);
  const log: string[] = [];
  const was = new Map<string, string>();
  let heads: string[] = [];
  copy.onclick = () =>
    void navigator.clipboard?.writeText([navigator.userAgent, ...heads, ...log].join("\n")).then(
      () => (copy.textContent = "COPIED"),
      () => (copy.textContent = "COPY FAILED: SELECT THE TEXT"),
    );
  const frame = () => {
    requestAnimationFrame(frame);
    controls.poll(performance.now() / 1000);
    const input = controls.input;
    heads = [];
    const parts: string[] = [];
    const raw = navigator.getGamepads?.() ?? [];
    for (const d of input.deviceList()) {
      if (d.kind === "keyboard" || d.family === "touch") continue;
      const p = raw.find((g) => g && `pad-${g.index}` === d.handle);
      const custom = input.remaps.has(d.key) ? " / REMAPPED BY THE PLAYER" : "";
      const head =
        `id       ${p?.id ?? `${d.name} (WebHID)`}\n` +
        (p ? `mapping  "${p.mapping}"   ${p.buttons.length} buttons, ${p.axes.length} axes\n` : "") +
        `read as  ${d.family} / ${d.profile}${custom}`;
      heads.push(head);
      const on = [...d.sources.values()].filter((s) => s.on && (!s.axis || s.button)).map((s) => s.label);
      const acts = ACTIONS.filter((a) => d.state.held[a]);
      const game = `${on.join(" + ") || "nothing"} -> ${acts.join(", ") || "no action"}`;
      const down = p ? p.buttons.flatMap((b, i) => (b.value > 0.5 ? [`button ${i}`] : [])).join(" + ") : "";
      const key = `${down}|${on.join()}`;
      if (key !== (was.get(d.handle) ?? "|")) {
        was.set(d.handle, key);
        if (key !== "|") log.push(`${d.handle}: ${down || "no button"} = ${game}`);
      }
      parts.push(
        head +
          (p
            ? `\nbuttons  ${p.buttons.map((b, i) => (b.value > 0.01 ? `[${i}: ${b.value.toFixed(2)}]` : i)).join("  ")}` +
              `\naxes     ${p.axes.map((v, i) => `${i}: ${v.toFixed(2)}`).join("   ")}`
            : "") +
          `\ngame     ${game}`,
      );
    }
    live.textContent =
      `\n${parts.join("\n\n") || "No pad yet: press a button on it."}\n\nPRESSES\n` +
      log.slice(-30).reverse().join("\n");
  };
  frame();
}
