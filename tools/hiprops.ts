// HIRISE's generated props through the art pipeline (docs/arenas.md "HIRISE"; the jet's way, tools/jetgen.ts):
// greybox renders at the game's size (tools/blender/hirise_greybox.py) -> one Nano Banana 3 concept sheet per prop
// (front, side, back, three-quarter) -> Tripo H3.5 multiview mesh -> tools/blender/hirise_build.py
// (src/sim/arenas/models/hirise.ts, public/models/arena/hirise.webp).
//   hiprops grey <prop>            greybox renders + assets/env/hirise/<prop>/sheet_grey.jpg
//   hiprops concept <prop>         NB3 edit of the grey sheet -> assets/env/hirise/<prop>/sheet.png
//   hiprops mesh <prop> [--seed n] crop the views, Tripo multiview -> assets/env/hirise/<prop>/tripo.glb
//   hiprops spent
// props: booth | paystation | liftcage | sedan | van. `hiprops` = node --experimental-transform-types --no-warnings
// tools/hiprops.ts. Paid calls are SPEND.md rows "hirise: ..." with a budget stop under the shared cap.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT0 = join(root, "assets/env/hirise");
const JET_BUDGET = 7;
const CAP = 50;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";
const TAG = "hirise:";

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
  console.log(`$${cost.toFixed(4)}  hirise $${spent(TAG).toFixed(2)} of $${JET_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (spent(TAG) + est > JET_BUDGET) throw new Error(`hirise budget: $${spent(TAG).toFixed(2)} spent`);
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
  booth:
    "a car park attendant's ticket booth standing on a low concrete kerb island: a small cabin about 2 m wide, 3 m " +
    "long and 2.7 m tall with windows on all four sides (magenta in the greybox: make them glass lit warm from " +
    "inside, an empty desk and a monitor glow visible), a door on each side toward the back (dark in the greybox), " +
    "a ticket counter ledge under the side windows (red in the greybox), an overhanging flat roof with an " +
    "illuminated light-box sign on top (magenta: a plain glowing white-blue box, NO lettering), and a steel bollard " +
    "at each end of the island (red: yellow and black striped). Paint: off-white enamel panels with a bold blue band " +
    "and yellow / black hazard chevrons on the kerb, chipped and grimy, stainless trims",
  paystation:
    "a car park pay-on-foot machine: a steel cabinet about 0.9 m wide, 0.6 m deep and 1.9 m tall on a small plinth, " +
    "with a glowing screen (magenta in the greybox: a lit blue-white display, NO lettering), a dark recessed panel " +
    "of card and coin slots and a keypad under it, a ticket tray (red in the greybox: brushed steel), and an " +
    "illuminated header box on top (magenta: glowing blue, NO lettering). Paint: parking blue cabinet, brushed " +
    "stainless front, yellow hazard edge strips, scuffed",
  sedan:
    "a parked four-door saloon car of the near future (a made-up model, no badges): a low three-box body about 4.5 m " +
    "long with a sloping bonnet and boot, a glasshouse with dark tinted windows (dark in the greybox), four wheels " +
    "with alloy rims, unlit headlights (magenta in the greybox: clear glass lamps, off) and unlit red tail lights " +
    "(yellow in the greybox). Paint: plain glossy WHITE body (it is tinted to other colours in the game), black " +
    "trim, a little road dirt along the sills",
  van:
    "a parked compact SUV / people carrier of the near future (a made-up model, no badges): a tall one-box body about " +
    "4.4 m long with a short bonnet, an upright tailgate, roof rails, dark tinted windows (dark in the greybox), " +
    "four chunky wheels, unlit headlights (magenta in the greybox: clear glass lamps, off) and unlit red tail lights " +
    "(yellow in the greybox). Paint: plain glossy WHITE body (it is tinted to other colours in the game), black " +
    "plastic arches and bumpers, a little road dirt along the sills",
  liftcage:
    "the open steel cage of a car park's vehicle lift: a 10 m square steel deck of diamond plate with yellow and " +
    "black hazard stripes along its two open edges (red in the greybox), a heavy post at each corner carrying a " +
    "square overhead frame with one cross beam, strip lights under the frame (magenta in the greybox: glowing " +
    "white tube lights), and on the two closed sides a low solid kerb rail (red: yellow painted steel) with a " +
    "tubular guard rail above it; the other two sides are open so cars drive straight through. Galvanised and " +
    "yellow painted steel, bolted gusset plates, greasy guide shoes on the posts, worn and oily",
};

const CONCEPT = (what: string) =>
  `This image is a reference sheet of one blocky greybox model of ${what.split(":")[0]}, shown in a 2 x 2 grid: top ` +
  "left the orthographic front view, top right the orthographic side view, bottom left the orthographic back view, " +
  "bottom right a three-quarter perspective view. It is a set piece of an arcade car-combat game's car park arena " +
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
  console.log(`hirise $${spent(TAG).toFixed(2)} of $${JET_BUDGET}; fal $${spent().toFixed(2)} of $${CAP}`);
else if (!PROPS[prop]) throw new Error("usage: hiprops grey|concept|mesh <booth|paystation|liftcage> | spent");
else if (cmd === "grey") {
  mkdirSync(OUT, { recursive: true });
  const tmp = `/tmp/opencode/hgrey_${prop}`;
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/hirise_greybox.py"), "--", prop, tmp], {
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
} else throw new Error("usage: hiprops grey|concept|mesh <prop> | spent");
