// The Couchbox splash jingle, synthesised (no samples): a TV switching on (a static burst with a rising zap), a
// thud as the couch lands, a note per letter of the word, and an arpeggio to finish. One score in two voices: "chip"
// (Heroes in a Hurry: square and triangle waves, crunchy stepped noise) and "smooth" (Grudge: the same notes on
// bells, glides, a warm bass and a soft chord, in a small room).
//
//   couchboxJingle(ctx, { style, t0, at: { on, thud, letters: [..] }, volume }) -> { stop() }
//
// `ctx` is an AudioContext (or an OfflineAudioContext), `t0` the context time of the splash's first frame, `at` the
// cue times in seconds after it. Everything is scheduled up front; stop() fades it out at once (a skipped splash).
// Copies: grudge/public/loading/couchbox-jingle.js, quicklore/src/ui/couchbox_jingle.js, rushbattle/public/splash/couchbox-jingle.js.

/** White noise, `secs` long; `held` > 1 repeats each sample that many times (the chip voice's coarse noise). */
function noise(ctx, secs, held = 1) {
  const n = Math.ceil(ctx.sampleRate * secs);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let v = 0;
  // (a fixed sequence, so every play sounds the same)
  let s = 22222;
  for (let i = 0; i < n; i++) {
    if (i % held === 0) {
      s = (s * 16807) % 2147483647;
      v = (s / 2147483647) * 2 - 1;
    }
    d[i] = v;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

/** A gain node following `points` ([seconds after t, level]...), linearly or in steps. */
function env(ctx, t, points, stepped = false) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(points[0][1], t + points[0][0]);
  for (const [dt, v] of points.slice(1))
    if (stepped) g.gain.setValueAtTime(v, t + dt);
    else g.gain.linearRampToValueAtTime(v, t + dt);
  return g;
}

function osc(ctx, type, t, secs, freq, out) {
  const o = ctx.createOscillator();
  o.type = type;
  if (typeof freq === "number") o.frequency.setValueAtTime(freq, t);
  else freq(o.frequency);
  o.connect(out);
  o.start(t);
  o.stop(t + secs);
  return o;
}

// One score, two voices: the smooth voice plays exactly what the chip voice plays (the same rising zap, the same
// dropping thud, the same notes and the same arpeggio to finish), on hi-fi instruments in a small room.
// (the climb is C major pentatonic; the last letter's note is the root of the finishing arpeggio, so it lands home
// on C: an E-major arpeggio there put a G sharp against the A, C and D still ringing)
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1046.5];
const SWEEP = [110, 147, 196, 262, 349, 466, 622, 831, 1109, 1480];
const DROP = [196, 147, 110, 82, 62, 49, 41];
/** The finishing arpeggio on `f`: a major chord's notes climbing, round and round. */
const ARP = (f) => [f * 0.5, f * 0.625, f * 0.75, f];
const ARP_STEP = 4 / 60;
const ARP_N = 15;

/** A small room: a decaying-noise impulse response (fixed, so every play sounds the same). */
function room(ctx, secs = 1.3) {
  const n = Math.ceil(ctx.sampleRate * secs);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let s = 1234 + ch * 777;
    for (let i = 0; i < n; i++) {
      s = (s * 16807) % 2147483647;
      d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - i / n, 3.2);
    }
  }
  const c = ctx.createConvolver();
  c.buffer = buf;
  return c;
}

/** A bell-ish mallet note: a sine with two soft partials, a quick strike and a ringing decay. */
function bell(ctx, out, t, f, level, len) {
  const g = env(ctx, t, [
    [0, 0],
    [0.004, level],
    [len * 0.3, level * 0.35],
    [len, 0],
  ]);
  g.connect(out);
  osc(ctx, "sine", t, len, f, g);
  const g2 = env(ctx, t, [
    [0, 0],
    [0.004, level * 0.3],
    [len * 0.25, 0],
  ]);
  g2.connect(out);
  osc(ctx, "sine", t, len * 0.3, f * 2, g2);
  const g3 = env(ctx, t, [
    [0, level * 0.12],
    [0.05, 0],
  ]);
  g3.connect(out);
  osc(ctx, "triangle", t, 0.06, f * 4.01, g3);
}

function smooth(ctx, out, t0, at) {
  // a little room under everything
  const dry = ctx.createGain();
  dry.connect(out);
  const wet = ctx.createGain();
  wet.gain.value = 0.28;
  dry.connect(room(ctx)).connect(wet).connect(out);
  // TV on: static rising through a band-pass, and the chip voice's zap as one smooth glide through a soft filter
  {
    const t = t0 + at.on;
    const n = noise(ctx, 0.55);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.exponentialRampToValueAtTime(6000, t + 0.42);
    const g = env(ctx, t, [
      [0, 0],
      [0.012, 0.22],
      [0.3, 0.14],
      [0.52, 0],
    ]);
    n.connect(bp).connect(g).connect(dry);
    n.start(t);
    n.stop(t + 0.55);
    const len = (SWEEP.length * 2.4) / 60;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    const zg = env(ctx, t, [
      [0, 0],
      [0.02, 0.11],
      [len * 0.75, 0.08],
      [len + 0.06, 0],
    ]);
    lp.connect(zg).connect(dry);
    osc(
      ctx,
      "sawtooth",
      t,
      len + 0.08,
      (f) => (f.setValueAtTime(SWEEP[0], t), f.exponentialRampToValueAtTime(SWEEP[SWEEP.length - 1], t + len)),
      lp,
    );
  }
  // the couch lands: the chip voice's drop as one deep glide, with a cushion puff
  {
    const t = t0 + at.thud;
    const g = env(ctx, t, [
      [0, 0],
      [0.006, 0.95],
      [0.12, 0.45],
      [0.36, 0],
    ]);
    g.connect(dry);
    osc(
      ctx,
      "sine",
      t,
      0.38,
      (f) => (
        f.setValueAtTime(DROP[0], t),
        f.exponentialRampToValueAtTime(DROP[DROP.length - 1], t + (DROP.length * 2) / 60)
      ),
      g,
    );
    const n = noise(ctx, 0.14);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 380;
    const ng = env(ctx, t, [
      [0, 0.45],
      [0.12, 0],
    ]);
    n.connect(lp).connect(ng).connect(dry);
    n.start(t);
    n.stop(t + 0.14);
  }
  // a bell per letter, climbing the same notes; the last is the same arpeggio, rung on bells, over a warm bass and a
  // soft chord that swells under it
  at.letters.forEach((dt, i) => {
    const t = t0 + dt;
    const f = NOTES[i % NOTES.length];
    if (i < at.letters.length - 1) return bell(ctx, dry, t, f, 0.16, 0.4);
    for (let k = 0; k < ARP_N; k++) bell(ctx, dry, t + k * ARP_STEP, ARP(f)[k % 4], 0.15 * (1 - k / (ARP_N + 3)), 0.45);
    const blp = ctx.createBiquadFilter();
    blp.type = "lowpass";
    blp.frequency.value = 700;
    const bg = env(ctx, t, [
      [0, 0],
      [0.01, 0.3],
      [0.5, 0.2],
      [1.3, 0],
    ]);
    blp.connect(bg).connect(dry);
    osc(ctx, "triangle", t, 1.32, f / 4, blp);
    const pg = env(ctx, t, [
      [0, 0],
      [0.12, 0.05],
      [0.8, 0.045],
      [1.6, 0],
    ]);
    pg.connect(dry);
    for (const r of [0.5, 0.625, 0.75]) osc(ctx, "sine", t, 1.62, f * r, pg);
  });
}

function chip(ctx, out, t0, at) {
  const STEP = 1 / 60;
  /** `freqs` played one per `n` sixtieths of a second. */
  const steps = (param, t, freqs, n = 1) => freqs.forEach((f, i) => param.setValueAtTime(f, t + i * n * STEP));
  // TV on: coarse noise fading in steps, a square wave stepping up
  {
    const t = t0 + at.on;
    const n = noise(ctx, 0.5, 10);
    const g = env(
      ctx,
      t,
      [
        [0, 0.16],
        [0.1, 0.13],
        [0.2, 0.1],
        [0.3, 0.07],
        [0.4, 0.04],
        [0.48, 0],
      ],
      true,
    );
    n.connect(g).connect(out);
    n.start(t);
    n.stop(t + 0.5);
    const zg = env(
      ctx,
      t,
      [
        [0, 0.07],
        [0.3, 0.05],
        [0.4, 0],
      ],
      true,
    );
    zg.connect(out);
    osc(ctx, "square", t, 0.42, (f) => steps(f, t, SWEEP, 2.4), zg);
  }
  // the couch lands: a triangle wave dropping in steps, a short low crunch
  {
    const t = t0 + at.thud;
    const g = env(
      ctx,
      t,
      [
        [0, 0.7],
        [0.08, 0.5],
        [0.16, 0.25],
        [0.24, 0],
      ],
      true,
    );
    g.connect(out);
    osc(ctx, "triangle", t, 0.26, (f) => steps(f, t, DROP, 2), g);
    const n = noise(ctx, 0.1, 40);
    const ng = env(
      ctx,
      t,
      [
        [0, 0.2],
        [0.05, 0.1],
        [0.09, 0],
      ],
      true,
    );
    n.connect(ng).connect(out);
    n.start(t);
    n.stop(t + 0.1);
  }
  // a square blip per letter, climbing; the last is a quick rising arpeggio that rings out
  at.letters.forEach((dt, i) => {
    const t = t0 + dt;
    const last = i === at.letters.length - 1;
    const f = NOTES[i % NOTES.length];
    if (!last) {
      const g = env(
        ctx,
        t,
        [
          [0, 0.13],
          [0.03, 0.09],
          [0.06, 0.04],
          [0.08, 0],
        ],
        true,
      );
      g.connect(out);
      osc(ctx, "square", t, 0.09, f, g);
      return;
    }
    const g = env(
      ctx,
      t,
      [
        [0, 0.1],
        [0.2, 0.08],
        [0.4, 0.06],
        [0.6, 0.04],
        [0.8, 0.02],
        [0.95, 0],
      ],
      true,
    );
    g.connect(out);
    osc(
      ctx,
      "square",
      t,
      1,
      (fr) => {
        for (let k = 0; k < ARP_N; k++) fr.setValueAtTime(ARP(f)[k % 4], t + k * ARP_STEP);
      },
      g,
    );
    const bg = env(
      ctx,
      t,
      [
        [0, 0.22],
        [0.5, 0.15],
        [0.9, 0],
      ],
      true,
    );
    bg.connect(out);
    osc(ctx, "triangle", t, 0.95, f / 4, bg);
  });
}

export function couchboxJingle(ctx, { style = "smooth", t0 = ctx.currentTime, at, volume = 1 }) {
  const master = ctx.createGain();
  master.gain.value = 0.6 * volume;
  master.connect(ctx.destination);
  (style === "chip" ? chip : smooth)(ctx, master, t0, at);
  return {
    stop() {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + 0.04);
    },
  };
}
