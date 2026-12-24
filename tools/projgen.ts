// Projectile model generation (docs/weapons.md "Projectiles"), the weapons' flow: greybox rows
// (tools/blender/proj_greybox.py) -> one Nano Banana 3 concept sheet (4 items x 4 views) -> Tripo H3.5 multiview
// meshes -> tools/blender/proj_build.py (public/models/projectiles/projectiles.glb, data/projectiles.json).
//   projgen grey                     greybox renders + assets/projectiles/sheet_grey.jpg
//   projgen concept [--note ""]      NB3 edit of the grey sheet -> assets/projectiles/sheet.png
//   projgen mesh <item> [--seed n]   crop its row's views, Tripo multiview -> assets/projectiles/<item>/tripo.glb
//   projgen spent
// `projgen` = node --experimental-transform-types --no-warnings tools/projgen.ts. Paid calls are SPEND.md rows
// "proj: ..." with a budget stop for this task (PROJ_BUDGET) under the shared cap (CAP, tools/fal.ts's BUDGET).
// FAL_KEY from ../grudge/.env, never printed.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT = join(root, "assets/projectiles");
const PROJ_BUDGET = 6;
const CAP = 40;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";

export const ITEMS = ["grenade", "rocket", "missile", "casing"];
const WHAT: Record<string, string> = {
  grenade:
    "a launcher grenade: a stubby ribbed cylindrical canister with a rounded nose and a fuse cap at the back with a small glowing light",
  rocket:
    "an RPG rocket round (RPG-7 style): a bulbous warhead with a pointed ogive nose, a thin rocket-motor tail tube, a flared nozzle and four small tail fins",
  missile:
    "a sleek guided missile: a long slim white body, a glowing seeker dome at the nose, small canard fins behind the nose, four swept tail fins, a rocket nozzle",
  casing: "a single large brass bullet shell casing (spent, open at the front), a rim and primer at the back",
};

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
    `| ${new Date().toISOString().slice(0, 16)} | ${model} | ${res} | $${cost.toFixed(4)} | proj: ${purpose} |\n`,
  );
  console.log(`$${cost.toFixed(4)}  projectiles $${spent("proj: ").toFixed(2)} of $${PROJ_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (spent("proj: ") + est > PROJ_BUDGET) throw new Error(`proj budget: $${spent("proj: ").toFixed(2)} spent`);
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
const VIEWS = ["q34", "side", "front", "back"];
const CELL = 1024;
const zoom = Number(opt("zoom", "1"));
mkdirSync(OUT, { recursive: true });

const CONCEPT = (note: string) =>
  "This image is a reference sheet of four blocky greybox models of projectiles (the rounds fired by vehicle " +
  "weapons) for a futuristic arcade car-combat game, one item per row, each row showing the same item from four " +
  "cameras: column 1 three-quarter front view, column 2 left side view (orthographic, the nose points left), " +
  "column 3 front view (orthographic, looking at the nose), column 4 back view (orthographic, looking at the tail). " +
  ITEMS.map((it, i) => `Row ${i + 1}: ${WHAT[it]}.`).join(" ") +
  " Redraw it as a polished, finished video-game asset sheet with exactly the same 4 x 4 grid layout, the same " +
  "camera views, framing and scale in every cell, and the same overall proportions, silhouette, parts and part " +
  "placement as each greybox; refine every block into believable, detailed hard-surface ordnance (panel lines, " +
  "rivets, seams, stencil-free markings bands, small details) that still reads at a tiny size. Style: San Francisco " +
  "Rush 2049's battle mode (late 1990s Atari Games): chunky, a little exaggerated and toy-like, " +
  "realistic-but-stylized materials, clean modern 3D render. " +
  "IMPORTANT, colours: the painted parts use exactly one flat solid paint colour placed where the greybox has red: " +
  "pure red (#E00000), glossy but evenly lit, no gradients. Every glowing part sits exactly where the greybox has " +
  "magenta and is pure bright glowing magenta (#FF00FF). Everything else is unpainted: gunmetal grey, black, " +
  "chrome, white (the missile body), brass (the shell casing). No other colours. No flames, no smoke, no text, no " +
  "numbers, no logos, no hazard stripes. Pure flat white background, soft even studio lighting, no shadows, no " +
  "floor, no labels, no borders or grid lines between the cells. " +
  note;

const sheetCell = (row: number, col: number, f: string, flip = false) =>
  magick(
    join(OUT, `${opt("from", "sheet")}.png`),
    "-resize",
    `${CELL * 4}x${CELL * 4}!`,
    "-crop",
    `${CELL}x${CELL}+${col * CELL}+${row * CELL}`,
    "+repage",
    // --zoom: the same centre crop on every view (keeps their common scale) for the long thin rounds
    "-gravity",
    "center",
    "-crop",
    `${Math.round(CELL / zoom)}x${Math.round(CELL / zoom)}+0+0`,
    "+repage",
    "-resize",
    `${CELL}x${CELL}!`,
    ...(flip ? ["-flop"] : []),
    f,
  );

const cmd = args[0];
if (cmd === "grey") {
  const tmp = "/tmp/opencode/pgrey";
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/proj_greybox.py"), "--", tmp], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  magick(
    "montage",
    ...ITEMS.flatMap((it) => VIEWS.map((v) => join(tmp, it, `grey_${v}.png`))),
    "-tile",
    "4x4",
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
  log(NB, opt("res", "4K")!, data.usage?.cost ?? 0.15, `concept sheet (${ITEMS.join(", ")})`);
  console.log(out);
} else if (cmd === "mesh") {
  const it = args[1];
  const row = ITEMS.indexOf(it);
  if (row < 0) throw new Error(`unknown item ${it}`);
  const d = join(OUT, it);
  mkdirSync(d, { recursive: true });
  sheetCell(row, 2, join(d, "v_front.png"));
  sheetCell(row, 1, join(d, "v_left.png"));
  sheetCell(row, 3, join(d, "v_back.png"));
  sheetCell(row, 1, join(d, "v_right.png"), true);
  const input: Record<string, unknown> = {
    image_urls: ["front", "left", "back", "right"].map((v) => uri(join(d, `v_${v}.png`))),
    face_limit: Number(opt("faces", "8000")),
    texture: true,
    pbr: false,
    texture_quality: "standard",
    texture_alignment: "original_image",
  };
  if (opt("seed")) input.model_seed = Number(opt("seed"));
  const data = await run(TRIPO, input, 0.4);
  const url = data.model_mesh?.url ?? data.model_urls?.glb?.url ?? data.model_urls?.pbr_model?.url;
  await save(url, join(d, "tripo.glb"));
  if (data.rendered_image?.url) await save(data.rendered_image.url, join(d, "tripo_preview.png"));
  log(TRIPO, "standard tex", data.usage?.cost ?? 0.4, `${it} mesh`);
} else if (cmd === "spent")
  console.log(`projectiles $${spent("proj: ").toFixed(2)} of $${PROJ_BUDGET}; fal $${spent().toFixed(2)} of $${CAP}`);
else throw new Error("usage: projgen grey|concept|mesh|spent");
