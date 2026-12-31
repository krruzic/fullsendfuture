// What stands round an arena, by the hour (docs/handoff/daynight.md). The surroundings and the dressing are drawn by some
// sixty small shaders that each had the designed look's light written into them. Three ways to make them follow the day:
// - the kit's builder (env/kit.ts) keeps what a face is (albedo, normal) apart from what the lamps give it, and its shader
//   puts the hour's sky and sun on it (DAY_GLSL);
// - every shader's fog is one of `airs`, brought up to date here;
// - the rest are wrapped (`relight`): their picture times what the hour leaves of the light they were made for.
import * as THREE from "three";
import type { DayState } from "./state.ts";

/** The arena's hour (clocks in it). */
export const DAY_NOW = { hour: 12 };
/** Shared by reference: one write a frame. */
export const DAY_U = {
  /** The sky's light and the ground's on the surroundings, the key's, toward the key; w of dyKey: 1 = the designed look. */
  dySky: { value: new THREE.Vector3() },
  dyGround: { value: new THREE.Vector3() },
  dyKey: { value: new THREE.Vector4(0, 0, 0, 1) },
  dyDir: { value: new THREE.Vector3(0, 1, 0) },
  /** Things with one light of their own: as shares of what the designed look has. */
  dyLit: { value: new THREE.Vector3(1, 1, 1) },
  /** Lamps from dusk to dawn, windows lit, signs, light in the air. */
  dyLamp: { value: new THREE.Vector4(1, 1, 1, 1) },
};
export const DAY_GLSL = /* glsl */ `
uniform vec3 dySky; uniform vec3 dyGround; uniform vec4 dyKey; uniform vec3 dyDir; uniform vec3 dyLit; uniform vec4 dyLamp;
`;
/** `vec3 dayOn(vec3 n)`: the hour's light on a face looking along n, for shaders that keep their albedo apart (mix it with
 * the light they were made for by dyKey.w, the designed look's share). Needs DAY_GLSL. */
export const DAY_ON_GLSL = /* glsl */ `
vec3 dayOn(vec3 n) {
  float up = 0.5 + 0.5 * n.y;
  return dySky * up + dyGround * (1.0 - up) + dyKey.rgb * max(dot(n, dyDir), 0.0);
}`;
/** Whether the arena being built has a day and a night: builders and materials made while it is follow it. */
export const DAYLIGHT = { on: false };

interface AirU {
  fogCol: { value: THREE.Vector3 };
  hazeCol: { value: THREE.Vector3 };
  fogDensity: { value: number };
}
let airs: { u: AirU; fog: THREE.Vector3; haze: THREE.Vector3; density: number }[] = [];
/** A shader's fog that follows the day (what it was made with stays the designed look's). */
export function airFollows<T extends AirU>(u: T): T {
  if (!DAYLIGHT.on) return u;
  known.add(u.fogCol).add(u.fogDensity);
  airs.push({ u, fog: u.fogCol.value.clone(), haze: u.hazeCol.value.clone(), density: u.fogDensity.value });
  return u;
}
let fogs: { v: THREE.Vector3 | THREE.Color; was: THREE.Vector3 }[] = [];
let densities: { u: { value: number }; was: number }[] = [];
const known = new Set<object>();
/** A material's own fog uniforms (`fogCol`, `fogDensity`) follow the hour. */
function fogFollows(m: THREE.ShaderMaterial): void {
  const c = m.uniforms.fogCol,
    d = m.uniforms.fogDensity;
  if (c?.value && !known.has(c)) {
    known.add(c);
    const v = c.value as THREE.Vector3 | THREE.Color,
      a = v.toArray() as number[];
    fogs.push({ v, was: new THREE.Vector3(a[0], a[1], a[2]) });
  }
  if (d && !known.has(d)) {
    known.add(d);
    densities.push({ u: d as { value: number }, was: d.value as number });
  }
}

/** Another match is being built: nothing of the last one's follows any more. */
export function daylight(on: boolean): void {
  DAYLIGHT.on = on;
  airs = [];
  fogs = [];
  densities = [];
  known.clear();
  idle = [];
  // (what is shared with an arena that has none of it: as it is)
  DAY_U.dyKey.value.set(0, 0, 0, 1);
  DAY_U.dyLit.value.set(1, 1, 1);
  DAY_U.dyLamp.value.set(1, 1, 1, 1);
}

/** What of the hour a thing's picture takes: `lamp` out by day, `lit` only as bright as the daylight on it, `sign` shines
 * all day, `air` light in the air (it drowns in daylight), `look` only there round the designed look's hour (`fade`: and
 * see-through else), `none` as it is. A material's own: `userData.day`. */
export type Follows = "lamp" | "lit" | "sign" | "air" | "look" | "fade" | "none";
const K: Record<Exclude<Follows, "none">, string> = {
  lamp: "dyLamp.x",
  lit: "dyLit",
  sign: "dyLamp.z",
  air: "dyLamp.w",
  look: "dyKey.w",
  fade: "1.0",
};

/** Light in the air and glows of lamps that are out: drawn for nothing, at the full price of blending. They leave the
 * scene while their share is nil. */
let idle: { o: THREE.Object3D; f: Follows }[] = [];
const shareOf = (f: Follows): number => (f === "lamp" ? DAY_U.dyLamp.value.x : DAY_U.dyKey.value.w);
function rest(): void {
  for (const { o, f } of idle) o.visible = shareOf(f) > 0;
}

function guess(m: THREE.Material): Follows {
  if (m.blending === THREE.AdditiveBlending) return "lamp";
  // (stains and paint: a share of what they lie on)
  if (m.blending === THREE.CustomBlending) return "none";
  const c = (m as THREE.MeshBasicMaterial).color;
  if (c) return Math.max(c.r, c.g, c.b) > 1.01 ? "lamp" : "lit";
  return "lit";
}

/** Wraps the materials under `root` that do not follow the day by themselves. */
export function relight(root: THREE.Object3D): void {
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    const mm = (o as THREE.Mesh).material;
    for (const m of Array.isArray(mm) ? mm : mm ? [mm] : []) {
      if (seen.has(m)) continue;
      seen.add(m);
      wrap(m, (o.userData.day as Follows) ?? (m.userData.day as Follows) ?? guess(m));
    }
    // (nothing hangs under one of these, and nobody else hides them)
    const f = !Array.isArray(mm) && mm?.userData.idle;
    if (f && o.visible && !o.children.length) idle.push({ o, f });
  });
  rest();
}

function wrap(m: THREE.Material, f: Follows): void {
  if (m instanceof THREE.ShaderMaterial) fogFollows(m);
  // (one that is shared with another match is wrapped once)
  if (f === "none" || m.userData.dayWrapped) return;
  if (m instanceof THREE.ShaderMaterial) {
    if (m.fragmentShader.includes("dySky")) return;
    m.userData.dayWrapped = true;
    const glow = m.blending === THREE.AdditiveBlending && (f === "lamp" || f === "look");
    Object.assign(m.uniforms, DAY_U);
    // (under its fog where it has one: the fog has the hour's own colour)
    const src = m.fragmentShader,
      under = src.replace(/(mix|air)\((\w+), (fogCol, |length|d\)|vD\))/g, `$1($2 * ${K[f]}, $3`);
    if (glow && under === src) m.userData.idle = f;
    m.fragmentShader =
      under !== src
        ? DAY_GLSL + under
        : src.replace(/void\s+main\s*\(\s*\)/, `${DAY_GLSL}\nvoid dayless()`) +
          // (additive light counts in the target's alpha, "not a car", src/view/carMask.ts: from nothing up with the light)
          (glow
            ? `\nvoid main() { dayless(); float k = ${K[f]}, a = clamp(k * 8.0, 1e-4, 1.0); gl_FragColor *= vec4(vec3(k / a), a); }`
            : `\nvoid main() { dayless(); gl_FragColor.rgb *= ${K[f]}; }`);
    m.needsUpdate = true;
    return;
  }
  if (!(m instanceof THREE.MeshBasicMaterial)) return;
  m.userData.dayWrapped = true;
  if (f === "fade" || (m.blending === THREE.AdditiveBlending && (f === "lamp" || f === "look"))) m.userData.idle = f;
  if (f === "fade") {
    m.transparent = true;
    m.depthWrite = false;
  }
  const own = m.onBeforeCompile,
    key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = (sh, gl) => {
    own.call(m, sh, gl);
    Object.assign(sh.uniforms, DAY_U);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${DAY_GLSL}`)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight *= ${K[f]};\n${f === "fade" ? "diffuseColor.a *= dyKey.w;\n" : ""}#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `${key}|day-${f}`;
  m.needsUpdate = true;
}

const g = new THREE.Color();
/** The hour's light into all of it. `scale`: the bake's units to the surroundings'. */
export function relit(S: DayState, at: number): void {
  const U = DAY_U;
  DAY_NOW.hour = S.hour;
  // (what stands out there has the albedos of real walls and roads; a full noon on them burnt them out to white)
  const scale =
    at * (1 - 0.45 * Math.min(1, Math.max(0, (S.height + 2) / 14)) * (1 - S.sig)) * (1 - 0.3 * S.night * (1 - S.sig));
  U.dySky.value.set(S.sky.r, S.sky.g, S.sky.b).multiplyScalar(0.92 * scale);
  const kl = Math.max(S.key.dir.y, 0) * 0.16;
  g.copy(S.sky).multiplyScalar(0.3);
  U.dyGround.value
    .set(g.r + S.key.color.r * kl, g.g + S.key.color.g * kl * 0.93, g.b + S.key.color.b * kl * 0.82)
    .multiplyScalar(scale);
  U.dyKey.value.set(S.key.color.r * scale, S.key.color.g * scale, S.key.color.b * scale, S.sig);
  U.dyDir.value.copy(S.key.dir);
  U.dyLit.value.set(S.lit.r, S.lit.g, S.lit.b).lerp(new THREE.Vector3(1, 1, 1), S.sig);
  U.dyLamp.value.set(S.lamps, S.windows, S.signs, S.beams);
  const d = S.fogDensity / S.fogWas;
  for (const a of airs) {
    a.u.fogCol.value.set(S.fog.r, S.fog.g, S.fog.b).lerp(a.fog, S.sig);
    a.u.hazeCol.value.set(S.haze.r, S.haze.g, S.haze.b).lerp(a.haze, S.sig);
    a.u.fogDensity.value = a.density * d;
  }
  for (const f of fogs) {
    const k = S.sig,
      j = 1 - k;
    (f.v as THREE.Vector3).fromArray([S.fog.r * j + f.was.x * k, S.fog.g * j + f.was.y * k, S.fog.b * j + f.was.z * k]);
  }
  for (const f of densities) f.u.value = f.was * d;
  rest();
}
