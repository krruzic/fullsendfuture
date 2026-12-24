// GPU time of a battle that stands still (tools/lib/still.ts), by EXT_disjoint_timer_query_webgl2.
import type { Page } from "playwright-core";

type Mesh = { onBeforeRender(...a: unknown[]): void; onAfterRender(...a: unknown[]): void; isMesh?: boolean };
type Node = Mesh & { children: Node[]; traverse(f: (o: Mesh) => void): void };
type Win = {
  __pump(ms: number): void;
  rb: {
    arenaFx: { mesh: Mesh };
    renderer: {
      render(...a: unknown[]): void;
      scene: { children: (Mesh & { traverse(f: (o: Mesh) => void): void })[] };
      gl: { getContext(): WebGL2RenderingContext };
    };
  };
};

/** GPU ms of each of `frames` frames: `what` = "frame" (all of it), "arena" (its colour pass), or a path of child
 * indices from the scene ("6.2.0", as tools/perfparts.ts prints them). */
export const gpuTime = (page: Page, what: string, frames: number) =>
  page.evaluate(
    async ([what, frames]) => {
      const W = window as unknown as Win;
      const r = W.rb.renderer;
      const gl = r.gl.getContext();
      const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number };
      const N = frames as number;
      const got: WebGLQuery[][] = [];
      let cur: WebGLQuery[] = [];
      const begin = () => {
        const q = gl.createQuery()!;
        gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        cur.push(q);
      };
      const end = () => gl.endQuery(ext.TIME_ELAPSED_EXT);
      const undo: (() => void)[] = [];
      if (what === "frame") {
        const render = r.render;
        r.render = function (...a) {
          begin();
          render.apply(r, a);
          end();
        };
        undo.push(() => delete (r as { render?: unknown }).render);
      } else {
        const ms: Mesh[] = [];
        if (what === "arena") ms.push(W.rb.arenaFx.mesh);
        else {
          let o = r.scene as unknown as Node | undefined;
          for (const i of String(what).split(".")) o = o?.children[Number(i)];
          o?.traverse((o) => void (o.isMesh && ms.push(o)));
        }
        for (const m of ms) {
          const { onBeforeRender: b, onAfterRender: a } = m;
          m.onBeforeRender = function (...x) {
            b.apply(this, x);
            begin();
          };
          m.onAfterRender = function (...x) {
            end();
            a.apply(this, x);
          };
          undo.push(() => ((m.onBeforeRender = b), (m.onAfterRender = a)));
        }
      }
      for (let k = 0; k < N; k++) {
        cur = [];
        W.__pump(1000 / 60);
        got.push(cur);
        // (let the GPU process catch up: at most a few frames in flight)
        if (k % 4 === 3) await new Promise((d) => setTimeout(d, 0));
      }
      for (const f of undo) f();
      const ms: number[] = [];
      for (const qs of got) {
        let s = 0;
        for (const q of qs) {
          while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise((d) => setTimeout(d, 1));
          s += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(q);
        }
        ms.push(s);
      }
      return ms;
    },
    [what, frames] as const,
  );

export const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
