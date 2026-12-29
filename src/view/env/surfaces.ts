// More surface styles for the surroundings' shader (kit.ts envMaterial; aFac.z >= 20), so that nothing out there
// is a flat colour slab: roofs seen from above, precast walls, lit roof glazing, louvres, and the open decks of a
// car park seen from outside (interior mapping: floor, soffit with tube lights, columns, parked cars).
// Facade coordinates as everywhere: q.x along the face (m), q.y up from its foot (walls) or across it (flat faces).
export const Surf = {
  Roof: 20,
  Skylight: 21,
  ParkDeck: 22,
  Louvre: 23,
  Precast: 24,
  Timber: 25,
  Brick: 26,
  Sheet: 27,
  SheetRoof: 28,
} as const;

/** Needs HASH_GLSL, hazeCol, cameraPosition; call as `c = surf(k, c, vFac, vW, time);`. */
export const SURF_GLSL = /* glsl */ `
float sBand(float x, float a, float b, float w) { return clamp((min(b, x + 0.5 * w) - max(a, x - 0.5 * w)) / max(w, 1e-5), 0.0, 1.0); }
vec3 surf(int k, vec3 c, vec4 fac, vec3 W, float time) {
  vec2 q = fac.xy;
  float sd = fac.w;
  float aa = max(fwidth(q.x), fwidth(q.y)) + 1e-4;
  #ifdef SHEET
  if (k == 27) {
    // profiled sheets hung upright, a whole wall in one coat (fac.w = 16 x the gutter's height + the wall's number, 4 and
    // up: the weather side): troughs, a lap every metre, one across every third purlin, screws; what the rain brings down
    // from the gutter, rust under some of the screws and along the foot, a few sheets that were put up later
    float top = floor(sd / 16.0), wn = floor(mod(sd, 16.0)), bad = wn > 3.5 ? 1.0 : 0.55;
    float px = q.x + wn * 37.0, h = W.y, down = max(top - h, 0.0);
    vec2 sh = vec2(floor(px), floor(h / 9.0));
    float fw = fwidth(px), fh = fwidth(h) + 1e-4;
    float newer = step(0.978, h21(sh + 5.0));
    c *= 1.0 + 0.13 * newer;
    // the coat: chalked by the sun toward the top, a slow drift along the wall
    c *= 0.93 + 0.1 * smoothstep(0.0, top, h) + 0.1 * (n2(vec2(px * 0.035, h * 0.05) + wn) - 0.5);
    float rib = 0.5 + 0.5 * cos(6.2832 * px / 0.25);
    c *= mix(0.86 + 0.24 * rib, 0.98, smoothstep(0.3, 0.8, fw / 0.25));
    float lx = abs(fract(px + 0.5) - 0.5);
    c *= 1.0 - 0.42 * clamp((0.022 - lx) / fw + 0.5, 0.0, 1.0) * min(1.0, 0.07 / fw + 0.12);
    float ly = abs(fract(h / 9.0 + 0.5) - 0.5) * 9.0;
    c *= 1.0 - 0.3 * clamp((0.04 - ly) / fh + 0.5, 0.0, 1.0) * min(1.0, 0.1 / fh + 0.15);
    // runs: narrow ones on wide ones, strongest under the gutter
    float wide = smoothstep(0.42, 0.8, n2(vec2(px * 0.55, h * 0.022 + wn)));
    float thin = smoothstep(0.5, 0.85, n2(vec2(px * 2.6, h * 0.035 + 9.0))) * (1.0 - smoothstep(0.25, 0.7, fw));
    float run = (0.75 * wide + 0.5 * thin) * (0.35 + 0.65 * exp(-down / 8.0)) * bad * (1.0 - 0.8 * newer);
    c = mix(c, c * vec3(0.5, 0.49, 0.46), clamp(run, 0.0, 0.85));
    c *= 1.0 - 0.3 * exp(-down / 0.7);
    // screws in rows on the purlins; a sheet here and there weeps from them
    float row = floor(h / 3.0), sy = h - row * 3.0;
    float weep = step(0.955, h21(vec2(floor(px * 2.0), row) + 31.0)) * (1.0 - newer);
    float len = 0.6 + 2.2 * h21(vec2(floor(px * 2.0), row) + 47.0);
    float bx = abs(fract(px * 2.0) - 0.5) * 0.5;
    float drop = weep * smoothstep(0.07 + fw, 0.02, bx) * smoothstep(3.0 - len, 3.0, sy) * step(sy, 2.99);
    c = mix(c, vec3(0.2, 0.075, 0.025), drop * 0.55 * min(1.0, 0.16 / fw + 0.1));
    // splash and rust along the foot
    float foot = smoothstep(2.6 + 2.4 * n2(vec2(px * 0.8, 3.0)), 0.0, h - 2.6);
    c = mix(c, mix(c * 0.55, vec3(0.17, 0.085, 0.04), 0.4 * n2(vec2(px * 1.7, h * 0.6) + 4.0)), foot * 0.6 * bad);
    return c;
  }
  if (k == 28) {
    // a roof of long sheets, q.x along the gutter, q.y down the fall: standing seams, laps, runs down to the gutter
    float px = q.x + sd * 13.0, fw = fwidth(px) + 1e-4;
    float newer = step(0.985, h21(vec2(floor(px), floor(sd)) + 5.0));
    c *= (1.0 + 0.14 * newer) * (0.94 + 0.12 * n2(vec2(px * 0.03, W.z * 0.05)));
    float lx = abs(fract(px + 0.5) - 0.5);
    c *= 1.0 - 0.4 * clamp((0.03 - lx) / fw + 0.5, 0.0, 1.0) * min(1.0, 0.09 / fw + 0.12);
    float wide = smoothstep(0.4, 0.8, n2(vec2(px * 0.45, q.y * 0.05 + sd)));
    float thin = smoothstep(0.5, 0.85, n2(vec2(px * 2.1, q.y * 0.08 + 3.0))) * (1.0 - smoothstep(0.25, 0.7, fw));
    c = mix(c, c * vec3(0.56, 0.52, 0.46), (0.6 * wide + 0.45 * thin) * (1.0 - 0.8 * newer));
    float rust = smoothstep(0.7, 0.92, n2(vec2(px * 0.9, q.y * 0.11 + 17.0)));
    return mix(c, vec3(0.2, 0.1, 0.05), rust * 0.32 * (1.0 - newer));
  }
  #endif
  if (k == 20) {
    // a flat roof: felt in 1.1 m rolls with lapped seams, gravel speckle, ponding stains, a paler walkway now and then
    vec2 s = q + sd * 17.0;
    float n0 = n2(s * 0.09), n1 = n2(s * 0.7 + 9.0), n3 = n2(s * 5.0);
    float seam = sBand(fract(s.x / 1.1), 0.0, 0.045, aa / 1.1) * (1.0 - smoothstep(0.3, 0.9, aa / 1.1));
    float lap = sBand(fract(s.y / 7.0 + floor(s.x / 1.1) * 0.37), 0.0, 0.012, aa / 7.0) * (1.0 - smoothstep(0.3, 0.9, aa / 1.1));
    float pond = smoothstep(0.62, 0.8, n0) ;
    float speck = mix(0.5, n3, 1.0 - smoothstep(0.03, 0.15, aa));
    c *= (0.78 + 0.3 * n1 + 0.22 * (speck - 0.5)) * (1.0 - 0.3 * seam) * (1.0 - 0.3 * lap);
    c = mix(c, c * vec3(0.55, 0.58, 0.62), pond * 0.7);
    // streaks toward the drains
    c *= 1.0 - 0.15 * smoothstep(0.6, 0.9, n2(vec2(s.x * 0.5, s.y * 0.05) + 3.0));
    return c;
  }
  if (k == 21) {
    // lit roof glazing: panes 1.2 m in a frame, each a little different, some blinds
    vec2 g = q / 1.2; vec2 gi = floor(g), gf = fract(g);
    float fw = aa / 1.2;
    float frame = max(sBand(gf.x, 0.0, 0.07, fw), sBand(gf.y, 0.0, 0.07, fw));
    float h = h21(gi + sd * 3.0);
    vec3 pane = c * (0.55 + 0.6 * h) * (0.8 + 0.3 * gf.y);
    return mix(pane, c * 0.06, frame * (1.0 - smoothstep(0.5, 1.2, fw) * 0.6));
  }
  if (k == 23) {
    // louvres: horizontal blades with the dark between them
    float f = fract(q.y / 0.14);
    float bl = sBand(f, 0.0, 0.55, aa / 0.14);
    float pj = 1.0 - 0.5 * sBand(fract(q.x / 2.4), 0.0, 0.03, aa / 2.4);
    return c * mix(0.25, 1.1, bl) * pj * (0.9 + 0.2 * vn(q.x * 0.6 + sd));
  }
  if (k == 24 || k == 26) {
    // precast panels (3.6 x 3 m, recessed joints, tie holes) / brick (courses, soldier bands); rain streaks from
    // the top, soot at the foot
    vec2 cell = k == 24 ? vec2(3.6, 3.0) : vec2(0.45, 0.15);
    vec2 g = q / cell; vec2 gi = floor(g);
    if (k == 26) g.x += 0.5 * mod(gi.y, 2.0);
    gi = floor(g); vec2 gf = fract(g);
    vec2 fw = vec2(fwidth(q.x), fwidth(q.y)) / cell;
    float near = 1.0 - smoothstep(0.25, 0.7, max(fw.x, fw.y));
    float jw = k == 24 ? 0.012 : 0.07;
    float joint = max(sBand(gf.x, 0.0, jw, fw.x), sBand(gf.y, 0.0, jw * cell.x / cell.y, fw.y));
    float tone = mix(1.0, 0.86 + 0.28 * h21(gi + sd * 5.0), near);
    float streak = n2(vec2(q.x * 1.3 + sd * 9.0, q.y * 0.06));
    float n1 = n2(q * 0.35 + sd);
    c *= tone * (1.0 - 0.45 * joint * near) * (0.82 + 0.25 * n1) * (1.0 - 0.22 * smoothstep(0.55, 0.9, streak));
    // close up: the grain of the cast face, formwork lines
    float fine = n2(q * 6.0 + sd * 3.0), board = sBand(fract(q.y / 0.6), 0.0, 0.02, aa / 0.6);
    if (k == 24) c *= mix(1.0, (0.86 + 0.28 * fine) * (1.0 - 0.18 * board), 1.0 - smoothstep(0.02, 0.12, aa));
    if (k == 24) {
      vec2 th = abs(gf - 0.5);
      float hole = 1.0 - smoothstep(0.012, 0.02 + aa * 0.5, length((abs(th) - vec2(0.3, 0.28)) * cell));
      c *= 1.0 - 0.3 * hole * near;
    }
    c *= 0.72 + 0.28 * smoothstep(0.0, 2.5, q.y);
    return c;
  }
  if (k == 25) {
    // deck boards
    float f = fract(q.x / 0.14); float id = floor(q.x / 0.14);
    return c * (0.8 + 0.35 * h11(id + sd)) * (1.0 - 0.4 * sBand(f, 0.0, 0.08, aa / 0.14) * (1.0 - smoothstep(0.3, 1.0, aa / 0.14)));
  }
  // k == 22: a car park's open deck seen from outside. Storeys of 8 m (q.y = 0 at a slab's top), the opening from
  // the parapet (1.1 m) up to the edge beam (7.1 m); the view ray is carried into a deck 34 m deep
  vec3 Wx = dFdx(W), Wy = dFdy(W);
  vec3 N = normalize(cross(Wx, Wy));
  vec3 V = normalize(W - cameraPosition);
  if (dot(N, V) > 0.0) N = -N;
  float det = dFdx(q.x) * dFdy(q.y) - dFdy(q.x) * dFdx(q.y);
  vec3 T = normalize((Wx * dFdy(q.y) - Wy * dFdx(q.y)) * sign(det));
  vec3 d = vec3(dot(V, T), V.y, max(dot(V, -N), 0.02));
  float H = 8.0, ceilY = 7.3;
  float storey = floor(q.y / H);
  vec3 p = vec3(q.x, q.y - storey * H, 0.0);
  float depth = 34.0;
  float tC = d.y > 0.0 ? (ceilY - p.y) / d.y : 1e9;
  float tF = d.y < 0.0 ? -p.y / d.y : 1e9;
  float tB = depth / d.z;
  float t = min(tB, min(tC, tF));
  vec3 hp = p + d * t;
  // (here, not in the branches below: their edges run through 2x2 quads)
  vec3 fwp = fwidth(hp);
  float hs = sd * 13.0 + storey * 7.0;
  vec3 tube = vec3(0.86, 0.93, 1.0);
  // light on the floor and soffit: pools under the tube rows (every 8 m in, tubes 2.6 m long every 6.5 m along)
  float rowZ = abs(fract(hp.z / 8.0 + 0.5) - 0.5) * 8.0;
  float alongX = abs(fract(hp.x / 6.5 + 0.5) - 0.5) * 6.5;
  float pool = exp(-rowZ * rowZ / 9.0) * (0.55 + 0.45 * exp(-alongX * alongX / 6.0));
  float fall = exp(-hp.z * 0.035);
  vec3 col;
  if (t == tC) {
    float fit = (1.0 - smoothstep(0.06, 0.1 + fwp.z, rowZ)) * step(alongX, 1.3);
    float beam = sBand(fract(hp.x / 8.25), 0.0, 0.06, fwp.x / 8.25);
    col = vec3(0.2, 0.21, 0.23) * (0.35 + 0.8 * pool) * (1.0 - 0.45 * beam) * fall + tube * 3.2 * fit * fall;
  } else if (t == tF) {
    // floor: bay lines along both edges of each aisle, a level colour stripe, oil
    float bay = sBand(fract(hp.x / 2.75), 0.0, 0.04, fwp.x / 2.75) * step(hp.z, 5.4);
    float n = n2(hp.xz * 0.4 + hs);
    col = vec3(0.3, 0.31, 0.33) * (0.75 + 0.35 * n) * (0.25 + 0.95 * pool) * fall;
    col = mix(col, vec3(0.8, 0.8, 0.74) * (0.3 + 0.9 * pool) * fall, bay * 0.7);
  } else {
    // the far side: the opposite openings onto the night, columns against them
    float colm = sBand(fract(hp.x / 8.25), 0.0, 0.08, fwp.x / 8.25);
    col = mix(hazeCol * 0.35, vec3(0.09, 0.095, 0.1), max(colm, step(hp.y, 1.1))) * 0.8;
  }
  // parked cars nose-out along the edge: a slab 2.2 m in, bodies and darker glass, in every other bay or so
  float zc = 2.2;
  vec3 cp = p + d * (zc / d.z);
  if (zc / d.z < t && cp.y > 0.0 && cp.y < 1.5) {
    float slot = floor(cp.x / 2.75), fx = fract(cp.x / 2.75);
    float hh = h11(slot * 1.7 + hs);
    float body = step(0.42, hh) * step(0.14, fx) * step(fx, 0.86) * ((cp.y < 0.85 || abs(fx - 0.5) < 0.27) ? 1.0 : 0.0) * step(0.18, cp.y);
    vec3 paint = 0.08 + 0.5 * vec3(h11(hh * 91.0), h11(hh * 37.0), h11(hh * 53.0)) * vec3(h11(hh * 11.0) > 0.5 ? 1.0 : 0.25);
    vec3 cc = cp.y > 0.85 ? vec3(0.03, 0.04, 0.05) : paint;
    col = mix(col, cc * (0.3 + 0.5 * exp(-pow(abs(fract(cp.x / 6.5 + 0.5) - 0.5) * 6.5, 2.0) / 14.0)), body);
  }
  // columns at the edge
  vec3 colP = p + d * (0.6 / d.z);
  float cxp = abs(fract(colP.x / 8.25 + 0.5) - 0.5) * 8.25;
  if (cxp < 0.35 && colP.y > 0.0 && colP.y < ceilY) col = vec3(0.26, 0.27, 0.29) * (0.5 + 0.3 * colP.y / ceilY);
  // the frame: parapet below, the edge beam above
  float open = sBand(p.y, 1.1, 7.1, aa);
  vec3 conc = c * (0.85 + 0.25 * n2(q * vec2(0.5, 1.5) + sd)) * (1.0 - 0.2 * sBand(fract(q.x / 2.75), 0.0, 0.02, aa / 2.75));
  conc *= 1.0 - 0.25 * smoothstep(0.5, 0.95, n2(vec2(q.x * 1.5, q.y * 0.12) + 7.0));
  // far away: the opening's mean (a band of cool light between the concrete bands)
  vec3 mean = vec3(0.16, 0.18, 0.2);
  col = mix(col, mean, smoothstep(0.25, 0.8, aa / 1.2));
  return mix(conc, col, open);
}`;
