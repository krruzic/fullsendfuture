// Engine synthesis, one voice per car (no DOM, no allocation after construction; runs in the AudioWorklet and in
// node for tools/audio/engines.ts). A four-stroke crank turns at the voice's rpm; every cylinder fires at its angle
// (uneven offsets and per-cylinder strength give V8 burble and lumpy cams; idle wobbles cycle to cycle) and each
// firing excites a smoothed pressure pulse plus two resonators (the block's low thump and the exhaust crack). That
// runs through an exhaust pipe (a damped comb), an asymmetric load-dependent saturator and a tone filter that opens
// with throttle and rpm (off the throttle it goes dark and hollow). On top: intake noise modulated by the firings,
// a supercharger / fan whine locked to the crank, a turbo whistle that spools with throttle and revs, a jet /
// turbine layer (hover cars, jet pods), overrun pops after lifting off at high revs, a torque cut at each upshift
// and a rev-limiter stutter.

export interface EngineProfile {
  /** Cylinders (0 = no piston engine: turbine only). */
  cyl: number;
  idle: number;
  redline: number;
  /** Per-cylinder strength spread (0 smooth .. 0.4 lumpy) and firing-angle spread in degrees. */
  lump: number;
  skew: number;
  /** Block thump and exhaust crack resonator frequencies (Hz) and the crack's mix. */
  body: number;
  crack: number;
  crackMix: number;
  /** Exhaust pipe delay (ms) and feedback. */
  pipe: number;
  pipeFb: number;
  /** Saturation drive at full load. */
  drive: number;
  /** Tone low-pass at idle / at redline with full throttle (Hz). */
  toneLo: number;
  toneHi: number;
  /** Intake / mechanical noise level and its band centre (Hz). */
  noise: number;
  noiseHz: number;
  /** Supercharger / fan whine: level and frequency as a multiple of crank rev/s. */
  whine: number;
  whineRatio: number;
  /** Turbo whistle level (0 = none) and spool time (s). */
  turbo: number;
  spool: number;
  /** Jet / turbine layer level and its spool-up frequency range (Hz). */
  jet: number;
  jetLo: number;
  jetHi: number;
  /** Overrun pops after lift-off. */
  crackle: number;
  /** Output trim (tools/audio/engines.ts --write: every engine at the same loudness at full throttle). */
  trim: number;
}

const TAU = Math.PI * 2;

/** A two-pole resonator, unit peak for a unit impulse. */
class Reson {
  private a1 = 0;
  private a2 = 0;
  private y1 = 0;
  private y2 = 0;
  private g = 1;
  tune(freq: number, decay: number, fs: number): void {
    const r = Math.exp(-1 / (decay * fs));
    const w = (TAU * freq) / fs;
    this.a1 = 2 * r * Math.cos(w);
    this.a2 = -r * r;
    this.g = Math.sin(w);
  }
  step(x: number): number {
    const y = x * this.g + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** State-variable filter (Chamberlin, kept below fs/6.5 to stay stable): low-pass and band-pass outputs. */
class Svf {
  lp = 0;
  bp = 0;
  private f = 0.1;
  private q = 1;
  set(freq: number, q: number, fs: number): void {
    this.f = 2 * Math.sin((Math.PI * Math.min(freq, fs / 6.5)) / fs);
    this.q = 1 / q;
  }
  step(x: number): void {
    this.lp += this.f * this.bp;
    const hp = x - this.lp - this.q * this.bp;
    this.bp += this.f * hp;
  }
}

export class EngineVoice {
  /** Inputs, set per block: rpm (target), throttle 0..1, output level (0 = the voice idles, costs nothing). */
  rpm = 800;
  throttle = 0;
  level = 1;

  private p: EngineProfile;
  private readonly fs: number;
  private rpmS = 800;
  private thrS = 0;
  private thrSlow = 0;
  private load = 0;
  private rpmN = 0;
  private theta = 0;
  private next = 0;
  private wobble = 0;
  private angles = new Float32Array(16);
  private amps = new Float32Array(16);
  private pulse = 0;
  private pulseMean = 0;
  private pulseLp = new Svf();
  private body = new Reson();
  private crack = new Reson();
  private pipe: Float32Array;
  private pipeW = 0;
  private pipeLp = 0;
  private tone = new Svf();
  private tone2 = new Svf();
  private nz = new Svf();
  private whistleNz = new Svf();
  private jetNz = new Svf();
  private popBp = new Svf();
  private popThump = new Reson();
  private dcX = 0;
  private dcY = 0;
  private env = 0;
  private wPh = 0;
  private tPh = 0;
  private jPh = 0;
  private jFm = 0;
  private boost = 0;
  private overrun = 0;
  private pop = 0;
  private popKick = 0;
  private limiter = 0;
  private shiftCut = 0;
  private seed = 0x9e3779b9;
  private ctl = 0;
  private kick = 0;
  private burst = 0;
  private air = 0.1;
  private burstDecay = 0.99;
  private roar = new Svf();
  private ms = 0.01;
  private msK = 0.0003;
  private pulseDecay = 0.99;
  private meanK = 0.002;
  private gainNow = 1;
  private pipeLen = 100;
  private driveNow = 1;
  private popDecay = 0.99;
  private lastThr = 0;
  private lastTarget = 0;

  constructor(profile: EngineProfile, fs: number, seed = 1) {
    this.fs = fs;
    this.p = profile;
    this.seed = (seed * 0x2c1b3c6d) >>> 0 || 1;
    this.pipe = new Float32Array(Math.ceil(fs * 0.02));
    this.setProfile(profile);
  }

  setProfile(p: EngineProfile): void {
    this.p = p;
    const n = Math.min(16, p.cyl);
    for (let i = 0; i < n; i++) {
      // deterministic per-cylinder character: a V8's uneven bank pulses, a lumpy cam
      const h = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453;
      const h2 = Math.sin(i * 39.3468 + n * 11.135) * 24634.6345;
      this.angles[i] = (i * 720) / n + (h2 - Math.floor(h2) - 0.5) * 2 * p.skew;
      this.amps[i] = 1 - p.lump * (h - Math.floor(h));
    }
    this.body.tune(p.body, 0.022, this.fs);
    this.crack.tune(p.crack, 0.003, this.fs);
    this.popThump.tune(95, 0.025, this.fs);
    this.popBp.set(1400, 0.9, this.fs);
    this.nz.set(p.noiseHz, 1.2, this.fs);
    this.rpmS = p.idle;
    this.lastTarget = p.idle;
  }

  private rand(): number {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s >>> 0;
    return this.seed / 4294967296;
  }

  /** Turbo pressure 0..1. */
  get turboBoost(): number {
    return this.boost;
  }

  /** Renders `n` samples into out; returns false (and writes silence) when the level is 0. */
  process(out: Float32Array, n: number): boolean {
    const p = this.p;
    const fs = this.fs;
    if (this.level <= 0.0001) {
      out.fill(0, 0, n);
      this.rpmS = Math.max(p.idle * 0.85, Math.min(p.redline, this.rpm));
      return false;
    }
    for (let i = 0; i < n; i++) {
      if ((this.ctl++ & 31) === 0) this.control();
      const crankHz = (this.rpmS / 60) * (1 + this.wobble);
      let x = 0;
      if (p.cyl > 0) {
        const prev = this.theta;
        this.theta += (360 * crankHz) / fs;
        if (this.theta >= 720) {
          while (this.next < p.cyl) this.fire(this.next++);
          this.theta -= 720;
          this.next = 0;
          // a lumpy cam doesn't hold idle: each cycle runs a little fast or slow
          this.wobble = (this.rand() - 0.5) * 0.06 * p.lump * (1 - this.rpmN);
        }
        while (this.next < p.cyl && this.angles[this.next] <= this.theta && this.angles[this.next] > prev - 720)
          this.fire(this.next++);
        // each firing is a click plus a few ms of turbulent noise: pulsed noise is what makes it combustion
        const burst = (this.rand() * 2 - 1) * this.burst;
        this.burst *= this.burstDecay;
        const e = this.kick + burst * 0.22;
        this.kick = 0;
        this.pulse = this.pulse * this.pulseDecay + e;
        // pressure swings around atmospheric: the pulse train's mean comes out before anything saturates
        this.pulseMean += (this.pulse - this.pulseMean) * this.meanK;
        this.pulseLp.step(this.pulse - this.pulseMean);
        const ac = this.pulseLp.lp;
        const raw =
          ac * 0.7 + this.body.step(e) * 0.9 + this.crack.step(e) * 0.45 * p.crackMix * (0.3 + 0.7 * this.load);
        // level follower: resonators pass a slow firing train louder than a fast one, so the loudness law is
        // applied to a normalised signal (louder with load and revs, as a real engine is)
        this.ms += (raw * raw - this.ms) * this.msK;
        x = (raw / Math.sqrt(this.ms + 1e-6)) * 0.3 * this.gainNow;
        this.env += (Math.abs(ac) - this.env) * 0.004;
      }
      // exhaust pipe
      let r = this.pipeW - this.pipeLen;
      if (r < 0) r += this.pipe.length;
      this.pipeLp += (this.pipe[r] - this.pipeLp) * 0.4;
      const y0 = x + p.pipeFb * this.pipeLp;
      this.pipe[this.pipeW] = y0;
      this.pipeW = (this.pipeW + 1) % this.pipe.length;
      // exhaust roar: low broadband noise breathing with the firings
      const w = this.rand() * 2 - 1;
      this.roar.step(w);
      const y = y0 + this.roar.bp * Math.min(2, this.env / Math.sqrt(this.ms + 1e-6)) * 0.35 * this.gainNow;
      // asymmetric load saturation (even harmonics: growl, not fizz)
      const d = 1 + this.driveNow;
      let s = (Math.tanh(y * d + 0.35) - 0.3364) / Math.tanh(d);
      // overrun pops: a band-passed crack and a low thump
      if (this.pop > 0.002) {
        this.popBp.step(w * this.pop);
        s += this.popBp.bp * 0.7 + this.popThump.step(this.popKick) * 0.35;
        this.popKick = 0;
        this.pop *= this.popDecay;
      }
      // intake noise, modulated by the firings
      this.nz.step(w);
      s +=
        this.nz.bp *
        p.noise *
        (0.1 + Math.min(2, this.env / Math.sqrt(this.ms + 1e-6))) *
        (0.25 + 0.75 * this.thrSlow) *
        1.5;
      if (p.whine > 0) {
        this.wPh += (crankHz * p.whineRatio) / fs;
        this.wPh -= Math.floor(this.wPh);
        s +=
          (Math.sin(TAU * this.wPh) + 0.3 * Math.sin(2 * TAU * this.wPh)) *
          p.whine *
          0.05 *
          (0.2 + this.rpmN) *
          (0.3 + 0.7 * this.thrSlow);
      }
      if (p.turbo > 0 && this.boost > 0.02) {
        this.tPh += (1700 + 4300 * this.boost) / fs;
        this.tPh -= Math.floor(this.tPh);
        this.whistleNz.step(w);
        const b = this.boost * this.boost;
        s += (Math.sin(TAU * this.tPh) * 0.02 + this.whistleNz.bp * 0.12) * p.turbo * b;
      }
      if (p.jet > 0) {
        // turbine: inharmonic partials with a slow shimmer, plus a soft roar that breathes with throttle
        this.jFm += 3.1 / fs;
        this.jFm -= Math.floor(this.jFm);
        const f = (p.jetLo + (p.jetHi - p.jetLo) * this.rpmN) * (1 + 0.004 * Math.sin(TAU * this.jFm));
        this.jPh += f / fs;
        this.jPh -= Math.floor(this.jPh);
        const ph = TAU * this.jPh;
        const tonal =
          Math.sin(ph) * 0.55 + Math.sin(ph * 2.02) * 0.22 + Math.sin(ph * 3.07) * 0.1 + Math.sin(ph * 0.5) * 0.25;
        this.jetNz.step(w);
        s += (tonal * 0.16 * (0.45 + 0.55 * this.rpmN) + this.jetNz.lp * 0.35 * (0.1 + 0.9 * this.thrSlow)) * p.jet;
      }
      this.tone.step(s);
      this.tone2.step(this.tone.lp);
      // a little of the unfiltered top (crack, intake hiss) gets past the muffler: presence without buzz
      const t = this.tone2.lp + (s - this.tone.lp) * this.air;
      const hp = t - this.dcX + 0.994 * this.dcY;
      this.dcX = t;
      this.dcY = hp;
      out[i] = hp * p.trim * this.level;
    }
    return true;
  }

  private fire(c: number): void {
    if (this.limiter > 0.04) return;
    const p = this.p;
    // combustion varies cycle to cycle, most at idle
    const j = 0.1 + 0.25 * (1 - this.rpmN);
    const a = this.amps[c] * (1 - j + 2 * j * this.rand());
    this.kick += a;
    this.burst = Math.max(this.burst, a);
    if (this.overrun > 0 && this.pop < 0.1 && this.rand() < this.overrun * 0.22 * p.crackle) {
      this.pop = 0.5 + 0.5 * this.rand();
      this.popKick = this.pop;
    }
  }

  /** Smoothing and derived values, every 32 samples. */
  private control(): void {
    const p = this.p;
    const fs = this.fs;
    const dt = 32 / fs;
    const target = Math.max(p.idle * 0.85, Math.min(p.redline * 1.02, this.rpm));
    // an upshift under power: the revs fall fast and the torque cuts for a moment
    if (target < this.lastTarget * 0.88 && this.thrS > 0.5) this.shiftCut = 0.12;
    this.lastTarget = target;
    const k = this.shiftCut > 0 ? 14 : target > this.rpmS ? 8 : 4;
    this.rpmS += (target - this.rpmS) * Math.min(1, k * dt);
    this.thrS += (this.throttle - this.thrS) * Math.min(1, 10 * dt);
    this.thrSlow += (this.throttle - this.thrSlow) * Math.min(1, 4 * dt);
    const rpmN = Math.max(0, Math.min(1, (this.rpmS - p.idle) / (p.redline - p.idle)));
    this.rpmN = rpmN;
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    this.load = this.shiftCut > 0 ? 0.15 : this.thrS;
    // lift-off at high revs: pops for a moment
    if (this.lastThr - this.throttle > 0.5 && rpmN > 0.4) this.overrun = 1;
    this.lastThr = this.throttle;
    this.overrun = this.thrS > 0.5 ? 0 : Math.max(0, this.overrun - dt * 0.8);
    // rev limiter: a fuel cut cycling ~14 times a second at the redline under full throttle
    if (this.limiter > 0) this.limiter -= dt;
    else if (this.rpmS > p.redline * 0.99 && this.thrS > 0.8) this.limiter = 0.075;
    const firingHz = ((this.rpmS / 60) * Math.max(1, p.cyl)) / 2;
    this.pulseDecay = Math.exp((-firingHz * 2.6) / fs);
    this.meanK = 1 - Math.exp((-TAU * Math.max(12, firingHz * 0.3)) / fs);
    this.pulseLp.set(Math.max(250, Math.min(2400, firingHz * 5)), 0.7, fs);
    this.gainNow = (0.35 + 0.65 * Math.pow(this.load, 0.8)) * (0.55 + 0.45 * rpmN);
    this.pipeLen = Math.max(8, Math.min(this.pipe.length - 1, Math.round((p.pipe / 1000) * fs)));
    this.driveNow = p.drive * (0.25 + 0.75 * this.load) * (0.7 + 0.3 * rpmN);
    const open = rpmN * (0.25 + 0.75 * this.load);
    const cut = p.toneLo * (0.6 + 0.4 * this.load) + (p.toneHi - p.toneLo) * open;
    this.tone.set(cut, 0.8, fs);
    this.tone2.set(cut * 1.6, 0.6, fs);
    this.popDecay = Math.exp(-1 / (0.012 * fs));
    this.msK = 1 - Math.exp(-1 / (0.06 * fs));
    this.air = 0.05 + 0.1 * this.load;
    this.burstDecay = Math.exp(-1 / (0.0025 * fs));
    this.roar.set(450 + 1800 * open, 0.6, fs);
    const want = p.turbo > 0 ? this.thrS * Math.max(0, Math.min(1, (rpmN - 0.15) / 0.55)) : 0;
    this.boost += (want - this.boost) * Math.min(1, (want > this.boost ? 1 / p.spool : 6) * dt);
    this.whistleNz.set(1700 + 4300 * this.boost, 8, fs);
    this.jetNz.set(250 + 1600 * (0.3 * rpmN + 0.7 * this.thrSlow), 0.7, fs);
  }
}
