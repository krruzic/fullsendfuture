// Melee's surroundings: the hangar's superstructure (src/view/env/hangar.ts: trusses, roof and skylights, catwalks,
// ducts, high-bay fixtures with light cones, clad walls with a clerestory, workshop bays, the flight-ops room, the
// sliding doors, and its outside) and the airfield it stands on (src/view/env/airfield.ts).
import type { EnvCtx, Surround } from "../surround.ts";
import { airfield } from "./airfield.ts";
import { buildHangar, hangarBake } from "./hangar.ts";
import * as THREE from "three";
import { Builder, cones, envGroup, envMaterial, glazing, labels, lin } from "./kit.ts";
import { horizonGlow } from "./meleeBits.ts";

export function melee(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#0e1a22");
  const F = airfield(c);
  // the hall, baked with its fixtures and the lit floor's bounce; its outside goes with the airfield
  const b = new Builder(hangarBake(), 3);
  const H = buildHangar(b, c.lite, { b: F.lo, lamps: F.lamps, signs: F.lowSigns, lights: F.near });
  const mat = envMaterial(c.air, c.time);
  mat.uniforms.bkLamp.value = 1;
  const hall = b.meshes(mat);
  // (its bounds as wide as when the airfield was part of these meshes: what lies within the arena's box joins the live
  // shadows and the depth pass, and the hall's light was made without its roof in them)
  for (const m of hall)
    m.geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-800, 0, -800), new THREE.Vector3(800, 60, 800));
  F.finish();
  F.low.userData.low = true;
  root.add(...hall, F.high, F.low);
  root.add(labels([...H.labels, ...F.signs], c.air));
  root.add(glazing(H.glass, c.air, [0.012, 0.05, 0.06], [0.05, 0.16, 0.18]));
  if (H.cones.length) root.add(cones(H.cones, c.air));
  root.add(horizonGlow(c.th));
  root.userData.beforeView = F.beforeView;
  return { root, update: F.update };
}
