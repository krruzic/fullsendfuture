// Screenshots of every front-end screen (title, main, options, credits, setup, car select, countdown, loading,
// battle, pause, results) at 1080p and 4K into runs/ui/<size>/, plus a contact sheet per size. Four fake Xbox pads
// are plugged in (navigator.getGamepads) so the car select shows four players. Dev server on :5230.
// Every screen also gets the layout check (tools/uilayout.ts: wrapping, truncated / clipped / off-screen text, text
// painted over, overlapping blocks); the issues go to runs/<out>/<size>/layout.json and the console, and the run
// exits 1 when there are any. STRESS=1 puts the longest names in (10-letter tags, a long arena name, long rule
// names) to find what breaks first.
// Usage: node --experimental-transform-types tools/uishots.ts [1080|4k|all|sweep|<size>,<size>] [screen...]
//   sizes: 720 1080 1440 4k uw (3440x1440) 1610 (1920x1200), phones p844 p915 p667; all = 1080 + 4k; sweep = the six
//   desktop sizes. UIOUT=ui2: runs/ui2/
//   NOSHOT=1: layout check only (no screenshots). PADID=<gamepad id>: the fake pads' id (e.g. a Switch Pro:
//   "Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)"), to see the hints that family gets. MANUALCAR=<id>:
//   P4's car in the car select shot (P1 and P4 have manual gearboxes there: the shift hint under the car name).
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { LAYOUT_CHECK, type LayoutIssue } from "./uilayout.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const which = process.argv[2] ?? "all";
const only = process.argv.slice(3);
const ALL_SIZES: [string, number, number][] = [
  ["720", 1280, 720],
  ["1080", 1920, 1080],
  ["1440", 2560, 1440],
  ["4k", 3840, 2160],
  ["uw", 3440, 1440],
  ["1610", 1920, 1200],
  // phones in landscape (CSS px; the menus with pads plugged in: tools/mobile.ts drives them by touch)
  ["p844", 844, 390],
  ["p915", 915, 412],
  ["p667", 667, 375],
];
const pickSizes =
  which === "sweep"
    ? ALL_SIZES.map(([n]) => n).filter((n) => !n.startsWith("p"))
    : which === "all"
      ? ["1080", "4k"]
      : which.split(",");
const SIZES = ALL_SIZES.filter(([n]) => pickSizes.includes(n));
const STRESS = !!process.env.STRESS;
const NOSHOT = !!process.env.NOSHOT;
let issueCount = 0;

const PADS = `
  window.__pads = [0, 1, 2, 3].map((i) => ({
    id: ${JSON.stringify(process.env.PADID ?? "Xbox 360 Controller (XInput STANDARD GAMEPAD)")} + " " + i, index: i, connected: true, mapping: "standard",
    axes: [0, 0, 0, 0], timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
  }));
  navigator.getGamepads = () => window.__pads;
`;

async function press(page: Page, pad: number, button: number, axis?: [number, number]): Promise<void> {
  await page.evaluate(
    ([p, b, ax]) => {
      const pads = (
        window as unknown as { __pads: { buttons: { value: number; pressed: boolean }[]; axes: number[] }[] }
      ).__pads;
      if (ax) pads[p].axes[ax[0]] = ax[1];
      else pads[p].buttons[b] = { value: 1, pressed: true };
    },
    [pad, button, axis ?? null] as const,
  );
  await page.waitForTimeout(90);
  await page.evaluate(
    ([p, b]) => {
      const pads = (
        window as unknown as { __pads: { buttons: { value: number; pressed: boolean }[]; axes: number[] }[] }
      ).__pads;
      pads[p].buttons[b] = { value: 0, pressed: false };
      pads[p].axes = [0, 0, 0, 0];
    },
    [pad, button] as const,
  );
  await page.waitForTimeout(90);
}

// the pad's button printed A (positions: south on Xbox, east on a Switch-layout pad)
const NINTENDO = /057e|pro controller|switch/i.test(process.env.PADID ?? "");
const A = NINTENDO ? 1 : 0,
  B = NINTENDO ? 0 : 1;

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
for (const [name, w, hh] of SIZES) {
  const dir = `runs/${process.env.UIOUT ?? "ui"}/${name}`;
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: w, height: hh } });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await page.addInitScript(PADS);
  // other agents edit files while this runs: no HMR reloads mid-run
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?menu=title`);
  await page.waitForFunction(() => (window as unknown as { fe?: { current: string } }).fe?.current === "title", null, {
    timeout: 60000,
  });
  await page.evaluate(() => document.fonts.ready);
  const fe = (code: string) => page.evaluate(`(() => { const fe = window.fe; ${code} })()`);
  const report: Record<string, LayoutIssue[]> = {};
  const shot = async (n: string, wait = 600) => {
    await page.waitForTimeout(Math.max(wait, 700));
    if (only.length && !only.includes(n)) return;
    if (!NOSHOT) {
      await page.screenshot({ path: `${dir}/${n}.png` });
      console.log(`${dir}/${n}.png`);
    }
    const issues = (await page.evaluate(LAYOUT_CHECK)) as LayoutIssue[];
    if (issues.length) report[n] = issues;
    issueCount += issues.length;
    for (const i of issues)
      console.log(`  LAYOUT ${name} ${n} ${i.kind}: ${i.what}${i.other ? ` / ${i.other}` : ""} @${i.rect.join(",")}`);
  };
  if (STRESS)
    await fe(`
      for (const a of Object.values(fe.arenaInfo)) a.name = a.name.length < 12 ? a.name + " HEIGHTS" : a.name;
      for (const e of fe.screens.setup.book.entries) e.name = e.name.length < 22 ? e.name + " EXTENDED" : e.name;
      const ids = ["WWWWWWWWWW", "MMMMMMMMMM", "QUEENBEE99", "WOLFGANG W"].map((n, i) => fe.tags.book.add(n, fe.save.players[i]));
      window.__stressTags = ids;
    `);
  await shot("01-title", 5000);
  await press(page, 0, A);
  await shot("02-main", 900);
  await fe(`fe.go("options")`);
  await shot("03-options", 900);
  await fe(`fe.screens.options.flip(2); fe.screens.options.menu.render()`);
  await shot("04-controls", 600);
  await fe(`fe.go("credits")`);
  await shot("05-credits", 2500);
  await fe(`fe.go("records")`);
  await shot("05b-records", 900);
  // every weapon used, more rivals than the panel holds, more tags than the list shows
  await fe(`
    const b = fe.tags.book, r = fe.screens.records;
    const ids = Array.from({ length: 14 }, (_, i) => b.add("RIVAL " + i, fe.save.players[0]));
    const s = b.get(ids[0]).stats;
    Object.assign(s, { matches: 1284, wins: 1017, kills: 12873, deaths: 10412 });
    for (const k of ["pea", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram", "crash", "lava", "ring", "meteor", "bomb", "chain"])
      s.weapons[k] = { kills: 2345, shots: 98765, hits: 34567 };
    for (const id of ids.slice(1)) s.vs[id] = { matches: 1284, wins: 1017, losses: 260, kills: 3210, deaths: 2890 };
    window.__rivals = ids;
    r.build(ids[0]); r.turn(1); r.draw();
  `);
  await shot("05c-records-weapons", 500);
  await fe(`const r = fe.screens.records; r.turn(2); r.draw()`);
  await shot("05d-records-rivals", 500);
  await fe(`for (const id of window.__rivals) fe.tags.book.remove(id); fe.go("online")`);
  await fe(
    `const o = fe.screens.online; o.setStatus("THE HOST RUNS ANOTHER VERSION (261227.1234 VS 261226.0958). REFRESH BOTH"); o.menu.index = 1; o.menu.render()`,
  );
  await shot("05e-online", 900);
  await fe(`fe.screens.online.openPad()`);
  await shot("05f-online-code", 500);
  await fe(`fe.go("setup")`);
  await shot("06-setup", 4500);
  // every arena's card
  for (const id of [
    "melee",
    "tundra",
    "atomic",
    "downtown",
    "plaza",
    "roadkill",
    "dungeon",
    "hirise",
    "station",
    "random",
  ]) {
    await fe(`fe.screens.setup.pickArena("${id}")`);
    await shot(`06-setup-${id}`, 700);
  }
  await fe(`fe.screens.setup.pickArena("stadium")`);
  await press(page, 0, A);
  await shot("06b-rules", 900);
  await fe(`fe.screens.setup.rulebook.show(true)`);
  await shot("07-rulebook", 700);
  await fe(`const r = fe.screens.setup.rulebook; r.tab = "WEAPONS"; r.build()`);
  await shot("07b-weapons", 500);
  await fe(`const r = fe.screens.setup.rulebook; r.tab = "CHAOS"; r.build()`);
  await shot("07c-chaos", 500);
  await fe(`fe.screens.setup.rulebook.show(false); fe.go("cars")`);
  for (const p of [1, 2, 3]) await press(page, p, A);
  // P2 moves to the paint rows and changes colour, P3 readies
  for (let k = 0; k < 5; k++) await press(page, 1, 13);
  await press(page, 1, 15);
  for (let k = 0; k < 11; k++) await press(page, 2, 13);
  await press(page, 2, A);
  if (STRESS)
    await fe(
      `const c = fe.screens.cars; window.__stressTags.forEach((id, i) => { c.tags[i] = id; c.closeTags(i); }); c.cols.forEach((x) => (x.key = ""))`,
    );
  // P1 and P4 on manual gearboxes (the shift buttons show under the car's name)
  await fe(
    `const c = fe.screens.cars; c.state.seats[0].setup.parts.trans = "manual"; c.state.seats[3].setup.parts.trans = "manualpro"; c.state.seats[3].setup.car = "${process.env.MANUALCAR ?? "inferno"}"; c.cols.forEach((x) => (x.key = ""))`,
  );
  await shot("08-cars", 1500);
  for (const p of [0, 1, 2, 3]) {
    await fe(`fe.screens.cars.state.seats[${p}].row = fe.screens.cars.state.rows().length - 1`);
    await press(page, p, A);
  }
  await shot("09-countdown", 1300);
  await page.waitForFunction(() => (window as unknown as { fe: { current: string } }).fe.current === "loading");
  await shot("10-loading", 300);
  await page.waitForFunction(() => (window as unknown as { fe: { current: string } }).fe.current === "match", null, {
    timeout: 30000,
  });
  await shot("11-battle", 2500);
  await fe(`fe.openPause(1)`);
  await shot("12-pause", 600);
  await fe(
    `fe.closePause(); const w = fe.game.world; w.cars.forEach((c, i) => { c.score = [10, 6, 3, 1][i]; c.kills = [11, 7, 4, 2][i]; c.deaths = [3, 6, 9, 7][i]; }); fe.kills.grid = [[0, 5, 4, 2], [4, 0, 2, 1], [2, 1, 1, 1], [0, 1, 1, 0]]; fe.kills.arena = [0, 0, 1, 3]; fe.kills.causes.add("falls"); const m = fe.screens.match; m.fired = [140, 220, 90, 60]; m.hits = [61, 70, 22, 9]; w.over = { team: 0 }; fe.go("results")`,
  );
  await shot("13-results", 2500);
  await page.close();
  writeFileSync(`${dir}/layout.json`, JSON.stringify(report, null, 1));
  if (!only.length && !NOSHOT) {
    const files = execFileSync("ls", [dir])
      .toString()
      .trim()
      .split("\n")
      .filter((f) => /^\d\d-.*\.png$/.test(f));
    execFileSync("montage", [
      ...files.map((f) => `${dir}/${f}`),
      "-tile",
      "4x",
      "-geometry",
      "640x360+4+4",
      "-background",
      "#000",
      `${dir}/sheet.jpg`,
    ]);
    console.log(`${dir}/sheet.jpg`);
  }
}
await browser.close();
console.log(`layout issues: ${issueCount}`);
process.exitCode = issueCount ? 1 : 0;
