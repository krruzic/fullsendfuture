// Shell materials: fresnel bubbles drawn additively. Shield: a blue hex-cell bubble that brightens at the rim, pulses
// when hit (a ripple runs out from the hit point) and flickers in its last seconds. Sonic: a white-blue pressure
// front with travelling bands. Cloak: the invisible driver's own car gets a cyan scanline shimmer over its body.
import * as THREE from "three";

const FRESNEL_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
#include <common>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = position;
  // (a stretched ball's normals lean the other way: the shield is fitted to each car)
  mat3 M = mat3(modelMatrix);
  vN = normalize(M * (normal / vec3(dot(M[0], M[0]), dot(M[1], M[1]), dot(M[2], M[2]))));
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export function shieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color("#4aa0ff").multiplyScalar(1.6) },
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uHit: { value: new THREE.Vector4(0, 0, 1, -10) },
    },
    vertexShader: FRESNEL_VERT,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAlpha;
uniform vec4 uHit;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
float hex(vec2 p) {
  p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5;
  p = abs(fract(p) - 0.5);
  return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
}
void main() {
  vec3 n = normalize(vN);
  float f = 1.0 - abs(dot(n, normalize(vV)));
  float rim = pow(f, 2.5);
  vec3 d = normalize(vP);
  vec2 uv = vec2(atan(d.z, d.x) * 3.0, d.y * 4.0 + uTime * 0.3);
  float cell = smoothstep(0.12, 0.0, hex(uv * 1.2));
  float since = uTime - uHit.w;
  float ang = acos(clamp(dot(d, normalize(uHit.xyz)), -1.0, 1.0));
  float ripple = exp(-pow((ang - since * 5.0) * 4.0, 2.0)) * exp(-since * 3.0);
  float glow = exp(-ang * 2.0) * exp(-since * 6.0);
  float a = uAlpha * (0.06 + rim * 0.9 + cell * (0.12 + rim * 0.4) + ripple * 1.5 + glow * 1.2);
  gl_FragColor = vec4(uColor * a, 0.0);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.FrontSide,
  });
}

export function sonicMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 }, uColor: { value: new THREE.Color("#dfeaff").multiplyScalar(1.4) } },
    vertexShader: FRESNEL_VERT,
    fragmentShader: /* glsl */ `
uniform float uK;
uniform vec3 uColor;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(f, 3.0);
  float bands = 0.5 + 0.5 * sin(vP.y * 18.0 - uK * 30.0);
  float fade = (1.0 - uK) * (1.0 - uK);
  float a = fade * (rim * 1.4 + 0.05 + bands * rim * 0.6);
  gl_FragColor = vec4(uColor * a, 0.0);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
  });
}

export function cloakMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 } },
    vertexShader: FRESNEL_VERT,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float scan = smoothstep(0.85, 1.0, sin(vP.y * 30.0 + uTime * 6.0)) * 0.6;
  float a = uAlpha * (pow(f, 2.0) * 0.6 + scan * 0.2 + 0.02);
  gl_FragColor = vec4(vec3(0.45, 0.95, 1.2) * a, 0.0);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
}
