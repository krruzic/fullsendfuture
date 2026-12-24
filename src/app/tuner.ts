// The live tuning panel (` to toggle, or ?tune): every number in data/tuning.json as a slider + field, grouped by
// section, with the file's notes as tooltips. Edits apply to the live Tuning object at once (the sim reads it every
// tick). SAVE writes the file through the dev server (vite.config.ts: POST /__tuning); COPY puts the JSON on the
// clipboard; RESET reloads the defaults.
import type { Tuning } from "../sim/tuning.ts";

type Obj = Record<string, unknown>;

export class Tuner {
  readonly el: HTMLDivElement;
  private open = false;

  constructor(
    private T: Tuning,
    private defaults: Tuning,
  ) {
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;right:0;top:0;bottom:0;width:340px;overflow:auto;background:rgba(14,16,22,.92);color:#dde;font:12px/1.3 system-ui,sans-serif;z-index:50;padding:8px;display:none";
    document.body.appendChild(el);
    this.el = el;
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote") this.toggle();
    });
  }

  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    // (some eight hundred elements: made for whoever opens it)
    if (this.open && !this.el.firstChild) this.build();
    this.el.style.display = this.open ? "block" : "none";
  }

  private build(): void {
    const el = this.el;
    el.innerHTML = "";
    const bar = document.createElement("div");
    bar.style.cssText =
      "position:sticky;top:0;background:#0e1016;padding-bottom:6px;display:flex;gap:6px;align-items:center";
    bar.innerHTML = "<b style='flex:1'>TUNING</b>";
    const btn = (label: string, f: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = f;
      bar.appendChild(b);
    };
    btn("SAVE", () => void this.save());
    btn("COPY", () => void navigator.clipboard?.writeText(JSON.stringify(this.T, null, 2)));
    btn("RESET", () => {
      for (const k of Object.keys(this.defaults))
        (this.T as unknown as Obj)[k] = structuredClone((this.defaults as unknown as Obj)[k]);
      this.build();
    });
    el.appendChild(bar);
    const status = document.createElement("div");
    status.id = "tune-status";
    el.appendChild(status);
    this.section(el, this.T as unknown as Obj, this.defaults as unknown as Obj, "");
  }

  private section(parent: HTMLElement, o: Obj, d: Obj, path: string): void {
    for (const [k, v] of Object.entries(o)) {
      if (k.endsWith("_") || k === "_about") continue;
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const det = document.createElement("details");
        det.open = path === "" && (k === "car" || k === "wings");
        det.innerHTML = `<summary style="cursor:pointer;color:#ffd27a;margin-top:4px">${path}${k}</summary>`;
        parent.appendChild(det);
        this.section(det, v as Obj, (d?.[k] ?? {}) as Obj, `${path}${k}.`);
        continue;
      }
      if (typeof v !== "number") continue;
      const def = typeof d?.[k] === "number" ? (d[k] as number) : v;
      const row = document.createElement("div");
      row.style.cssText = "display:grid;grid-template-columns:110px 1fr 58px;gap:4px;align-items:center;margin:1px 0";
      row.title = String(o[`${k}_`] ?? "");
      const name = document.createElement("span");
      name.textContent = k;
      name.style.color = row.title ? "#cfe" : "#aab";
      const lo = def < 0 ? def * 3 : 0;
      const hi = def === 0 ? 1 : Math.abs(def) * 3;
      const range = document.createElement("input");
      range.type = "range";
      range.min = String(lo);
      range.max = String(hi);
      range.step = String((hi - lo) / 300);
      range.value = String(v);
      const num = document.createElement("input");
      num.type = "number";
      num.value = String(v);
      num.style.width = "56px";
      const set = (x: number) => {
        if (!Number.isFinite(x)) return;
        o[k] = x;
        range.value = String(x);
        num.value = String(Math.round(x * 1000) / 1000);
        name.style.color = x !== def ? "#ff9" : row.title ? "#cfe" : "#aab";
      };
      range.oninput = () => set(Number(range.value));
      num.onchange = () => set(Number(num.value));
      row.append(name, range, num);
      parent.appendChild(row);
    }
  }

  private async save(): Promise<void> {
    const s = document.getElementById("tune-status")!;
    try {
      const r = await fetch("/__tuning", { method: "POST", body: JSON.stringify(this.T, null, 2) });
      s.textContent = r.ok ? "saved data/tuning.json" : `save failed (${r.status})`;
    } catch {
      s.textContent = "save failed (no dev server?)";
    }
  }
}
