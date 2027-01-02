// Gets an arena's derived geometry (src/view/arenaGeo.ts) ready before the match that needs it: prepareArena() builds
// it in a worker, so the loading card (or the title) keeps moving; the views then read it synchronously through
// arenaGeo(). Without a worker, or for an arena nobody prepared, arenaGeo() builds it on the spot: the same function,
// the same bytes. One arena is kept at a time, with its vertex buffers: a rematch builds and uploads nothing.
import * as THREE from "three";
import type { ArenaDef, MeshModel } from "../sim/arena.ts";
import { drawnFiles, giveDrawn, giveMesh, Mat } from "../sim/arena.ts";
import { JET } from "../sim/arenas/models/jet.ts";
import { LIFTCAGE } from "../sim/arenas/models/hirise.ts";
import { GONDOLA } from "../sim/arenas/models/tundra.ts";
import { buildArenaGeo, type ArenaGeo, type ArenaGeoInput } from "./arenaGeo.ts";
import type { Board } from "./boardSpots.ts";
import { stadiumFascia } from "./stadium.ts";
import type { ArenaAsk, ArenaReply } from "./arenaWorker.ts";
import { limit } from "./limit.ts";
import { pieces, step } from "./loadSteps.ts";
import { surroundBoards } from "./surround.ts";
import { THEMES, type Theme } from "./themes.ts";
import { skinList } from "./arenaTextures.ts";

/** Generated models an arena's dressing draws itself (meshArrays): unpacked with its geometry. */
const MODELS: Record<string, MeshModel[]> = { melee: [JET], hirise: [LIFTCAGE], tundra: [GONDOLA] };

const rgb = (c: string): [number, number, number] => {
  const k = new THREE.Color(c).convertSRGBToLinear();
  return [k.r, k.g, k.b];
};

/** Linear albedo per material, as the arena shader takes it in the vertex colours. */
function albedo(th: Theme): ArenaGeoInput["albedo"] {
  return {
    [Mat.Floor]: rgb(th.floor),
    [Mat.Wall]: rgb(th.wall),
    [Mat.Ramp]: rgb(th.deck),
    [Mat.Boost]: rgb(th.stripeB),
    [Mat.Metal]: rgb(th.metal),
    [Mat.Ice]: rgb(th.ice),
    [Mat.Glow]: rgb("#ffffff"),
    [Mat.Deck]: rgb(th.deck),
    [Mat.Brick]: rgb(th.brick),
  };
}

function input(def: ArenaDef): ArenaGeoInput {
  const tints: ArenaGeoInput["tints"] = {};
  for (const p of def.prims) if (p.tint) tints[p.tint] ??= rgb(p.tint);
  return {
    def,
    albedo: albedo(THEMES[def.theme ?? def.name] ?? THEMES.test),
    tints,
    skins: skinList(def.theme ?? def.name),
    boards: {
      // (its LED ribbon along the upper tier's fascia, backlit)
      ribbon:
        def.name === "stadium"
          ? stadiumFascia().map((f): Board => ({ ...f, kind: "wide", lit: 0.55, tag: "band" }))
          : [],
      around: surroundBoards(def.name),
    },
    models: MODELS[def.name] ?? [],
    files: [],
  };
}

/** The last arena asked for. */
let ready: { def: ArenaDef; geo: ArenaGeo } | null = null;
let coming: { def: ArenaDef; done: Promise<void> } | null = null;

function keep(def: ArenaDef, geo: ArenaGeo): ArenaGeo {
  (MODELS[def.name] ?? []).forEach((m, i) => giveMesh(m, geo.meshes[i]));
  ready = { def, geo };
  return geo;
}

const MS = 20000;
function ask(w: Worker, what: ArenaAsk, move: Transferable[] = []): Promise<Exclude<ArenaReply, { stage: number }>> {
  const answer = new Promise<Exclude<ArenaReply, { stage: number }>>((done, fail) => {
    w.onmessage = (e: MessageEvent<ArenaReply>) => {
      if ("stage" in e.data) step("shape", e.data.stage);
      else if ("error" in e.data) fail(new Error(e.data.error));
      else done(e.data);
    };
    w.onerror = (e) => fail(new Error(e.message || "the arena worker did not start"));
    w.onmessageerror = () => fail(new Error("the arena worker's answer did not arrive"));
    w.postMessage(what, move);
  });
  return limit(answer, MS, "the arena worker");
}

async function inWorker(q: ArenaGeoInput, here: () => void): Promise<ArenaGeo> {
  // (its script first: on a slow line everything asked for before it is in its way)
  const make = () => new Worker(new URL("./arenaWorker.ts", import.meta.url), { type: "module" });
  const w = make();
  // (what nothing else waits for beside it, where there is a core for that)
  const two = (navigator.hardwareConcurrency ?? 2) >= 4 ? make() : null;
  try {
    q.files = await Promise.all(
      drawnFiles(q.def, q.models).map(async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return { url, bytes: await r.arrayBuffer() };
      }),
    ).finally(here);
    const aside = two ? ask(two, { aside: { def: q.def, files: q.files } }) : Promise.resolve(null);
    aside.catch(() => undefined);
    const files = q.files.map((f) => f.bytes);
    const got = await ask(w, { q, alone: !two }, files);
    if (!("geo" in got)) throw new Error("the arena worker answered something else");
    const a = await aside;
    if (a && "aside" in a) Object.assign(got.geo, a.aside);
    return got.geo;
  } finally {
    w.terminate();
    two?.terminate();
  }
}

let filesHere: Promise<void> = Promise.resolve();
/** Resolves when what the geometry is made from is here: what is big and can wait (the textures) is asked for after it. */
export const prepareFiles = (): Promise<void> => filesHere;

/** Has the arena's geometry built off the main thread; await it before the match that uses it. */
export function prepareArena(def: ArenaDef): Promise<void> {
  if (ready?.def === def) return (pieces("shape", 1, 1), Promise.resolve());
  if (coming?.def === def) return coming.done;
  let here = () => {};
  filesHere = new Promise<void>((r) => (here = r));
  const mine = {
    def,
    done: inWorker(input(def), here)
      .then((geo) => {
        // (a later request, for another arena, wins)
        if (coming === mine) keep(def, geo);
      })
      .catch((e: unknown) => console.warn("arena built on the main thread:", e))
      .finally(() => {
        if (coming === mine) coming = null;
      }),
  };
  coming = mine;
  return mine.done;
}

/** The arena's geometry: what prepareArena made, else built here and now. */
export function arenaGeo(def: ArenaDef): ArenaGeo {
  if (ready?.def === def) return ready.geo;
  const q = input(def);
  // Nobody waited for this arena (a guest coming back into a running online battle builds it inside one lockstep
  // call): the model files have to be here before this returns, so a blocking request, the one place for one.
  for (const url of drawnFiles(def, q.models)) {
    const r = new XMLHttpRequest();
    r.open("GET", url, false);
    r.overrideMimeType("text/plain; charset=x-user-defined");
    r.send();
    if (r.status !== 200) throw new Error(`${url}: ${r.status}`);
    giveDrawn(url, Uint8Array.from(r.responseText, (c) => c.charCodeAt(0) & 255).buffer);
  }
  return keep(def, buildArenaGeo(q));
}

let onGpu: { geo: ArenaGeo; buffers: THREE.BufferGeometry } | null = null;

/** The arena mesh's vertex buffers, on the GPU until another arena's replace them. Their copies in RAM (13-47 MB)
 * go once they are uploaded: **never read the attributes on the main thread**, a rematch has none (what the view needs
 * from them, bounds, trees, faces, is worked out in arenaGeo.ts). */
export function arenaGeometry(geo: ArenaGeo): THREE.BufferGeometry {
  if (onGpu?.geo === geo) return onGpu.buffers;
  onGpu?.buffers.dispose();
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attrs)) {
    const at = new THREE.BufferAttribute(a.array, a.size);
    if (typeof document !== "undefined")
      at.onUpload(() => {
        at.array = a.array = new Float32Array(0);
      });
    g.setAttribute(name, at);
  }
  const [x, y, z, r] = geo.sphere;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
  const [x0, y0, z0, x1, y1, z1] = geo.box;
  g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  g.userData.cached = true;
  g.userData.spots = geo.spots;
  onGpu = { geo, buffers: g };
  return g;
}
