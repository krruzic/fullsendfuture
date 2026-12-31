// Lightmap bake (docs/style.md "Lighting"): exports an arena's triangles with their lightmap charts
// (src/view/lightmapUV.ts), each face's texture layer (for bounce colour and emission) and the arena's lights
// (data/lights.json) to runs/bake/<arena>.json, then runs Blender headless (tools/blender/bake_light.py: Cycles,
// diffuse direct + indirect, no albedo) which writes public/light/<arena>.png (RGBM, range in the meta) and
// public/light/<arena>.json (geometry hash, so a stale bake is ignored), and <arena>.d.png (light direction + AO).
// A second run writes <arena>.b.*: the same without the key light's direct part, which the renderer adds live through a
// shadow map (src/view/gfx/shadows.ts); arenas with no key have none. --base bakes only those, --no-base leaves them out.
// An arena with a day and a night (src/view/day/plan.ts) is baked in one run as the layers the game mixes by the hour:
// <arena>.a / .n (lamps that burn all day / from dusk), .d (direction + AO), .s (sky), .k (the sun's bounce); and .f, four
// sets of lamps that flicker (tags flick0 .. flick3), where an arena has them (the Station).
// Usage: pnpm bake [arena ...|all] [--samples N]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, homedir } from "node:os";
import { join } from "node:path";
import { heavy } from "./lib/queue.ts";
import { Mat, buildArena, type ArenaDef } from "../src/sim/arena.ts";
import { arenaTable } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { arenaHash, layoutLightmap, THIN_CHARTS } from "../src/view/lightmapUV.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import { joints, lightSeams } from "../src/view/flush.ts";
import textures from "../data/textures.json" with { type: "json" };
import lights from "../data/lights.json" with { type: "json" };
import { shopBays } from "../src/view/shopBays.ts";
import { allDay, bounceAt, PLANS, type LampLike } from "../src/view/day/plan.ts";

const ARENAS: Record<string, ArenaDef> = arenaTable({ test: TEST_ARENA });
import { MATS, matOf, skinOf, type Skin } from "../src/view/matNames.ts";
type MatMap = { top?: string; side?: string; under?: string; base?: string; baseH?: number };
/** Bake presets (docs/decisions.md "Bake speed"). */
type Preset = { samples: number; q: { adaptive?: number; minSamples?: number; denoise?: boolean } };
const LEGACY: Preset = { samples: 256, q: {} };
// (narrow lamps leave blotches at 256 raw samples; half as many, denoised, are cleaner and quicker)
const FULL: Preset = { samples: 128, q: { denoise: true } };
const DRAFT: Preset = { samples: 16, q: { denoise: true } };
type TexArena = {
  layers: Record<string, { glow?: number; bakeGlow?: number }>;
  mats: Record<string, MatMap>;
  skins?: Record<string, Skin>;
  ceil?: string;
};

const args = process.argv.slice(2);
const VALUE = ["--samples", "--threads", "--out", "--device", "--adaptive"];
const flag = (k: string) => args.includes(`--${k}`);
const val = (k: string): string | undefined => {
  const eq = args.find((a) => a.startsWith(`--${k}=`));
  const i = args.indexOf(`--${k}`);
  return eq ? eq.slice(k.length + 3) : i >= 0 ? args[i + 1] : undefined;
};
const draft = flag("draft");
const legacy = flag("legacy");
const preset = legacy ? LEGACY : draft ? DRAFT : FULL;
const samples = Number(val("samples") ?? preset.samples);
const names = args.filter((a, i) => !a.startsWith("--") && !VALUE.includes(args[i - 1]));
const list = !names.length || names[0] === "all" ? Object.keys(ARENAS) : names;
for (const n of list)
  if (!ARENAS[n]) {
    console.error(`no arena "${n}" (${Object.keys(ARENAS).join(", ")})`);
    process.exit(2);
  }
const outDir = val("out") ?? "public/light";
const hip = hipLib();
const wantGpu = (val("device") ?? process.env.RB_BAKE_DEVICE ?? "auto").toLowerCase();
// Bakes run on the GPU when Cycles HIP is there (--device=cpu / RB_BAKE_DEVICE=cpu for the CPU). On this machine's RX 5700 XT the GPU
// reset twice on 2026-12-23 (02:14, 02:48: the desktop session died each time). The kernel log shows the same thing
// both times: TWO Blender bakes on the card at once (the queue has two heavy slots), a desktop program's draw then
// waited past the graphics ring's timeout, the ring reset failed, the whole GPU was reset and both bakes aborted.
// One bake at a time ran dozens of times without a reset. So a GPU bake takes the queue exclusively (no second bake,
// no headless-Chromium capture beside it) and runs with fewer path states at a time, so each compute kernel is short
// and the desktop's draws get in between (CYCLES_CONCURRENT_STATES_FACTOR; RB_BAKE_STATES to change it).
const gpu = (wantGpu === "gpu" || wantGpu === "auto") && !!hip && !legacy;
// on the CPU a bake leaves half the machine to everyone else
const threads = Number(val("threads") ?? process.env.RB_BAKE_THREADS ?? (legacy ? 0 : Math.min(8, cpus().length)));
/** What decides the image (the cache key): never the device or the thread count. */
const quality = {
  ...(val("adaptive") !== undefined ? { ...preset.q, adaptive: Number(val("adaptive")) } : preset.q),
  ...(flag("no-denoise") ? { denoise: false } : {}),
  ...(flag("denoise") ? { denoise: true } : {}),
  ...(draft ? { draft: true } : {}),
};
const CACHE = process.env.RB_BAKE_CACHE ?? join(homedir(), ".cache/rushbattle/bake");
const SCRIPT = "tools/blender/bake_light.py";
const sha = (s: string | Buffer) => createHash("sha1").update(s).digest("hex");

await heavy(`bake ${list.join(" ")}${draft ? " (draft)" : ""}${gpu ? " (GPU)" : ""}`, { machine: gpu });

mkdirSync("runs/bake", { recursive: true });
mkdirSync(outDir, { recursive: true });
for (const name of list) {
  const def = ARENAS[name];
  const arena = buildArena(def);
  const tris = drawnTris(arena);
  const lay = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.get(name));
  // the client packs the charts once instead of searching (src/view/lightmap.ts)
  if (outDir === "public/light") {
    const hints = JSON.parse(readFileSync("data/lightmaps.json", "utf8")) as Record<string, unknown>;
    hints[name] = { hash: arenaHash(tris), density: lay.density, mode: lay.mode };
    writeFileSync("data/lightmaps.json", JSON.stringify(hints, null, 1) + "\n");
  }
  const texName = name === "test" ? "stadium" : (def.theme ?? name);
  const tex = (textures.arenas as unknown as Record<string, TexArena>)[texName];
  const shared = Object.keys(textures.shared.layers);
  const file = (s: string | undefined) =>
    !s
      ? ""
      : s.startsWith("shared/")
        ? `assets/textures/shared/${s.slice(7)}.webp`
        : (tex.layers[s] as { atlas?: string })?.atlas
          ? `assets/textures/shops/atlas.webp`
          : `assets/textures/${texName}/${s}.webp`;
  const glowOf = (s: string | undefined) =>
    !s
      ? 0
      : s.startsWith("shared/")
        ? ((textures.shared.layers as Record<string, { glow?: number }>)[s.slice(7)]?.glow ?? 0)
        : // bakeGlow: a fitting's lens whose light is already a lamp in data/lights.json
          (tex.layers[s]?.bakeGlow ?? tex.layers[s]?.glow ?? 0);
  void shared;
  const skinNames = new Map(Object.keys(tex.skins ?? {}).map((n, i) => [n, i]));
  const skinDefs = Object.values(tex.skins ?? {});
  const layerOf = (m: number, ny: number, part: (typeof tris)[number]["part"]): string | undefined => {
    const s = skinDefs[skinOf(skinNames, part, m)];
    const own = typeof s === "string" ? s : s && (ny > 0.5 ? s.top : ny < -0.5 ? (s.under ?? s.side) : s.side);
    if (own) return own;
    const mm = matOf(tex.mats, MATS[m]);
    const top = mm.top ?? mm.side;
    if (ny < -0.5 && (mm.under ?? tex.ceil)) return mm.under ?? tex.ceil;
    return ny > 0.5 ? top : (mm.side ?? top);
  };
  const files: string[] = [];
  const fileIdx = (f: string) => {
    let i = files.indexOf(f);
    if (i < 0) i = files.push(f) - 1;
    return i;
  };
  const pos: number[] = [];
  const face: number[] = [];
  const uv: number[] = [];
  for (const [i, t] of tris.entries()) {
    if (t.hidden) continue;
    for (let k = 0; k < 6; k++) uv.push(lay.uv[i * 6 + k]);
    pos.push(t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z, t.c.x, t.c.y, t.c.z);
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const ny1 = ny / (Math.hypot(nx, ny, nz) || 1);
    const L = layerOf(t.mat, ny1, t.tex ? undefined : t.part);
    face.push(L ? fileIdx(file(L)) : -1, glowOf(L), t.mat);
  }
  const L0 = ((lights as Record<string, unknown>)[name] ?? (lights as Record<string, unknown>)[texName] ?? {}) as {
    lamps?: unknown[];
  };
  const L1 = def.lights?.length
    ? {
        ...L0,
        lamps: [...(L0.lamps ?? []), ...def.lights.filter((l) => !l.at)],
        spots: [...((L0 as { spots?: unknown[] }).spots ?? []), ...def.lights.filter((l) => l.at)],
      }
    : L0;
  const L = shopSpill(L1 as Spill, arena, def.size / 2);
  const day = PLANS[name] ? bounceAt(name).map((b) => b.dir) : undefined;
  if (day)
    for (const k of ["lamps", "spots", "rings", "rects"]) {
      const list = (L as Record<string, LampLike[] | undefined>)[k];
      if (list)
        (L as Record<string, unknown>)[k] = list.map((l) => ({
          ...l,
          allDay: allDay(name, l),
          ...(/^flick\d/.test(l.tag ?? "") ? { flick: Number(l.tag![5]) } : {}),
        }));
    }
  const out = {
    name,
    size: lay.size,
    density: lay.density,
    hash: arenaHash(tris),
    half: def.size / 2,
    pos,
    uv,
    face,
    files,
    foot: footStrips(tris, L as { foot?: { mats?: number[]; h?: number } }),
    lights: L,
    samples,
    ...(day ? { day } : {}),
  };
  if (day) {
    const bad = (def.lights ?? []).some((l) => /^flick\d/.test(l.tag ?? ""));
    run(name, out, false, ["a", "n", "d", "s", "k", ...(bad ? ["f"] : [])]);
    for (const old of ["", ".b", ".b.d"]) rmSync(`${outDir}/${name}${old}.png`, { force: true });
    rmSync(`${outDir}/${name}.b.json`, { force: true });
    if (def.packed) {
      // (where one surface goes over two charts, both sides are made to read the same)
      const seams = lightSeams(
        tris,
        lay.uv,
        lay.size,
        joints(tris, () => true),
      ).map((s) => s.uv);
      writeFileSync(`runs/bake/${name}.seams.json`, JSON.stringify({ size: lay.size, seams }));
      const log = execFileSync("python3", ["tools/stitch.py", `runs/bake/${name}.seams.json`, `${outDir}/${name}`]);
      console.log(`${name}: ${seams.length} joints between charts evened out\n${log.toString().trimEnd()}`);
    }
    continue;
  }
  const hasKey = !!((L as { key?: unknown }).key ?? (L as { moon?: unknown }).moon);
  if (!flag("base")) run(name, out, false);
  if (hasKey && !flag("no-base")) run(name, out, true);
}

/** One Blender run (or its result from the cache): the whole light, (base) all but the key's direct part, or the day's
 * layers. `pics`: the pictures it writes. */
function run(
  name: string,
  input: { files: string[] } & Record<string, unknown>,
  base: boolean,
  pics: string[] = ["", "d"],
): void {
  const exts = [...pics.map((p) => (p ? `.${p}.png` : ".png")), ".json"];
  const out = base ? { ...input, base } : input;
  const { files } = input;
  const to = `${outDir}/${name}${base ? ".b" : ""}`;
  // same geometry, lights, layer textures, script and quality = same image: any worktree may have baked it already
  const key = sha(
    JSON.stringify({ ...out, name: "", q: quality }) +
      sha(readFileSync(SCRIPT)) +
      files.map((f) => (existsSync(f) ? sha(readFileSync(f)) : "-")).join(","),
  );
  const cached = join(CACHE, key);
  if (!flag("no-cache") && exts.every((e) => existsSync(cached + e))) {
    for (const e of exts) copyFileSync(cached + e, to + e);
    console.log(`${to}: unchanged since an earlier bake, copied from the cache (${key.slice(0, 10)})`);
    return;
  }
  writeFileSync(
    `runs/bake/${name}.json`,
    JSON.stringify({ ...out, q: { ...quality, device: gpu ? "GPU" : "CPU", threads } }),
  );
  console.log(
    `${name}${base ? " without its key" : input.day ? " in layers" : ""}: ${(out.density as number).toFixed(2)} texels/m, baking (${draft ? "draft, " : ""}${samples} samples${quality.adaptive ? " adaptive" : ""}${quality.denoise ? " + denoise" : ""}, ${gpu ? "GPU" : `CPU x${threads || cpus().length}`})...`,
  );
  const t0 = Date.now();
  const log = execFileSync(
    "/usr/bin/blender",
    ["-b", "--factory-startup", "-noaudio", "-P", SCRIPT, "--", `runs/bake/${name}.json`, `${outDir}/${name}`],
    {
      stdio: ["ignore", "pipe", "inherit"],
      env:
        gpu && hip
          ? {
              ...process.env,
              LD_LIBRARY_PATH: `${hip}:${process.env.LD_LIBRARY_PATH ?? ""}`,
              CYCLES_CONCURRENT_STATES_FACTOR: process.env.RB_BAKE_STATES ?? "0.5",
            }
          : process.env,
      maxBuffer: 1 << 28,
      encoding: "utf8",
    },
  );
  const lines = log
    .split("\n")
    .filter((l) => /^(device|scene|baked|chart|oidn|denoise|direction|layer|png|wrote)/.test(l));
  console.log(flag("verbose") ? log : lines.map((l) => `  ${l}`).join("\n"));
  if (!flag("no-cache")) {
    mkdirSync(CACHE, { recursive: true });
    for (const e of exts) copyFileSync(to + e, cached + e);
  }
  console.log(`${name}: ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${to}${exts[0]}`);
}

/** lights.json `shopSpill` (Downtown): every shop bay throws its sign's colour onto the pavement and the street, as a
 * spot from the fascia aimed out and down, so a shop row is a run of colour pools. */
type Spill = {
  spots?: unknown[];
  shopSpill?: { power: number; colors: string[]; y?: number; out?: number; reach?: number; angle?: number; r?: number };
};
function shopSpill<T extends Spill>(L: T, arena: ReturnType<typeof buildArena>, half: number): T {
  const S = L.shopSpill;
  if (!S) return L;
  const spots = [...(L.spots ?? [])];
  for (const b of shopBays(arena)) {
    const cx = b.o[0] + b.a[0] * b.w * 0.5,
      cz = b.o[2] + b.a[2] * b.w * 0.5;
    // (bays on the far side of the perimeter light nothing you can see)
    if (Math.abs(cx + b.n[0] * 2) > half - 1 || Math.abs(cz + b.n[2] * 2) > half - 1) continue;
    const out = S.out ?? 0.6,
      reach = S.reach ?? 6;
    spots.push({
      p: [cx + b.n[0] * out, b.o[1] + (S.y ?? 3.9), cz + b.n[2] * out],
      at: [cx + b.n[0] * reach, b.o[1], cz + b.n[2] * reach],
      color: S.colors[b.shop % S.colors.length],
      power: S.power,
      angle: S.angle ?? 120,
      r: S.r ?? 0.8,
    });
  }
  const { shopSpill: _, ...rest } = L;
  void _;
  return { ...rest, spots } as unknown as T;
}

/** Where libamdhip64.so lives (Cycles HIP needs it on the loader path), or "" when there is none. */
function hipLib(): string {
  const dirs = [process.env.RB_HIP_LIB ?? "", "/opt/rocm/lib", join(homedir(), ".local/opt/hip/opt/rocm/lib")];
  return dirs.find((d) => d && existsSync(join(d, "libamdhip64.so"))) ?? "";
}

/** Wall feet that carry a glow strip (data/lights.json foot.mats): bottom edges at a floor level, as quads. */
function footStrips(tris: ReturnType<typeof buildArena>["tris"], L: { foot?: { mats?: number[]; h?: number } }) {
  const f = L.foot;
  if (!f) return [];
  const mats = f.mats ?? [Mat.Wall, Mat.Brick];
  const h = f.h ?? 0.3;
  const out: number[][] = [];
  const seen = new Set<string>();
  for (const t of tris) {
    if (t.hidden || !mats.includes(t.mat)) continue;
    const ps = [t.a, t.b, t.c];
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    if (Math.abs(ny) > 0.3) continue;
    // the face's lowest edge, clipped to ground (wall boxes start below it)
    const minY = Math.min(...ps.map((p) => p.y));
    const low = ps.filter((p) => p.y < minY + 0.01);
    if (low.length !== 2) continue;
    const y0 = Math.max(0, minY);
    const k = [low[0], low[1]]
      .map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`)
      .sort()
      .join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    const [p, q] = low;
    const o = 0.04;
    out.push([
      p.x + nx * o,
      y0 + 0.05,
      p.z + nz * o,
      q.x + nx * o,
      y0 + 0.05,
      q.z + nz * o,
      q.x + nx * o,
      y0 + 0.05 + h,
      q.z + nz * o,
      p.x + nx * o,
      y0 + 0.05 + h,
      p.z + nz * o,
    ]);
  }
  return out;
}
