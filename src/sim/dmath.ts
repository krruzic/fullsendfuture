// Deterministic transcendentals for the sim (online lockstep: every browser must step the same world). JS engines
// agree on + - * / and sqrt (IEEE, correctly rounded) but not on Math.sin / cos / tan / atan2 / asin / acos / exp /
// pow / hypot (V8, SpiderMonkey and JavaScriptCore use different libms). These are ports of Sun's fdlibm 5.3 (the
// libm V8 itself is built on) using only IEEE-exact operations, so they return the same bits everywhere; on V8 they
// match Math.* for the inputs the sim uses (test/dmath.ts checks). V8's Math.hypot (Kahan-compensated, scaled by
// the largest argument) is reproduced the same way. The sim and the arena builders call these, never Math.sin etc.
//
// fdlibm: Copyright (C) 1993-2004 by Sun Microsystems, Inc. All rights reserved. Developed at SunSoft, a Sun
// Microsystems, Inc. business. Permission to use, copy, modify, and distribute this software is freely granted,
// provided that this notice is preserved.

const F = new Float64Array(1);
const I = new Int32Array(F.buffer);
const LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const H = LE ? 1 : 0;
const L = LE ? 0 : 1;

const hi = (x: number): number => ((F[0] = x), I[H]);
const lo = (x: number): number => ((F[0] = x), I[L]);
const withHi = (x: number, h: number): number => ((F[0] = x), (I[H] = h), F[0]);
const withLo = (x: number, l: number): number => ((F[0] = x), (I[L] = l), F[0]);
const words = (h: number, l: number): number => ((I[H] = h), (I[L] = l), F[0]);

// ── sin / cos / tan ─────────────────────────────────────────────────────────────────────────────────────────────────

const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10;

function kSin(x: number, y: number, iy: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix < 0x3e400000 && (x | 0) === 0) return x;
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11;

function kCos(x: number, y: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix < 0x3e400000 && (x | 0) === 0) return 1;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : words(ix - 0x00200000, 0);
  const hz = 0.5 * z - qx;
  const a = 1 - qx;
  return a - (hz - (z * r - x * y));
}

const T = [
  3.33333333333334091986e-1, 1.33333333333201242699e-1, 5.39682539762260521377e-2, 2.18694882948595424599e-2,
  8.86323982359930005737e-3, 3.59207910759131235356e-3, 1.45620945432529025516e-3, 5.88041240820264096874e-4,
  2.46463134818469906812e-4, 7.817944429395570923e-5, 7.14072491382608190305e-5, -1.85586374855275456654e-5,
  2.59073051863633712884e-5,
];
const PIO4 = 7.85398163397448278999e-1,
  PIO4LO = 3.06161699786838301793e-17;

function kTan(x: number, y: number, iy: number): number {
  let z: number, r: number, v: number, w: number, s: number;
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  if (ix < 0x3e300000 && (x | 0) === 0) {
    if ((ix | lo(x) | (iy + 1)) === 0) return 1 / Math.abs(x);
    if (iy === 1) return x;
    w = x + y;
    z = withLo(w, 0);
    v = y - (z - x);
    const a = -1 / w;
    const t = withLo(a, 0);
    s = 1 + t * z;
    return t + a * (s + t * v);
  }
  if (ix >= 0x3fe59428) {
    if (hx < 0) {
      x = -x;
      y = -y;
    }
    z = PIO4 - x;
    w = PIO4LO - y;
    x = z + w;
    y = 0;
  }
  z = x * x;
  w = z * z;
  r = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))));
  v = z * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))));
  s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T[0] * s;
  w = x + r;
  if (ix >= 0x3fe59428) {
    v = iy;
    return (1 - ((hx >> 30) & 2)) * (v - 2 * (x - ((w * w) / (w + v) - r)));
  }
  if (iy === 1) return w;
  z = withLo(w, 0);
  v = r - (z - x);
  const a = -1 / w;
  const t = withLo(a, 0);
  s = 1 + t * z;
  return t + a * (s + t * v);
}

const NPIO2_HW = [
  0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb, 0x402c463a,
  0x402f6a7a, 0x4031475c, 0x4032d97c, 0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb, 0x403ab41b, 0x403c463a,
  0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c, 0x4042106c, 0x4042d97c, 0x4043a28c, 0x40446b9c, 0x404534ac,
  0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
];
const INVPIO2 = 6.36619772367581382433e-1,
  PIO2_1 = 1.57079632673412561417,
  PIO2_1T = 6.07710050650619224932e-11,
  PIO2_2 = 6.0771005063039659766e-11,
  PIO2_2T = 2.02226624879595063154e-21,
  PIO2_3 = 2.0222662487111664558e-21,
  PIO2_3T = 8.47842766036889956997e-32;
const TWO_PI = 6.283185307179586;

/** x reduced by n pi/2 into y0 + y1 (|y| <= pi/4); returns n. */
const Y = [0, 0];
function remPio2(x: number): number {
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  let z: number;
  if (ix <= 0x3fe921fb) {
    Y[0] = x;
    Y[1] = 0;
    return 0;
  }
  if (ix < 0x4002d97c) {
    if (hx > 0) {
      z = x - PIO2_1;
      if (ix !== 0x3ff921fb) {
        Y[0] = z - PIO2_1T;
        Y[1] = z - Y[0] - PIO2_1T;
      } else {
        z -= PIO2_2;
        Y[0] = z - PIO2_2T;
        Y[1] = z - Y[0] - PIO2_2T;
      }
      return 1;
    }
    z = x + PIO2_1;
    if (ix !== 0x3ff921fb) {
      Y[0] = z + PIO2_1T;
      Y[1] = z - Y[0] + PIO2_1T;
    } else {
      z += PIO2_2;
      Y[0] = z + PIO2_2T;
      Y[1] = z - Y[0] + PIO2_2T;
    }
    return -1;
  }
  if (ix <= 0x413921fb) {
    let t = Math.abs(x);
    const n = (t * INVPIO2 + 0.5) | 0;
    const fn = n;
    let r = t - fn * PIO2_1;
    let w = fn * PIO2_1T;
    if (n < 32 && ix !== NPIO2_HW[n - 1]) Y[0] = r - w;
    else {
      const j = ix >> 20;
      Y[0] = r - w;
      let i = j - ((hi(Y[0]) >> 20) & 0x7ff);
      if (i > 16) {
        t = r;
        w = fn * PIO2_2;
        r = t - w;
        w = fn * PIO2_2T - (t - r - w);
        Y[0] = r - w;
        i = j - ((hi(Y[0]) >> 20) & 0x7ff);
        if (i > 49) {
          t = r;
          w = fn * PIO2_3;
          r = t - w;
          w = fn * PIO2_3T - (t - r - w);
          Y[0] = r - w;
        }
      }
    }
    Y[1] = r - Y[0] - w;
    if (hx < 0) {
      Y[0] = -Y[0];
      Y[1] = -Y[1];
      return -n;
    }
    return n;
  }
  // |x| > 2^19 pi/2 (never in a match): fdlibm's long reduction isn't ported; fold into one turn instead (still the
  // same bits everywhere, only less accurate)
  return remPio2(x - TWO_PI * Math.floor(x / TWO_PI));
}

export function sin(x: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kSin(x, 0, 0);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0:
      return kSin(Y[0], Y[1], 1);
    case 1:
      return kCos(Y[0], Y[1]);
    case 2:
      return -kSin(Y[0], Y[1], 1);
    default:
      return -kCos(Y[0], Y[1]);
  }
}

export function cos(x: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kCos(x, 0);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0:
      return kCos(Y[0], Y[1]);
    case 1:
      return -kSin(Y[0], Y[1], 1);
    case 2:
      return -kCos(Y[0], Y[1]);
    default:
      return kSin(Y[0], Y[1], 1);
  }
}

export function tan(x: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kTan(x, 0, 1);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  return kTan(Y[0], Y[1], 1 - ((n & 1) << 1));
}

// ── atan / atan2 ────────────────────────────────────────────────────────────────────────────────────────────────────

const ATANHI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558];
const ATANLO = [
  2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17,
];
const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
  4.97687799461593236017e-2, -3.6531572744216915527e-2, 1.62858201153657823623e-2,
];

export function atan(x: number): number {
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  let id: number;
  if (ix >= 0x44100000) {
    if (ix > 0x7ff00000 || (ix === 0x7ff00000 && lo(x) !== 0)) return x + x;
    return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
  }
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e200000) return x;
    id = -1;
  } else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) {
        id = 0;
        x = (2 * x - 1) / (2 + x);
      } else {
        id = 1;
        x = (x - 1) / (x + 1);
      }
    } else if (ix < 0x40038000) {
      id = 2;
      x = (x - 1.5) / (1 + 1.5 * x);
    } else {
      id = 3;
      x = -1 / x;
    }
  }
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATANHI[id] - (x * (s1 + s2) - ATANLO[id] - x);
  return hx < 0 ? -r : r;
}

const PI = 3.141592653589793116,
  PI_O_2 = 1.570796326794896558,
  PI_O_4 = 7.85398163397448279e-1,
  PI_LO = 1.2246467991473531772e-16,
  TINY = 1e-300;

export function atan2(y: number, x: number): number {
  if (x !== x || y !== y) return x + y;
  const hx = hi(x),
    ix = hx & 0x7fffffff,
    lx = lo(x);
  const hy = hi(y),
    iy = hy & 0x7fffffff,
    ly = lo(y);
  if (((hx - 0x3ff00000) | lx) === 0) return atan(y);
  const m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) {
    if (m < 2) return y;
    return m === 2 ? PI + TINY : -PI - TINY;
  }
  if ((ix | lx) === 0) return hy < 0 ? -PI_O_2 - TINY : PI_O_2 + TINY;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) return [PI_O_4 + TINY, -PI_O_4 - TINY, 3 * PI_O_4 + TINY, -3 * PI_O_4 - TINY][m];
    return [0, -0, PI + TINY, -PI - TINY][m];
  }
  if (iy === 0x7ff00000) return hy < 0 ? -PI_O_2 - TINY : PI_O_2 + TINY;
  const k = (iy - ix) >> 20;
  let z: number;
  if (k > 60) z = PI_O_2 + 0.5 * PI_LO;
  else if (hx < 0 && k < -60) z = 0;
  else z = atan(Math.abs(y / x));
  switch (m) {
    case 0:
      return z;
    case 1:
      return -z;
    case 2:
      return PI - (z - PI_LO);
    default:
      return z - PI_LO - PI;
  }
}

// ── asin / acos ─────────────────────────────────────────────────────────────────────────────────────────────────────

const PIO2_HI = 1.570796326794896558,
  PIO2_LO = 6.12323399573676603587e-17,
  PIO4_HI = 7.85398163397448278999e-1,
  pS0 = 1.66666666666666657415e-1,
  pS1 = -3.25565818622400915405e-1,
  pS2 = 2.01212532134862925881e-1,
  pS3 = -4.00555345006794114027e-2,
  pS4 = 7.91534994289814532176e-4,
  pS5 = 3.4793310759602116757e-5,
  qS1 = -2.40339491173441421878,
  qS2 = 2.02094576023350569471,
  qS3 = -6.8828397160545329303e-1,
  qS4 = 7.70381505559019352791e-2;

const pS = (t: number) => t * (pS0 + t * (pS1 + t * (pS2 + t * (pS3 + t * (pS4 + t * pS5)))));
const qS = (t: number) => 1 + t * (qS1 + t * (qS2 + t * (qS3 + t * qS4)));

export function asin(x: number): number {
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  let t: number;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | lo(x)) === 0) return x * PIO2_HI + x * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix < 0x3e400000) return x;
    t = x * x;
    return x + x * (pS(t) / qS(t));
  }
  const w0 = 1 - Math.abs(x);
  t = w0 * 0.5;
  const p = pS(t);
  const q = qS(t);
  const s = Math.sqrt(t);
  if (ix >= 0x3fef3333) {
    const w = p / q;
    t = PIO2_HI - (2 * (s + s * w) - PIO2_LO);
  } else {
    const w = withLo(s, 0);
    const c = (t - w * w) / (s + w);
    const r = p / q;
    const pp = 2 * s * r - (PIO2_LO - 2 * c);
    const qq = PIO4_HI - 2 * w;
    t = PIO4_HI - (pp - qq);
  }
  return hx > 0 ? t : -t;
}

export function acos(x: number): number {
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | lo(x)) === 0) return hx > 0 ? 0 : PI + 2 * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return PIO2_HI + PIO2_LO;
    const z = x * x;
    const r = pS(z) / qS(z);
    return PIO2_HI - (x - (PIO2_LO - x * r));
  }
  if (hx < 0) {
    const z = (1 + x) * 0.5;
    const s = Math.sqrt(z);
    const r = pS(z) / qS(z);
    const w = r * s - PIO2_LO;
    return PI - 2 * (s + w);
  }
  const z = (1 - x) * 0.5;
  const s = Math.sqrt(z);
  const df = withLo(s, 0);
  const c = (z - df * df) / (s + df);
  const r = pS(z) / qS(z);
  const w = r * s + c;
  return 2 * (df + w);
}

// ── exp / pow ───────────────────────────────────────────────────────────────────────────────────────────────────────

const O_THRESHOLD = 7.09782712893383973096e2,
  U_THRESHOLD = -7.4513321910194110842e2,
  LN2HI = 6.9314718036912381649e-1,
  LN2LO = 1.90821492927058770002e-10,
  INVLN2 = 1.442695040888963387,
  P1 = 1.66666666666666019037e-1,
  P2 = -2.77777777770155933842e-3,
  P3 = 6.61375632143793436117e-5,
  P4 = -1.6533902205465251539e-6,
  P5 = 4.13813679705723846039e-8,
  TWOM1000 = 9.3326361850321887899e-302;

export function exp(x: number): number {
  if (x === 1) return Math.E;
  let hx = hi(x);
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7fffffff;
  let hiv = 0,
    lov = 0,
    k = 0;
  if (hx >= 0x40862e42) {
    if (hx >= 0x7ff00000) {
      if (((hx & 0xfffff) | lo(x)) !== 0) return x + x;
      return xsb === 0 ? x : 0;
    }
    if (x > O_THRESHOLD) return Infinity;
    if (x < U_THRESHOLD) return 0;
  }
  if (hx > 0x3fd62e42) {
    if (hx < 0x3ff0a2b2) {
      hiv = x - (xsb ? -LN2HI : LN2HI);
      lov = xsb ? -LN2LO : LN2LO;
      k = 1 - xsb - xsb;
    } else {
      k = (INVLN2 * x + (xsb ? -0.5 : 0.5)) | 0;
      const t = k;
      hiv = x - t * LN2HI;
      lov = t * LN2LO;
    }
    x = hiv - lov;
  } else if (hx < 0x3e300000) return 1 + x;
  else k = 0;
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - (lov - (x * c) / (2 - c) - hiv);
  if (k >= -1021) return withHi(y, hi(y) + (k << 20));
  return withHi(y, hi(y) + ((k + 1000) << 20)) * TWOM1000;
}

const BP = [1, 1.5],
  DP_H = [0, 5.84962487220764160156e-1],
  DP_L = [0, 1.35003920212974897128e-8],
  TWO53 = 9007199254740992,
  L1 = 5.99999999999994648725e-1,
  L2 = 4.28571428578550184252e-1,
  L3 = 3.33333329818377432918e-1,
  L4 = 2.72728123808534006489e-1,
  L5 = 2.30660745775561754067e-1,
  L6 = 2.06975017800338417784e-1,
  LG2 = 6.93147180559945286227e-1,
  LG2_H = 6.93147182464599609375e-1,
  LG2_L = -1.90465429995776804525e-9,
  OVT = 8.0085662595372944372e-17,
  CP = 9.61796693925975554329e-1,
  CP_H = 9.61796700954437255859e-1,
  CP_L = -7.02846165095275826516e-9,
  IVLN2 = 1.442695040888963387,
  IVLN2_H = 1.44269502162933349609,
  IVLN2_L = 1.92596299112661746887e-8;

function scalbn(x: number, n: number): number {
  while (n > 1023) {
    x *= 8.98846567431158e307;
    n -= 1023;
  }
  while (n < -1022) {
    x *= 2.2250738585072014e-308;
    n += 1022;
  }
  return x * words((n + 1023) << 20, 0);
}

export function pow(x: number, y: number): number {
  let z: number, ax: number, z_h: number, z_l: number, p_h: number, p_l: number;
  let t1: number, t2: number, r: number, s: number, t: number, u: number, v: number, w: number;
  let i: number, j: number, k: number, n: number;
  const hx = hi(x),
    lx = lo(x) >>> 0;
  const hy = hi(y),
    ly = lo(y) >>> 0;
  let ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;
  if ((iy | ly) === 0) return 1;
  if (x !== x || y !== y) return x + y;
  let yisint = 0;
  if (hx < 0) {
    if (iy >= 0x43400000) yisint = 2;
    else if (iy >= 0x3ff00000) {
      k = (iy >> 20) - 0x3ff;
      if (k > 20) {
        j = ly >>> (52 - k);
        if ((j << (52 - k)) >>> 0 === ly) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        j = iy >> (20 - k);
        if (j << (20 - k) === iy) yisint = 2 - (j & 1);
      }
    }
  }
  if (ly === 0) {
    if (iy === 0x7ff00000) {
      if (((ix - 0x3ff00000) | lx) === 0) return NaN;
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0;
      return hy < 0 ? -y : 0;
    }
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x;
    if (hy === 0x40000000) return x * x;
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x);
  }
  ax = Math.abs(x);
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    z = ax;
    if (hy < 0) z = 1 / z;
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yisint) === 0) z = NaN;
      else if (yisint === 1) z = -z;
    }
    return z;
  }
  n = (hx >> 31) + 1;
  if ((n | yisint) === 0) return NaN;
  s = 1;
  if ((n | (yisint - 1)) === 0) s = -1;
  if (iy > 0x41e00000) {
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0;
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0;
    }
    if (ix < 0x3fefffff) return hy < 0 ? s * Infinity : s * 0;
    if (ix > 0x3ff00000) return hy > 0 ? s * Infinity : s * 0;
    t = ax - 1;
    w = t * t * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
    u = IVLN2_H * t;
    v = t * IVLN2_L - w * IVLN2;
    t1 = withLo(u + v, 0);
    t2 = v - (t1 - u);
  } else {
    n = 0;
    if (ix < 0x00100000) {
      ax *= TWO53;
      n -= 53;
      ix = hi(ax);
    }
    n += (ix >> 20) - 0x3ff;
    j = ix & 0x000fffff;
    ix = j | 0x3ff00000;
    if (j <= 0x3988e) k = 0;
    else if (j < 0xbb67a) k = 1;
    else {
      k = 0;
      n += 1;
      ix -= 0x00100000;
    }
    ax = withHi(ax, ix);
    u = ax - BP[k];
    v = 1 / (ax + BP[k]);
    const ss = u * v;
    const s_h = withLo(ss, 0);
    let t_h = words(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
    let t_l = ax - (t_h - BP[k]);
    const s_l = v * (u - s_h * t_h - s_h * t_l);
    let s2 = ss * ss;
    r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += s_l * (s_h + ss);
    s2 = s_h * s_h;
    t_h = withLo(3 + s2 + r, 0);
    t_l = r - (t_h - 3 - s2);
    u = s_h * t_h;
    v = s_l * t_h + t_l * ss;
    p_h = withLo(u + v, 0);
    p_l = v - (p_h - u);
    z_h = CP_H * p_h;
    z_l = CP_L * p_h + p_l * CP + DP_L[k];
    t = n;
    t1 = withLo(z_h + z_l + DP_H[k] + t, 0);
    t2 = z_l - (t1 - t - DP_H[k] - z_h);
  }
  const y1 = withLo(y, 0);
  p_l = (y - y1) * t1 + y * t2;
  p_h = y1 * t1;
  z = p_l + p_h;
  j = hi(z);
  i = lo(z);
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0) return s * Infinity;
    if (p_l + OVT > z - p_h) return s * Infinity;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - 0xc090cc00) | i) !== 0) return s * 0;
    if (p_l <= z - p_h) return s * 0;
  }
  i = j & 0x7fffffff;
  k = (i >> 20) - 0x3ff;
  n = 0;
  if (i > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    t = words(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    p_h -= t;
  }
  t = withLo(p_l + p_h, 0);
  u = t * LG2_H;
  v = (p_l - (t - p_h)) * LG2 + t * LG2_L;
  z = u + v;
  w = v - (z - u);
  t = z * z;
  t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  r = (z * t1) / (t1 - 2) - (w + z * w);
  z = 1 - (r - z);
  j = hi(z) + (n << 20);
  if (j >> 20 <= 0) z = scalbn(z, n);
  else z = withHi(z, j);
  return s * z;
}

// ── hypot (V8's algorithm) ──────────────────────────────────────────────────────────────────────────────────────────

export function hypot(...xs: number[]): number {
  let max = 0;
  let nan = false;
  for (let k = 0; k < xs.length; k++) {
    const a = Math.abs(xs[k]);
    if (a !== a) nan = true;
    else if (a > max) max = a;
  }
  if (max === Infinity) return Infinity;
  if (nan) return NaN;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  for (let k = 0; k < xs.length; k++) {
    const n = Math.abs(xs[k]) / max;
    const summand = n * n - comp;
    const pre = sum + summand;
    comp = pre - sum - summand;
    sum = pre;
  }
  return Math.sqrt(sum) * max;
}
