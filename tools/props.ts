// The props shared by every arena through the art pipeline (HIRISE's way, tools/hiprops.ts): greybox renders at the
// size of the prop's collision (tools/blender/props_greybox.py) -> one Nano Banana 3 concept sheet per prop (front,
// side, back, three-quarter) -> Tripo H3.5 multiview mesh -> tools/blender/props_build.py
// (src/sim/arenas/models/props.ts, public/models/arena/props.webp: the second model atlas, any arena may draw it).
//   props grey <prop>            greybox renders + assets/env/props/<prop>/sheet_grey.jpg
//   props concept <prop>         NB3 edit of the grey sheet -> assets/env/props/<prop>/sheet.png
//   props mesh <prop> [--seed n] [--trim] crop the views, Tripo multiview -> assets/env/props/<prop>/tripo.glb
//   props spent
// `props` = node --experimental-transform-types --no-warnings tools/props.ts. Paid calls are SPEND.md rows
// "polish-props: ..." with a budget stop ($8) under the shared cap.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT0 = join(root, "assets/env/props");
const JET_BUDGET = 8;
const CAP = 64;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";
const TAG = "polish-props:";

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
  console.log(`$${cost.toFixed(4)}  props $${spent(TAG).toFixed(2)} of $${JET_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (spent(TAG) + est > JET_BUDGET) throw new Error(`props budget: $${spent(TAG).toFixed(2)} spent`);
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
  wreck:
    "the burnt-out shell of a four-door saloon car (a made-up make, no badges), abandoned for years: every panel " +
    "(grey in the greybox) is scorched bare steel gone to orange-brown rust with patches of blistered, flaking " +
    "dull-red paint, dented and buckled; ALL the glass is gone, the cabin (black in the greybox) is an empty burnt " +
    "hollow you see into through the window openings between thin rusty pillars, with bare seat frames; no lamps " +
    "(empty sockets), the grille a dark hole; it sits low on four bare rusty steel wheel rims with shreds of burnt " +
    "tyre (black in the greybox)",
  wreck2:
    "the burnt-out shell of a five-door estate car / hatchback (a made-up make, no badges), wrecked in a demolition " +
    "derby and abandoned: every panel (grey in the greybox) is crumpled, scorched bare steel gone to orange-brown " +
    "rust with patches of blistered, flaking dull-blue paint and soot; the bonnet is buckled and propped half open " +
    "over a burnt engine bay; ALL the glass is gone, the cabin (black in the greybox) is an empty burnt hollow you " +
    "see into through the window openings between thin rusty pillars; no lamps (empty sockets); it sits low on " +
    "four bare rusty steel wheel rims with shreds of burnt tyre (black in the greybox)",
  tyres:
    "a stack of four big, worn truck tyres lying flat on top of each other, slightly out of line, the kind that " +
    "lines a race track: black rubber gone dusty grey, chunky tread blocks round the outside, moulded sidewalls, " +
    "scuffs and dried mud; you look down into the dark open hole of the top tyre (grey disc in the greybox: the " +
    "dark inside of the stack, NOT a lid); no wheels or rims inside",
  container:
    "one standard 40 ft steel shipping container, 12 m long: both long sides and the roof are vertically " +
    "corrugated steel sheet (white in the greybox) painted a plain pale off-white all over, weathered, with rust " +
    "streaks running down from the top rail, scrapes and a few dents; a square steel frame with heavy corner " +
    "castings (grey in the greybox) painted the same off-white; the back end is one flat corrugated wall; the " +
    "front end is a pair of full-height doors with four vertical galvanised locking bars, their cam handles and " +
    "hinges (chrome in the greybox), rubber door seals and one small hazard placard (yellow in the greybox: a " +
    "plain yellow and black striped plate, NO lettering)",
  barrier:
    "one precast concrete road barrier (a 'jersey barrier' segment), 3 m long, 0.8 m tall: a wide foot, sloped " +
    "lower faces and a narrow upright top (white in the greybox): pale weathered cast concrete with form marks, " +
    "chipped edges, black tyre scuffs along the lower slopes and faded diagonal paint stripes near both ends; two " +
    "forklift slots through the foot (black in the greybox), a small amber reflector on each side (yellow in the " +
    "greybox), a rusty steel lifting loop cast into each end of the top",
  planter:
    "a long raised planter of a corporate office plaza, 7 m long, 3 m wide, 1 m tall: a trough of large polished " +
    "pale granite slabs with a rounded coping all round (white in the greybox), filled with dark bark mulch (black " +
    "in the greybox) and densely planted with two rows of low clipped evergreen box shrubs, ornamental grasses and " +
    "small white and violet flowers between them (grey balls in the greybox: lush dark green foliage), nothing " +
    "taller than 0.45 m above the coping",
  fountain:
    "a classical round stone fountain of a city plaza, 11 m across: a wide low circular basin with a thick moulded " +
    "rim (white in the greybox: pale carved limestone, weathered, a little moss at the waterline) full of still " +
    "turquoise water (magenta in the greybox); from its middle rises a stout round pedestal, a baluster stem, a " +
    "broad shallow carved bowl brimming with water (magenta), a second slimmer stem and a small top bowl with a " +
    "finial",
  covered:
    "a saloon car parked under a fitted fabric dust cover that hides it completely down to the sills (white in the " +
    "greybox): pale grey-beige canvas pulled over the bonnet, windscreen, roof and boot, with soft folds and " +
    "creases, elastic hems, two webbing straps with buckles running under the car, dusty, a little stained; only " +
    "the bottoms of the four black tyres show below it",
};

const CONCEPT = (what: string) =>
  `This image is a reference sheet of one blocky greybox model of ${what.split(":")[0]}, shown in a 2 x 2 grid: top ` +
  "left the orthographic front view, top right the orthographic side view, bottom left the orthographic back view, " +
  "bottom right a three-quarter perspective view. It is a set piece of an arcade car-combat game's arenas. " +
  "Redraw it as a polished, finished video-game asset sheet with exactly the same 2 x 2 layout, the same " +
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
  console.log(`props $${spent(TAG).toFixed(2)} of $${JET_BUDGET}; fal $${spent().toFixed(2)} of $${CAP}`);
else if (!PROPS[prop]) throw new Error("usage: props grey|concept|mesh <prop> | spent");
else if (cmd === "grey") {
  mkdirSync(OUT, { recursive: true });
  const tmp = `/tmp/opencode/propgrey_${prop}`;
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/props_greybox.py"), "--", prop, tmp], {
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
} else throw new Error("usage: props grey|concept|mesh <prop> | spent");
