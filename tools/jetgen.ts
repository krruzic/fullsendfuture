// Melee's parked jet through the art pipeline (docs/arenas.md "Melee"): greybox renders at the game's size
// (tools/blender/jet_greybox.py) -> one Nano Banana 3 concept sheet (front, side, back, top) -> Tripo H3.5 multiview
// mesh -> tools/blender/jet_build.py (src/sim/arenas/models/jet.ts, public/models/arena/jet.webp).
//   jetgen grey                     greybox renders + assets/env/jet/sheet_grey.jpg
//   jetgen concept [--note ""]      NB3 edit of the grey sheet -> assets/env/jet/sheet.png
//   jetgen mesh [--seed n]          crop the views, Tripo multiview -> assets/env/jet/tripo.glb
//   jetgen spent
// `jetgen` = node --experimental-transform-types --no-warnings tools/jetgen.ts. Paid calls are SPEND.md rows
// "env: ..." with a budget stop for this task (JET_BUDGET) under the shared cap. FAL_KEY from ../grudge/.env.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT = join(root, "assets/env/jet");
const JET_BUDGET = 1.5;
const CAP = 40;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";
const TAG = "env: jet";

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = join(root, "../grudge/.env");
  for (const line of existsSync(env) ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}

function spent(tag = ""): number {
  let t = 0;
  for (const line of existsSync(SPEND) ? readFileSync(SPEND, "utf8").split("\n") : []) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \| (.*)$/);
    if (m && m[2].startsWith(tag)) t += Number(m[1]);
  }
  return t;
}

function log(model: string, res: string, cost: number, purpose: string): void {
  const cur = existsSync(SPEND) ? readFileSync(SPEND, "utf8") : "";
  if (!cur.endsWith("\n")) appendFileSync(SPEND, "\n");
  appendFileSync(
    SPEND,
    `| ${new Date().toISOString().slice(0, 16)} | ${model} | ${res} | $${cost.toFixed(4)} | ${TAG} ${purpose} |\n`,
  );
  console.log(`$${cost.toFixed(4)}  jet $${spent(TAG).toFixed(2)} of $${JET_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (spent(TAG) + est > JET_BUDGET) throw new Error(`jet budget: $${spent(TAG).toFixed(2)} spent`);
  if (spent() + est > CAP) throw new Error(`fal cap: $${spent().toFixed(2)} of $${CAP}`);
  const auth = { Authorization: `Key ${key()}` };
  const sub = await fetch(`https://queue.fal.run/${model}`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!sub.ok) throw new Error(`submit ${sub.status}: ${(await sub.text()).slice(0, 400)}`);
  const { status_url, response_url } = (await sub.json()) as { status_url: string; response_url: string };
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    const st = (await (await fetch(status_url, { headers: auth })).json()) as { status: string };
    if (st.status === "COMPLETED") break;
    if (!["IN_QUEUE", "IN_PROGRESS"].includes(st.status)) throw new Error(JSON.stringify(st).slice(0, 400));
  }
  const r = await fetch(response_url, { headers: auth });
  const data = (await r.json()) as Record<string, any>;
  if (!r.ok) throw new Error(`result ${r.status}: ${JSON.stringify(data).slice(0, 400)}`);
  return data;
}

const uri = (f: string) =>
  `data:${f.endsWith(".jpg") ? "image/jpeg" : "image/png"};base64,${readFileSync(f).toString("base64")}`;
const save = async (url: string, f: string) => writeFileSync(f, Buffer.from(await (await fetch(url)).arrayBuffer()));
const magick = (...a: string[]) => execFileSync("magick", a, { stdio: "inherit" });

const args = process.argv.slice(2);
const opt = (k: string, d?: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
// the sheet: 2 x 2 cells, front (looking at the nose) | side (nose to the left) / back | top (nose down)
const VIEWS = ["front", "side", "back", "top"];
const CELL = 1024;
mkdirSync(OUT, { recursive: true });

const CONCEPT = (note: string) =>
  "This image is a reference sheet of one blocky greybox model of a parked twin-engine military fighter jet, shown " +
  "from four orthographic cameras in a 2 x 2 grid: top left the front view (looking at the nose), top right the " +
  "side view (the nose points left), bottom left the back view (looking at the two exhaust nozzles), bottom right " +
  "the top view (the nose points down). The jet sits on its landing gear in a hangar of an arcade car-combat game. " +
  "Redraw it as a polished, finished video-game asset sheet with exactly the same 2 x 2 layout, the same camera " +
  "views, framing and scale in every cell, and the same overall proportions, silhouette, parts and part placement " +
  "as the greybox: the long fuselage and pointed nose, the bubble canopy (magenta in the greybox: make it tinted " +
  "dark glass), the rectangular air intakes beside the cockpit, the large low-mounted swept wings with FLAT, broad " +
  "upper surfaces (keep them exactly this size and shape, thin and flat, no bulges on top), the tailplanes, the " +
  "single swept fin, two round exhaust nozzles, the landing gear and the small missile rails under the wings (red in " +
  "the greybox: make them unarmed dark grey rails). Refine every block into believable, detailed hard-surface " +
  "aircraft (panel lines, rivets, access hatches, intake lips, nozzle petals, gear doors). Style: San Francisco Rush " +
  "2049's battle mode (late 1990s Atari Games): chunky, a little exaggerated, realistic-but-stylized materials, " +
  "clean modern 3D render. Paint: a worn, weathered two-tone grey camouflage (light grey underside, mid blue-grey " +
  "top) with scuffs, oil streaks, faded panels and chipped edges; made-up markings only: an orange and black " +
  "chevron squadron badge on the fin, orange wingtips, a black anti-glare panel in front of the canopy, yellow and " +
  "black walkway lines on the wing roots. No real air force roundels or insignia, no national flags, no brand " +
  "logos, no text, no numbers. Pure flat white background, soft even studio lighting, no shadows, no floor, no " +
  "labels, no borders or grid lines between the cells. " +
  note;

const sheetCell = (idx: number, f: string, flip = false) =>
  magick(
    join(OUT, `${opt("from", "sheet")}.png`),
    "-resize",
    `${CELL * 2}x${CELL * 2}!`,
    "-crop",
    `${CELL}x${CELL}+${(idx % 2) * CELL}+${Math.floor(idx / 2) * CELL}`,
    "+repage",
    ...(flip ? ["-flop"] : []),
    f,
  );

const cmd = args[0];
if (cmd === "grey") {
  const tmp = "/tmp/opencode/jgrey";
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/jet_greybox.py"), "--", tmp], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  magick(
    "montage",
    ...VIEWS.map((v) => join(tmp, `grey_${v}.png`)),
    "-tile",
    "2x2",
    "-geometry",
    `${CELL}x${CELL}+0+0`,
    "-quality",
    "92",
    join(OUT, "sheet_grey.jpg"),
  );
} else if (cmd === "concept") {
  const data = await run(
    NB,
    {
      prompt: CONCEPT(opt("note", "")!),
      image_urls: [uri(join(OUT, "sheet_grey.jpg"))],
      resolution: opt("res", "4K"),
      aspect_ratio: "1:1",
      output_format: "png",
      thinking_level: "minimal",
    },
    0.2,
  );
  const out = join(OUT, `${opt("out", "sheet")}.png`);
  await save(data.images[0].url, out);
  log(NB, opt("res", "4K")!, data.usage?.cost ?? 0.15, "concept sheet");
  console.log(out);
} else if (cmd === "mesh") {
  sheetCell(0, join(OUT, "v_front.png"));
  sheetCell(1, join(OUT, "v_left.png"));
  sheetCell(2, join(OUT, "v_back.png"));
  sheetCell(1, join(OUT, "v_right.png"), true);
  const input: Record<string, unknown> = {
    image_urls: ["front", "left", "back", "right"].map((v) => uri(join(OUT, `v_${v}.png`))),
    face_limit: Number(opt("faces", "30000")),
    texture: true,
    pbr: false,
    texture_quality: "standard",
    texture_alignment: "original_image",
  };
  if (opt("seed")) input.model_seed = Number(opt("seed"));
  const data = await run(TRIPO, input, 0.4);
  const url = data.model_mesh?.url ?? data.model_urls?.glb?.url ?? data.model_urls?.pbr_model?.url;
  await save(url, join(OUT, `${opt("out", "tripo")}.glb`));
  if (data.rendered_image?.url) await save(data.rendered_image.url, join(OUT, "tripo_preview.png"));
  log(TRIPO, "standard tex", data.usage?.cost ?? 0.4, "mesh");
} else if (cmd === "spent")
  console.log(`jet $${spent(TAG).toFixed(2)} of $${JET_BUDGET}; fal $${spent().toFixed(2)} of $${CAP}`);
else throw new Error("usage: jetgen grey|concept|mesh|spent");
