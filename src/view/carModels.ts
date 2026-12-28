// Car models (docs/cars.md): the 13 bodies (public/models/cars/<id>.glb, Draco + webp, built by
// tools/blender/car_build.py from Tripo meshes), their paint-zone masks, the rim and livery atlases, and the
// wheels (src/view/tyres.ts: a closed lathe per tyre part, rim face + tyre in one mesh, one draw).
// Paint: the body texture keeps a grey shade where the paint goes and <id>_mask.webp holds the 3 zone weights; the
// body material (src/view/carPaint.ts: clear coat, metallic flake, reflections) paints zone 1-3 from the palette.
// Liveries are sheets projected in the car's own space (src/view/liveries.ts). Rims: 9 designs x 3 finishes.
import GLASS from "../../data/glass.json" with { type: "json" };
import * as THREE from "three";
import { loadImage } from "./images.ts";
import { TEX, dropGlb, loadGlb } from "./assets.ts";
import { CAR_DEFS, CAR_IDS, carDef, tyreRadius } from "../sim/cars.ts";
import type { Tuning } from "../sim/tuning.ts";
import { loadTyres, tyreGeometry, tyreMaterial } from "./tyres.ts";
import { bodyMaterial, metalZones } from "./carPaint.ts";
import { lampUniforms } from "./carLamps.ts";
import { LIVERIES, SheetPlan, layoutOf, liverySheet, restLiveries } from "./liveries.ts";
import { SPECIALS, STOCK, SpecialLights, loadSpecial, restSpecials, skinOf, specialSheet } from "./specials.ts";
import { loadProps } from "./skinProps.ts";

export { LIVERIES };

export const PALETTE: Record<string, string> = {
  red: "#d81818",
  orange: "#ff6a10",
  yellow: "#ffc820",
  lime: "#8fe020",
  green: "#10a040",
  teal: "#10b0a0",
  cyan: "#20c8ff",
  blue: "#1848e0",
  navy: "#16226a",
  purple: "#7a30d0",
  magenta: "#e02890",
  pink: "#ff80b0",
  white: "#f0f0f0",
  silver: "#a8aeb8",
  gunmetal: "#3a3e46",
  black: "#141416",
};
export const RIM_DESIGNS = ["star", "mesh", "turbine", "tri", "steel", "wire", "blade", "honeycomb", "smoothie"];
export const RIM_FINISHES: Record<string, [number, number, number]> = {
  chrome: [1, 1, 1],
  gold: [1.0, 0.66, 0.2],
  black: [0.2, 0.2, 0.23],
};
/** All rims: design x finish (27). */
/** Wheel paint only a special skin comes with (its `rim`). */
const SKIN_RIMS: Record<string, [number, number, number]> = { red: [1.5, 0.02, 0.03], white: [2.1, 2.1, 2.1] };
export const RIMS = Object.keys(RIM_FINISHES).flatMap((f) => RIM_DESIGNS.map((d) => `${d}-${f}`));

export interface Paint {
  zones: [string, string, string];
  livery: string | null;
  /** Livery colour (default: zone 2). */
  liveryColor?: string;
  /** The number livery's figure (the player's; default 7). */
  number?: string;
  rim: string;
}

interface BodyTpl {
  geo: THREE.BufferGeometry;
  map: THREE.Texture;
  mask: THREE.Texture;
  box: THREE.Box3;
  /** Loaded from the MOBILE preset's files. */
  lite: boolean;
}

const bodies = new Map<string, BodyTpl>();
let rimTex: THREE.Texture;

const tex = (url: string, srgb: boolean, flipY = false, later = false) =>
  loadImage(url, { srgb, flipY, aniso: 4, later });
let common: Promise<void> | null = null;
/** What every car shares: the rim atlas, the tyres. */
function loadCommon(): Promise<void> {
  if (common) return common;
  common = (async () => {
    const [rims] = await Promise.all([tex("models/cars/rims.webp", true, true), loadTyres()]);
    rimTex = rims;
  })();
  common.catch(() => (common = null));
  return common;
}
const loading = new Map<string, Promise<void>>();
const BASE = "models/cars/";
let epoch = 0;
/** Changes whenever a body is let go (a display car built before then holds textures that are gone). */
export function carEpoch(): number {
  return epoch;
}

/** Whether these bodies (default: every car) are loaded. */
export function carsLoaded(ids: readonly string[] = CAR_IDS): boolean {
  return !!rimTex && ids.every((id) => bodies.get(id)?.lite === TEX.lite || !CAR_IDS.includes(id));
}

/** The bodies that are loaded (the title's battles pick from these while the rest are still on their way). */
export function loadedCars(): string[] {
  return CAR_IDS.filter((id) => bodies.has(id));
}

/**
 * Loads car bodies (each once; default: all thirteen). The game asks for the cars a battle needs and for the rest
 * when the menus open, so the title screen downloads four of them.
 * base: the bodies' folder (the showroom's ?models= for A/B reviews).
 */
export async function loadCarModels(base = BASE, ids: readonly string[] = CAR_IDS): Promise<void> {
  await Promise.all([
    loadCommon(),
    ...ids
      .filter((id) => CAR_IDS.includes(id))
      .map((id) => {
        // (per preset: MOBILE has its own smaller files, and a change of preset in the options reloads the bodies)
        const lite = TEX.lite;
        const key = `${id}${lite ? ":m" : ""}`;
        let p = loading.get(key);
        if (p) return p;
        p = (async () => {
          const [g, mask] = await Promise.all([
            loadGlb(`${base}${id}.glb`),
            tex(`${base}${id}_mask.webp`, false, false, true),
            // (its standard roof bar; without it the roof is bare)
            STOCK[id] ? loadProps(STOCK[id]).catch(() => null) : null,
          ]);
          let mesh: THREE.Mesh | null = null;
          g.scene.traverse((o) => {
            if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh;
          });
          const m = mesh! as THREE.Mesh;
          m.updateWorldMatrix(true, false);
          const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
          geo.computeBoundingBox();
          const box = geo.boundingBox!.clone();
          box.max.y = Math.max(box.max.y, layoutOf(id).top0 ?? box.max.y);
          const map = (m.material as THREE.MeshStandardMaterial).map!;
          map.anisotropy = 8;
          bodies.set(id, { geo, map, mask, box, lite });
          epoch++;
        })();
        loading.set(key, p);
        p.catch(() => loading.delete(key));
        return p;
      }),
  ]);
}

/** A body that is loaded: the car's own, else (never in a battle: the loading card waits for them) any other. */
function bodyOf(id: string): BodyTpl {
  return bodies.get(id) ?? bodies.get(CAR_IDS[0]) ?? bodies.values().next().value!;
}

const fullImage = new WeakMap<THREE.Texture, CanvasImageSource & { width: number; height: number }>();

/** Fits a texture's image to at most px (a downscaled copy; the full image is kept to go back up). */
function fitTexture(t: THREE.Texture, px: number): void {
  const full = fullImage.get(t) ?? (t.image as CanvasImageSource & { width: number; height: number });
  if (!full?.width) return;
  fullImage.set(t, full);
  const want = full.width > px ? px : full.width;
  if ((t.image as { width: number }).width === want) return;
  if (want === full.width) t.image = full;
  else {
    const c = document.createElement("canvas");
    c.width = want;
    c.height = Math.round((full.height * want) / full.width);
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(full, 0, 0, c.width, c.height);
    t.image = c;
  }
  t.needsUpdate = true;
}

/**
 * The cars a match uses: their body textures fitted to px (the LOW / MEDIUM presets draw them smaller), every other
 * body's textures freed on the GPU (they upload again when a menu shows them).
 */
export function useCarTextures(ids: Iterable<string>, px: number): void {
  const keep = new Set(ids);
  for (const [id, tpl] of bodies) {
    if (!keep.has(id)) {
      tpl.map.dispose();
      tpl.mask.dispose();
      // MOBILE: a body no car in the battle wears is let go altogether (its decoded 2048 px image alone is 16 MB of
      // RAM; thirteen of them after one visit to the car select). The menus load it again from the browser's cache.
      if (TEX.lite) {
        (fullImage.get(tpl.map) as { close?: () => void } | undefined)?.close?.();
        (tpl.map.image as { close?: () => void } | null)?.close?.();
        tpl.geo.dispose();
        bodies.delete(id);
        loading.delete(`${id}:m`);
        epoch++;
        dropGlb(`${BASE}${id}.glb`);
      }
      continue;
    }
    fitTexture(tpl.map, px);
    fitTexture(tpl.mask, px);
  }
}

/** Takes every car texture off the GPU: the game's and the menu stage's contexts both hold copies, and this frees
 * both; what the next match draws goes up again before it shows (Game.warm). Only while nothing draws a car. */
export function restCarTextures(): void {
  for (const tpl of bodies.values()) (tpl.map.dispose(), tpl.mask.dispose());
  rimTex?.dispose();
  restLiveries();
  restSpecials();
}

export function bodyBox(id: string): THREE.Box3 {
  return bodyOf(id).box;
}

/** The body mesh in the car frame (wing roots are found on it). */
export function bodyGeometry(id: string): THREE.BufferGeometry | undefined {
  return bodies.get(id)?.geo;
}

const col = (name: string) => new THREE.Color(PALETTE[name] ?? name);

/** The livery's colour: the paint's own, or black / white where it would not show on the body colour. */
function liveryCol(paint: Paint): THREE.Color {
  const c = col(paint.liveryColor ?? paint.zones[1]);
  const b = col(paint.zones[0]);
  if (Math.hypot(c.r - b.r, c.g - b.g, c.b - b.b) > 0.12) return c;
  return col(0.2126 * b.r + 0.7152 * b.g + 0.0722 * b.b > 0.25 ? "black" : "white");
}

const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
blank.needsUpdate = true;

/** The colours a car's other parts take (wings, weapon mount): its paint's, or its special skin's. */
export function zonesOf(id: string, paint: Paint): [string, string, string] {
  return SPECIALS[skinOf(id, paint.livery) ?? ""]?.zones ?? paint.zones;
}

/** The rim a car rolls on: its own, or that design in its special skin's colour. */
export function rimOf(id: string, livery: string | null, rim: string): string {
  const f = SPECIALS[skinOf(id, livery) ?? ""]?.rim;
  return f ? `${rim.split("-")[0]}-${f}` : rim;
}
/** The same, wheel by wheel (front left, front right, rear left, rear right): some skins' do not match. */
export function rimsOf(id: string, livery: string | null, rim: string): string[] {
  return SPECIALS[skinOf(id, livery) ?? ""]?.rims ?? Array<string>(4).fill(rimOf(id, livery, rim));
}
/** Whether its glide wings carry the leaf. */
export const leafOn = (id: string, livery: string | null): boolean => !!SPECIALS[skinOf(id, livery) ?? ""]?.leaf;

type Pane = [number, number, number];
const glassOf = (id: string): { y?: [number, number]; side?: Pane; front?: Pane; rear?: Pane } =>
  (GLASS as unknown as Record<string, object>)[id] ?? {};

/** The body: one mesh, one material with the paint, livery and a burn uniform (wrecks). */
export function makeBody(id: string, paint: Paint): THREE.Mesh {
  const tpl = bodyOf(id);
  const skin = skinOf(id, paint.livery);
  const special = skin ? SPECIALS[skin] : undefined;
  if (special) paint = { ...paint, zones: special.zones };
  const on = !!paint.livery && LIVERIES.includes(paint.livery);
  const sheet = on
    ? liverySheet(id, paint.livery!, tpl.box, paint.number ?? "7")
    : special
      ? { tex: specialSheet(skin!), plan: new SheetPlan(tpl.box) }
      : null;
  const lay = layoutOf(id);
  const at = (v: "left" | "right" | "top" | "front" | "rear") =>
    sheet ? new THREE.Vector2(...sheet.plan.at[v]) : new THREE.Vector2();
  const u = {
    uMask: { value: tpl.mask },
    uZ1: { value: col(paint.zones[0]) },
    uZ2: { value: col(paint.zones[1]) },
    uZ3: { value: col(paint.zones[2]) },
    uLiv: { value: sheet?.tex ?? blank },
    /** 0: none, 1: a mask sheet in three colours, 2: a special's full-body sheet. */
    uLivOn: { value: on ? 1 : sheet?.tex ? 2 : 0 },
    /** x: plates and ink show on the trim too (numbers); y: a special's metal flake; z: its `inner`. */
    uLivMore: { value: new THREE.Vector3(paint.livery === "number" ? 1 : 0, special?.flake ?? 0, special?.inner ?? 0) },
    /** How much a special's strong colours shine (its SpecialLights set it). */
    uLivLit: { value: 0 },
    /** The five views' corners on the sheet (metres; left, right, top, front, rear) and its size. */
    uLivAt: { value: [at("left"), at("right"), at("top"), at("front"), at("rear")] },
    uLivSize: { value: new THREE.Vector2(sheet?.plan.w ?? 1, sheet?.plan.h ?? 1) },
    uLivCol: { value: liveryCol(paint) },
    uLivInk: { value: col(paint.livery === "camo" ? paint.zones[2] : "black") },
    /** Zone 2 joins the body colour (x), except behind z (y) and above y (z): data/liveries.json `absorb`, `keep`. */
    uLivKeep: { value: new THREE.Vector3(lay.absorb ? 1 : 0, lay.keep?.[0] ?? -99, lay.keep?.[1] ?? 99) },
    uBoxMin: { value: tpl.box.min.clone() },
    uBoxMax: { value: tpl.box.max.clone() },
    uBurn: { value: 0 },
    /** The windows: their tint (a skin may have its own), lowest and highest point, and the way the panes face. */
    uGlass: { value: new THREE.Color(special?.glass ?? "#20262b") },
    uGlassY: { value: new THREE.Vector2(...(glassOf(id).y ?? [0, 1])) },
    uGlassN: {
      value: (["side", "front", "rear"] as const).map((v) => new THREE.Vector3(...(glassOf(id)[v] ?? [0, 0, 0]))),
    },
    ...lampUniforms(id, skin),
    /** The baked light where the car is (src/view/lightmap.ts) and a rim light so it reads in the dark. */
    uLocal: { value: new THREE.Color(0, 0, 0) },
    uRim: { value: new THREE.Color(0, 0, 0) },
    /** Toward the local light (world): the baked lamps' direction where the car is. */
    uToward: { value: new THREE.Vector3(0, 1, 0) },
    /** 1 per zone painted in a metallic (src/view/carPaint.ts). */
    uMetal: { value: metalZones(paint.zones) },
    /** Look tools (tools/carlook.ts): 1 / 2 draw the paint zones as flat code colours (and their complements). */
    uDbg: { value: 0 },
  };
  const m = bodyMaterial(tpl.map, u);
  m.userData.u = u;
  const mesh = new THREE.Mesh(tpl.geo, m);
  const stock = skin ? null : SpecialLights.stock(id, u);
  if (stock) {
    mesh.add(stock.root);
    mesh.userData.lights = stock;
    stock.update(0, 0);
  }
  if (skin) {
    // (the sheet was not asked for ahead: the skin's plain colours until it lands)
    const lights = SpecialLights.for(skin, u);
    if (!sheet?.tex)
      void loadSpecial(skin).then(
        (t) => {
          if (t) ((u.uLiv.value = t), (u.uLivOn.value = 2));
          lights?.attach();
        },
        () => undefined,
      );
    if (lights) {
      mesh.add(lights.root);
      mesh.userData.lights = lights;
      // (a display car's: its lamps flash by the clock; a battle steps them itself)
      let last = 0;
      mesh.onBeforeRender = () => {
        if (mesh.userData.stepped) return;
        const now = performance.now() / 1000;
        lights.update(Math.min(0.1, now - last), 1.1);
        last = now;
      };
    }
  }
  return mesh;
}

/** The rim atlas (three cells a side: `rimCell`). */
export function rimTexture(): THREE.Texture {
  return rimTex;
}

/** A rim's cell offset in the atlas and its finish tint. */
export function rimCell(rim: string): { cell: THREE.Vector2; tint: THREE.Color } {
  const [design, finish] = rim.split("-");
  const d = Math.max(0, RIM_DESIGNS.indexOf(design));
  return {
    cell: new THREE.Vector2((d % 3) / 3, (2 - Math.floor(d / 3)) / 3),
    tint: new THREE.Color(...(RIM_FINISHES[finish] ?? SKIN_RIMS[finish] ?? RIM_FINISHES.chrome)),
  };
}

/** A wheel material for one rim: the atlas cell, the finish tint on the rim face only; the tyre from the tyre atlas
 * (src/view/tyres.ts). */
export function wheelMaterial(rim: string, lights?: Record<string, { value: unknown }>): THREE.Material {
  const { cell, tint } = rimCell(rim);
  const t = rimTex.clone();
  t.repeat.set(1 / 3, 1 / 3);
  t.offset.copy(cell);
  return tyreMaterial(t, tint, lights);
}

/** The wheel mesh for a tyre part (data/parts.json tyres; default stock radials). */
export function wheelGeometry(tyre = "stock"): THREE.BufferGeometry {
  return tyreGeometry(tyre);
}

/** Suspension for exposed wheels (cars.json `arms`: body anchor half-x and height for the front and back axle):
 * per wheel an axle stub, an upright and upper / lower wishbones (two rods each) from the body to the upright,
 * re-posed every frame so they follow the travel, the big-tyres spread and the steer. One instanced draw a car. */
export class Arms {
  readonly mesh: THREE.InstancedMesh;
  private ax: number[];
  private ay: number[];
  private static geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
  private static mat = new THREE.MeshPhongMaterial({ color: 0x2c2e33, shininess: 60, specular: 0x555555 });
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private static up = new THREE.Vector3(0, 1, 0);

  static for(id: string): Arms | null {
    const a = carDef(id)?.arms;
    return a ? new Arms(a.x, a.y) : null;
  }

  private constructor(ax: number[], ay: number[]) {
    this.ax = ax;
    this.ay = ay;
    this.mesh = new THREE.InstancedMesh(Arms.geo, Arms.mat, 24);
    this.mesh.frustumCulled = false;
  }

  private rod(i: number, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    this.v.subVectors(b, a);
    const len = this.v.length();
    this.q.setFromUnitVectors(Arms.up, this.v.multiplyScalar(1 / Math.max(len, 1e-6)));
    this.s.set(r, len, r);
    this.m.compose(this.v.addVectors(a, b).multiplyScalar(0.5), this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
  }

  /** Wheel k (0..3: FL, FR, BL, BR order is free) at centre (x, y, z) in the car frame, tyre width w, radius r. */
  pose(k: number, front: boolean, x: number, y: number, z: number, w: number, r: number): void {
    const sx = Math.sign(x) || 1;
    const ax = this.ax[front ? 0 : 1],
      ay = this.ay[front ? 0 : 1];
    const ix = x - sx * (w * 0.5 + 0.03);
    const C = new THREE.Vector3(x, y, z),
      I = new THREE.Vector3(ix, y, z),
      top = new THREE.Vector3(ix, y + r * 0.42, z),
      bot = new THREE.Vector3(ix, y - r * 0.42, z);
    const b = k * 6;
    this.rod(b, I, C, 0.05);
    this.rod(b + 1, top.clone().setY(top.y + 0.04), bot.clone().setY(bot.y - 0.04), 0.04);
    const d = r * 0.3;
    this.rod(b + 2, new THREE.Vector3(sx * ax, ay + d, z + 0.24), top, 0.022);
    this.rod(b + 3, new THREE.Vector3(sx * ax, ay + d, z - 0.24), top, 0.022);
    this.rod(b + 4, new THREE.Vector3(sx * ax, ay - d, z + 0.28), bot, 0.026);
    this.rod(b + 5, new THREE.Vector3(sx * ax, ay - d, z - 0.28), bot, 0.026);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** The four wheels (and arms) of a display car standing still at rest: showroom, armoury, menus. */
export function staticWheels(
  id: string,
  CT: Tuning,
  rim: string | readonly string[],
  yc: number,
  tyre = "stock",
): THREE.Object3D[] {
  const c = CT.car;
  const tyreScale = CT.wheels.tyreScale;
  const def = carDef(id)!;
  const made = new Map<string, THREE.Material>();
  const mat = (k: number) => {
    const r = typeof rim === "string" ? rim : rim[k];
    return made.get(r) ?? made.set(r, wheelMaterial(r)).get(r)!;
  };
  const arms = Arms.for(id);
  const out: THREE.Object3D[] = [];
  [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ].forEach(([front, left], k) => {
    const r = tyreRadius(CT, front);
    const w = r * def.tyreWidth * (front ? 1 : 1.08);
    const m = new THREE.Mesh(wheelGeometry(tyre), mat(k));
    m.scale.set(w, r, r);
    if (!left) m.rotation.y = Math.PI;
    m.position.set((left ? 1 : -1) * (c.wheelX + w * (tyreScale - 1) * 0.5), yc, front ? c.wheelFront : c.wheelBack);
    arms?.pose(k, front, m.position.x, yc, m.position.z, w, r);
    out.push(m);
  });
  if (arms) out.push(arms.mesh);
  return out;
}

export { CAR_DEFS };
