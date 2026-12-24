// Car model generation (docs/cars.md): greybox sheet -> Nano Banana 3 concept sheet -> Tripo H3.5 multiview mesh.
//   pnpm cargen grey [id...]            greybox renders (Blender) + 2x2 sheet, assets/cars/<id>/grey.jpg
//   pnpm cargen concept <id> [--note "..."] [--out concept2]   NB3 edit of the grey sheet -> concept.png
//   pnpm cargen mesh <id> [--from concept] [--seed n] [--faces n] [--geo detailed] [--tex detailed] [--name tripo]
//                                                                crop the views, Tripo multiview -> tripo.glb
//   pnpm cargen sheet <name> --prompt <file> [--ref img]...     any other NB3 sheet (rims, liveries) -> assets/cars/<name>.png
// Paid calls are logged to SPEND.md (purpose "car: ..."), with a budget stop for this task's share (CAR_BUDGET).
// FAL_KEY comes from ../grudge/.env at run time and is never printed.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
// --tag car2: the clean-up pass (docs/decisions.md), its own rows and budget; --tag tyre: the tyre sheet ($2)
const TAG = process.argv.includes("--tag") ? process.argv[process.argv.indexOf("--tag") + 1] : "car";
const CAR_BUDGET = TAG === "car2" ? 6 : TAG === "tyre" ? 2 : 18;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";
const TRIPO_COST = 0.4;

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = join(root, "../grudge/.env");
  for (const line of existsSync(env) ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}

function carSpent(): number {
  let t = 0;
  for (const line of existsSync(SPEND) ? readFileSync(SPEND, "utf8").split("\n") : []) {
    const m = line.match(new RegExp(`^\\| \\d{4}-[^|]+\\|[^|]+\\|[^|]+\\| \\$([\\d.]+) \\| ${TAG}: `));
    if (m) t += Number(m[1]);
  }
  return t;
}

function log(model: string, res: string, cost: number, purpose: string): void {
  // shared file: append only, re-read right before
  const cur = existsSync(SPEND) ? readFileSync(SPEND, "utf8") : "";
  if (!cur.endsWith("\n")) appendFileSync(SPEND, "\n");
  appendFileSync(
    SPEND,
    `| ${new Date().toISOString().slice(0, 16)} | ${model} | ${res} | $${cost.toFixed(4)} | ${TAG}: ${purpose} |\n`,
  );
  console.log(`$${cost.toFixed(4)}  cars total $${carSpent().toFixed(2)} of $${CAR_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>): Promise<Record<string, any>> {
  if (carSpent() >= CAR_BUDGET) throw new Error(`car budget reached: $${carSpent().toFixed(2)}`);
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
const cmd = args[0];
const cars = JSON.parse(readFileSync(join(root, "data/cars.json"), "utf8")).cars as {
  id: string;
  name: string;
  kind: string;
  line: string;
  zones: string[];
}[];
const dir = (id: string) => {
  const d = join(root, "assets/cars", id);
  mkdirSync(d, { recursive: true });
  return d;
};

const CONCEPT = (c: (typeof cars)[number], note: string) =>
  `This image is a 2x2 reference sheet of a blocky greybox of a car body, "${c.name}", a ${c.kind}: ${c.line} ` +
  "Top left: three-quarter front view. Top right: left side view (orthographic). Bottom left: front view " +
  "(orthographic). Bottom right: back view (orthographic). " +
  "Redraw it as a polished, finished video-game car model sheet with exactly the same 2x2 layout, the same four " +
  "camera views, the same framing and scale in each cell, and the same overall proportions, silhouette, parts and " +
  "part placement as the greybox; refine every block into smooth, believable, detailed bodywork. Style: the " +
  "futuristic arcade cars of San Francisco Rush 2049 (late 1990s Atari Games): chunky, exaggerated, a little " +
  "toy-like, bold sculpted panels, big intakes, vents, fins, turbines, glowing thrusters, realistic-but-stylized " +
  "materials, clean modern 3D render. " +
  "IMPORTANT, the car body only: NO wheels and NO tyres anywhere; every wheel arch / wheel position stays an empty " +
  "dark opening exactly where the greybox has it (the wheels are separate game objects added later). " +
  "IMPORTANT, paint: the painted bodywork uses exactly three flat solid paint colours placed exactly where the " +
  "greybox has them: pure red (#E00000), pure green (#00C000) and pure blue (#0030E0), glossy but evenly lit, no " +
  "gradients, no stripes or decals beyond those zones. Everything else is unpainted: dark smoked glass, gunmetal " +
  "grey and black mechanical parts, chrome, white / pale yellow lamps (tail lamps too: never red or green), cyan " +
  "glow. No other colours. No text, no numbers, no logos, no badges, no license plates. " +
  "Pure flat white background, soft even studio lighting, no shadows, no floor, no reflections, no labels, no " +
  "borders or grid lines between the cells. " +
  note;

async function concept(id: string): Promise<void> {
  const c = cars.find((x) => x.id === id)!;
  const d = dir(id);
  const out = join(d, `${opt("out", "concept")}.png`);
  const data = await run(NB, {
    prompt: CONCEPT(c, opt("note", "")!),
    image_urls: [uri(join(d, "grey.jpg"))],
    resolution: "2K",
    aspect_ratio: "1:1",
    output_format: "png",
    thinking_level: "minimal",
  });
  await save(data.images[0].url, out);
  log(NB, "2K", data.usage?.cost ?? 0.1, `${id} concept sheet`);
  console.log(out);
}

async function mesh(id: string): Promise<void> {
  const d = dir(id);
  const src = join(d, `${opt("from", "concept")}.png`);
  // cells: TL 3/4, TR left side, BL front, BR back; Tripo wants [front, left, back, right]
  const cell = (g: string, f: string, flip = false) =>
    magick(
      src,
      "-gravity",
      g,
      "-crop",
      "50%x50%+0+0",
      "+repage",
      ...(flip ? ["-flop"] : []),
      "-resize",
      "1024x1024",
      join(d, f),
    );
  cell("SouthWest", "v_front.png");
  cell("NorthEast", "v_left.png");
  cell("SouthEast", "v_back.png");
  cell("NorthEast", "v_right.png", true);
  const order = (opt("order", "front,left,back,right") as string).split(",");
  const input: Record<string, unknown> = {
    image_urls: order.map((v) => uri(join(d, `v_${v}.png`))),
    face_limit: Number(opt("faces", "40000")),
    texture: true,
    pbr: false,
    texture_quality: opt("tex", "standard"),
    geometry_quality: opt("geo", "standard"),
    texture_alignment: "original_image",
  };
  if (opt("seed")) input.model_seed = Number(opt("seed"));
  const data = await run(TRIPO, input);
  const url = data.model_mesh?.url ?? data.model_urls?.glb?.url ?? data.model_urls?.pbr_model?.url;
  const out = join(d, `${opt("name", "tripo")}.glb`);
  await save(url, out);
  if (data.rendered_image?.url) await save(data.rendered_image.url, join(d, `${opt("name", "tripo")}_preview.png`));
  const cost = TRIPO_COST + (opt("tex") === "detailed" ? 0.1 : 0) + (opt("geo") === "detailed" ? 0.15 : 0);
  log(
    TRIPO,
    `${opt("tex", "standard")} tex, ${opt("geo", "standard")} geo`,
    data.usage?.cost ?? cost,
    `${id} body mesh`,
  );
  console.log(out);
}

async function sheet(name: string): Promise<void> {
  const refs = args.flatMap((a, i) => (args[i - 1] === "--ref" ? [a] : []));
  const data = await run(refs.length ? NB : "google/nano-banana-3", {
    prompt: readFileSync(opt("prompt")!, "utf8"),
    ...(refs.length ? { image_urls: refs.map(uri) } : {}),
    resolution: opt("res", "2K"),
    aspect_ratio: opt("aspect", "1:1"),
    output_format: "png",
    thinking_level: "minimal",
  });
  const out = join(root, "assets/cars", `${name}.png`);
  await save(data.images[0].url, out);
  log(refs.length ? NB : "google/nano-banana-3", opt("res", "2K")!, data.usage?.cost ?? 0.1, `${name} sheet`);
  console.log(out);
}

if (cmd === "grey") {
  const ids = args.slice(1);
  const tmp = "/tmp/opencode/cars";
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/car_greybox.py"), "--", tmp, ...ids], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (const c of cars.filter((x) => !ids.length || ids.includes(x.id))) {
    const t = join(tmp, c.id);
    magick(
      "montage",
      ...["q34", "side", "front", "back"].map((v) => join(t, `grey_${v}.png`)),
      "-tile",
      "2x2",
      "-geometry",
      "768x768+0+0",
      "-quality",
      "92",
      join(dir(c.id), "grey.jpg"),
    );
  }
} else if (cmd === "concept") await concept(args[1]);
else if (cmd === "mesh") await mesh(args[1]);
else if (cmd === "sheet") await sheet(args[1]);
else if (cmd === "spent") console.log(`cars $${carSpent().toFixed(2)} of $${CAR_BUDGET}`);
else throw new Error("usage: cargen grey|concept|mesh|sheet|spent");
