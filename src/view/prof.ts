// Frame profiler for tools/perf.ts (docs/handoff/perf-render.md): off unless the URL has ?perf, then every frame is
// cut into flat sections by `prof.mark(name)` (the time since the previous mark goes to `name`), and the whole
// frame's GL work is timed on the GPU with EXT_disjoint_timer_query_webgl2 where the browser has it.
// The game loop marks: input, sim, views (car sync + cameras), fx, sound, arena (arena fx, crowd, lighting), hud;
// the renderer marks view0..view3 (draw submission per split-screen view) and post (bloom + grade).
// `prof.take()` returns the mean ms per frame per section since the last take.

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export class Prof {
  on = false;
  /** Time the GPU though the profiler is off (Renderer.pace). */
  timing = false;
  /** One frame in so many, then (not a divisor of what the picture does every few frames: day/index.ts DAY_COST). */
  every = 1;
  private turn = 0;
  /** Queries made at another size than the picture has now. */
  private old = 0;
  private paceNs = 0;
  private paceN = 0;
  private last = 0;
  private frames = 0;
  private acc: Record<string, number> = {};
  private gl: WebGL2RenderingContext | null = null;
  private ext: TimerExt | null = null;
  private free: WebGLQuery[] = [];
  private pending: WebGLQuery[] = [];
  private active = false;
  private gpuNs = 0;
  private gpuN = 0;

  /** Start of a frame. */
  begin(): void {
    if (!this.on) return;
    this.last = performance.now();
    this.frames++;
  }

  /** The time since the last mark (or begin) belongs to `name`. */
  mark(name: string): void {
    if (!this.on) return;
    const t = performance.now();
    this.acc[name] = (this.acc[name] ?? 0) + t - this.last;
    this.last = t;
  }

  /** Around the frame's GL work (Renderer.render): one elapsed-time query per frame, read back when ready. */
  gpuBegin(gl: WebGL2RenderingContext): void {
    if (!this.on && !this.timing) return;
    if (this.gl !== gl) {
      this.gl = gl;
      this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null;
      this.free = [];
      this.pending = [];
    }
    if (!this.ext) return;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length && gl.getQueryParameter(this.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.pending.shift()!;
      const old = this.old > 0;
      if (old) this.old--;
      if (!disjoint) {
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
        this.gpuNs += ns;
        this.gpuN++;
        if (!old) this.feed(ns);
      }
      this.free.push(q);
    }
    if (!this.on && this.turn++ % this.every) return;
    if (this.pending.length > 8) return;
    const q = this.free.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.pending.push(q);
    this.active = true;
  }

  gpuEnd(): void {
    if (!this.active || !this.gl || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.active = false;
  }

  /** The browser tells the GPU's time. */
  get timed(): boolean {
    return !this.gl || !!this.ext;
  }
  /** The picture has another size from here on: what is still to come back was drawn at the old one. */
  stale(): void {
    this.old = this.pending.length;
    this.paceNs = this.paceN = 0;
  }
  /** One frame's time for the pacing (tools/perf3400/probe.js, which has the frame's query to itself). */
  feed(ns: number): void {
    this.paceNs += ns;
    this.paceN++;
  }

  /** The GPU's mean ms a frame since the last call; -1: nothing came back. */
  takeGpu(): number {
    const ms = this.paceN ? this.paceNs / this.paceN / 1e6 : -1;
    this.paceNs = this.paceN = 0;
    return ms;
  }

  /** Mean ms per frame per section since the last take (`gpu`: -1 without the timer extension), and resets. */
  take(): { frames: number; sections: Record<string, number>; gpu: number } {
    const n = Math.max(1, this.frames);
    const sections: Record<string, number> = {};
    for (const k in this.acc) sections[k] = this.acc[k] / n;
    const gpu = this.gpuN ? this.gpuNs / this.gpuN / 1e6 : -1;
    const out = { frames: this.frames, sections, gpu };
    this.acc = {};
    this.frames = 0;
    this.gpuNs = this.gpuN = 0;
    return out;
  }
}

export const prof = new Prof();
