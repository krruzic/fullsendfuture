// The resolution pacer: finds the highest render scale that holds the display's refresh, and stays there. Only numbers in
// and out (no DOM, no GL: test/pacer.ts runs it against a machine made of recorded frames).
// What decides is whether frames come on time: the interval between two pictures. The card's own time says whether a late
// one was the card's doing, and foretells what the next size up would cost: part of a frame does not grow with its pixels.
// That time is only believed as far as it proves right: a card that clocks itself down while it has time to spare reports
// more than it needs, so a size it rules out is tried all the same, once everything has been on time for long enough.
// docs/handoff/perf4-scale.md: the numbers here against the traces they come from.

const STEP = 0.125;
/** The longest refresh believed in (ms): a battle that misses every other one looks like a 30 Hz screen. */
const SLOWEST = 1000 / 60;
/** The shortest frame worth paying for in pixels (a 240 Hz screen). */
const SHORTEST = 7;
/** Shares of the refresh the card may take: what holds it (measured: under 1% late up to 0.87, 4% at 0.93), what a step
 * up has to come under (a battle's dear moments are still to come), a jump of several, what the mean at a size may be once
 * frames are late, and from where a late frame is the card's. */
const HOLDS = 0.87,
  CLIMB = 0.83,
  FULL = 0.8,
  ROOMY = 0.78,
  BUSY = 0.82;
/** Late frames in a window: a few, too many, a stutter; and what is too many for good. */
const FEW = 0.03,
  MANY = 0.12,
  STUTTER = 0.25,
  WORN = 0.025;
/** Seconds: a look while it searches, a look after that, how long a size stays after a step down, a new size's trial. */
const LOOK = 0.25,
  WINDOW = 0.75,
  REST = 5,
  TRIAL = 1.2;
/** Seconds a size that failed is left alone: doubled by every failure. */
const AGAIN = [20, 320] as const;
/** The same after a bad moment at a size that had held; and the calm before a step up where there is no timer. */
const SURE = 8;
/** Seconds without one late frame before a size is tried that the card's time rules out. */
const PATIENCE = 20;
/** Seconds before a size's mean says anything, where it has only just been gone up to. */
const NEW = 2;
/** Frames after a change of size that say nothing: made at the old one, or waiting for the new targets. */
const SETTLE = 4;

export class Pacer {
  /** Pixels rendered per canvas pixel, each way. */
  over: number;
  /** It is where the first seconds put it. */
  found = false;
  /** The display's refresh (ms), as the frames tell it. */
  period = SLOWEST;

  private clock = 0;
  /** This window: seconds, intervals, late ones; the card's time and how often it was told. */
  private t = 0;
  private gaps: number[] = [];
  private gpu = 0;
  private gpuN = 0;
  private skip = SETTLE;
  private looks = 0;
  private slow = 0;
  private calm = 0;
  /** Looks in a row in which a timer that is there told nothing. */
  private mute = 0;
  /** Late frames of a busy card, a share that forgets over some seconds. */
  private wear = 0;
  /** The card's time over the seconds at this size, and those. */
  private sum = 0;
  private stay = 0;
  /** The dearest window of the calm. */
  private peak = 0;
  private rest = 0;
  /** The part of a frame's cost that pixels do not change, in pictures of scale 1. */
  private fixed = 0.25;
  /** The step last taken, and what the card took before it. */
  private step: { from: number; gpu: number; at: number; trial: boolean; late: number } | null = null;
  /** Sizes that failed: until when they are left alone, and for how long the next time. */
  private failed = new Map<number, { until: number; wait: number }>();
  /** Seconds without a single late frame. */
  private clean = 0;

  constructor(
    from: number,
    /** The range (a small window may allow more: set as it changes). */
    public least: number,
    public most: number,
    /** Whether the card's time has proved right: a size it ruled out was tried, and failed. No more trials then, whatever
     * the number of views. */
    private card = { honest: false },
  ) {
    this.over = Math.max(least, Math.min(most, from));
  }

  /** A frame, `ms` after the one before; `gpu`: the card's time of one since the last call (-1: none has come back);
   * `timer`: this browser tells it at all. True: `over` has changed. */
  frame(ms: number, gpu: number, timer: boolean): boolean {
    // (a hidden tab, a load: not frames)
    if (!(ms > 0) || ms > 250) return (this.clear(), false);
    this.clock += ms / 1000;
    if (this.skip > 0) return (this.skip--, false);
    this.t += ms / 1000;
    this.gaps.push(ms);
    if (gpu >= 0) ((this.gpu += gpu), this.gpuN++);
    if (!this.found) return this.t >= LOOK && this.seek(timer);
    const S = this.step;
    if (S && this.over > S.from && (S.trial || this.clock - S.at < TRIAL) && this.t < WINDOW) {
      // (a size that stutters is taken back at once, not at the end of its window; one the card's time ruled out is allowed
      // no more in all its first 20 s)
      const g = this.mean();
      if (S.late + this.late() >= 4 && (g < 0 || g > BUSY * this.target)) return this.back(g);
    }
    return this.t >= WINDOW && this.steady(timer);
  }

  private get target(): number {
    return Math.max(SHORTEST, this.period);
  }
  private mean(): number {
    return this.gpuN ? this.gpu / this.gpuN : -1;
  }
  private late(): number {
    const over = this.target + 0.5 * this.period;
    let n = 0;
    for (const g of this.gaps) if (g > over) n++;
    return n;
  }
  private clear(): void {
    this.t = this.gpu = this.gpuN = 0;
    this.gaps.length = 0;
  }
  private refresh(): void {
    const a = [...this.gaps].sort((x, y) => x - y),
      p = Math.max(1000 / 360, Math.min(SLOWEST, a[Math.floor(a.length * 0.2)]));
    this.period = Math.min(p, this.period * 1.05);
  }

  /** What the card would take at `to`, by what it takes now. */
  private tell(gpu: number, to: number): number {
    return (gpu * (this.fixed + to * to)) / (this.fixed + this.over * this.over);
  }
  /** The largest size foretold to stay under `ms`, not above one that has failed lately. */
  private fits(gpu: number, ms: number): number {
    let to = this.least;
    for (let x = this.least + STEP; x <= this.most + 1e-6 && !this.shut(x) && this.tell(gpu, x) <= ms; x += STEP)
      to = x;
    return to;
  }
  private shut(x: number): boolean {
    return (this.failed.get(x)?.until ?? 0) > this.clock;
  }
  private fail(x: number): void {
    const first = this.found && !this.step ? SURE : AGAIN[0],
      was = this.failed.get(x)?.wait;
    const wait = was ? Math.min(AGAIN[1], was * 2) : first;
    this.failed.set(x, { until: this.clock + wait, wait });
  }

  private go(to: number, gpu: number, trial = false): boolean {
    this.step = { from: this.over, gpu, at: this.clock, trial, late: 0 };
    this.over = Math.max(this.least, Math.min(this.most, to));
    this.slow = this.calm = this.clean = this.peak = this.wear = this.sum = this.stay = 0;
    this.skip = SETTLE;
    this.clear();
    return true;
  }
  /** The size just tried does not hold. */
  private back(gpu: number): boolean {
    const S = this.step!;
    if (S.trial) this.card.honest = true;
    this.learn(gpu);
    this.fail(this.over);
    this.go(S.from, gpu);
    this.step = null;
    this.rest = REST;
    return true;
  }
  /** What the last step changed says how much of a frame is not pixels. */
  private learn(gpu: number): void {
    const S = this.step;
    if (!S || S.gpu < 0 || gpu < 0) return;
    const a = S.from * S.from,
      b = this.over * this.over,
      r = gpu / S.gpu;
    if ((r - 1) * (b - a) <= 0) return;
    // (within what steps on the 3400G showed: another moment of the battle, or a frame that uploads, passes for a step's
    // doing too)
    const k = Math.max(0.1, Math.min(0.4, (r * a - b) / (1 - r)));
    this.fixed += (k - this.fixed) * 0.5;
    S.gpu = -1;
  }

  /** The first moments of a battle: straight to about the right size, down or up, in a few looks. */
  private seek(timer: boolean): boolean {
    const gpu = this.mean();
    if (gpu < 0) {
      // (no answer yet, or no timer here: the steady way)
      if (this.t < WINDOW) return false;
      this.found = true;
      return timer ? false : this.steady(timer);
    }
    this.refresh();
    // (the very first holds what a battle uploads once)
    if (this.looks++ === 0) return (this.clear(), false);
    this.learn(gpu);
    const T = this.target;
    if (gpu > T) this.fail(this.over);
    const to = this.fits(gpu, HOLDS * T);
    this.found = to === this.over || this.looks > 5;
    if (this.found) this.failed.clear();
    if (to === this.over) return (this.clear(), false);
    return this.go(to, gpu);
  }

  private steady(timer: boolean): boolean {
    this.refresh();
    const T = this.target,
      gpu = this.mean(),
      missed = this.late(),
      late = missed / this.gaps.length,
      secs = this.t;
    this.clear();
    this.rest -= secs;
    // (a timer that has not answered in all that time: nothing to go by yet; if it goes on like that, there is none)
    this.mute = gpu < 0 ? this.mute + 1 : 0;
    if (timer && gpu < 0) {
      if (this.mute < 2) return false;
      timer = false;
    }
    // (nobody can say whether there is room for more than the screen's own pixels)
    if (!timer && this.over > 1) return this.go(Math.max(1, this.least), gpu);
    this.learn(gpu);
    const busy = gpu < 0 || gpu > BUSY * T;
    const slow = busy && (late >= MANY || gpu > 1.03 * T);
    this.slow = slow ? this.slow + 1 : 0;
    this.wear += ((busy ? late : 0) - this.wear) * 0.08;
    this.clean = late ? 0 : this.clean + secs;
    if (busy && late > FEW) this.calm = this.peak = 0;
    else {
      this.calm += secs;
      // (what is long past counts for less)
      this.peak = Math.max(gpu, this.peak * 0.98);
    }
    this.sum += gpu * secs;
    this.stay += secs;
    // (what is more than half a minute past fades)
    if (this.stay > 30) ((this.sum *= 30 / this.stay), (this.stay = 30));
    const S = this.step;
    if (S?.trial) S.late += missed;
    if (S && this.clock - S.at > 20) this.step = null;
    // (no room for a battle's dear moments, and they have begun to show)
    const full =
      busy &&
      this.stay > (this.step && this.over > this.step.from ? NEW : SURE) &&
      this.sum / this.stay > FULL * T &&
      this.wear > 0.002;
    if (
      (this.slow >= 2 || (busy && late >= STUTTER) || (busy && this.wear >= WORN) || full) &&
      this.over > this.least
    ) {
      if (this.step && this.over > this.step.from) return this.back(gpu);
      this.rest = REST;
      this.fail(this.over);
      const next = this.over - STEP;
      return this.go(gpu < 0 ? next : Math.max(next - STEP, Math.min(next, this.fits(gpu, HOLDS * T))), gpu);
    }
    const next = this.over + STEP;
    if (this.rest > 0 || this.calm < 5 || next > this.most + 1e-6 || this.shut(next)) return false;
    if (gpu < 0) return next <= 1 && this.calm >= SURE && this.go(next, gpu, true);
    // (nor by a quiet moment alone)
    const dear = Math.max(this.peak, this.sum / this.stay),
      told = this.tell(dear, next);
    if (told <= CLIMB * T) return this.go(Math.max(next, Math.min(next + STEP, this.fits(dear, ROOMY * T))), gpu);
    // (against what the card says: it may be running slow because it can)
    if (!this.card.honest && this.clean >= PATIENCE && told <= 1.25 * T) return this.go(next, gpu, true);
    return false;
  }
}
