// A shader for one arena out of the shader for all of them: every uniform that never changes once the arena is loaded
// becomes a constant in the source, so the driver's compiler drops the features the arena does not use (snow, wet
// street, floor paint, beacons, ...), unrolls the loops over its paving plan and folds the rest, and three.js has
// some ninety uniforms fewer to send per view. The shader's text needs nothing for it.
import * as THREE from "three";

const f = (x: number): string => {
  if (!Number.isFinite(x)) throw new Error(`cannot fold ${x} into a shader`);
  // (nine digits: every float32 comes back to the bit)
  const s = String(Number(Math.fround(x).toPrecision(9)));
  return /[.e]/.test(s) ? s : `${s}.0`;
};

function literal(type: string, v: unknown): string | null {
  if (type === "int") return String(Math.round(v as number));
  if (type === "float") return f(Number(v));
  const n = { vec2: 2, vec3: 3, vec4: 4 }[type];
  if (!n) return null;
  const a = (v as THREE.Color).isColor
    ? (v as THREE.Color).toArray()
    : (v as { toArray(): number[] }).toArray().slice(0, n);
  return `${type}(${a.map(f).join(", ")})`;
}

/** `src` with every `uniform T name;` / `uniform T name[N];` whose value in `uniforms` stays what it is now written in
 * as a constant. Samplers and the names in `dynamic` are left alone; the samplers in `none` go, and reads of them give
 * zero (WebGL2 promises a fragment shader no more than 16). */
export function foldUniforms(
  src: string,
  uniforms: Record<string, THREE.IUniform>,
  dynamic: ReadonlySet<string>,
  none: readonly string[] = [],
): string {
  if (none.length) {
    const N = none.join("|");
    src =
      "vec4 noTex(vec2 a) { return vec4(0.0); }\nvec4 noTex(vec2 a, float b) { return vec4(0.0); }\n" +
      "vec4 noTex(vec2 a, vec2 b, vec2 c) { return vec4(0.0); }\nvec4 noTex(ivec2 a, int b) { return vec4(0.0); }\n" +
      src
        .replace(new RegExp(`uniform\\s+(?:mediump\\s+)?sampler2D\\s+(${N})\\s*;`, "g"), "")
        .replace(new RegExp(`(texture2D|textureLod|textureGrad|texelFetch)\\((${N}),\\s*`, "g"), "noTex(");
  }
  return src.replace(
    /uniform\s+(mediump\s+)?(\w+)\s+(\w+)\s*(?:\[(\d+)\])?\s*;/g,
    (all, p = "", type: string, name: string, n?: string) => {
      const u = uniforms[name];
      if (!u || dynamic.has(name)) return all;
      if (!n) {
        const l = literal(type, u.value);
        return l === null ? all : `const ${p}${type} ${name} = ${l};`;
      }
      const v = u.value as unknown[];
      if (v.length < Number(n)) throw new Error(`${name}: ${v.length} values for ${n}`);
      const ls = v.slice(0, Number(n)).map((x) => literal(type, x));
      return ls.includes(null) ? all : `const ${p}${type} ${name}[${n}] = ${type}[${n}](${ls.join(", ")});`;
    },
  );
}
