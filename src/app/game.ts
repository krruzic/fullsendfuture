// The client: builds the World from the URL, the views and the HUD, and runs the frame: poll input -> fixed-tick
// sim steps (FixedLoop) -> events to sound / HUD / effects -> cameras -> render every view -> HUD.
// Dev URL: ?players=1..4 &arena=test &weapon=missile &kills=10 &teams=1 (P1+P3 vs P2+P4) &neg=1 &seed=7
// &cars=vortex,stomper (data/cars.json ids per player) &paint=red-white-gunmetal,... (zones from the palette)
// &livery=flames,none,... &rims=star-gold,... &tyres=1.5 (the big-tyres cheat) &tune (open the tuning panel)
// &perf (perf overlay) &auto (CPU-free attract: cars drive by script, for screenshots).
// The front end (src/ui) builds the same params from its menus: &field=4 (cars in the world when it differs from
// the views) &team=0,1,0,1 (team per car, with &teams=1) &parts=v8.autopro.slicks.light,... (data/parts.json)
// &weapons=gatling,missile,... (pickups left in the arena) &wheels=0 (no wheel loss) &gravity=0.5 (x gravity), and
// drives the loop through the hooks below (mode, onFrame, onPause, onOver, onEvents, autopilot, camera).
// &bots=N (CPU cars in the empty seats, up to 4 cars) &botskill=0..1 &watch (the players' cars drive themselves too;
// without &players=: the front end's WATCH 4 CPU CARS, on the saved settings and any rule given: src/ui/frontend.ts).
// Online (src/app/net.ts): &local=0,2 (the cars this machine shows, one view each; default 0..players-1) &pads=1,0
// (the input seat driving each of them); `net` then steps the world in lockstep instead of the FixedLoop.
// Rules and mutators (src/sim/rules.ts, data/rules.json): &rules=<preset> (chaos, moon, derby, instagib...) and any
// rule id (&ammo=inf &only=rocket &gravity=0.2 &mode=tag &time=3 &meteors=heavy ...); kills, teams, neg, wheels,
// gravity, tyres and weapons are rule ids too.
// Announcer (src/app/announcer): the menus' option; &announcer=full|key|off sets it, &announcer=log is full with the
// commentary log over the battle. A dev URL that skips the menus has no announcer without it.
// Touch (src/app/touch.ts, mobile.ts): &touch puts the on-screen controls up for a mouse, &safe=l,t,r,b pretends
// safe-area insets.
import * as THREE from "three";
import { buildTree } from "../view/cullTree.ts";
import type { Watched } from "../view/cull.ts";
import { FixedLoop } from "@kindling/core";
import { PerfOverlay, RenderStats } from "@kindling/three";
import type { Hearing } from "@kindling/audio";
import { TEST_ARENA } from "../sim/arenas/test.ts";
import { arenaTable } from "../sim/arenas/battle.ts";
import type { ArenaDef } from "../sim/arena.ts";
import { defaultTuning, TUNING, type WeaponKind } from "../sim/tuning.ts";
import { IDLE, World, type Command, type GameEvent } from "../sim/world.ts";
import { buildArenaMesh, fetchArena, type ArenaMesh } from "../view/arenaView.ts";
import { prepareArt } from "../view/art.ts";
import { arenaGeo, prepareArena, prepareFiles } from "../view/arenaPrep.ts";
import { ArenaLighting } from "../view/arenaLights.ts";
import { EdgeMarks } from "../view/edgeMarks.ts";
import { ParkedCars } from "../view/parkedCars.ts";
import { Trees } from "../view/trees.ts";
import { makeBackdrop } from "../view/backdrop.ts";
import { makeBillboards } from "../view/billboards.ts";
import { AMBIENT } from "../view/ambient.ts";
import { makeProps } from "../view/props.ts";
import { makeSurround } from "../view/surround.ts";
import type { Screens } from "../view/stadiumScreen.ts";
import { THEMES } from "../view/themes.ts";
import { ChaseCam } from "../view/camera.ts";
import { flyCeil } from "../view/respawnCam.ts";
import { Past } from "../view/past.ts";
import { Poses, type Pose } from "../view/poses.ts";
import type { Tape } from "../view/tape.ts";
import { dropArenaEnv } from "../view/carPaint.ts";
import { CarViews, loadCarModels } from "../view/cars.ts";
import { LIVERIES, PALETTE, RIM_DESIGNS, useCarTextures, type Paint } from "../view/carModels.ts";
import { isSpecial } from "../view/liveries.ts";
import { skinOf } from "../view/specials.ts";
import { CAR_IDS, carDef } from "../sim/cars.ts";
import { parseParts } from "../sim/parts.ts";
import { botAutopilot } from "../sim/bot.ts";
import { giveMoundNav, giveNav } from "../sim/nav.ts";
import { Warning } from "./warning.ts";
import { parseRules, type Rules } from "../sim/rules.ts";
import { RulesView } from "../view/rulesView.ts";
import { loadProps } from "../view/skinProps.ts";
import { ruleFeats } from "../view/fx/hazards.ts";
import { RulesHud } from "./rulesHud.ts";
import { Fx } from "../view/fx.ts";
import { groundLight } from "../view/fx/wheels.ts";
import { OozeView } from "../view/ooze.ts";
import { TrainView } from "../view/trains.ts";
import { SlideView } from "../view/slideView.ts";
import { RENDER, Renderer, splitRects, type ViewRect } from "../view/renderer.ts";
import { Controls, CONTROLS_HELP } from "./controls.ts";
import { Feel } from "./feel.ts";
import { switcher, type Blow } from "./hitfx.ts";
import { mineSwitcher } from "./mineglow.ts";
import { FpsLine } from "./fps.ts";
import { Hud } from "./hud.ts";
import { Sound } from "./sound.ts";
import { Tuner } from "./tuner.ts";
import type { Announcer, Stage } from "./announcer/announcer.ts";
import type { Mode as AnnouncerMode } from "./announcer/director.ts";
import { isManual } from "../sim/gearbox.ts";
import { Mobile, handheld, touchCapable } from "./mobile.ts";
import { stayAwake } from "./awake.ts";
import { touchDiscs } from "./touchMap.ts";
import { prof } from "../view/prof.ts";
import { seedView, viewSeed } from "../view/rand.ts";
import { QUALITY } from "../ui/setup.ts";
import { dressed, TEX } from "../view/assets.ts";
import { uploadAll, uploadsTo } from "../view/images.ts";
import { loadRounds } from "../view/fx/rounds.ts";
import { settled } from "../view/limit.ts";
import { step } from "../view/loadSteps.ts";
import { DRAWN, drive, rest, stage, strike, TICKS } from "./tryout.ts";
import { Rewind } from "./rewind.ts";
import { worldHash } from "../sim/netcode.ts";
import type { AA } from "../view/post.ts";
import { litTree, relit } from "../view/gfx/lit.ts";
import { splitSides } from "../view/submit.ts";
import { openingsOf } from "../view/openings.ts";
import { GFX, setGfx, type Gfx } from "../view/gfx/settings.ts";
import { fitPasses } from "../view/caps.ts";
import { playLight } from "./recover.ts";
import { Day, DAY_COST, hasDay } from "../view/day/index.ts";
import { daylight, relight } from "../view/day/relight.ts";
import type { DayRule } from "../view/day/plan.ts";

/** A scene of the broadcast over the battle (src/ui/scenes.ts): one full-screen picture in place of the views. */
export interface Scene {
  /** The battle waits for it (the opening). */
  hold: boolean;
  /** How far the arena's own clock (its day, its crowd, its water) is from the battle's, s. */
  lead: number;
  /** An earlier moment of the battle is on: what happens in the real one is not shown. */
  recorded: boolean;
  /** Seconds the picture moves on in `dt`. */
  step(dt: number): number;
  /** Puts a recorded moment in the world's place for this drawing, with what happened in it; `undo` takes it out. */
  dress?(w: World): { events: GameEvent[]; undo: () => void } | null;
  view(poses: readonly Pose[]): { cam: THREE.PerspectiveCamera; car: number };
}

const ARENAS: Record<string, ArenaDef> = arenaTable({ test: TEST_ARENA });
/** Pictures a second on the Stadium's video screens, by quality preset (LOW and MOBILE: the score alone). */
const SCREEN_FEED: Record<string, number> = { medium: 4, high: 6, ultra: 8 };
/** How far the edge lamps' models are drawn, by quality preset. */
const MARK_REACH: Record<string, number> = { mobile: 0.55, low: 0.7, medium: 0.85, ultra: 1.3 };

export class Game {
  params: URLSearchParams;
  players = 1;
  /** Cars in the world (the attract mode runs four cars in one view). */
  field = 1;
  /** match: play; attract: sim + render without the HUD hint; idle: input and onFrame only (menus over it). */
  mode: "match" | "attract" | "idle" = "match";
  /** Set by the front end: per-frame menu update (after input polling), pause / match-over / event hooks. */
  onFrame: ((dt: number) => void) | null = null;
  onPause: ((seat: number) => void) | null = null;
  /** A menu is open over the battle (the pause screen, also while an online battle goes on under it). */
  menuUp: (() => boolean) | null = null;
  onOver: ((world: World) => void) | null = null;
  onEvents: ((world: World, events: readonly GameEvent[]) => void) | null = null;
  /** After every world step, a rejoin's silent replay too (onEvents skips those): only for reading. */
  onStep: ((world: World, events: readonly GameEvent[]) => void) | null = null;
  /** CPU commands per car (attract mode); null falls through to the pad. */
  autopilot: ((world: World, car: number) => Command | null) | null = null;
  /** CPU drivers in the empty seats (?bots=N &botskill=0..1, src/sim/bot.ts). */
  bots: ((world: World, car: number) => Command | null) | null = null;
  /** After each rendered frame (the menus copy the preview out of the canvas). */
  onRendered: (() => void) | null = null;
  /** Online: the cars this machine shows and drives (null: cars 0..players-1) and the input seat of each. */
  local: number[] | null = null;
  pads: number[] | null = null;
  /** Photo mode is up (src/app/photo.ts): it draws, and the battle's own frame does not. The scene stands as it was last
   * drawn; a battle that goes on underneath (online) steps without touching it. */
  photo: { frame(dt: number): void } | null = null;
  /** Every car's command at the last tick. */
  lastCmds: Command[] = [];
  /** Online lockstep (src/app/net.ts): steps the world through step() on its own clock instead of the FixedLoop. */
  net: { update(nowMs: number): void; readonly alpha: number } | null = null;
  /** Replaces the chase cams (menu previews, attract camera). */
  camera: ((dt: number) => { cam: THREE.PerspectiveCamera; rect: ViewRect; car: number }[]) | null = null;
  /** The broadcast's scene on now, and the recording its replays are made from (null: nobody asked for one). */
  scene: Scene | null = null;
  tape: Tape | null = null;
  /** The recorded cars, already between their ticks. */
  private still = new Poses();
  private overDone = false;
  world!: World;
  renderer = new Renderer(document.body);
  controls = new Controls();
  sound = new Sound();
  /** (before `feel`: with reduced motion it stills them as it is made) */
  cams: ChaseCam[] = [];
  /** Rumble, camera kicks and held pictures for what happens to the cars on this screen. */
  readonly feel = new Feel(this, this.controls.rumble);
  hud: Hud;
  rulesHud = new RulesHud();
  rulesView: RulesView | null = null;
  private ooze: OozeView | null = null;
  private trains: TrainView | null = null;
  private slide: SlideView | null = null;
  private slideFog = new THREE.Color();
  /** The match rules from the params (only the given ones; the World fills in the rest). */
  rules: Partial<Rules> = {};
  /** The cars between their last two ticks, for every view (no 60 Hz stepping on faster screens). */
  poses = new Poses();
  carViews!: CarViews;
  fx!: Fx;
  loop!: FixedLoop;
  tuner: Tuner;
  stats: RenderStats | null = null;
  perfEl: PerfOverlay | null = null;
  /** The options' SHOW FPS (src/app/fps.ts). */
  readonly fps = new FpsLine();
  /** Scripted commands per car (window.rb.override), for tests and clips. */
  override: (Command | null)[] = [null, null, null, null];
  paused = false;
  /** Game time a frame, in seconds, whatever the clock says (tools/perf3400.ts: the same frames every run). */
  every: number | null = null;
  /** Clip mode (tools/shots.ts): the page only steps through advance(). */
  clip = false;
  arenaFx: ArenaMesh | null = null;
  /** The marker lamps on open edges. */
  marks: EdgeMarks | null = null;
  /** The Plaza's trees. */
  private trees: Trees | null = null;
  /** The ordinary cars that stand about. */
  private parked: ParkedCars | null = null;
  /** Dressing outside the play space; the Stadium's has `userData.crowd` (src/view/stadium.ts Crowd). */
  props: THREE.Group | null = null;
  lighting: ArenaLighting | null = null;
  /** The hour over this match (src/view/day), where the arena has a day and a night. */
  day: Day | null = null;
  /** Resolves when the arena's textures are on the GPU (tools/shots waits for it). */
  arenaLoaded: Promise<void> = Promise.resolve();
  showHelp = false;
  /** Largest car body texture (px; the LOW / MEDIUM quality presets set it lower; &cartex= in the URL). */
  carTex = Number(new URLSearchParams(location.search).get("cartex")) || 4096;
  private last = performance.now();
  private colors = RENDER.playerColors;
  /** Phones and tablets: fullscreen on the first tap, the wake lock, the "turn your phone" card. */
  mobile = touchCapable() ? new Mobile() : null;
  /** The player's ANTI-ALIASING; null: the quality preset's own. */
  aa: AA | null = null;
  /** The MOBILE quality preset: step the render scale down while the frame rate stays under 45. */
  autoScale = false;
  private slow = { t: 0, n: 0, bad: 0, good: 0, wait: 20, since: 0, up: false };

  constructor(params = new URLSearchParams(location.search)) {
    const T = TUNING;
    this.params = params;
    this.applyParams();
    uploadsTo(this.renderer.gl);
    stayAwake();
    this.hud = new Hud(T, this.colors);
    // (100vh is taller than the screen under a phone browser's toolbar: follow the window, as fit() does)
    if (this.mobile) Object.assign(this.renderer.gl.domElement.style, { width: "100%", height: "100%" });
    this.tuner = new Tuner(T, defaultTuning());
    this.warning.onSound = (car, near) => this.sound.warn(car, near, this.world, this.hearing());
    switcher(this.feel);
    mineSwitcher();
    if (this.params.has("tune")) this.tuner.toggle(true);
    // a dev URL has no options screen: &quality=mobile|low|medium|high|ultra (the perf tools)
    const q = new URLSearchParams(location.search).get("quality");
    if (q) this.setQuality(q);
    else this.setPasses(QUALITY.find((x) => x.id === "high")!);
    this.setAnnouncer(this.announcerAsked ?? "off", false);
    if (this.params.has("perf")) {
      this.stats = new RenderStats(this.renderer.gl);
      prof.on = true;
      this.perfEl = new PerfOverlay(document.body, "rbPerf");
    }
  }

  /** The preset's id. */
  private quality = "high";
  /** The theme's dark level (Theme.under): its top. */
  private under: number | undefined;
  /** The GPU's own texture size limit (the MOBILE preset lowers the renderer's). */
  private maxTex: number | undefined;

  /** A quality preset (src/ui/setup.ts QUALITY; the options screen): render scale, pixel ratio, texture sizes. */
  setQuality(id: string, passes?: Gfx): void {
    const q = QUALITY.find((x) => x.id === id) ?? QUALITY.find((x) => x.id === "high")!;
    this.quality = q.id;
    (this.fx as Fx | undefined)?.setQuality(q.id);
    this.ooze?.setQuality(q.id);
    if (this.world) this.screenFeed();
    AMBIENT.on = q.id !== "mobile" && q.id !== "low";
    this.renderer.scale = q.scale;
    this.setPasses(passes ?? q);
    this.carTex = Number(new URLSearchParams(location.search).get("cartex")) || q.carTex;
    this.autoScale = "auto" in q && q.auto;
    // MOBILE: image and canvas textures over 1024 px (the weapons' 3072 atlas: 50 MB with its mips; the props'
    // atlas, the floor paint, a generated model's albedo) upload at 1024 (three.js resizes anything over the
    // renderer's limit); the compressed arena textures and the light map have their own smaller files (TEX.lite)
    const caps = this.renderer.gl.capabilities as { maxTextureSize: number };
    this.maxTex ??= caps.maxTextureSize;
    // (&fulltex: MOBILE with the desktop's textures, for tools/mobilestills.ts)
    const lite = q.id === "mobile" && !new URLSearchParams(location.search).has("fulltex");
    caps.maxTextureSize = lite ? Math.min(1024, this.maxTex) : this.maxTex;
    TEX.lite = lite;
    TEX.flat = q.id === "mobile" || q.id === "low";
    (RENDER as { maxDpr: number }).maxDpr = q.dpr;
    // (&aa=off|fast|full and &over=1.5: the tools' comparisons)
    const url = new URLSearchParams(location.search);
    const over = Number(url.get("over"));
    this.renderer.setPicture({
      ...q.picture,
      aa: (url.get("aa") as AA | null) ?? this.aa ?? q.picture.aa,
      ...(over ? { over: [over, over], least: over, cap: Infinity } : {}),
      ...(playLight() ? { aa: "off", over: [1, 1], cap: 2.1 } : {}),
    });
  }

  /** The scene passes (SHADOWS, AMBIENT OCCLUSION, REFLECTIONS), at once in a running battle too. */
  setPasses(g: Gfx): void {
    const was = { ...GFX };
    this.repassed = Promise.resolve();
    setGfx(g, (x) => (playLight() ? { shadows: 0, ao: 0, refl: 0 } : fitPasses(x, this.renderer.caps)));
    if (was.shadows === GFX.shadows && was.ao === GFX.ao && was.refl === GFX.refl) return;
    relit();
    const am = this.arenaFx,
      world = this.world;
    if (am && world)
      this.repassed = this.arenaLoaded
        .then(() => am.repass())
        .then(() => {
          if (this.arenaFx === am) this.passesOn();
        });
  }
  /** Resolves when the arena has the passes that were set last. */
  repassed: Promise<void> = Promise.resolve();

  /** The Stadium's screens show the trackside cameras (src/view/stadiumScreen.ts), where the preset has room for it. */
  private screenFeed(): void {
    const scr = (this.props?.userData.crowd as { screens?: Screens } | undefined)?.screens;
    const rate = SCREEN_FEED[this.quality] ?? 0;
    const on = !!scr && rate > 0 && this.renderer.caps.float;
    if (scr?.feed) scr.feed.rate = on ? rate : 0;
    if (!on) {
      this.renderer.inset = null;
      return;
    }
    const feed = scr.live(this.renderer.caps.packed);
    feed.rate = rate;
    this.renderer.inset = (views) => feed.frame(this.renderer, views, this.world);
    this.renderer.insets = feed.places;
  }

  /** The passes' own view of the arena that is in the scene. */
  private passesOn(): void {
    const am = this.arenaFx!;
    const cast = [...(this.trees?.casters ?? []), ...(this.parked?.casters ?? [])];
    const { gfx, cull } = this.renderer;
    // (down in the dark headlights are on at every hour)
    const beams = this.under !== undefined;
    gfx.setArena(this.world.arena, am.mesh, cull, !!am.lightmap?.base, !!this.day, cast, beams);
    this.day?.rekey(this.renderer.gfx.shadows);
    const flood = this.props?.userData.crowd?.shadows as { root: THREE.Object3D } | undefined;
    if (flood) flood.root.visible = !GFX.shadows;
  }

  /** Rules and cheats from the params (absent ones go back to tuning.json's defaults). */
  private applyParams(): void {
    const T = TUNING,
      D = DEFAULTS,
      p = this.params;
    const { players, bots, field } = seats(p);
    this.players = players;
    this.field = field;
    const list = (k: string) =>
      p
        .get(k)
        ?.split(",")
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0);
    this.local = list("local")?.filter((n) => n < this.field) ?? null;
    this.pads = list("pads") ?? null;
    // &watch: every car is a CPU driver (rule clips, tools/ruleshots.ts)
    const from = p.has("watch") ? 0 : this.players;
    this.bots = bots || from === 0 ? botAutopilot(from, Number(p.get("botskill")) || 0.7) : null;
    const { rules, given } = parseRules(p);
    this.rules = Object.fromEntries(given.map((k) => [k, rules[k as keyof Rules]]));
    // the World applies the rules over the tuning; these few are mirrored into the shared tuning for the views
    // that read it (the HUD's "first to", the wheels' spread with big tyres)
    T.rules.killsToWin = rules.kills;
    T.rules.teams = rules.teams;
    T.rules.negativePoints = rules.neg;
    T.wheels.tyreScale = rules.tyres;
    T.wheels.loseWheels = D.wheels.loseWheels;
    T.sim.gravity = D.sim.gravity;
  }

  /** New params (from the front end) and a new match on them. */
  configure(params: URLSearchParams): void {
    this.params = params;
    this.applyParams();
    this.newMatch();
  }

  /** Gets the arena of a coming match ready off the main thread (its geometry, its downloads). Call it, and wait for
   * it, before configure(): that then only has the scene to put together. Nothing may be drawing the old arena.
   * Always resolves: what did not come is built on the main thread, or stood in for (another body). */
  async prepare(params: URLSearchParams): Promise<void> {
    // (what is still loading for the match on screen has no arena to finish any more)
    this.left = this.world ?? null;
    const cars = Array.from({ length: seats(params).field }, (_, i) => this.carFor(i, params));
    const def = this.arenaDef(params),
      shape = this.prepareGeometry(params),
      models = settled(loadCarModels(cars, this.specialsIn(cars.length, params)), 20000, "the cars' models");
    // (the textures are nine tenths of it all: on a slow line they would hold up what the battle is built from)
    const slow = ((navigator as { connection?: { downlink?: number } }).connection?.downlink ?? 99) < 8;
    void Promise.all([prepareFiles(), slow ? models : null]).then(() => fetchArena(def, this.renderer.gl));
    await Promise.all([settled(shape, 30000, "the arena's geometry"), models, prepareArt()]);
  }

  private left: World | null = null;

  prepareGeometry(params: URLSearchParams): Promise<void> {
    return prepareArena(this.arenaDef(params));
  }

  /** configure() in slices, so the loading card keeps moving. Set `mode` idle first; false: `wanted` said no halfway
   * (another match is on its way) and what is there is not a match. */
  async configureInSteps(params: URLSearchParams, wanted: () => boolean): Promise<boolean> {
    this.params = params;
    this.applyParams();
    let n = 0;
    step("build");
    for (const _ of this.build()) {
      step("build", ++n);
      await new Promise((r) => setTimeout(r));
      if (!wanted()) return false;
    }
    return true;
  }

  /** The first frame's work ahead of it, off the frame: the textures still to upload, one a task, and the shaders,
   * compiled side by side by the driver. Part of `arenaLoaded`; the title also calls it before it shows. */
  async warm(): Promise<void> {
    step("upload");
    await uploadAll(this.renderer.scene);
    step("compile");
    await this.renderer.compile();
  }

  /** The first of everything that happens in a battle, before it starts (src/app/tryout.ts). It happens to a World of its
   * own, which this one's drawing is lent for that long: nothing of the battle's own takes a step (a rewound one would not
   * go on the same: the CPU drivers' grid counts what it has searched in a tick). Behind the loading card only. */
  async tryOut(): Promise<void> {
    const w = this.world,
      ours = () => this.world === w && this.left !== w && this.mode === "idle" && !!this.carViews && !!this.rulesView;
    if (!ours()) return;
    // (these are kept; a car a task: the card goes on moving)
    const arms = new Set([...w.pickups.map((p) => p.kind), ...w.cars.map((c) => c.weapon), "pea"]);
    step("arm");
    for (let i = 0; i < w.cars.length; i++) {
      this.carViews.makeReady(i, [...arms]);
      step("arm", i + 1);
      await new Promise((r) => setTimeout(r));
      if (!ours()) return;
    }
    step("fight");
    const seed = viewSeed(),
      hash = worldHash(w),
      { roots, still } = this.rewindable;
    const twin = new World(w.spec);
    giveNav(twin.arena.world, arenaGeo(w.spec.arena).nav);
    const pile = arenaGeo(w.spec.arena).navPile;
    if (pile) giveMoundNav(twin.arena.world, pile);
    const back = new Rewind(
      [...roots.filter((r) => r !== w), this.cams, this.rulesHud, this.lighting],
      [...still, w, ...Object.values(w)],
    );
    const was = { ...w };
    const shadows = this.renderer.gfx.shadows.remember();
    const say = this.announcer?.understudy(w);
    const bots = this.bots && botAutopilot(0);
    try {
      for (let n = 0; n < TICKS; n++) {
        stage(twin, n);
        const cmds = twin.cars.map((_, i) => drive(bots?.(twin, i) ?? IDLE, n));
        this.poses.before(twin);
        twin.step(cmds);
        strike(twin, n);
        Object.assign(w, twin);
        const ev = [...w.events, ...rest(w, n)];
        say?.(ev);
        this.hud.handle(w, ev);
        this.fx.handle(ev);
        this.rulesView!.handle(ev);
        this.ooze?.handle(ev);
        if (n % DRAWN !== DRAWN - 1) continue;
        const views = this.views(w.dt * DRAWN);
        this.fx.update(w.dt * DRAWN, w.time, views[0].cam);
        this.renderer.gfx.stage(w, this.carViews, this.fx.root, 0);
        this.renderer.unseen(() =>
          this.renderer.render(views, (i, picture) => {
            const car = views[i].car ?? i;
            if (picture) this.fx.setViewer(car, views[i].cam, views[i].rect.h, this.renderer.unit);
            return this.carViews.setViewer(w, car);
          }),
        );
        this.hud.rehearse(w, views, this.rulesHud);
      }
    } finally {
      Object.assign(w, was);
      back.restore();
      shadows();
      this.hud.forget();
      seedView(seed);
      if (worldHash(w) !== hash) console.error("the try-out: the battle is not what it was");
    }
  }

  /** What the battle shows sooner or later, drawn once before it starts. */
  private rehearse(): void {
    const roots = [
      this.carViews.root,
      this.fx.root,
      this.rulesView?.root,
      this.marks?.root,
      this.trees?.root,
      this.ooze?.root,
      this.trains?.root,
      this.slide?.root,
      this.parked?.root,
    ];
    this.renderer.rehearse(
      this.carViews,
      roots.filter((r) => !!r),
      this.viewCars.length,
    );
  }

  /** Loads what the first battle needs (its cars' bodies, the weapons) and starts the frame loop; `build` false
   * leaves the first match to the caller (the front end's attract battle: one arena build on boot, not two). */
  async start(build = true): Promise<void> {
    // (a dev URL loads every body; &lazycars loads like the menus do, for load timings)
    const all = build && !new URLSearchParams(location.search).has("lazycars");
    const cars = all ? undefined : Array.from({ length: this.field }, (_, i) => this.carFor(i));
    await Promise.all([loadCarModels(cars, this.specialsIn(this.field)), prepareArt()]);
    if (build) {
      await prepareArena(this.arenaDef());
      this.newMatch();
    }
    window.addEventListener("keydown", (e) => {
      if (this.onPause) return;
      if (e.code === "KeyP") this.paused = !this.paused;
      if (e.code === "F2") this.newMatch();
      if (e.code === "KeyH" && !e.ctrlKey) this.showHelp = !this.showHelp;
    });
    // (a frame that throws must not be the last one)
    let said = "";
    const frame = (at?: number) => {
      requestAnimationFrame(frame);
      try {
        this.frame(at);
      } catch (e) {
        if (said !== String(e)) console.error("frame:", e);
        said = String(e);
      }
    };
    requestAnimationFrame(frame);
  }

  private arenaDef(p = this.params): ArenaDef {
    return ARENAS[p.get("arena") ?? "test"] ?? TEST_ARENA;
  }

  newMatch(): void {
    for (const _ of this.build());
  }

  /** A new match on the params, with a pause (yield) between the pieces of work. */
  private *build(): Generator<void> {
    const T = TUNING;
    const teams = T.rules.teams;
    const arena = this.arenaDef();
    const teamOf = (i: number) => {
      const t = Number(this.params.get("team")?.split(",")[i]);
      return teams ? (Number.isInteger(t) && t >= 0 ? t : i % 2) : i;
    };
    const weapon = this.params.get("weapon") as WeaponKind | null;
    this.world = new World({
      arena,
      players: Array.from({ length: this.field }, (_, i) => ({
        team: teamOf(i),
        car: this.carFor(i),
        parts: parseParts(this.params.get("parts")?.split(",")[i]),
      })),
      seed: Number(this.params.get("seed") ?? 7),
      tuning: T,
      startWeapon: weapon ?? undefined,
      rules: this.rules,
    });
    giveNav(this.world.arena.world, arenaGeo(arena).nav);
    const pile = arenaGeo(arena).navPile;
    if (pile) giveMoundNav(this.world.arena.world, pile);
    yield;
    useCarTextures(
      this.world.spec.players.map((p) => p.car ?? CAR_IDS[0]),
      this.carTex,
    );
    const scene = this.renderer.scene;
    this.renderer.gfx.clear();
    this.renderer.own?.drop();
    for (const c of [...scene.children])
      if (c.userData.match) {
        scene.remove(c);
        disposeTree(c);
      }
    this.overDone = false;
    this.won = null;
    this.after = Math.max(0, Math.min(900, Number(this.params.get("after")) || 0));
    this.scene = this.tape = null;
    this.paused = false;
    const theme = THEMES[arena.theme ?? arena.name] ?? THEMES.test;
    this.day = hasDay(arena)
      ? new Day(
          this.renderer.gl,
          arena,
          theme,
          this.world.rules.daytime as DayRule,
          this.world.spec.seed,
          DAY_COST[this.quality],
          this.renderer.caps.float,
        )
      : null;
    // (everything made from here on is made to follow it)
    daylight(!!this.day);
    this.renderer.setTheme(theme, this.day);
    this.under = theme.under?.y;
    const am = buildArenaMesh(this.world.arena, theme, this.renderer.gl, this.day, ruleFeats(this.world.rules));
    am.daily();
    this.arenaFx = am;
    am.mesh.userData.match = true;
    scene.add(am.mesh);
    this.renderer.cull.clear(arenaGeo(arena).cull.occluders, openingsOf(arena.name));
    if (this.day) this.renderer.cull.dome(this.day.sky.mesh);
    this.renderer.cull.take(am.mesh, arenaGeo(arena).cull.tree);
    // (Tundra's ice, which has a draw of its own)
    for (const c of am.mesh.children as THREE.Mesh[]) {
      const p = c.geometry.attributes.position,
        ix = c.geometry.index;
      if (c.geometry === am.mesh.geometry || !p.array.length) continue;
      this.renderer.cull.take(c, buildTree(p.array, (ix?.count ?? p.count) / 3, ix?.array ?? null));
    }
    yield;
    const marks = (this.marks = new EdgeMarks(this.world.arena, theme, MARK_REACH[this.quality]));
    marks.root.userData.match = true;
    scene.add(marks.root);
    this.trees = arena.name === "plaza" ? new Trees(this.world.arena, theme, MARK_REACH[this.quality]) : null;
    if (this.trees) {
      this.trees.root.userData.match = true;
      scene.add(this.trees.root);
    }
    this.parked = ParkedCars.of(this.world.arena, theme, MARK_REACH[this.quality], this.quality === "mobile");
    if (this.parked) {
      this.parked.root.userData.match = true;
      scene.add(this.parked.root);
    }
    const cull = this.renderer.cull;
    this.watched = { marks: cull.watch(marks.balls), parked: this.parked ? cull.watch(this.parked.balls) : null };
    const back = makeBackdrop(arena, theme);
    yield;
    const boards = makeBillboards(
      arenaGeo(arena).boards,
      this.renderer.gl,
      new THREE.Color(theme.fog),
      theme.fogDensity,
    );
    const env = makeSurround(arena, theme);
    yield;
    this.props = makeProps(arena, new THREE.Color(theme.fog), theme.fogDensity, this.world.arena, env);
    const crowd = this.props.userData.crowd;
    if (crowd && "shadows" in crowd)
      crowd.lightAt = (p: { x: number; y: number; z: number }, out: THREE.Color) =>
        am.lightmap?.lightAt(p, out) ?? null;
    back.add(boards, this.props);
    if (this.day) {
      relight(back);
      relight(marks.root);
    }
    splitSides(back);
    back.userData.match = true;
    back.userData.beforeView = this.props.userData.beforeView;
    this.screenFeed();
    scene.add(back);
    yield;
    for (const _ of this.renderer.cull.add(back)) yield;
    this.carViews = new CarViews(
      this.world,
      T,
      this.world.cars.map((c) => this.paintFor(c.id, c.team)),
    );
    this.carViews.root.userData.match = true;
    // (a car with its wings out, its weapon and shield reach 3.7 m from its middle: 5 with something in hand)
    for (const v of this.carViews.views) this.renderer.cull.follow(v.root, 5);
    this.lighting = new ArenaLighting(am, T, theme, this.day);
    scene.add(this.carViews.root);
    yield;
    // (after the last pause before each: a frame drawn in one may use numbers too)
    seedView(this.world.spec.seed);
    this.fx = new Fx(this.world, T, this.colors);
    this.fx.attach(this.carViews);
    this.fx.setQuality(this.quality);
    this.fx.spray.light = groundLight(
      arena,
      this.world,
      () => am.lightmap,
      () => this.day,
    );
    litTree(this.carViews.root);
    litTree(this.fx.root);
    // (the projectiles' models with it: a capture that waits for this draws the same rounds, and the same random
    // numbers, whatever order the files land in)
    const world = this.world;
    // (what does not come is left out: this always resolves)
    const files: [string, Promise<unknown> | undefined][] = [
      ["the arena's textures", am.loaded],
      ["the billboards", boards.userData.loaded],
      ["the rounds' models", loadRounds()],
      ["the bomb", world.rules.bomb ? loadProps("bomb") : undefined],
    ];
    const ready = Promise.all(files.map(([what, p]) => settled(Promise.resolve(p), 30000, what))).then(async () => {
      // (another match may have started while this one's files came in)
      const mine = () => this.world === world && this.left !== world && !!this.carViews && !!this.fx;
      if (!mine()) return;
      // (the reflections show the finished arena, whatever order its files came in)
      await settled(dressed(), 10000, "the arena's dressing");
      if (!mine()) return;
      step("finish");
      this.fx.ready();
      this.carViews.ready();
      litTree(this.fx.root);
      this.rulesView?.dress(this.carViews);
      // (what of it was built meanwhile)
      for (const _ of this.renderer.cull.add(back)) {
        await new Promise((r) => setTimeout(r));
        if (!mine()) return;
      }
      this.passesOn();
      // (before the probes draw everything: or all of it is uploaded and compiled inside that one task)
      await settled(this.warm(), 10000, "the warm-up");
      if (!mine()) return;
      step("draw");
      this.rehearse();
      const hide = [
        this.carViews.root,
        this.fx.root,
        this.rulesView!.root,
        ...(this.ooze ? [this.ooze.root] : []),
        ...(this.trains ? [this.trains.root] : []),
        ...(this.slide ? [this.slide.root] : []),
      ];
      // (nor the lights they carry: a headlight on at the start would stay in the floor's reflections for good)
      am.lights([], [], []);
      step("mirror");
      const set = this.renderer.probes(arena.size, hide);
      am.setProbes(set);
      if (!set) return;
      this.carViews.root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        if (m?.isMeshPhysicalMaterial) ((m.envMap = set.car), (m.envMapIntensity = 0.75));
      });
      this.parked?.env(set.car);
      dropArenaEnv(this.renderer.gl);
    });
    this.arenaLoaded = ready.catch((e: unknown) => console.error("no reflections:", e));
    this.fx.root.userData.match = true;
    scene.add(this.fx.root);
    yield;
    this.rulesView = new RulesView(this.world, this.fx.systems);
    this.rulesView.attach(this.carViews);
    this.trains = arena.trains
      ? new TrainView(
          this.world,
          theme.fogDensity,
          this.fx.spray.light,
          this.quality === "low" || this.quality === "mobile",
        )
      : null;
    if (this.trains) {
      this.trains.root.userData.match = true;
      scene.add(this.trains.root);
    }
    this.slide = arena.slide
      ? new SlideView(
          this.world,
          theme.fogDensity,
          this.fx.spray.light,
          () => ({ key: this.day?.S.key.dir ?? null, fog: this.slideFog }),
          this.quality === "low" || this.quality === "mobile",
        )
      : null;
    this.slideFog.set(theme.fog).convertSRGBToLinear();
    if (this.slide) {
      this.slide.root.userData.match = true;
      scene.add(this.slide.root);
    }
    this.ooze = arena.ooze
      ? new OozeView(this.world, arena.ooze, am, this.carViews, this.fx.spray.light, this.quality)
      : null;
    if (this.ooze) {
      this.ooze.root.userData.match = true;
      scene.add(this.ooze.root);
      this.lighting.ooze = this.ooze.lamps;
    }
    this.lighting.glow = this.rulesView.glow;
    this.lighting.lamp = this.rulesView.lamp;
    this.rulesView.root.userData.match = true;
    scene.add(this.rulesView.root);
    seedView(this.world.spec.seed + 1);
    this.cams = this.world.cars.map(() => new ChaseCam(T));
    for (const c of this.cams) c.ceil = flyCeil(arena.name);
    this.poses = new Poses();
    this.past = new Past(this.carViews, this.fx);
    this.controls.boost = this.world.rules.boost !== "off";
    this.feel.reset();
    this.sound.startMatch(this.world, arena.theme ?? arena.name);
    this.announcer?.dress(this.world.cars.map((c) => this.specialOf(c.id) ?? ""));
    this.hear = null;
    this.loop = new FixedLoop({ dt: this.world.dt, step: () => this.tick() });
    (window as unknown as { rb: unknown }).rb = this;
  }

  /** Player i's car: ?cars= list, else a spread of four different ones. */
  private carFor(i: number, p = this.params): string {
    const list = (p.get("cars") ?? "").split(",").filter((m) => CAR_IDS.includes(m));
    return list.length ? list[i % list.length] : ["vortex", "stomper", "brawler", "glider"][i];
  }

  /** The special skins the cars come in. */
  private specialsIn(n: number, p = this.params): string[] {
    return Array.from({ length: n }, (_, i) => i).flatMap((i) => this.specialOf(i, p) ?? []);
  }
  private specialOf(i: number, p = this.params): string | null {
    return skinOf(this.carFor(i, p), (p.get("livery") ?? "").split(",")[i]);
  }

  /** Player i's paint: zone 1 in the team colour unless ?paint= says otherwise; a livery and rims per player. */
  private paintFor(i: number, team: number): Paint {
    const pick = (k: string) => (this.params.get(k) ?? "").split(",")[i];
    const teamCol = ["blue", "red", "yellow", "green"][team % 4];
    const zones = (pick("paint")?.split("-") ?? []).filter((z) => z in PALETTE);
    const def: [string, string, string] = [teamCol, ["white", "black", "black", "white"][i % 4], "gunmetal"];
    const liv = pick("livery");
    const rim = pick("rims");
    const car = carDef(this.world.cars[i].model);
    return {
      zones: [zones[0] ?? def[0], zones[1] ?? def[1], zones[2] ?? def[2]],
      livery:
        liv === "none"
          ? null
          : liv && (LIVERIES.includes(liv) || isSpecial(liv))
            ? liv
            : ["stripes", "flames", "chevrons", "lightning"][i % 4],
      number: String(i + 1),
      rim: rim ?? `${RIM_DESIGNS[car?.rim ?? 0]}-chrome`,
    };
  }

  /** How many of the cars are driven by people (`&watch`: none, the CPU has the players' cars too). */
  get humans(): number {
    return this.params.has("watch") ? 0 : this.players;
  }

  /** The cars with a view on this screen. */
  get viewCars(): number[] {
    return this.local ?? Array.from({ length: Math.min(this.players, this.world.cars.length) }, (_, i) => i);
  }

  /** The input seat driving a car on this screen. */
  padOf(car: number): number {
    const k = this.local?.indexOf(car) ?? -1;
    return k >= 0 ? (this.pads?.[k] ?? car) : car;
  }

  /** The URL's word on the announcer (null: none). */
  private readonly announcerFlag = new URLSearchParams(location.search).get("announcer");
  /** The announcer, from the first screen or battle he has something to say over: his code, his lines and his
   * recordings load then, never with the title. */
  announcer: Announcer | null = null;
  private wantAnnouncer: { mode: AnnouncerMode; subtitles: boolean } = { mode: "off", subtitles: false };
  private announcerComing = false;
  /** The screen that asked while he was loading, and when (long ago: only to fetch his lines for it). */
  private asked: { screen: "setup" | "open"; s?: Stage; at: number } | null = null;

  /** What the URL asks the option to be (null: whatever it was). */
  get announcerAsked(): AnnouncerMode | null {
    const f = this.announcerFlag;
    return f === "log" || f === "full" ? "full" : f === "key" || f === "off" ? f : null;
  }

  /** The announcer's options (the front end's; a dev URL has him only with &announcer=). */
  setAnnouncer(mode: AnnouncerMode, subtitles: boolean): void {
    this.wantAnnouncer = { mode, subtitles };
    if (!this.announcer) return;
    this.announcer.mode = mode;
    this.announcer.subtitles = subtitles;
  }

  /** A screen the announcer talks over (src/ui). */
  announce(screen: "setup" | "open", s?: Stage, say = true): void {
    this.asked = { screen, s, at: say ? performance.now() : -Infinity };
    this.callAnnouncer();
  }

  private callAnnouncer(): void {
    if (this.wantAnnouncer.mode === "off" || this.announcerComing) return;
    const go = () => {
      const q = this.asked;
      this.asked = null;
      if (q) this.announcer!.screen(q.screen, q.s, performance.now() - q.at < 4000);
    };
    if (this.announcer) return go();
    this.announcerComing = true;
    import("./announcer/announcer.ts")
      .then((m) => {
        this.announcer = new m.Announcer(this.sound, this.announcerFlag === "log");
        this.setAnnouncer(this.wantAnnouncer.mode, this.wantAnnouncer.subtitles);
        go();
      })
      .catch((e: unknown) => console.error("no announcer:", e))
      .finally(() => (this.announcerComing = false));
  }

  private tick(): void {
    const cmds = this.world.cars.map(
      (_, i) =>
        this.override[i] ?? this.autopilot?.(this.world, i) ?? this.bots?.(this.world, i) ?? this.controls.command(i),
    );
    this.step(cmds);
  }

  /** One sim tick on these commands, then its events to the presentation (`quiet`: a rejoin's replay, sim only). */
  step(cmds: Command[], quiet = false): void {
    this.lastCmds = cmds;
    this.poses.before(this.world);
    this.feel.before();
    this.world.step(cmds);
    this.onStep?.(this.world, this.world.events);
    if (this.mode === "match") {
      if (!quiet) this.tape?.record(this.world);
      if (!this.announcer && this.wantAnnouncer.mode !== "off") this.callAnnouncer();
      this.announcer?.step(this.world, this.world.events, quiet);
    }
    if (this.world.over && !this.won) {
      const kill = this.world.events.some((e) => e.type === "kill");
      this.won = { tick: this.world.tick, time: this.world.time, ticks: kill ? this.after : 0 };
    }
    if (quiet) return;
    const ev = this.world.events;
    this.hud.handle(this.world, ev);
    if (!this.scene?.recorded) this.happened(ev, cmds);
    this.onEvents?.(this.world, ev);
    // (nobody is driving what a scene shows)
    if (!this.scene) this.feel.step(ev);
    const won = this.won;
    if (!won || this.overDone) return;
    if (won.ticks ? this.world.tick - won.tick >= won.ticks : this.world.time - won.time > AFTER_WIN) this.finish();
  }

  /** What happened in a tick, or in a recorded one, seen and heard. */
  private happened(ev: GameEvent[], cmds?: Command[]): void {
    if (!this.photo) this.show(ev);
    this.sound.handle(this.world, ev, this.hearing(), cmds);
  }

  /** The battle is over and seen: on to the results. */
  finish(): void {
    if (this.overDone) return;
    if (this.onOver) {
      this.overDone = true;
      this.onOver(this.world);
    } else this.newMatch();
  }

  /** The picture jumps to another moment of the battle (`to`: back to that time, and what happened since is shown again). */
  cut(to?: number): void {
    this.feel.release();
    this.fx.cut(to);
    this.ooze?.cut();
  }
  /** When the match was won; `ticks`: how long the battle runs on after a win by a kill (0: AFTER_WIN). By the World and the
   * match's own settings alone, so it is the same on every machine. */
  won: { tick: number; time: number; ticks: number } | null = null;
  /** The room asked for after such a win, ticks (online the host's word, in the battle's spec: `after`). */
  after = 0;

  /** A tick's events to the scene. */
  private show(ev: GameEvent[]): void {
    this.fx.handle(ev);
    this.rulesView?.handle(ev);
    this.ooze?.handle(ev);
    this.props?.userData.crowd?.handle(this.world, ev);
    this.lighting?.handle(ev, this.world.time);
  }

  // ── photo mode's part (src/app/photo.ts) ──

  /** What a rewind has to put back: the battle and everything that remembers it, and what of it never changes. */
  get rewindable(): { roots: unknown[]; still: unknown[] } {
    const w = this.world;
    return {
      roots: [w, this.carViews, this.fx, this.rulesView, this.ooze, this.poses],
      still: [w.arena, w.spec, w.spec.arena, w.spec.tuning, this.arenaFx, this.day],
    };
  }

  /** One tick on the last commands, to the scene alone: no sound, no HUD, no score kept anywhere. */
  stepStill(): void {
    this.world.step(this.lastCmds.map((c) => ({ ...c, drop: false, shiftUp: false, shiftDown: false, boost: false })));
    this.show(this.world.events);
    this.syncStill(this.world.dt);
  }

  /** The scene as the battle is now, `dt` later than it was. */
  syncStill(dt: number): void {
    const w = this.world;
    const lamps = this.day?.S.lamps ?? 1,
      unit = this.renderer.unit;
    this.carViews.hour = { unit, lamps, under: this.under };
    this.carViews.sync(w, w.time, dt, this.poses.at(w, 1));
    this.rulesView?.update(w.time, dt, unit, this.carViews);
    this.fx.update(dt, w.time);
    this.trains?.update(w.time);
    this.slide?.update(w.time);
    this.ooze?.update(dt, w.time, unit, this.day, this.fx.spray.density);
    this.props?.userData.crowd?.update(w);
    this.lightStill(w, dt || 1);
  }

  /** The hour and the lamps on a scene that stands still. `w`: the battle it shows. */
  lightStill(w: World, dt = 1): void {
    if (this.day) {
      this.day.update(w.time, this.arenaFx?.lightmap ?? null, this.renderer.gfx.shadows, true);
      this.arenaFx?.daily();
      this.renderer.daily();
      this.fx.daylight(this.day.open, this.day.S.sig);
      this.fx.spray.key(this.day);
    }
    const lm = this.arenaFx?.lightmap ?? null,
      S = this.day?.S ?? null;
    this.arenaFx?.update(w.time);
    this.marks?.update(w.time, lm, S);
    this.trees?.update(w.time, lm, S);
    this.parked?.update(lm, S);
    this.lighting?.frame(w, this.carViews, w.time, dt, this.viewCars);
  }

  /** One drawing of it. `viewer`: whose eyes (their own invisible car shows, nobody else's); `hide`: a car left out. */
  drawStill(w: World, cam: THREE.PerspectiveCamera, viewer: number, level: number | undefined, hide: number): void {
    const r = this.renderer;
    this.hideStill(hide);
    r.gfx.stage(w, this.carViews, this.fx.root, 0);
    r.fit(1);
    const rect = { x: 0, y: 0, w: r.width, h: r.height };
    r.render([{ cam, rect, flash: 0, level }], (_i, picture) => {
      if (picture) {
        this.fx.setViewer(viewer, cam, rect.h, r.unit);
        for (const o of [this.marks, this.trees, this.parked]) o?.beforeView(cam, 0, rect.h);
      }
      const ghost = this.carViews.setViewer(w, viewer);
      const v = this.carViews.views[hide];
      if (!v) return ghost;
      v.root.visible = v.shadow.visible = false;
      v.under?.show(false, 1);
      return hide === viewer ? null : ghost;
    });
  }

  /** Leaves car i out (-1: none), its shade too, and brings back the one that was. */
  hideStill(i: number): void {
    const views = this.carViews.views;
    // (a wreck is not shown again by anything else)
    if (this.hid !== i && views[this.hid]) views[this.hid].root.visible = true;
    this.hid = i;
    if (views[i]) views[i].root.visible = false;
  }
  private hid = -1;

  /** The touchscreen each frame: its controls up while it drives a car here, the HUD's layout, the phone's needs. */
  private touchFrame(dt: number): void {
    const t = this.controls.touch;
    if (!t) return;
    const seat = this.controls.touchSeat;
    const car = seat < 0 || !this.world ? -1 : (this.viewCars.find((c) => this.padOf(c) === seat) ?? -1);
    const upright = this.mobile?.rotateCard() ?? false;
    const match = this.mode === "match" && !this.camera && !this.scene && !this.clip;
    // (a dev URL has no menus to seat anyone: the controls come up for the first touch)
    const mine = car >= 0 || (!this.onPause && handheld());
    // (online a pause menu doesn't stop the battle, `paused` stays false: the menu still takes the screen's touches)
    const menu = this.paused || !!this.menuUp?.();
    t.mode = match && mine && !menu && !upright ? "play" : "off";
    const c = this.world?.cars[car];
    t.manual = !!c && isManual(c.T.car);
    t.charge = c?.dash ? c.dash.charge : null;
    t.body = c?.alive ? c.body : null;
    t.accent = this.hud.accent;
    t.update(dt);
    const pause = t.plan?.buttons.find((b) => b.key === "pause");
    this.hud.touch =
      match && mine && t.live && t.plan && this.viewCars.length === 1
        ? { ...t.safe, corner: pause ? pause.r * 2 + 8 : 0, lefty: t.opts.lefty, discs: touchDiscs(t.plan) }
        : null;
    this.mobile?.keepAwake(this.mode === "match");
    // held upright mid-battle: pause it (offline; an online battle goes on, as with any pause there)
    if (upright && match && car >= 0 && !this.paused && !this.net && !this.world.over) this.onPause?.(seat);
  }

  /**
   * MOBILE quality's dynamic resolution: two slow 2 s windows in a row (under 45 fps) take the render scale down a
   * step (to 0.5 at the lowest). A long good spell (55+ fps for `wait` seconds, 20 at first) tries one step back
   * up, so one bad moment (a shader compiling, a busy phone) doesn't cost the picture for the rest of the session;
   * a step up that has to be taken back within 10 s doubles the wait, so it settles instead of hunting.
   */
  private pace(dt: number, ms: number): void {
    if (this.photo) return;
    if (this.mode === "match" && !this.paused && !this.clip) this.renderer.pace(ms);
    if (!this.autoScale || this.mode !== "match" || this.paused || this.clip) return;
    const s = this.slow;
    s.t += dt;
    s.n++;
    if (s.t < 2) return;
    const fps = s.n / s.t;
    s.bad = fps < 45 ? s.bad + 1 : 0;
    s.good = fps >= 55 ? s.good + s.t : 0;
    s.since += s.t;
    s.t = s.n = 0;
    const r = this.renderer;
    if (s.bad >= 2 && r.scale > 0.5) {
      r.scale = Math.max(0.5, r.scale - 0.125);
      if (s.up && s.since < 10) s.wait = Math.min(320, s.wait * 2);
      s.bad = s.good = 0;
      s.up = false;
    } else if (s.good >= s.wait && r.scale < 1) {
      r.scale = Math.min(1, r.scale + 0.125);
      s.good = s.since = 0;
      s.up = true;
    }
  }

  /** The screen's frame interval (ms, smoothed) and the frame counter the MOBILE preset's 60 fps pacing reads. */
  private screen = { ms: 16.7, last: 0, n: 0 };

  /**
   * MOBILE quality's frame pacing: on a screen faster than 100 Hz (a 120 Hz phone) every other frame is skipped,
   * so the battle draws at 60 (or 72 of 144) instead of twice that for the same picture and twice the heat.
   */
  private skipFrame(now: number): boolean {
    const sc = this.screen;
    const d = now - sc.last;
    sc.last = now;
    if (d > 0 && d < 100) sc.ms += (d - sc.ms) * 0.05;
    return this.autoScale && !this.clip && sc.ms < 10 && ++sc.n % 2 === 1;
  }

  /** The scene's camera (null: none on): what is heard, too. */
  private shot: THREE.PerspectiveCamera | null = null;
  private hear: Hearing | null = null;
  private hearAt = new THREE.Vector3();

  /** One listener per view (built once per match, positions refreshed per call), panned by the camera. */
  private hearing(): Hearing {
    const w = this.world;
    const mine = this.viewCars;
    const n = mine.length;
    if (!this.hear) {
      const views = mine
        .map((car) => w.cars[car])
        .map((c, i) => ({
          x: 0,
          z: 0,
          range: 90,
          left: n <= 2 ? 0 : (i % 2) * 0.5,
          span: n <= 2 ? 1 : 0.5,
          owner: c.id,
          project: (x: number, y: number, z: number) => {
            const cam = this.camera ? null : (this.shot ?? this.cams[c.id]?.cam);
            if (!cam) return { sx: 0, visible: true };
            const v = this.hearAt.set(x, y, z).project(cam);
            return {
              sx: Math.max(-1, Math.min(1, v.x)),
              visible: v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.1,
            };
          },
        }));
      this.hear = { views, own: new Set(w.cars.map((c) => c.id)) };
    }
    for (const v of this.hear.views) {
      const c = w.cars[v.owner ?? 0];
      // (on the way to its respawn point a view hears from its camera)
      const cam = this.cams[c.id];
      const at = this.shot?.position ?? (!c.alive && !this.camera && cam?.flying ? cam.cam.position : c.body.pos);
      v.x = at.x;
      v.z = at.z;
    }
    return this.hear;
  }

  private views(dt: number, scene: Scene | null = null) {
    const w = this.world;
    const alpha = this.clip || this.paused ? 1 : (this.net?.alpha ?? this.loop.alpha);
    const poses = scene?.recorded ? this.still.at(w, 1) : this.poses.at(w, alpha);
    // (the cameras' clock runs between ticks as the poses do: the flight to a respawn point follows it)
    const now = w.time - (1 - Math.min(1, alpha)) * w.simDt;
    this.carViews.hour = { unit: this.renderer.unit, lamps: this.day?.S.lamps ?? 1, under: this.under };
    this.carViews.sync(w, w.time, dt, poses);
    this.rulesView?.update(w.time, dt, this.renderer.unit, this.carViews);
    this.trains?.update(now);
    this.slide?.update(now);
    this.shot = null;
    if (scene) {
      const v = scene.view(poses);
      this.shot = v.cam;
      this.renderer.fit(1);
      return [{ ...v, rect: { x: 0, y: 0, w: this.renderer.width, h: this.renderer.height }, flash: 0 }];
    }
    if (this.camera) return this.camera(dt).map((v) => ({ ...v, flash: 0 }));
    const mine = this.viewCars;
    this.renderer.fit(mine.length);
    const rects = splitRects(mine.length, this.renderer.width, this.renderer.height);
    return mine.map((i, k) => {
      const car = w.cars[i];
      const look = this.override[i] ? false : this.controls.pad(this.padOf(i)).held.look;
      // the view's shape first: the camera frames per aspect (2 players stacked are 32:9)
      this.cams[i].cam.aspect = rects[k].w / rects[k].h;
      if (dt > 0) this.cams[i].update(car, dt, look, w.arena.world, now, poses[i]);
      const at = this.cams[i].cam.position;
      at.y = Math.max(at.y, this.rulesView?.floor ?? at.y);
      return {
        cam: this.cams[i].cam,
        rect: rects[k],
        // (over a wreck shown wide the red would hide it)
        flash: Math.max(Math.min(0.55, this.hud.hurt[i] * 0.6), this.fx.lowHealth[i]) * (1 - 0.75 * this.cams[i].wide),
        edge: this.rulesView?.edge(i) ?? this.ooze?.edge(i) ?? null,
        warn: this.warning.view(w, i, this.cams[i].cam, dt, (this.warns[k] ??= new THREE.Vector4())),
        car: i,
        level: this.lighting?.level(i),
        fade: this.cams[i].fade,
        flying: this.cams[i].flying,
        pulse: this.feel.pulse(i),
        hit: this.feel.hit(i, this.cams[i].cam),
        time: this.behind(i),
      };
    });
  }

  /** The homing shots on their way to the drivers here (src/app/warning.ts). */
  private warning = new Warning();
  private warns: THREE.Vector4[] = [];

  private past: Past | null = null;
  /** View i's own moment, while a blast in it is in slow motion. */
  private behind(i: number): { enter(): void; leave(): void } | null {
    const b = this.feel.behind(i),
      past = this.past;
    if (!b || !past || this.clip) return null;
    return { enter: () => past.enter(this.feel.now, b.lag, b.view), leave: () => past.leave() };
  }

  /** A big blow in one of the views (src/app/feel.ts). */
  blow(what: Blow, car: number, at: { x: number; y: number; z: number }, after: number): void {
    this.sound.blow(what, car, at, this.hearing());
    if (what === "wreck") this.hud.cardAfter[car] = after;
  }

  /** Clip mode: step the sim, cameras and effects by `secs` of game time. */
  advance(secs: number): void {
    this.clip = true;
    const dt = this.world.dt;
    for (let k = 0; k < Math.round(secs / dt); k++) {
      this.loop.paused = false;
      this.loop.advance(dt);
      this.loop.paused = true;
      const v = this.views(dt);
      this.fx.update(dt, this.world.time, v[0]?.cam);
      this.ooze?.update(dt, this.world.time, this.renderer.unit, this.day, this.fx.spray.density);
      for (let i = 0; i < 4; i++) this.hud.hurt[i] = Math.max(0, this.hud.hurt[i] - dt * 1.6);
    }
  }

  /** Everything of the frame that is seen and heard: the world as it stands (or a recorded moment in its place), `dt`
   * on; `clock`: the arena's own time. */
  private picture(dt: number, clock: number, scene: Scene | null) {
    const w = this.world;
    // (a clock that runs up to nought, for the day; what only turns and flickers gets one that is never negative)
    const turns = scene?.hold ? clock + 60 : clock;
    const views = this.views(this.clip ? 0 : dt, scene);
    prof.mark("views");
    if (!this.clip) this.fx.update(this.paused ? 0 : dt, scene?.hold ? turns : w.time, views[0]?.cam);
    this.ooze?.update(this.paused || this.clip ? 0 : dt, w.time, this.renderer.unit, this.day, this.fx.spray.density);
    prof.mark("fx");
    this.sound.update(w, this.hearing(), this.paused, this.mode, this.day?.hour(clock) ?? null);
    prof.mark("sound");
    if (this.day) {
      this.day.update(clock, this.arenaFx?.lightmap ?? null, this.renderer.gfx.shadows, this.paused);
      this.arenaFx?.daily();
      this.renderer.daily();
      this.fx.daylight(this.day.open, this.day.S.sig);
      this.fx.spray.key(this.day);
    }
    this.arenaFx?.update(turns);
    const crowd = this.props?.userData.crowd;
    if (crowd) {
      // (the stands go on by the arena's own clock, whatever moment the cars are at)
      const t = w.time;
      w.time = clock;
      crowd.update(w);
      w.time = t;
    }
    this.marks?.update(turns, this.arenaFx?.lightmap ?? null, this.day?.S ?? null);
    this.trees?.update(turns, this.arenaFx?.lightmap ?? null, this.day?.S ?? null);
    this.parked?.update(this.arenaFx?.lightmap ?? null, this.day?.S ?? null);
    this.lighting?.frame(
      w,
      this.carViews,
      w.time,
      this.clip ? 1 : dt,
      views.map((v, i) => v.car ?? i),
    );
    prof.mark("arena");
    const heat = this.rulesView?.heat;
    const bomb = this.rulesView?.hotAt,
      warm = bomb ? null : this.props?.userData.crowd?.hot;
    this.renderer.setHeat(heat?.y ?? 0, heat?.k ?? 0, w.time, bomb ?? warm, warm ? 3 : 1);
    this.renderer.gfx.stage(w, this.carViews, this.fx.root, this.clip ? 1 : this.paused ? 0 : dt);
    const past = scene || this.camera ? null : this.past;
    if (past && this.feel.slowing) {
      if (!this.paused) past.record(this.feel.now, w, this.cams);
      for (const v of views) {
        const b = v.car === undefined ? null : this.feel.behind(v.car);
        if (b?.view) past.camAt(this.feel.now - b.lag, v.car!, v.cam);
      }
    } else past?.forget();
    this.renderer.render(views, (i, picture) => {
      const car = views[i]?.car ?? i;
      if (picture) {
        this.fx.setViewer(car, views[i].cam, views[i].rect.h, this.renderer.unit);
        const cull = this.renderer.cull,
          seen = this.watched;
        this.marks?.beforeView(views[i].cam, i, views[i].rect.h, seen.marks && cull.known(seen.marks, i));
        this.trees?.beforeView(views[i].cam, i, views[i].rect.h);
        this.parked?.beforeView(views[i].cam, i, views[i].rect.h, seen.parked && cull.known(seen.parked, i));
      }
      return this.carViews.setViewer(w, car);
    });
    return views;
  }

  /** What the culler is asked about one by one (src/view/cull.ts watch). */
  private watched: { marks: Watched | null; parked: Watched | null } = { marks: null, parked: null };
  private cpuMs = 0;
  /** The frame profiler (src/view/prof.ts; on with ?perf), for tools/perf.ts. */
  prof = prof;

  /** `at`: the refresh this frame is for, as the browser gives it. The game's time goes by that: the moment the main
   * thread got round to the frame is up to some ms later, another each time, and what moves would move unevenly. */
  private frame(at?: number): void {
    const now = performance.now();
    if (this.skipFrame(now)) return;
    const from = at ?? now,
      ms = Math.max(0, from - this.last);
    const dt = this.every ?? Math.min(0.1, ms / 1000);
    this.last = from;
    prof.begin();
    this.controls.poll(now / 1000, this.mode === "match" && !this.paused && !this.menuUp?.() && !this.scene);
    this.controls.bodies.fill(null);
    if (this.world)
      for (const i of this.viewCars) {
        const c = this.world.cars[i];
        if (c?.alive) this.controls.bodies[this.padOf(i)] = c.body;
      }
    for (let i = 0; i < 4; i++)
      if (this.controls.pad(i).pressed.pause) {
        if (!this.onPause) this.paused = !this.paused;
        else if (this.mode === "match" && !this.paused && !this.world.over && !this.scene) this.onPause(i);
      }
    this.onFrame?.(dt);
    this.announcer?.frame(
      dt,
      this.mode === "match" && !this.scene?.hold,
      this.world ? this.viewCars.length : 1,
      !!this.hud.touch,
      this.paused || !!this.menuUp?.(),
    );
    this.touchFrame(dt);
    this.pace(dt, ms);
    if (this.paused) this.controls.clearLatches();
    if (this.mode !== "match") this.fps.hide();
    this.feel.frame(dt);
    if (this.mode === "idle") {
      this.controls.rumble.frame(dt);
      this.sound.quiet();
      return;
    }
    prof.mark("input");
    if (this.photo) {
      this.net?.update(now);
      this.controls.rumble.frame(dt);
      this.sound.update(this.world, this.hearing(), this.paused, this.mode);
      this.fps.hide();
      // (that tick may have been the last, and the pause menu gone with it)
      this.photo?.frame(dt);
      return;
    }
    if (this.net) this.net.update(now);
    else if (!this.clip) {
      this.loop.paused = this.paused || !!this.scene?.hold;
      this.loop.advance(dt);
    }
    this.controls.rumble.frame(dt);
    prof.mark("sim");
    const w = this.world;
    const scene = this.mode === "match" ? this.scene : null;
    const clock = w.time + (scene?.lead ?? 0);
    const on = scene ? scene.step(dt) : dt;
    const worn = scene?.dress?.(w);
    let views: ReturnType<Game["views"]>;
    try {
      if (worn?.events.length) this.happened(worn.events);
      views = this.picture(on, clock, scene);
    } finally {
      worn?.undo();
    }
    if (this.mode === "match")
      this.fps.frame(now, views.length, this.renderer.width, this.renderer.height, !!this.controls.touch?.live);
    const joined = this.controls.input.players.filter((p) => p.connected).length;
    this.hud.hint =
      this.clip || this.onPause
        ? ""
        : !this.net && joined < this.players
          ? `P${joined + 1}: press a button on a pad, or W / ↑ on the keyboard, to drive`
          : !this.sound.ready
            ? "Click or press a key for sound  ·  H for the controls"
            : this.paused
              ? "PAUSED"
              : "";
    this.hud.help = this.showHelp ? CONTROLS_HELP : [];
    // (clip mode: the damage rim fades on game time, in advance(), not on rendered frames)
    this.hud.draw(w, views, this.clip ? 0 : dt, this.mode === "match" && !this.camera ? this.rulesHud : null);
    this.past?.camBack();
    this.onRendered?.();
    prof.mark("hud");
    if (this.stats) {
      this.cpuMs = this.cpuMs * 0.95 + (performance.now() - now) * 0.05;
      const s = this.stats.frame(now);
      if (s && this.perfEl)
        this.perfEl.show(s, {
          cpuMs: this.cpuMs,
          views: views.length,
          shots: w.shots.length,
          particles: this.fx.particles.live,
        });
    }
  }
}

/** Seconds of the battle from the deciding moment to the results (src/ui/scenes.ts plays its scenes inside them). */
export const AFTER_WIN = 7;
/** The same (real seconds) after a kill that is shown again. */
export const AFTER_KILL = 9;

const DEFAULTS = defaultTuning();

/** How many views, CPU cars and cars in all the params ask for. */
function seats(p: URLSearchParams): { players: number; bots: number; field: number } {
  const players = Math.max(1, Math.min(4, Number(p.get("players") ?? 1)));
  const bots = Math.max(0, Math.min(4 - players, Number(p.get("bots") ?? 0) || 0));
  return { players, bots, field: Math.max(players + bots, Math.min(4, Number(p.get("field") ?? players))) };
}

/** Frees the GPU side of a removed match object (shared car / wheel resources re-upload on their next use). Never
 * throws: the next match is built right after it. */
function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    try {
      disposeObject(o);
    } catch (e) {
      console.error("not freed:", o.name || o.type, e);
    }
  });
}

function disposeObject(o: THREE.Object3D): void {
  const m = o as THREE.Mesh;
  // (the arena's vertex buffers stay for a rematch: src/view/arenaPrep.ts)
  if (!m.geometry?.userData.cached) m.geometry?.dispose();
  const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
  for (const mat of mats) {
    // (a loader's cached texture stays on the GPU for the next match in this arena: src/view/assets.ts keep)
    const free = (v: unknown) => v instanceof THREE.Texture && !v.userData.cached && v.dispose();
    for (const v of Object.values(mat)) free(v);
    if (mat instanceof THREE.ShaderMaterial) for (const u of Object.values(mat.uniforms)) free(u.value);
    mat.dispose();
  }
}

export { IDLE, THREE };
