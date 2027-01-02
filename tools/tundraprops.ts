// Tundra's generated props through the art pipeline (Road Kill's way, tools/rkprops.ts): greybox renders at the size
// of the prop's collision (tools/blender/tundra_greybox.py) -> one Nano Banana 3 concept sheet per prop -> Tripo H3.5
// multiview mesh -> tools/blender/tundra_build.py (src/sim/arenas/models/tundra.ts, public/models/arena/tundra.webp).
//   tundraprops grey|concept|mesh <snowcat|sledge|fueltank> [--seed n] [--trim] | spent
// (the committed concept sheets are sheet.jpg: `mesh` reads sheet.png, convert back to redo a mesh)
// Paid calls are SPEND.md rows "quality2-tundra: ..." with a budget stop ($3) under the shared cap.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT0 = join(root, "assets/env/tundra");
const JET_BUDGET = 5;
const CAP = 104;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";
const TAG = "quality2-tundra:";

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = [join(root, "../grudge/.env"), join(homedir(), "Projects/grudge/.env")].find((f) => existsSync(f));
  for (const line of env ? readFileSync(env, "utf8").split("\n") : []) {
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
  console.log(`$${cost.toFixed(4)}  tundra $${spent(TAG).toFixed(2)} of $${JET_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (spent(TAG) + est > JET_BUDGET) throw new Error(`tundra budget: $${spent(TAG).toFixed(2)} spent`);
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
const VIEWS = ["front", "side", "back", "q34"];
const CELL = 1024;
const PROPS: Record<string, string> = {
  snowcat:
    "a tracked polar snowcat of the near future (a made-up make, no badges), about 6.5 m long: two wide black rubber " +
    "crawler tracks on bogie wheels with steel sprockets, a boxy insulated cab toward the front (red in the greybox: " +
    "painted safety orange, chipped and frost-rimed) with a big dark windscreen, dark side and rear windows, a " +
    "snow-covered white roof with two rectangular work lights at its front edge (magenta in the greybox: warm glowing " +
    "lamps, switched on) and an amber beacon, an open steel cargo deck behind the cab carrying a strapped crate and a " +
    "red fuel drum, and a wide straight snow blade on two arms at the front (yellow in the greybox: yellow steel with " +
    "worn bare edges). Snow packed in the tracks, frost on the panels, well used",
  sledge:
    "a polar expedition cargo sledge about 5.5 m long: two long steel runners with upturned fronts, a timber plank " +
    "deck on short steel posts, a stack of plywood and aluminium expedition crates in the middle lashed down under a " +
    "coarse orange cargo net and a canvas tarpaulin with ratchet straps (white in the greybox, the yellow band is a " +
    "strap), four upright fuel drums at the back (red in the greybox: red steel drums, dented, frosted) and a steel " +
    "A-frame tow bar at the front. Snow lying on the top of the load, frost, well used",
  gondola:
    "an old alpine ski gondola cabin for six, about 3 m long and 2.4 m high, hanging from a bent steel arm on its roof with a cable grip at " +
    "the top: a rounded riveted cabin (red in the greybox: glossy deep red paint, chipped, a cream band under the windows) with big " +
    "rounded windows all round (magenta in the greybox: warm lit from inside, switched on), a sliding door on one long side, a ski " +
    "rack of steel tubes with three pairs of skis on the other, rubber bumpers round the foot, snow lying on the roof, icicles, well used",
  fueltank:
    "a polar station fuel tank on a steel skid, about 6 m long: one horizontal round tank with domed ends (white in " +
    "the greybox: off-white painted steel, streaked with rust and frost) with a painted band along its middle (red " +
    "in the greybox: a plain orange-red hazard band, NO lettering), a filler dome and a narrow catwalk along the top, " +
    "two saddles on two long steel skid runners, a yellow pump cabinet with a coiled black hose at one end (yellow in " +
    "the greybox) and a steel ladder up the other end. Snow lying along the top, icicles under the belly, well used",
};

const CONCEPT = (what: string) =>
  `This image is a reference sheet of one blocky greybox model of ${what.split(":")[0]}, shown in a 2 x 2 grid: top ` +
  "left the orthographic front view, top right the orthographic side view, bottom left the orthographic back view, " +
  "bottom right a three-quarter perspective view. It is a set piece of an arcade car-combat game's arctic research station arena " +
  "at night. Redraw it as a polished, finished video-game asset sheet with exactly the same 2 x 2 layout, the same " +
  "camera views, framing and scale in every cell, and the same overall proportions, silhouette, parts and part " +
  `placement as the greybox. It is ${what}. Refine every block into believable, detailed hard-surface ` +
  "construction (panel seams, bolts, hinges, rubber seals, brackets). Style: San Francisco Rush 2049's battle mode " +
  "(late 1990s Atari Games): chunky, a little exaggerated, realistic-but-stylized materials, clean modern 3D " +
  "render. No brand logos, no text, no letters, no numbers anywhere. Pure flat white background, soft even studio " +
  "lighting, no shadows, no floor, no labels, no borders or grid lines between the cells.";

const cmd = args[0];
const prop = args[1] ?? "";
const OUT = join(OUT0, prop);
const sheetCell = (idx: number, f: string, flip = false) =>
  magick(
    join(OUT, "sheet.png"),
    "-resize",
    `${CELL * 2}x${CELL * 2}!`,
    "-crop",
    `${CELL}x${CELL}+${(idx % 2) * CELL}+${Math.floor(idx / 2) * CELL}`,
    "+repage",
    ...(flip ? ["-flop"] : []),
    f,
  );
if (cmd === "spent")
  console.log(`tundra $${spent(TAG).toFixed(2)} of $${JET_BUDGET}; fal $${spent().toFixed(2)} of $${CAP}`);
else if (!PROPS[prop]) throw new Error("usage: tundraprops grey|concept|mesh <snowcat|sledge|fueltank> | spent");
else if (cmd === "grey") {
  mkdirSync(OUT, { recursive: true });
  const tmp = `/tmp/opencode/tundragrey_${prop}`;
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/tundra_greybox.py"), "--", prop, tmp], {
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
      prompt: CONCEPT(PROPS[prop]),
      image_urls: [uri(join(OUT, "sheet_grey.jpg"))],
      resolution: opt("res", "4K"),
      aspect_ratio: "1:1",
      output_format: "png",
      thinking_level: "minimal",
    },
    0.2,
  );
  await save(data.images[0].url, join(OUT, "sheet.png"));
  log(NB, opt("res", "4K")!, data.usage?.cost ?? 0.15, `${prop} concept sheet`);
} else if (cmd === "mesh") {
  sheetCell(0, join(OUT, "v_front.png"));
  sheetCell(1, join(OUT, "v_left.png"));
  sheetCell(2, join(OUT, "v_back.png"));
  sheetCell(1, join(OUT, "v_right.png"), true);
  // --trim: each view cropped to its subject on a square (a long, thin prop is a speck in its cell otherwise)
  if (args.includes("--trim"))
    for (const v of ["front", "left", "back", "right"])
      magick(
        join(OUT, `v_${v}.png`),
        "-fuzz",
        "4%",
        "-trim",
        "+repage",
        "-background",
        "white",
        "-gravity",
        "center",
        "-extent",
        "%[fx:max(w,h)*1.08]x%[fx:max(w,h)*1.08]",
        "-resize",
        "1024x1024",
        join(OUT, `v_${v}.png`),
      );
  const input: Record<string, unknown> = {
    image_urls: ["front", "left", "back", "right"].map((v) => uri(join(OUT, `v_${v}.png`))),
    face_limit: Number(opt("faces", "20000")),
    texture: true,
    pbr: false,
    texture_quality: "standard",
    texture_alignment: "original_image",
  };
  if (opt("seed")) input.model_seed = Number(opt("seed"));
  const data = await run(TRIPO, input, 0.4);
  const url = data.model_mesh?.url ?? data.model_urls?.glb?.url ?? data.model_urls?.pbr_model?.url;
  await save(url, join(OUT, "tripo.glb"));
  if (data.rendered_image?.url) await save(data.rendered_image.url, join(OUT, "tripo_preview.png"));
  log(TRIPO, "standard tex", data.usage?.cost ?? 0.4, `${prop} mesh`);
} else throw new Error("usage: tundraprops grey|concept|mesh <prop> | spent");
