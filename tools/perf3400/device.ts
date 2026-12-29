// The owner's test machine (an APU: Ryzen 5 3400G, Vega 11) as the perf rig sees it: how to reach it, its lock, its
// builds, Chromium on its own display, and Chromium's debugging port from here (docs/perf-rig.md).
// Where it is stays out of the repository (it is public): RB_PERF_HOST=user@address and RB_PERF_KEY=file, or the
// `host:` and `key:` lines of docs/perf.local.md (git-ignored; this worktree's or the main tree's).
import { type ChildProcess, execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HERE = join(ROOT, "tools/perf3400");
const CACHE = join(homedir(), ".cache/rushbattle/perf3400");
/** On the device, in its home. */
const DIR = ".rbperf";
const SERVE = 8791,
  DEBUG = 9333;

const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const MAIN = dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"));

function where(): { host: string; key: string } {
  const file = [ROOT, MAIN].map((d) => join(d, "docs/perf.local.md")).find((f) => existsSync(f));
  const text = file ? readFileSync(file, "utf8") : "";
  const line = (k: string) => new RegExp(`^${k}:\\s*(\\S+)`, "m").exec(text)?.[1] ?? "";
  const host = process.env.RB_PERF_HOST ?? line("host");
  if (!host) throw new Error("no test machine: RB_PERF_HOST=user@address, or `host:` in docs/perf.local.md");
  return { host, key: (process.env.RB_PERF_KEY ?? line("key")).replace(/^~/, homedir()) };
}
const { host, key } = where();
const SSH = [
  ...(key ? ["-i", key] : []),
  ...["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15"],
  ...["-o", "ControlMaster=auto", "-o", `ControlPath=${join(tmpdir(), "rbperf-%C")}`, "-o", "ControlPersist=60"],
];

export function sh(cmd: string, timeout = 60000): Promise<string> {
  return new Promise((ok, no) =>
    execFile("ssh", [...SSH, host, cmd], { timeout, maxBuffer: 1 << 26 }, (e, out, err) =>
      e ? no(new Error(`on the device: ${cmd.slice(0, 120)}: ${err || e.message}`)) : ok(out),
    ),
  );
}

// ── the lock ──

/** Waits for the device and holds it until release() or the end of this process (the connection is the lock). */
export async function lock(who: string, say: (s: string) => void): Promise<() => void> {
  const name = who.replace(/[^\w .:=,@/-]/g, "").slice(0, 100);
  // (a connection of its own: a shared one would outlive us)
  const c = spawn(
    "ssh",
    [
      ...SSH.map((a) => (a.startsWith("ControlMaster") ? "ControlMaster=no" : a)).map((a) =>
        a.startsWith("ControlPath") ? "ControlPath=none" : a,
      ),
      host,
      `cd ${DIR} && f=wait/$(date +%s%N) && echo '${name}' > $f && trap 'rm -f '$f EXIT && ` +
        `(echo "holder: $(cat holder 2>/dev/null)"; exec 9>lock; flock 9; rm -f $f; echo '${name}, since '$(date +%H:%M) > holder; echo GOT; cat >/dev/null; rm -f holder)`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  await new Promise<void>((ok, no) => {
    let seen = "";
    const note = setTimeout(() => say(`waiting for the device (${seen.trim() || "?"})`), 3000);
    c.stdout!.on("data", (d: Buffer) => {
      seen += String(d);
      if (/^GOT$/m.test(seen)) {
        clearTimeout(note);
        ok();
      }
    });
    c.on("exit", () => no(new Error("the connection to the device ended")));
  });
  c.removeAllListeners("exit");
  return () => void c.stdin!.end();
}

export async function status(): Promise<string> {
  return sh(
    `cd ${DIR} 2>/dev/null && (flock -n lock true && echo "the device is free" || echo "held by: $(cat holder)"; for f in wait/*; do [ -f "$f" ] && echo "waiting: $(cat $f)"; done; true)`,
  );
}

// ── builds ──

/** What to measure, as a git tree: a commit, or a worktree's files as they are now (a path, or a name in
 * ../rushbattle-wt; "." is this one). */
export function treeOf(what: string): { tree: string; name: string } {
  const paths = [what === "." ? ROOT : "", resolve(what), join(dirname(MAIN), "rushbattle-wt", what)];
  const dir = paths.find((p) => p && existsSync(join(p, "package.json")));
  if (!dir) return { tree: git("rev-parse", `${what}^{tree}`), name: git("rev-parse", "--short", `${what}^{commit}`) };
  const index = join(tmpdir(), `rbperf-index-${process.pid}`);
  const g = (...a: string[]) =>
    execFileSync("git", a, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_INDEX_FILE: index } }).trim();
  try {
    g("read-tree", "HEAD");
    g("add", "-A");
    const tree = g("write-tree");
    const clean = tree === g("rev-parse", "HEAD^{tree}");
    return { tree, name: `${g("rev-parse", "--short", "HEAD")}${clean ? "" : "+"}` };
  } finally {
    rmSync(index, { force: true });
  }
}

/** A build's name: a hash of what goes into it (notes, tests and this rig do not). */
function idOf(tree: string): string {
  const list = execFileSync("git", ["ls-tree", "-r", tree], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 });
  const h = createHash("sha1");
  for (const l of list.split("\n")) if (!/\t(docs|test|ref|tools\/(?!lib))/.test(l) && !/\.md$/.test(l)) h.update(l);
  return h.digest("hex").slice(0, 12);
}

/** Builds a tree (cached by its content) and puts it on the device; returns its name there. */
export async function deploy(tree: string, readable: boolean, say: (s: string) => void): Promise<string> {
  const id = idOf(tree) + (readable ? "-readable" : "");
  const out = join(CACHE, id);
  if (!existsSync(join(out, "index.html"))) {
    say(`building ${id}`);
    const src = join(CACHE, `src-${id}-${process.pid}`);
    mkdirSync(src, { recursive: true });
    try {
      execFileSync("sh", ["-c", `git archive ${tree} | tar x -C '${src}'`], { cwd: ROOT });
      execFileSync("ln", ["-s", join(MAIN, "node_modules"), join(src, "node_modules")]);
      execFileSync(
        join(src, "node_modules/.bin/vite"),
        ["build", "--logLevel", "error", ...(readable ? ["--minify", "false"] : [])],
        { cwd: src, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, RB_ALLOW_DRAFT: "1" } },
      );
      rmSync(out, { recursive: true, force: true });
      renameSync(join(src, "dist"), out);
    } finally {
      rmSync(src, { recursive: true, force: true });
    }
  }
  const has = await sh(`cd ${DIR}/builds && ls -t; [ -f ${id}/.whole ] && touch ${id} && echo WHOLE; true`);
  if (!/WHOLE/.test(has)) {
    say(`copying ${id} to the device`);
    const like = has.split("\n").filter((x) => x && x !== id);
    execFileSync("rsync", [
      ...["-a", "--delete", "--exclude=*.br", "--exclude=*.gz", "--exclude=/site", "-e", `ssh ${SSH.join(" ")}`],
      ...like.slice(0, 3).map((x) => `--link-dest=../${x}`),
      `${out}/`,
      `${host}:${DIR}/builds/${id}/`,
    ]);
    // (the newest dozen stay; what they share is on the disk once)
    await sh(`cd ${DIR}/builds && touch ${id}/.whole ${id} && ls -t | tail -n +13 | xargs -r rm -rf`);
  }
  return id;
}

// ── Chromium ──

const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

type Msg = {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: { message: string };
  sessionId?: string;
};

export class Cdp {
  private n = 0;
  private wait = new Map<number, { ok: (r: any) => void; no: (e: Error) => void }>();
  private on: ((m: Msg) => void)[] = [];
  session: string | undefined;
  private ws: WebSocket;
  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as Msg;
      const w = m.id ? this.wait.get(m.id) : undefined;
      if (w) {
        this.wait.delete(m.id!);
        if (m.error) w.no(new Error(m.error.message));
        else w.ok(m.result);
      } else for (const f of this.on) f(m);
    });
    ws.addEventListener("close", () => {
      for (const w of this.wait.values()) w.no(new Error("Chromium has gone"));
      this.wait.clear();
    });
  }
  static open(url: string): Promise<Cdp> {
    return new Promise((ok, no) => {
      const ws = new WebSocket(url);
      ws.addEventListener("open", () => ok(new Cdp(ws)));
      ws.addEventListener("error", () => no(new Error("no answer from Chromium")));
    });
  }
  send(method: string, params: object = {}, session: string | undefined = this.session): Promise<any> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }));
    return new Promise((ok, no) => this.wait.set(id, { ok, no }));
  }
  listen(f: (m: Msg) => void): void {
    this.on.push(f);
  }
  async eval<T>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }
  close(): void {
    this.ws.close();
  }
}

export interface Browser {
  cdp: Cdp;
  /** The page's address for a build. */
  url: (query: string) => string;
  version: string;
  close(): Promise<void>;
}

const UNIT = "rbperf-chromium",
  WEB = "rbperf-serve";

/** Puts the rig's own files on the device, and its screen on. */
export async function ready(): Promise<void> {
  await sh(`mkdir -p ${DIR}/wait ${DIR}/builds`);
  execFileSync("rsync", ["-a", "-e", `ssh ${SSH.join(" ")}`, join(HERE, "on-device/"), `${host}:${DIR}/`]);
  await sh(
    `loginctl unlock-session $(loginctl show-user $USER -p Display --value) 2>/dev/null; ` +
      `gdbus call --session --dest org.gnome.ScreenSaver --object-path /org/gnome/ScreenSaver --method org.gnome.ScreenSaver.SetActive false >/dev/null 2>&1; true`,
  );
}

/** A Chromium window of its own on the device's screen, showing a build. `flags`: beside the owner's defaults. */
export async function launch(build: string, flags: string[]): Promise<Browser> {
  await stop();
  await sh(
    `systemd-run --user --quiet --collect --unit=${WEB} node $HOME/${DIR}/serve.mjs $HOME/${DIR}/builds/${build} ${SERVE}; ` +
      // (as the desktop starts it: the session's own environment, the owner's Chromium, a profile of the rig's)
      `systemd-run --user --quiet --collect --unit=${UNIT} gnome-session-inhibit --inhibit idle:suspend --reason perf ` +
      `chromium --user-data-dir=$HOME/${DIR}/profile --remote-debugging-port=${DEBUG} --remote-allow-origins='*' ` +
      `--no-first-run --no-default-browser-check --disable-session-crashed-bubble --hide-crash-restore-bubble ` +
      `--mute-audio --autoplay-policy=no-user-gesture-required --kiosk ${flags.join(" ")} about:blank`,
  );
  const port = await freePort();
  const tunnel: ChildProcess = spawn(
    "ssh",
    [
      ...(key ? ["-i", key] : []),
      ...["-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-N", "-L", `${port}:127.0.0.1:${DEBUG}`, host],
    ],
    { stdio: "ignore" },
  );
  try {
    let v: { webSocketDebuggerUrl: string; Browser: string } | null = null;
    for (let i = 0; i < 100 && !v; i++) {
      v = await fetch(`http://127.0.0.1:${port}/json/version`)
        .then((r) => r.json() as Promise<typeof v>)
        .catch(() => null);
      if (!v) await new Promise((r) => setTimeout(r, 200));
    }
    const served = await sh(`curl -s http://127.0.0.1:${SERVE}/ | cmp - ${DIR}/builds/${build}/index.html 2>&1; true`);
    if (served.trim()) throw new Error(`another build than ${build} is being served: ${served}`);
    if (!v) throw new Error(`Chromium did not start: ${await sh(`journalctl --user -u ${UNIT} -n 15 --no-pager`)}`);
    const cdp = await Cdp.open(v.webSocketDebuggerUrl.replace(/127\.0\.0\.1:\d+|localhost:\d+/, `127.0.0.1:${port}`));
    let page;
    for (let i = 0; i < 50 && !page; i++) {
      page = (await cdp.send("Target.getTargets")).targetInfos.find((t: { type: string }) => t.type === "page");
      if (!page) await new Promise((r) => setTimeout(r, 100));
    }
    cdp.session = (await cdp.send("Target.attachToTarget", { targetId: page.targetId, flatten: true })).sessionId;
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    return {
      cdp,
      version: v.Browser,
      url: (q) => `http://127.0.0.1:${SERVE}/?${q}`,
      close: async () => {
        await cdp.send("Browser.close", {}, "").catch(() => undefined);
        cdp.close();
        tunnel.kill();
        await stop();
      },
    };
  } catch (e) {
    tunnel.kill();
    await stop();
    throw e;
  }
}

export async function stop(): Promise<void> {
  // (one at a time: systemctl stops none of several when one of them has ended by itself, as Chromium does, and the last
  // build went on being served to the next one's run)
  const end = (u: string) => `systemctl --user stop ${u} 2>/dev/null; systemctl --user reset-failed ${u} 2>/dev/null`;
  await sh(`${end(UNIT)}; ${end(WEB)}; true`);
}

/** CPU seconds of every thread of the rig's Chromium and of the desktop, clocks and temperatures. */
export interface Sample {
  at: number;
  threads: Record<string, number>;
  sclk: number;
  temp: { gpu: number; cpu: number };
  rss: number;
}
export async function sample(): Promise<Sample> {
  return JSON.parse(await sh(`python3 ${DIR}/sample.py`)) as Sample;
}

export function save(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
}
