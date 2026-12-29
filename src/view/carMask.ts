// The game's scene keeps "this pixel is a car" as its alpha (packed colours have none: src/view/packed.ts): 0 on a car's own parts, 1 (or more, under additive
// light) everywhere else. The grade (src/view/post.ts) keeps paint and player colours true there and distant cars clear
// of the haze. Only for the battle's renderer: the menus' stages use the same materials on a see-through canvas.
import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";

const on = new WeakSet<WebGLRenderer>();

export const carMaskOn = (gl: WebGLRenderer): void => void on.add(gl);

/** In a car material's onBeforeCompile. */
export function carMask(sh: WebGLProgramParametersWithUniforms, gl: WebGLRenderer): void {
  if (!on.has(gl)) return;
  sh.fragmentShader = sh.fragmentShader.replace(
    "#include <dithering_fragment>",
    "#include <dithering_fragment>\ngl_FragColor.a = 0.0;",
  );
}
