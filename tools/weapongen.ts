// Weapon and power-up model generation (docs/weapons.md): greybox rows -> Nano Banana 3 concept sheets (3 items a
// sheet, 4 views each) -> Tripo H3.5 multiview meshes -> tools/blender/weapon_build.py.
//   weapongen grey [--sheet n]        greybox renders (Blender) + sheets, assets/weapons/sheet_<n>_grey.jpg
//   weapongen concept <n> [--note ""] NB3 edit of grey sheet n (0-4) -> assets/weapons/sheet_<n>.png
//   weapongen mesh <item> [--seed n]  crop its row's views, Tripo multiview -> assets/weapons/<item>/tripo.glb
//   weapongen spent
// `weapongen` = node --experimental-transform-types --no-warnings tools/weapongen.ts. Paid calls are SPEND.md rows
// "weapon: ..." with a budget stop for this task (WEAPON_BUDGET). FAL_KEY from ../grudge/.env, never printed.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const OUT = join(root, "assets/weapons");
const WEAPON_BUDGET = 9;
/** tools/fal.ts's cap on everything in SPEND.md (shared with the other agents). */
const TOTAL_CAP = 64;
const NB = "google/nano-banana-3/edit";
const TRIPO = "tripo3d/h3.5/multiview-to-3d";

/** Rows of each sheet and what each item is. */
export const SHEETS = [
  ["pea", "ram", "gatling"],
  ["grenade", "missile", "sonic"],
  ["mine", "plasma", "rocket"],
  ["repair", "shield", "invis"],
  // weapons 2: the remodelled pea shooter, the dropped land mine, a twin-barrel pea for comparison
  ["pea", "landmine", "pea2"],
  // weapons 3: the RPG through the pipeline (was procedural), three takes
  ["rocket", "rocket2", "rocket3"],
  // weapons 5: the repair spanner through the pipeline (was procedural), three takes
  ["repair", "repair2", "repair3"],
  // the mine dropper on the rear bumper, three takes (was a dispenser on the roof, sheet 2)
  ["mine", "mine2", "mine3"],
];
const WHAT: Record<string, string> = {
  pea:
    "the default 'pea shooter': a compact stylish blaster, a rounded capsule-shaped receiver on a low turret ring, " +
    "a glowing energy cell showing through a slot on top and out of the back, two small glowing side cells in " +
    "clamps, a short stubby barrel with cooling rings ending in a flared glowing muzzle bell",
  pea2: "an alternative pea shooter: a compact twin-barrel blaster with a glowing energy cell on top",
  landmine:
    "a land mine lying on the ground (not a roof weapon, no mount): a squat round gunmetal puck with a low domed " +
    "top, a red ring round the shoulder, a glowing lamp on the very top, three small trigger prongs, bolts round " +
    "the rim, a yellow and black hazard band round the side wall and six sharp chrome spikes sticking out sideways " +
    "from the side wall; menacing and readable",
  ram: "a battering ram: a hydraulic ram on twin rails driving a heavy armoured ram head studded with blunt spikes, pointing forward",
  gatling: "a six-barrel rotary gatling gun with a chunky receiver and an ammo box on its left side",
  grenade:
    "a grenade launcher: a big revolving drum magazine held between two side plates, a short fat barrel with a muzzle brake",
  missile:
    "a guided missile pod: an open tray holding three white guided missiles side by side, noses forward, tail fins",
  sonic:
    "a sonic blaster: a tilted parabolic dish emitter on a short mast, a thin antenna with a glowing emitter ball at its focus",
  mine:
    "an EMPTY land mine dropper that bolts to a car's REAR BUMPER (not a roof weapon): a wide back plate with crisp " +
    "diagonal yellow and black hazard stripes in a riveted gunmetal frame, leaning back; in front of it an open " +
    "magazine channel between two thick side walls with guide rails, empty (no mine in it, no discs, nothing round); " +
    "a hydraulic cylinder on each side wall; at the foot a shaft with two steel claws that hook upwards (the release " +
    "gate); two short square arms at the back that bolt to the bumper",
  mine2: "the same empty bumper mine dropper, a second take: heavier armour, more bolts, worn chipped paint",
  mine3: "the same empty bumper mine dropper, a third take: cleaner, crisp machined detail",
  plasma:
    "a plasma cannon: a barrel wrapped in thick ribbed energy coils, two glowing capacitor cells on a block behind",
  rocket:
    "a military-futuristic RPG rocket launcher on a roof post: a long launch tube on a yoke with trunnion caps, a " +
    "flared muzzle with the rocket's warhead poking out of the front, a rear exhaust venturi with a faint ember deep " +
    "inside, two pistol grips under the tube, a boxy sight with a small lens on the right, two spare rockets clamped " +
    "along the left side, a top rail; gunmetal hardware with worn red panels on the tube and yoke, scuffed edges, " +
    "chunky and readable from behind",
  rocket2:
    "the same RPG rocket launcher, a second take: heavier armour plates on the tube, worn gunmetal with red panels",
  rocket3: "the same RPG rocket launcher, a third take: sleeker, fewer plates, crisp machined detail",
  repair:
    "a power-up icon: a big chunky double-ended spanner / wrench (repair), floating, no base: forged chrome steel " +
    "with red painted grip panels and a glowing magenta stripe in the handle, bevelled machined edges",
  repair2: "the same repair spanner, a second take: heavier, worn",
  repair3: "the same repair spanner, a third take: sleeker, crisp machined detail",
  shield: "a power-up icon: a heraldic shield emblem with a raised rim, floating, no base",
  invis: "a power-up icon: a stylized eye (invisibility) with lashes, floating, no base",
};
const ASYM = new Set(["gatling"]);

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = [join(root, "../grudge/.env"), join(homedir(), "Projects/grudge/.env")].find((f) => existsSync(f));
  for (const line of env ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}

function weaponSpent(): number {
  let t = 0;
  for (const line of existsSync(SPEND) ? readFileSync(SPEND, "utf8").split("\n") : []) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \| weapon: /);
    if (m) t += Number(m[1]);
  }
  return t;
}

function totalSpent(): number {
  let t = 0;
  for (const line of existsSync(SPEND) ? readFileSync(SPEND, "utf8").split("\n") : []) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \|/);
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
    `| ${new Date().toISOString().slice(0, 16)} | ${model} | ${res} | $${cost.toFixed(4)} | weapon: ${purpose} |\n`,
  );
  console.log(`$${cost.toFixed(4)}  weapons total $${weaponSpent().toFixed(2)} of $${WEAPON_BUDGET}`);
}

async function run(model: string, input: Record<string, unknown>, est: number): Promise<Record<string, any>> {
  if (weaponSpent() + est > WEAPON_BUDGET) throw new Error(`weapon budget: $${weaponSpent().toFixed(2)} spent`);
  if (totalSpent() + est > TOTAL_CAP) throw new Error(`fal cap: $${totalSpent().toFixed(2)} of $${TOTAL_CAP} spent`);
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
mkdirSync(OUT, { recursive: true });

const BUMPER = (items: string[]) => items[0].startsWith("mine");
const CONCEPT = (items: string[], note: string) =>
  `This image is a reference sheet of three blocky greybox models of ${BUMPER(items) ? "a rear-bumper-mounted" : "roof-mounted"} vehicle ` +
  "weapons / pickups for a futuristic arcade car-combat game, one item per row, each row showing the same item from " +
  `four cameras: column 1 three-quarter ${BUMPER(items) ? "back" : "front"} view, column 2 left side view (orthographic, the front points left), column 3 ` +
  "front view (orthographic), column 4 back view (orthographic). " +
  items.map((it, i) => `Row ${i + 1}: ${WHAT[it]}.`).join(" ") +
  " Redraw it as a polished, finished video-game asset sheet with exactly the same 3 x 4 grid layout, the same " +
  "camera views, framing and scale in every cell, and the same overall proportions, silhouette, parts and part " +
  "placement as each greybox; refine every block into chunky, believable, detailed hard-surface machinery (panel " +
  "lines, bolts, vents, hydraulic lines, small greebles) that still reads at a tiny size. Style: the weapons of San " +
  "Francisco Rush 2049's battle mode (late 1990s Atari Games): chunky, exaggerated, a little toy-like, " +
  "realistic-but-stylized materials, clean modern 3D render. " +
  "IMPORTANT, colours: the painted panels use exactly one flat solid paint colour placed where the greybox has red: " +
  "pure red (#E00000), glossy but evenly lit, no gradients. Every glowing part sits exactly where the greybox has " +
  "magenta and is pure bright glowing magenta (#FF00FF). Everything else is unpainted: gunmetal grey, black, " +
  "chrome, white (missile bodies and spare rockets). No other colours. No text, no numbers, no logos, no hazard stripes (except " +
  "where the greybox has a yellow band). " +
  "Pure flat white background, soft even studio lighting, no shadows, no floor, no labels, no borders or grid " +
  "lines between the cells. " +
  note;

const sheetCell = (n: number, row: number, col: number, f: string, flip = false) =>
  magick(
    join(OUT, `${opt("from", `sheet_${n}`)}.png`),
    "-resize",
    `${CELL * 4}x${CELL * 3}!`,
    "-crop",
    `${CELL}x${CELL}+${col * CELL}+${row * CELL}`,
    "+repage",
    ...(flip ? ["-flop"] : []),
    f,
  );

const cmd = args[0];
if (cmd === "grey") {
  const tmp = "/tmp/opencode/wgrey";
  const only = opt("sheet");
  const sheets = only ? [Number(only)] : SHEETS.map((_, n) => n);
  const items = sheets.flatMap((n) => SHEETS[n]);
  execFileSync("blender", ["-b", "--python", join(root, "tools/blender/weapon_greybox.py"), "--", tmp, ...items], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  sheets.forEach((n) => {
    const items = SHEETS[n];
    magick(
      "montage",
      ...items.flatMap((it) => VIEWS.map((v) => join(tmp, it, `grey_${v}.png`))),
      "-tile",
      "4x3",
      "-geometry",
      `${CELL}x${CELL}+0+0`,
      "-quality",
      "92",
      join(OUT, `sheet_${n}_grey.jpg`),
    );
  });
} else if (cmd === "concept") {
  const n = Number(args[1]);
  const data = await run(
    NB,
    {
      prompt: CONCEPT(SHEETS[n], opt("note", "")!),
      image_urls: [uri(join(OUT, `sheet_${n}_grey.jpg`))],
      resolution: opt("res", "4K"),
      aspect_ratio: "4:3",
      output_format: "png",
      thinking_level: "minimal",
    },
    0.2,
  );
  const out = join(OUT, `${opt("out", `sheet_${n}`)}.png`);
  await save(data.images[0].url, out);
  log(NB, opt("res", "4K")!, data.usage?.cost ?? 0.15, `concept sheet ${n} (${SHEETS[n].join(", ")})`);
  console.log(out);
} else if (cmd === "mesh") {
  const it = args[1];
  const n = Math.max(...SHEETS.map((s, i) => (s.includes(it) ? i : -1)));
  const row = SHEETS[n].indexOf(it);
  const d = join(OUT, it);
  mkdirSync(d, { recursive: true });
  sheetCell(n, row, 2, join(d, "v_front.png"));
  sheetCell(n, row, 1, join(d, "v_left.png"));
  sheetCell(n, row, 3, join(d, "v_back.png"));
  sheetCell(n, row, 1, join(d, "v_right.png"), true);
  const views = ASYM.has(it) ? ["front", "left", "back"] : ["front", "left", "back", "right"];
  const input: Record<string, unknown> = {
    image_urls: views.map((v) => uri(join(d, `v_${v}.png`))),
    face_limit: Number(opt("faces", "20000")),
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
} else if (cmd === "spent") console.log(`weapons $${weaponSpent().toFixed(2)} of $${WEAPON_BUDGET}`);
else throw new Error("usage: weapongen grey|concept|mesh|spent");
