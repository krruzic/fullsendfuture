// Generated models for the special skins' extras that code does badly (animals, figures): a turnaround sheet from Nano
// Banana 3 (pnpm fal) -> its four views -> Tripo H3.5 multiview -> assets/props/<name>/tripo.glb, which
// tools/blender/skin_props.py trims, places and packs into a skin's atlas.
//   node --experimental-transform-types tools/skingen.ts <cat|gnome|dragon>...
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const opt = "liveries4:";
const root = new URL("..", import.meta.url).pathname;
const WHAT: Record<string, string> = {
  cat:
    "a fat, blissfully sleeping ginger tabby cat curled up in a tight round ball like a doughnut: its head resting on " +
    "its front paws, eyes closed in two happy curved lines, small pink nose, clear cream muzzle with little cheeks, " +
    "two upright triangular ears with pink insides, both front paws tucked under the chin, haunch rounded, the thick " +
    "striped tail wrapped all the way round the body so its cream tip lies beside the nose; rich orange fur with bold " +
    "darker rust tabby stripes on back, haunch, head and tail, cream chin, chest, paws and tail tip; soft sculpted " +
    "fur tufts, low and wide (about twice as wide as it is tall)",
  gnome:
    "a glossy painted garden gnome on police lookout duty: chubby body in a royal blue double-breasted police coat with " +
    "gold buttons, a broad black belt with a gold buckle, tall pointed bright red hat with its tip flopped over and a " +
    "gold sheriff's star badge on the front, a big round pink nose and rosy cheeks, a long full wavy white beard and " +
    "moustache, black boots; both mittened hands hold large black binoculars up in front of his eyes; standing on a " +
    "small round grey stone base; thick simple shapes like a ceramic figurine, about twice as tall as wide",
  skull:
    "the fossil skull of a tyrannosaur-like dinosaur for a museum: long deep snout, open jaws with two rows of big curved " +
    "teeth, large eye sockets and openings, separate lower jaw attached; weathered warm ivory and tan bone with fine cracks, " +
    "darker brown in the hollows, chunky clear forms, a flat cut at the back of the neck",
  hen:
    "a plump, dozing russet-brown hen sitting deep in a round nest of golden straw on a small piece of old burlap: red " +
    "comb and wattles, small orange beak, one eye half open and grumpy, layered sculpted feathers, one cream egg peeping " +
    "out beside her, straw stalks sticking out; low and wide, thick simple forms",
  comet:
    "a plush toy of a tiny round fluffy sky-blue comet creature: ball-shaped soft body with little cat-like ear tufts, big " +
    "shiny dark blue embroidered eyes, tiny smiling mouth, pink blush cheeks, four stubby paws, a swept-back tail of " +
    "layered plush flames fading from aqua to pale yellow and lavender, visible seams and short fur, sitting upright",
  pigeon:
    "a plump, scruffy, suspicious city pigeon standing upright: grey-blue feathers, green and violet shimmer on the neck, " +
    "two dark wing bars, pink feet, orange beak, head turned slightly; it wears a tiny hat folded from crumpled silver " +
    "tinfoil and one eye is a small round black camera lens with a red light; thick simple sculpted feather shapes",
  dragon:
    "a carved wooden Viking longship figurehead: a fierce dragon's head on a tall arched neck, the neck rising from a " +
    "wide flat-cut base, curving up and then forward so the head looks straight ahead; open jaws with a row of ivory " +
    "fangs and a curled red tongue, flared nostrils, heavy carved golden brow ridges over big round yellow eyes with " +
    "slit pupils, two back-swept ivory horns, small pointed ears, a crest of carved red and gold spikes all down the " +
    "back of the neck; neck carved with rows of overlapping scales in honey-brown oak with worn red and gold paint and " +
    "a band of Norse knotwork near the base; chunky, crisp chisel-cut forms",
};
const PROMPT = (w: string) =>
  `A turnaround reference sheet for a 3D modeller of ONE object: ${w}. Four views of exactly the same object in a 2 x 2 ` +
  "grid, all at the same scale, centred in their cells and seen from the same slightly raised camera (15 degrees): top " +
  "left the front view, top right the view of its left side (camera moved 90 degrees), bottom left the back view, bottom " +
  "right the view of its right side. The four views must agree in every detail. Style: polished stylised-realistic " +
  "video-game asset, rich clean hand-painted materials, crisp readable forms. Plain flat white background, soft even " +
  "studio light, no shadows on the ground, no floor, no text, no labels, no borders or lines between the cells.";
const env = readFileSync(join(homedir(), "Projects/grudge/.env"), "utf8");
const key = process.env.FAL_KEY ?? /^\s*FAL_KEY\s*=\s*["']?([^"'\n]+)/m.exec(env)![1].trim();
const auth = { Authorization: `Key ${key}` };
const TRIPO = "tripo3d/h3.5/multiview-to-3d";

async function make(name: string): Promise<void> {
  const dir = join(root, "assets/props", name);
  mkdirSync(dir, { recursive: true });
  const at = (f: string) => join(dir, f);
  writeFileSync(at("prompt.txt"), PROMPT(WHAT[name]));
  execFileSync(
    "node",
    ["--experimental-transform-types", "--no-warnings", join(root, "tools/fal.ts"), at("sheet.png")].concat([
      "--prompt",
      at("prompt.txt"),
      "--res",
      "2K",
      "--purpose",
      `${opt} ${name} turnaround`,
    ]),
    { stdio: "inherit" },
  );
  const views = ["front", "left", "back", "right"].map((v, i) => {
    const crop = `1024x1024+${(i % 2) * 1024}+${Math.floor(i / 2) * 1024}`;
    execFileSync("magick", [at("sheet.png"), "-resize", "2048x2048!", "-crop", crop, "+repage", at(`v_${v}.png`)]);
    return `data:image/png;base64,${readFileSync(at(`v_${v}.png`)).toString("base64")}`;
  });
  const sub = await fetch(`https://queue.fal.run/${TRIPO}`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      image_urls: views,
      face_limit: 20000,
      texture: true,
      pbr: false,
      texture_quality: "standard",
      texture_alignment: "original_image",
    }),
  });
  if (!sub.ok) throw new Error(`submit ${sub.status}: ${(await sub.text()).slice(0, 300)}`);
  const { status_url, response_url } = (await sub.json()) as { status_url: string; response_url: string };
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    const st = (await (await fetch(status_url, { headers: auth })).json()) as { status: string };
    if (st.status === "COMPLETED") break;
    if (!["IN_QUEUE", "IN_PROGRESS"].includes(st.status)) throw new Error(JSON.stringify(st).slice(0, 300));
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await (await fetch(response_url, { headers: auth })).json()) as any;
  const url = data.model_mesh?.url ?? data.model_urls?.glb?.url ?? data.model_urls?.pbr_model?.url;
  writeFileSync(at("tripo.glb"), Buffer.from(await (await fetch(url)).arrayBuffer()));
  const cost = (data.usage?.cost ?? 0.4).toFixed(4);
  appendFileSync(
    join(root, "SPEND.md"),
    `| ${new Date().toISOString().slice(0, 16)} | ${TRIPO} | standard tex | $${cost} | ${opt} ${name} mesh |\n`,
  );
  console.log(name, `$${cost}`);
}
const done = await Promise.allSettled(process.argv.slice(2).map(make));
for (const d of done) if (d.status === "rejected") console.log("failed:", d.reason);
