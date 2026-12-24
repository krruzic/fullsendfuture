// Around the arena (docs/style.md): a night sky (stars, a warm city glow on the horizon) and a ring of skyline
// towers with lit windows (one instanced draw), a dark ground plane under everything. Billboards:
// src/view/billboards.ts. Nothing here collides.
import * as THREE from "three";
import type { ArenaDef } from "../sim/arena.ts";
import type { Theme } from "./themes.ts";
import { hasSurround } from "./surround.ts";

function windowTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#06080e";
  g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 8)
    for (let x = 4; x < 64; x += 8)
      if (Math.random() < 0.38) {
        g.fillStyle = Math.random() < 0.8 ? color : "#7ad8ff";
        g.globalAlpha = 0.5 + Math.random() * 0.5;
        g.fillRect(x, y, 4, 5);
      }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Sky time (s), set by the arena's surroundings each frame from the world clock (clouds drift, aurora moves). */
export const SKY_TIME = { value: 0 };

export function makeSky(th: Theme): THREE.Mesh {
  const lin = (c: string) => new THREE.Color(c).convertSRGBToLinear();
  const sk = th.sky ?? {};
  const v3 = (d: [number, number, number]) => new THREE.Vector3(...d).normalize();
  const defines: Record<string, string> = {};
  if (sk.moon) defines.MOON = "";
  if (sk.sun) defines.SUN = "";
  if (sk.clouds) defines.CLOUDS = "";
  if (sk.aurora) defines.AURORA = "";
  if (sk.dusk && sk.sun) defines.DUSK = "";
  if (sk.haze) defines.HAZE = "";
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    defines,
    uniforms: {
      level: { value: th.skyLevel ?? 1 },
      zen: { value: lin(sk.dusk?.top ?? th.skyTop) },
      hor: { value: lin(sk.dusk?.mid ?? th.skyHorizon) },
      glow: { value: lin(th.glow) },
      stars: { value: th.stars },
      time: SKY_TIME,
      moonDir: { value: v3(sk.moon?.dir ?? [0, 1, 0]) },
      moonCol: { value: lin(sk.moon?.color ?? "#000") },
      moonSize: { value: sk.moon?.size ?? 0.02 },
      moonHalo: { value: sk.moon?.halo ?? 0 },
      sunDir: { value: v3(sk.sun?.dir ?? [1, 0, 0]) },
      sunCol: { value: lin(sk.sun?.color ?? "#000") },
      sunGlow: { value: sk.sun?.glow ?? 0 },
      cloudCover: { value: sk.clouds?.cover ?? 0 },
      cloudDark: { value: lin(sk.clouds?.dark ?? "#000") },
      cloudLit: { value: lin(sk.clouds?.lit ?? "#000") },
      cloudSpeed: { value: sk.clouds?.speed ?? 1 },
      aurora: { value: sk.aurora ?? 0 },
      duskGlow: { value: lin(sk.dusk?.glow ?? "#000") },
      duskRose: { value: lin(sk.dusk?.rose ?? "#000") },
      duskFar: { value: lin(sk.dusk?.far ?? "#000") },
      duskBelt: { value: lin(sk.dusk?.belt ?? "#000") },
      duskCity: { value: lin(sk.dusk?.city ?? "#000") },
      cirrus: { value: sk.dusk?.cirrus ?? 0 },
      hazeCol: { value: lin(sk.haze?.color ?? "#000") },
      hazeFall: { value: sk.haze?.fall ?? 1 },
      auroraCS: { value: new THREE.Vector2(Math.sin(sk.auroraAz ?? 0), Math.cos(sk.auroraAz ?? 0)) },
    },
    vertexShader:
      "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }",
    fragmentShader: `uniform float level; uniform vec3 zen; uniform vec3 hor; uniform vec3 glow; uniform float stars; uniform float time;
      uniform vec3 moonDir; uniform vec3 moonCol; uniform float moonSize; uniform float moonHalo;
      uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunGlow;
      uniform float cloudCover; uniform vec3 cloudDark; uniform vec3 cloudLit; uniform float cloudSpeed;
      uniform float aurora; uniform vec2 auroraCS;
      uniform vec3 hazeCol; uniform float hazeFall;
      uniform vec3 duskGlow; uniform vec3 duskRose; uniform vec3 duskFar; uniform vec3 duskBelt; uniform vec3 duskCity; uniform float cirrus;
      varying vec3 vP;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
      float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.07 + 13.1; a *= 0.5; } return s; }
      void main(){ vec3 d = normalize(vP); float t = clamp(d.y, 0.0, 1.0);
        #ifdef DUSK
        // toward the set sun: embers on the horizon under a rose band; opposite: the earth's blue shadow under the
        // pink belt; both run up into violet and then the dark overhead
        float az = dot(normalize(d.xz + 1e-4), normalize(sunDir.xz)) * 0.5 + 0.5;
        float az2 = az * az;
        vec3 low = mix(duskFar, duskGlow, az2 * az2);
        vec3 band = mix(duskBelt, duskRose, az2);
        vec3 c = mix(low, band, smoothstep(0.0, 0.1 + 0.12 * az, t));
        c = mix(c, hor, smoothstep(0.08 + 0.06 * az, 0.36 + 0.1 * az, t));
        c = mix(c, zen, smoothstep(0.3, 0.9, t));
        // the city's own glow in the haze right at the horizon, all the way round
        c += duskCity * 0.22 * exp(-abs(d.y) * 16.0);
        #else
        vec3 c = mix(hor, zen, pow(t, 0.45));
        c += glow * 0.55 * exp(-abs(d.y) * 14.0);
        #endif
        vec3 s = floor(d * 260.0); float st = step(0.9985, hash(s)) * smoothstep(0.05, 0.3, d.y);
        float starL = st * (0.6 + 0.4 * hash(s + 3.0)) * stars;
        #ifdef DUSK
        // stars come out where the sky has gone dark: overhead and away from the afterglow
        starL *= smoothstep(0.2, 0.75, t) * (1.0 - 0.8 * az2) * 2.2;
        #endif
        #ifdef SUN
        // the sun's side of the sky: a warm band along the horizon, brightest toward it
        vec2 hd = normalize(d.xz + 1e-4), hs = normalize(sunDir.xz);
        float toward = pow(max(dot(hd, hs) * 0.5 + 0.5, 0.0), 3.0);
        c += sunCol * sunGlow * toward * exp(-max(d.y - sunDir.y, 0.0) * 5.0) * 0.8;
        c += sunCol * sunGlow * pow(max(dot(d, sunDir), 0.0), 60.0) * 1.5;
        #endif
        #ifdef AURORA
        // curtains: folds along a slow wave, bright at their foot, fading up; green with a violet top
        if (d.y > 0.02) {
          vec2 r = vec2(d.x * auroraCS.y - d.z * auroraCS.x, d.x * auroraCS.x + d.z * auroraCS.y);
          vec2 q = r / (d.y + 0.25);
          float fold = sin(q.x * 1.3 + sin(q.y * 0.7 + time * 0.05) * 2.0 + time * 0.03);
          float band = exp(-pow((q.y + fold * 0.6 - 1.2) * 1.4, 2.0));
          float rays = 0.55 + 0.45 * n2(vec2(q.x * 9.0 + q.y * 3.0, time * 0.15));
          float h = smoothstep(0.02, 0.12, d.y) * smoothstep(0.75, 0.25, d.y);
          vec3 ac = mix(vec3(0.1, 1.0, 0.45), vec3(0.5, 0.2, 0.85), smoothstep(0.3, 0.7, d.y) * 0.8);
          c += ac * band * rays * h * aurora * 0.5;
        }
        #endif
        #ifdef MOON
        float md = dot(d, moonDir);
        if (md > 0.9) {
          float disc = smoothstep(cos(moonSize), cos(moonSize * 0.92), md);
          // maria: darker blotches on the disc
          vec3 mt = moonCol * (0.8 + 0.25 * fbm((d.xy - moonDir.xy) * 2.6 / moonSize));
          c += moonCol * moonHalo * (pow(md, 400.0) * 0.6 + pow(md, 40.0) * 0.15);
          c = mix(c, mt * 2.5, disc);
          starL *= 1.0 - disc;
        }
        #endif
        #ifdef CLOUDS
        if (d.y > -0.02) {
          // a cloud deck: fbm on a plane, thinning to the horizon; lit from below / the sun side, dark above
          vec2 q = d.xz / (d.y + 0.08) * 1.3 + vec2(time * 0.004 * cloudSpeed, time * 0.0015 * cloudSpeed);
          float n = fbm(q * 0.6);
          float cov = smoothstep(1.0 - cloudCover, 1.0 - cloudCover + 0.25, n);
          float thick = smoothstep(0.0, 0.35, n - (1.0 - cloudCover));
          // thick parts catch the most light (moon above, the city / works below), more of it toward the horizon
          vec3 cc = mix(cloudDark, cloudLit, 0.3 + 0.7 * thick) * (1.0 + 1.2 * exp(-d.y * 6.0));
          #ifdef SUN
          cc += sunCol * sunGlow * toward * (1.0 - thick) * 0.6 * exp(-d.y * 3.0);
          #endif
          #ifdef DUSK
          // undersides lit by the city toward the horizon, thin edges on the sun's side still in its light
          cc += duskCity * (0.25 + 0.5 * thick) * exp(-d.y * 4.5);
          cc += (duskRose + duskGlow * 0.4) * az2 * (1.0 - thick) * 0.45 * smoothstep(0.02, 0.3, d.y);
          // high wisps above the deck, combed out along the wind: rose where the sun still reaches them
          vec2 q2 = d.xz / (d.y + 0.2) * 0.9 + vec2(time * 0.0015 * cloudSpeed, 0.0);
          float w = fbm(vec2(q2.x * 0.35 + q2.y * 0.2, q2.y * 2.4 - q2.x * 0.5)) * fbm(q2 * 0.7 + 9.0);
          float wisp = smoothstep(0.2, 0.42, w) * cirrus * smoothstep(0.03, 0.2, d.y);
          vec3 wc = mix(hor * 1.5, duskRose * 1.25 + duskGlow * 0.5, az2) * (0.75 + 0.5 * w);
          c = mix(c, wc, wisp * 0.6);
          starL *= 1.0 - wisp * 0.7;
          #endif
          float fade = smoothstep(-0.02, 0.06, d.y);
          c = mix(c, cc, cov * fade * 0.9);
          starL *= 1.0 - cov;
        }
        #endif
        #ifdef HAZE
        // lit air over the place: brightest low, thinning overhead; it drowns the faint stars
        float hz = exp(-max(d.y, 0.0) * hazeFall);
        c += hazeCol * hz;
        starL *= 1.0 - 0.85 * hz;
        #endif
        c += vec3(starL);
        c = mix(c, hor * 0.2, smoothstep(0.0, -0.12, d.y)); // below the horizon: dark ground, not glow
        gl_FragColor = vec4(c * level, 1.0); }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  // last of the solid things, on the far plane: only the pixels nothing covers are shaded
  m.renderOrder = 1000;
  m.frustumCulled = false;
  m.userData.sky = true;
  return m;
}

/** Skyline towers on a ring outside the arena. */
export function makeBackdrop(def: ArenaDef, th: Theme): THREE.Group {
  const root = new THREE.Group();
  const R = def.size * 0.75;
  const n = th.skyline && !hasSurround(def.name) ? 64 : 0;
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 6);
  const towers = new THREE.InstancedMesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: windowTexture(th.windows),
      fog: true,
      color: new THREE.Color(0.3, 0.3, 0.34),
    }),
    n,
  );
  const o = new THREE.Object3D();
  let rnd = 12345;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.05;
    const r = R + 60 + rand() * def.size * 0.6;
    o.position.set(Math.cos(a) * r, -20, Math.sin(a) * r);
    o.scale.set(18 + rand() * 30, 40 + rand() * 90, 18 + rand() * 30);
    o.rotation.y = -a;
    o.updateMatrix();
    towers.setMatrixAt(i, o.matrix);
  }
  towers.userData.env = true;
  if (n) root.add(towers);
  // dark ground out to the skyline, below every pit, so a car that leaves the arena still sees ground (HIRISE's
  // street is 40 m down: its theme puts the plane under it)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(def.size * 6, def.size * 6).rotateX(-Math.PI / 2).translate(0, th.groundY ?? -25, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(th.fog).multiplyScalar(0.8), fog: true }),
  );
  root.add(ground);
  return root;
}
