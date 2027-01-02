// Sound (@kindling/audio + our own pieces, docs/audio.md). Sim events -> one-shots placed per split-screen view;
// continuous sounds per car (synth engine in an AudioWorklet, tyre squeal, wall scrape), per view (wind, the wing
// glide) and per missile in flight, all pooled and updated every frame without allocating; music per screen with
// bar-accurate loops (a battle's is one of a pool, by chance), stepping back a little for one thing at a time, and the
// results sting; the UI sound API the menus call.
// Each sound also goes into the space its source is in (audio/space.ts); what the arena itself sounds like is
// audio/ambience.ts, on its own bus.
// Mix: buses sfx (engines under it) / ambience / music / ui -> mix -> a brickwall limiter -> speakers. Split screen: one
// listener per view; a sound plays once, at its loudest view's level, panned by where it lands on the screen
// (each view's slice), muffled off screen; a player's own sounds never drop below a floor.
import {
  AudioEngine,
  MusicPlayer,
  VoiceLimiter,
  groupVariants,
  place,
  type Hearing,
  type Place,
  type PlaceOpts,
} from "@kindling/audio";
import type { Command, GameEvent, World } from "../sim/world.ts";
import type { EngineProfile } from "./audio/engineDsp.ts";
import { engineRpm } from "./audio/rpm.ts";
import { isManual, revs } from "../sim/gearbox.ts";
import { pageAudio } from "./audio/page.ts";
import { Ambience, nightness } from "./audio/ambience.ts";
import { StationSound } from "./audio/station.ts";
import { SlideSound } from "./audio/slide.ts";
import type { CrowdCall } from "./audio/crowd.ts";
import { ARENAS, Spaces, spaceAt } from "./audio/space.ts";
import workletUrl from "./audio/engine.worklet.ts?worker&url";
import AUDIO from "../../data/audio.json" with { type: "json" };
import MUSIC from "../../data/music.json" with { type: "json" };

type Url = Record<string, string>;
const sfxUrls = import.meta.glob("../../assets/sfx/*.ogg", { query: "?url", import: "default", eager: true }) as Url;
const musicUrls = import.meta.glob("../../assets/music/*.ogg", {
  query: "?url",
  import: "default",
  eager: true,
}) as Url;
const stingUrls = Object.fromEntries(Object.entries(musicUrls).filter(([k]) => k.includes("/sting.")));
const trackUrl = (name: string) => Object.entries(musicUrls).find(([k]) => k.endsWith(`/${name}.ogg`))?.[1];

const PROFILES = AUDIO.engines as unknown as Record<string, EngineProfile>;
const CAR_ENGINE = AUDIO.cars as Record<string, string>;
const MIX = AUDIO.mix;
const GAIN = AUDIO.gain as Record<string, number>;
/** The battle tracks: one a match, by chance (`?music=<name>`: always that one). */
const POOL = AUDIO.battleMusic;

/** Menus' sound names (src/ui/sfx.ts) -> [sample, gain, rate]. */
const UI: Record<string, [string, number, number]> = {
  move: ["ui_move", 0.5, 1],
  change: ["ui_move", 0.5, 1.08],
  select: ["ui_select", 0.6, 1],
  back: ["ui_back", 0.55, 1],
  confirm: ["ui_confirm", 0.8, 1],
  ready: ["ui_select", 0.65, 1.12],
  unready: ["ui_back", 0.5, 0.85],
  join: ["ui_select", 0.6, 0.9],
  leave: ["ui_back", 0.5, 0.8],
  count: ["count", 0.7, 1],
  go: ["go", 0.8, 1],
  error: ["ui_error", 0.6, 1],
  open: ["ui_move", 0.5, 0.85],
  close: ["ui_back", 0.35, 1.2],
};

const FIRE: Partial<Record<string, string>> = {
  pea: "pea",
  gatling: "gat",
  plasma: "plasma",
  rocket: "rocket",
  missile: "missile",
  grenade: "grenade",
};

function hasView(h: Hearing, id: number): boolean {
  for (const v of h.views) if (v.owner === id) return true;
  return false;
}

/** Projectile hooks without their own sample yet (docs/audio.md, docs/handoff.md): [sample, gain, rate]. */
const HOOK: Record<string, [string, number, number]> = {
  rocketout: ["blowoff", 0.6, 0.7],
  ramhit: ["clank", 1, 0.75],
  sizzle: ["blowoff", 0.5, 1.75],
  grenadeRoll: ["gbounce", 0.35, 1.4],
};

const POWER_SOUND: Record<string, string> = { repair: "repair", shield: "shieldon", invis: "cloak" };
const MINOR: PlaceOpts = { minor: true, foreign: 0.3 };
const MAXC = 4;
/** A place in the mix, and the bus of the space it is in. */
type Spot = Place & { room: string };
const ROOMS = ["roomA", "roomB"];

/**
 * Parameters that ease are worked out once a block of 128 samples (2.7 ms) instead of for every sample. For a filter that
 * is a sine, a cosine and a power each time, for a panner two of them: with some thirty in the mix, a quarter of the audio
 * thread (docs/handoff/perf4-cpu.md). Nothing here moves faster than 50 ms.
 */
function stepped(...params: AudioParam[]): void {
  for (const p of params)
    try {
      p.automationRate = "k-rate";
    } catch {
      // (a browser that does not let it: every sample, then)
    }
}

/** A looping sample (or noise) through gain -> low-pass -> pan, kept running and steered every frame. */
class Loop {
  src: AudioBufferSourceNode | null = null;
  readonly gain: GainNode;
  readonly lp: BiquadFilterNode;
  readonly pan: StereoPannerNode;
  private level = 0;
  private hushed = false;
  /** Where each of its parameters is on its way to. */
  private to = new Map<AudioParam, { v: number; tc: number }>();

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    bandpass = false,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = bandpass ? "bandpass" : "lowpass";
    this.lp.frequency.value = bandpass ? 800 : 20000;
    this.pan = ctx.createStereoPanner();
    stepped(this.lp.frequency, this.lp.Q, this.pan.pan);
    this.gain.connect(this.lp).connect(this.pan).connect(out);
  }

  start(buf: AudioBuffer, offset = Math.random()): void {
    this.stop();
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(this.gain);
    s.start(0, offset * buf.duration);
    this.src = s;
  }

  /** Steers the loop (time constant `tc` seconds); muffled = low-passed (off screen). */
  set(gain: number, pan: number, muffle: boolean, rate = 1, tc = 0.06): void {
    const t = this.ctx.currentTime;
    // (asked for silence every frame it is on its way there already)
    if (Math.abs(gain - this.level) > 0.002 || (gain === 0 && !this.hushed))
      this.gain.gain.setTargetAtTime(gain, t, tc);
    this.hushed = gain === 0;
    this.level = gain;
    this.aim(this.pan.pan, Math.max(-1, Math.min(1, pan)), 0.05);
    if (this.lp.type === "lowpass") this.aim(this.lp.frequency, muffle ? 1500 : 20000, 0.08);
    if (this.src) this.aim(this.src.playbackRate, rate, 0.05);
  }

  /** Eases a parameter to `v`. (Asked for the same again it goes on as it was: an exponential's own continuation.) */
  aim(p: AudioParam, v: number, tc: number): void {
    const was = this.to.get(p);
    if (was && was.v === v && was.tc === tc) return;
    if (was) ((was.v = v), (was.tc = tc));
    else this.to.set(p, { v, tc });
    p.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  stop(): void {
    if (!this.src) return;
    try {
      this.src.stop();
    } catch {
      // never started
    }
    this.src.disconnect();
    this.src = null;
  }
}

/** How fast a sound plays for something of this size: a giant's guns are lower, a tiny car's higher. */
const pitch = (size = 1): number => size ** -0.4;

interface CarState {
  profile: EngineProfile | null;
  thr: number;
  liftT: number;
  scrape: number;
  scrapeHold: number;
  shield: boolean;
  invis: boolean;
  lowBeep: number;
}

export class Sound {
  readonly audio = new AudioEngine({
    maxVoices: MIX.maxVoices,
    volume: 1,
    compressor: false,
    createContext: () => {
      const { ctx } = pageAudio();
      if (!ctx) throw new Error("no audio");
      return ctx;
    },
    buses: {
      mix: { level: 1, trim: MIX.mix },
      // (the three beds only step back under the announcer: Sound.under; the effects' own ducks and levels are theirs)
      sfxBed: { parent: "mix", level: 1 },
      musicBed: { parent: "mix", level: 1 },
      voice: { parent: "mix", level: MIX.defaults.voice, trim: MIX.voice },
      sfx: { parent: "sfxBed", level: MIX.defaults.sfx },
      engines: { parent: "sfx", level: 1, trim: MIX.engines },
      // (one-shots by the space they are in: dry into the effects, and into its reverb: wire())
      roomA: { parent: "sfx", level: 1 },
      roomB: { parent: "sfx", level: 1 },
      ambienceBed: { parent: "mix", level: 1 },
      ambience: { parent: "ambienceBed", level: MIX.defaults.ambience, trim: MIX.ambience },
      ui: { parent: "mix", level: MIX.defaults.ui, trim: MIX.ui },
      music: { parent: "musicBed", level: MIX.defaults.music, trim: MIX.music },
    },
  });
  private limit = new VoiceLimiter({
    sound: { max: 4 },
    sounds: AUDIO.limits as Record<string, { max?: number; gap?: number }>,
  });
  private wired = false;
  private node: AudioWorkletNode | null = null;
  private engOut: Loop[] = [];
  private squeal: Loop[] = [];
  private scrape: Loop[] = [];
  private wind: Loop[] = [];
  private flyers: Loop[] = [];
  private noise: AudioBuffer | null = null;
  private spaces: Spaces | null = null;
  private ambience: Ambience | null = null;
  /** An arena with trains: theirs and the public address (audio/station.ts). */
  station: StationSound | null = null;
  /** An arena with an avalanche (audio/slide.ts). */
  private slide: SlideSound | null = null;
  private arena = "";
  /** Each car's (then each rocket's) way into the two spaces. */
  private sends: { gain: [GainNode, GainNode]; room: number }[] = [];
  private params: AudioParam[][] = [];
  private cars: CarState[] = [];
  private cmds: Command[] = [];
  private musicWant: string | null = null;
  private musicManual = false;
  private player: MusicPlayer | null = null;
  private playerTrack: string | null = null;
  private battleTrack = POOL[0];
  /** The battle track heard last: the next match gets another. */
  private heard = "";
  private stung = false;
  /** The winner's picture is coming (src/ui/scenes.ts): the sting waits for it, the track goes on under the replay. */
  finale = false;
  private backTo = 1;
  private dipTill = 0;
  private dipNext = 0;
  private armed = new Set<number>();
  private limiter: DynamicsCompressorNode | null = null;
  /** The effects as they reach the mix (tools). */
  effects: GainNode | null = null;
  private meterNode: AnalyserNode | null = null;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  private matchWorld: World | null = null;

  constructor() {
    this.audio.bank.register(groupVariants(sfxUrls));
    this.audio.bank.register(groupVariants(stingUrls));
  }

  /** Once the first screen's files are in: builds the graph on the page's context and loads the samples, running or not
   * (the page wakes it: index.html), so the first press is heard at once. */
  begin(): void {
    this.audio.unlock();
  }

  get ready(): boolean {
    return this.audio.ready;
  }

  // ── Front-end API (src/ui/sfx.ts) ──

  /** A menu sound: move / change / select / back / confirm / ready / unready / join / leave / count / go / error / open / close. */
  ui(name: string): void {
    const u = UI[name];
    if (!u || !this.audio.ready) return;
    this.audio.play(u[0], u[1], { bus: "ui", rate: u[2], jitter: 0.02, priority: true });
  }

  /** The menus' music: "menu" (or any track name), null = the game decides (battle music in a match). */
  music(track: string | null): void {
    this.musicManual = track !== null;
    this.musicWant = track;
  }

  /** Volume options, 0..1 each (master x effects / music); the menus may also set buses directly. */
  setVolumes(v: { master: number; sfx: number; music: number }): void {
    this.audio.setLevel("sfx", v.master * v.sfx);
    this.audio.setLevel("ui", v.master * v.sfx);
    this.audio.setLevel("music", v.master * v.music);
  }

  private low = false;
  /** The announcer talking (src/app/announcer): the music and the effects step back under him, a little. */
  under(on: boolean): void {
    const ctx = this.audio.ctx;
    if (!ctx || on === this.low) return;
    this.low = on;
    const tc = on ? 0.05 : 0.2;
    this.stepBack();
    this.audio.bus("sfxBed").gain.setTargetAtTime(on ? MIX.underSfx : 1, ctx.currentTime, tc);
    this.audio.bus("ambienceBed").gain.setTargetAtTime(on ? MIX.underAmbience : 1, ctx.currentTime, tc);
  }

  /** How far back the music stands: for the announcer or for a big blow, whichever asks for more, never both on top of
   * each other. */
  private stepBack(): void {
    const now = this.audio.now;
    const to = Math.min(this.low ? MIX.underMusic : 1, now < this.dipTill ? MIX.dipMusic : 1);
    if (to === this.backTo || !this.audio.ctx) return;
    this.audio.bus("musicBed").gain.setTargetAtTime(to, now, to < this.backTo ? 0.04 : 0.22);
    this.backTo = to;
  }

  /** A big blow: the music gives way for a moment, and not again for the next few seconds. */
  private dip(): void {
    const now = this.audio.now;
    if (now < this.dipNext) return;
    this.dipTill = now + 0.18;
    this.dipNext = now + MIX.dipGap;
    this.stepBack();
  }

  /** The results sting, once a match. */
  sting(): void {
    if (this.stung) return;
    this.stung = true;
    this.audio.play("sting", MIX.sting, { bus: "music", priority: true, jitter: 0 });
  }

  /** The Stadium's crowd reacts (kills, the hoop and the win it sees for itself: audio/crowd.ts). `k`: how big, 0..1. */
  crowd(what: CrowdCall, k = 1, at?: { x: number; y: number; z: number }): void {
    if (this.matchWorld) this.ambience?.crowd?.call(what, k, this.matchWorld.time, at);
  }

  // ── Match ──

  /** A new world: engine profiles per car, a battle track. */
  startMatch(world: World, arena: string): void {
    this.matchWorld = world;
    this.arena = arena;
    this.spaces?.set(arena);
    const rest = POOL.filter((t) => t !== this.heard);
    const asked = new URLSearchParams(location.search).get("music") ?? "";
    this.battleTrack = POOL.includes(asked) ? asked : rest[Math.floor(Math.random() * rest.length)];
    this.stung = false;
    this.armed.clear();
    this.cars = world.cars.map((c) => ({
      profile: PROFILES[CAR_ENGINE[c.model] ?? CAR_ENGINE.base] ?? null,
      thr: 0,
      liftT: 0,
      scrape: 0,
      scrapeHold: 0,
      shield: false,
      invis: false,
      lowBeep: 0,
    }));
    this.node?.port.postMessage({ profiles: this.cars.slice(0, MAXC).map((c) => c.profile) });
    for (const l of [...this.squeal, ...this.scrape, ...this.flyers]) l.set(0, 0, false, 1, 0.02);
  }

  /** Once the context exists: the limiter, the meter, the engine worklet and the loop pools. */
  private wire(): void {
    const ctx = this.audio.ctx;
    if (this.wired || !ctx || !this.audio.ready || !this.audio.bank.has("squeal")) return;
    this.wired = true;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = MIX.limitDb;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.002;
    lim.release.value = 0.15;
    // after the compressor a soft clipper: nothing ever leaves above full scale
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 1024 - 1) * 2;
      curve[i] = Math.abs(x) < 0.8 ? x : Math.sign(x) * (0.8 + 0.19 * Math.tanh((Math.abs(x) - 0.8) / 0.19));
    }
    clip.curve = curve;
    clip.oversample = "2x";
    const pre = ctx.createGain();
    pre.gain.value = 0.5;
    const post = ctx.createGain();
    post.gain.value = 1;
    const mix = this.audio.bus("mix");
    mix.disconnect();
    mix.connect(lim).connect(pre).connect(clip).connect(post).connect(ctx.destination);
    this.limiter = lim;
    // the effects hold their own peaks: a pile-up must not pull the music and the voice down with it at the limiter
    const hold = ctx.createDynamicsCompressor();
    hold.threshold.value = MIX.holdDb;
    hold.knee.value = 0;
    hold.ratio.value = 12;
    hold.attack.value = 0.003;
    hold.release.value = 0.12;
    // (a DynamicsCompressor turns itself up by 0.6 of what it would take off full scale: undone here)
    const even = (this.effects = ctx.createGain());
    even.gain.value = 10 ** ((0.6 * MIX.holdDb * (1 - 1 / 12)) / 20);
    const bed = this.audio.bus("sfxBed");
    bed.disconnect();
    bed.connect(hold).connect(even).connect(mix);
    this.meterNode = ctx.createAnalyser();
    this.meterNode.fftSize = 2048;
    this.meterBuf = new Float32Array(2048);
    post.connect(this.meterNode);
    const sfx = this.audio.bus("sfx");
    const eng = this.audio.bus("engines");
    this.spaces = new Spaces(ctx, sfx);
    ROOMS.forEach((r, i) => this.audio.bus(r).connect(this.spaces!.input[i]));
    this.spaces.set(this.arena);
    this.ambience = new Ambience(ctx, this.audio.bus("ambience"));
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0, b = 0; i < d.length; i++) d[i] = b = b * 0.6 + (Math.random() * 2 - 1) * 0.4;
    for (let i = 0; i < MAXC; i++) {
      this.engOut.push(new Loop(ctx, eng));
      this.squeal.push(new Loop(ctx, sfx));
      this.scrape.push(new Loop(ctx, sfx));
      this.wind.push(new Loop(ctx, sfx, true));
      this.flyers.push(new Loop(ctx, sfx));
      this.squeal[i].start(this.audio.bank.pick("squeal")!);
      this.scrape[i].start(this.audio.bank.pick("scrape")!);
      this.wind[i].start(this.noise);
      this.flyers[i].start(this.audio.bank.pick("rocketfly")!);
    }
    for (let i = 0; i < MAXC * 2; i++) {
      const gain = this.spaces.input.map((to, k) => {
        const g = ctx.createGain();
        g.gain.value = k ? 0 : 1;
        g.connect(to);
        return g;
      }) as [GainNode, GainNode];
      this.sends.push({ gain, room: 0 });
      const from = i < MAXC ? [this.squeal[i], this.scrape[i]] : [this.flyers[i - MAXC]];
      for (const l of from) for (const g of gain) l.pan.connect(g);
      if (i >= MAXC) continue;
      const trim = ctx.createGain();
      trim.gain.value = MIX.engines * MIX.engineSpace;
      this.engOut[i].pan.connect(trim);
      for (const g of gain) trim.connect(g);
    }
    void ctx.audioWorklet
      .addModule(workletUrl)
      .then(() => {
        const node = new AudioWorkletNode(ctx, "rb-engines", {
          numberOfInputs: 0,
          numberOfOutputs: MAXC,
          outputChannelCount: [1, 1, 1, 1],
        });
        for (let i = 0; i < MAXC; i++) {
          node.connect(this.engOut[i].gain, i);
          const p = node.parameters as unknown as Map<string, AudioParam>;
          this.params[i] = [p.get(`rpm${i}`)!, p.get(`thr${i}`)!, p.get(`lvl${i}`)!];
        }
        this.node = node;
        node.port.postMessage({ profiles: this.cars.slice(0, MAXC).map((c) => c.profile) });
      })
      .catch((e) => console.warn("engine worklet failed", e));
  }

  private at(h: Hearing, p: { x: number; y: number; z: number }, owner?: number, o?: PlaceOpts): Spot | null {
    const s = place(h, p.x, p.y, p.z, owner, o);
    return s && Object.assign(s, { room: ROOMS[spaceAt(ARENAS[this.arena], p.x, p.y, p.z)] });
  }

  /** Steers a car's (or, from MAXC on, a rocket's) continuous sounds into the space it is in. */
  private send(i: number, p: { x: number; y: number; z: number }): void {
    const s = this.sends[i];
    const room = spaceAt(ARENAS[this.arena], p.x, p.y, p.z);
    if (!s || s.room === room) return;
    s.room = room;
    s.gain.forEach((g, k) => g.gain.setTargetAtTime(k === room ? 1 : 0, this.audio.now, 0.08));
  }

  private one(id: string, gain: number, where: Spot | null, rate = 1, priority = 0, group: string | null = null): void {
    const a = this.audio;
    if (!where || gain * where.gain < 0.01) return;
    if (!this.limit.admit(id, group, a.now, 0.25)) return;
    a.play(id, gain * (GAIN[id] ?? 1), { place: where, bus: where.room, rate, priority });
  }

  private hook(name: string, where: Spot | null): void {
    const [id, gain, rate] = HOOK[name];
    this.one(id, gain, where, rate, 1);
  }

  /** Sim events of one tick -> one-shots. `cmds` are the tick's commands (throttle for the engines). */
  handle(world: World, events: readonly GameEvent[], hearing: Hearing, cmds?: readonly Command[]): void {
    if (cmds) for (let i = 0; i < cmds.length; i++) this.cmds[i] = cmds[i];
    this.ambience?.crowd?.handle(world, events);
    if (!this.audio.ready) return;
    this.station?.handle(world, events, hearing);
    this.slide?.handle(world, events, hearing);
    const h = hearing;
    for (const e of events) {
      switch (e.type) {
        case "fire": {
          const id = FIRE[e.weapon];
          if (id) this.one(id, 1, this.at(h, e.pos, e.car), pitch(world.cars[e.car].T.car.size), 1, "fire");
          if (e.weapon === "missile") {
            const s = world.shots.find((x) => x.owner === e.car && x.kind === "missile" && x.born >= world.time - 0.05);
            const tgt = s && s.target >= 0 ? world.cars[s.target] : null;
            if (tgt) this.one("lock", 1, this.at(h, tgt.body.pos, tgt.id, MINOR), 1, 2);
          }
          break;
        }
        case "hit":
          if (e.weapon === "crash") break;
          if (e.weapon === "ooze") {
            this.hook("sizzle", this.at(h, e.pos, e.car));
            break;
          }
          if (e.weapon === "ram" && !e.shielded) this.hook("ramhit", this.at(h, e.pos, e.car));
          if (e.shielded) this.one("shieldhit", 1, this.at(h, e.pos, e.car), 1, 1);
          else this.one("hit", Math.min(1, 0.55 + e.dmg / 60), this.at(h, e.pos, e.car), 1, 1);
          break;
        case "kill":
          if (e.killer >= 0 && e.killer !== e.victim) {
            const k = world.cars[e.killer];
            this.one("kill", 1, this.at(h, k.body.pos, k.id, MINOR), 1, 3);
          }
          break;
        case "explode":
          if (e.kind === "car") {
            this.one("bigboom", 1, this.at(h, e.pos), pitch(e.size), 3);
            this.dip();
            this.audio.duck(["engines"], 0.6, { attack: 0.02, hold: 0.3, release: 0.5 });
          } else {
            this.one("boom", Math.min(1, 0.6 + e.radius / 15), this.at(h, e.pos), pitch(e.size), 2);
          }
          break;
        case "impact":
          this.one("bump", 0.35, this.at(h, e.pos), 1.5, 0);
          break;
        case "bounce":
          if (e.speed < 2.5) this.hook("grenadeRoll", this.at(h, e.pos));
          else this.one("gbounce", Math.min(1, 0.35 + e.speed / 14), this.at(h, e.pos), 1, 0);
          break;
        case "burnout":
          this.hook("rocketout", this.at(h, e.pos));
          break;
        case "pickup":
          this.one(POWER_SOUND[e.kind] ?? "pickup", 1, this.at(h, e.pos, e.car, MINOR), 1, 2);
          break;
        case "empty":
          this.one("empty", 1, this.at(h, world.cars[e.car].body.pos, e.car, MINOR), 1, 1);
          break;
        case "respawn":
          this.one("respawn", 1, this.at(h, world.cars[e.car].body.pos, e.car), 1, 2);
          break;
        case "crash": {
          const where = this.at(h, e.pos, e.car);
          if (e.speed < 7) this.one("bump", 0.5 + e.speed / 14, where, 1, 1);
          else this.one("crash", Math.min(1, 0.4 + e.speed / 30), where, e.speed > 25 ? 0.9 : 1, 2);
          break;
        }
        case "land": {
          if (e.speed < 2.5) break;
          const where = this.at(h, world.cars[e.car].body.pos, e.car);
          this.one("land", Math.min(1, 0.25 + e.speed / 14), where, e.speed > 12 ? 0.9 : 1, 1);
          if (e.speed > 14) this.one("bump", 0.6, where, 0.8, 1);
          break;
        }
        case "scrape": {
          const c = this.cars[e.car];
          if (c) {
            c.scrape = Math.max(c.scrape * 0.7, Math.min(1, e.speed / 18));
            c.scrapeHold = 0.15;
          }
          break;
        }
        case "wings":
          this.one(e.open ? "wingout" : "wingin", 1, this.at(h, world.cars[e.car].body.pos, e.car), 1, 1);
          break;
        case "wheelOff":
          this.one("wheeloff", 1, this.at(h, e.pos, e.car), 1, 2);
          this.one("clank", 0.8, this.at(h, e.pos, e.car), 0.8, 1);
          break;
        case "mine":
          this.one("minedrop", 1, this.at(h, e.pos, e.owner), pitch(world.cars[e.owner]?.T.car.size), 1);
          break;
        case "fizzle":
          this.one("minebeep", 0.5, this.at(h, e.pos, e.owner), 0.45, 1);
          break;
        case "disarm":
          this.one("minebeep", 0.8, this.at(h, e.pos, e.car), 0.7, 1);
          break;
        case "sonic":
          this.one("sonic", 1, this.at(h, e.pos, e.owner), pitch(world.cars[e.owner]?.T.car.size), 3);
          break;
        case "boost":
          this.one("boost", 1, this.at(h, world.cars[e.car].body.pos, e.car), 1, 1);
          break;
        case "wingboost":
          // borrowed: the boost pad's whoosh, a little higher (AUDIO: a wing-thrust sample would be better)
          this.one("boost", 0.8, this.at(h, world.cars[e.car].body.pos, e.car), 1.15, 1);
          break;
        case "dash":
          // (borrowed: the pad's whoosh, shorter and sharper for its pitch, on a kick of exhaust)
          this.one("boost", 1, this.at(h, e.pos, e.car), 1.45, 2);
          this.one("blowoff", 0.6, this.at(h, e.pos, e.car), 0.8, 1);
          break;
        case "rule": {
          // Gun Game (borrowed from the menus: AUDIO could give it its own)
          const c = e.car >= 0 ? this.at(h, world.cars[e.car].body.pos, e.car, MINOR) : null;
          if (e.what === "gunUp") this.one("ui_confirm", 1, c, 1.15, 3);
          else if (e.what === "gunDown") this.one("ui_error", 0.8, c, 0.8, 2);
          else if (e.what === "gunFinal")
            this.audio.play("go", 0.8, { bus: "ui", rate: 0.85, jitter: 0, priority: true });
          break;
        }
        case "win":
          if (!this.finale) this.sting();
          break;
      }
    }
  }

  /** A homing shot has a car with a view here in its sights; `near`: it is nearly there. */
  warn(car: number, near: boolean, world: World, h: Hearing): void {
    if (!this.audio.ready) return;
    const where = this.at(h, world.cars[car].body.pos, car, MINOR);
    if (near) this.one("minebeep", 0.9, where, 1.9, 3);
    else this.one("lock", 1, where, 1, 3);
  }

  /** A big blow to someone with a view here: a thud under its own sound, and everything else held back behind it. */
  blow(what: "hit" | "kill" | "wreck", car: number, at: { x: number; y: number; z: number }, h: Hearing): void {
    const a = this.audio;
    if (!a.ready) return;
    const where = this.at(h, at, car, MINOR);
    if (what === "kill") return this.one("clank", 0.9, where, 0.7, 3);
    this.one("boom", what === "wreck" ? 1 : 0.8, where, 0.5, 3);
    this.dull[car] = a.now + (what === "wreck" ? 0.6 : 0.35);
    this.dip();
    a.duck(["engines"], 0.4, { attack: 0.01, hold: 0.15, release: 0.4 });
  }
  /** Till when each car's engine is heard through a blow. */
  private dull = [0, 0, 0, 0];

  /** Silence the world (menus over an idle game). */
  quiet(): void {
    this.audio.frame();
    this.wire();
    this.updateMusic(this.musicManual ? this.musicWant : null, 1);
    this.ambience?.stop();
    this.station?.stop();
    this.slide?.stop();
    if (!this.audio.ready) return;
    for (const l of [...this.engOut, ...this.squeal, ...this.scrape, ...this.wind, ...this.flyers]) l.set(0, 0, false);
    for (const p of this.params) p[2].value = 0;
  }

  /** Every frame: continuous sounds, alarms, ambience, music. `mode` is the game's ("match" plays battle music and the
   * arena's ambience); `hour` 0..24, null where there is none. */
  update(world: World, hearing: Hearing, paused: boolean, mode: string, hour: number | null = null): void {
    const a = this.audio;
    a.frame();
    this.wire();
    if (!a.ready || !this.wired) {
      this.battleMusic(world, mode, paused);
      return;
    }
    const h = hearing;
    this.spaces?.hour(nightness(hour));
    if (mode === "match") this.ambience?.update(world, this.arena, h, hour, paused);
    else this.ambience?.stop();
    if (mode === "match" && world.spec.arena.trains && this.spaces) {
      this.station ??= new StationSound(a.ctx!, a.bus("sfx"), a.bus("sfx"), this.spaces);
      this.station.update(world, h, this.arena, paused, this.low);
    } else this.station?.stop();
    if (mode === "match" && world.spec.arena.slide && this.spaces) {
      this.slide ??= new SlideSound(a.ctx!, a.bus("sfx"), this.spaces);
      this.slide.update(world, h, paused);
    } else this.slide?.stop();
    const dt = 1 / 60;
    const mute = paused;
    // more players, more engines on one output: each one a little quieter
    const crowd = h.views.length > 1 ? 1.25 / Math.sqrt(h.views.length) : 1;
    for (let i = 0; i < MAXC; i++) {
      const car = world.cars[i];
      const st = this.cars[i];
      if (!car || !st || !car.alive || mute) {
        this.engOut[i].set(0, 0, false, 1, 0.08);
        this.squeal[i].set(0, 0, false);
        this.scrape[i].set(0, 0, false);
        if (this.params[i]) this.params[i][2].value = 0;
        continue;
      }
      const b = car.body;
      const where = this.at(h, b.pos, car.id);
      this.send(i, b.pos);
      const g = where?.gain ?? 0;
      const pan = where?.pan ?? 0;
      const muf = (where?.muffle ?? false) || a.now < this.dull[i];
      // engine
      const thr = this.cmds[i]?.throttle ?? 0;
      const p = st.profile;
      if (p && this.params[i]) {
        const q = b.q;
        const fx = 2 * (q.x * q.z + q.w * q.y);
        const fy = 2 * (q.y * q.z - q.w * q.x);
        const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        const vf = b.vel.x * fx + b.vel.y * fy + b.vel.z * fz;
        const rpm = engineRpm(p, {
          speed: vf,
          gear: b.gear,
          gears: car.T.car.gears,
          top: car.T.car.topSpeed,
          throttle: thr,
          airborne: b.airTime > 0.15,
          shiftT: b.shiftT,
          rev: isManual(car.T.car) ? revs(car.T.car, car.T.gearbox, b) : undefined,
        });
        const dop = this.doppler(h, car.id, b.pos, b.vel);
        this.params[i][0].value = rpm * dop;
        this.params[i][1].value = thr;
        this.params[i][2].value = g > 0.002 ? 1 : 0;
        const own = hasView(h, car.id);
        this.engOut[i].set(g * crowd * (own ? MIX.ownEngine : MIX.otherEngine), pan, muf, 1, 0.05);
        // lift-off at high revs: turbo dump and backfires
        const rpmN = (rpm - p.idle) / (p.redline - p.idle);
        if (st.thr - thr > 0.6 && rpmN > 0.5 && st.liftT <= 0) {
          st.liftT = 0.6;
          if (p.turbo > 0) this.one("blowoff", 0.7 * p.turbo, where, 1, 1);
          if (p.crackle >= 0.8 && Math.random() < 0.7) {
            a.play("backfire", g * (GAIN.backfire ?? 1) * 0.8, {
              place: where,
              bus: where?.room,
              at: 0.06 + Math.random() * 0.15,
              priority: 1,
            });
            if (p.crackle > 1.2 && Math.random() < 0.6)
              a.play("backfire", g * (GAIN.backfire ?? 1) * 0.6, {
                place: where,
                bus: where?.room,
                at: 0.3 + Math.random() * 0.2,
              });
          }
        }
        st.liftT -= dt;
        st.thr = thr;
      }
      // tyres: the worst sideways slip of a wheel on the ground
      let slip = 0;
      for (const w of b.wheels) if (w.contact && w.slip > slip) slip = w.slip;
      const sq = Math.max(0, Math.min(1, (slip - 3) / 9));
      this.squeal[i].set(g * sq * sq * MIX.squeal, pan, muf, 0.92 + 0.16 * sq, 0.05);
      // walls
      st.scrapeHold -= dt;
      if (st.scrapeHold <= 0) st.scrape *= 0.8;
      this.scrape[i].set(g * st.scrape * MIX.scrape, pan, muf, 0.9 + 0.2 * st.scrape, 0.04);
      // alarms and power-ups running out (only for players with a view)
      const hpk = car.hp / car.T.car.hp;
      st.lowBeep -= dt;
      if (hpk < 0.25 && st.lowBeep <= 0 && hasView(h, car.id)) {
        st.lowBeep = hpk < 0.12 ? 0.55 : 0.95;
        this.one("lowhp", 1, this.at(h, b.pos, car.id, MINOR), 1, 2);
      }
      const shield = world.time < car.shieldUntil;
      const invis = world.time < car.invisUntil;
      if ((st.shield && !shield) || (st.invis && !invis))
        this.one("powerdown", 1, this.at(h, b.pos, car.id, MINOR), 1, 1);
      st.shield = shield;
      st.invis = invis;
    }
    // wind and the wing glide: one per view, its own car's speed
    for (let v = 0; v < MAXC; v++) {
      const view = h.views[v];
      const car = view?.owner !== undefined ? world.cars[view.owner] : undefined;
      if (!car || !car.alive || mute) {
        this.wind[v].set(0, 0, false);
        continue;
      }
      const b = car.body;
      const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
      const k = Math.min(1, sp / 70);
      const glide = b.wingsOpen;
      const air = b.airTime > 0.2 ? 1 : 0;
      this.wind[v].set(
        (k * k * (0.5 + 0.3 * air) + glide * 0.5 * k) * MIX.wind,
        (view.left + view.span / 2) * 2 - 1,
        false,
        1,
        0.15,
      );
      this.wind[v].aim(this.wind[v].lp.frequency, 350 + 1500 * k - 200 * glide, 0.15);
      this.wind[v].aim(this.wind[v].lp.Q, 0.7 + glide * 1.5, 0.15);
    }
    // rockets and missiles in flight: the closest four
    let n = 0;
    for (const s of world.shots) {
      if (n >= MAXC) break;
      if ((s.kind !== "rocket" && s.kind !== "missile") || s.burnt) continue;
      const w = place(h, s.pos.x, s.pos.y, s.pos.z);
      if (!w || mute) continue;
      this.send(MAXC + n, s.pos);
      this.flyers[n++].set(w.gain * MIX.rocketfly, w.pan, w.muffle, s.kind === "missile" ? 1.3 : 0.9, 0.03);
    }
    for (; n < MAXC; n++) this.flyers[n].set(0, 0, false, 1, 0.05);
    // mines arming
    for (const m of world.mines)
      if (!this.armed.has(m.id) && world.time - m.born > world.T.weapons.mine.arm) {
        this.armed.add(m.id);
        this.one("minebeep", 1, this.at(h, m.pos, m.owner), 1, 1);
      }
    this.battleMusic(world, mode, paused);
  }

  /** The battle's track from the opening to the win, and on, lower, under the replay till the winner's sting. */
  private battleMusic(world: World, mode: string, paused: boolean): void {
    const on = mode === "match" && (!world.over || (this.finale && !this.stung));
    if (on && !this.musicManual) this.heard = this.battleTrack;
    this.updateMusic(
      this.musicManual ? this.musicWant : on ? this.battleTrack : null,
      paused ? 0.45 : world.over && !this.musicManual ? MIX.replayMusic : 1,
    );
  }

  /** Doppler for a car against the nearest view (its own view hears no shift). */
  private doppler(h: Hearing, id: number, p: { x: number; z: number }, v: { x: number; z: number }): number {
    let best = Infinity;
    let f = 1;
    const w = this.matchWorld;
    for (const l of h.views) {
      if (l.owner === id) return 1;
      const dx = p.x - l.x;
      const dz = p.z - l.z;
      const d = Math.hypot(dx, dz);
      if (d >= best || d < 0.5) continue;
      best = d;
      const lv = l.owner !== undefined && w ? w.cars[l.owner]?.body.vel : undefined;
      const rx = v.x - (lv?.x ?? 0);
      const rz = v.z - (lv?.z ?? 0);
      const closing = -(rx * dx + rz * dz) / d;
      f = 1 + Math.max(-0.12, Math.min(0.12, (closing / 343) * MIX.doppler));
    }
    return f;
  }

  private track: { url: string; buf: Promise<AudioBuffer> } | null = null;
  private loadTrack(url: string): Promise<AudioBuffer> {
    if (this.track?.url !== url) {
      const ctx = this.audio.ctx!;
      const get = async (tries: number): Promise<AudioBuffer> => {
        try {
          return await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
        } catch (e) {
          if (tries < 2) {
            await new Promise((r) => setTimeout(r, 2000));
            return get(tries + 1);
          }
          console.warn("no music:", e);
          throw e;
        }
      };
      this.track = { url, buf: get(0) };
    }
    return this.track.buf;
  }

  private updateMusic(want: string | null, level: number): void {
    this.stepBack();
    if (want !== this.playerTrack) {
      this.player?.stop(1.2);
      this.player = null;
      this.playerTrack = want;
      const meta = want ? (MUSIC as Record<string, { loopStart?: number; loopEnd?: number }>)[want] : undefined;
      const url = want ? trackUrl(want) : undefined;
      this.track = null;
      if (want && url)
        this.player = new MusicPlayer(
          this.audio,
          {
            [want]: {
              url,
              loopStart: meta?.loopStart,
              loopEnd: meta?.loopEnd,
              gain: want === "menu" ? MIX.menuMusic : 1,
            },
          },
          { prefetch: false, fade: 1.2, load: (u) => this.loadTrack(u) },
        );
    }
    // (waiting for the first press: the track is fetched meanwhile, and starts from its top on it)
    const url = want ? trackUrl(want) : undefined;
    if (url && this.audio.ctx && !this.audio.ready) void this.loadTrack(url).catch(() => undefined);
    if (this.player) {
      this.player.set(this.playerTrack, level);
      this.player.update();
    }
  }

  /** Output meter for tools: RMS and peak (dBFS) of the last ~43 ms after the limiter, and its gain reduction. */
  meter(): { rms: number; peak: number; reduction: number } | null {
    if (!this.meterNode || !this.meterBuf || !this.limiter) return null;
    this.meterNode.getFloatTimeDomainData(this.meterBuf);
    let s = 0;
    let pk = 0;
    for (const x of this.meterBuf) {
      s += x * x;
      pk = Math.max(pk, Math.abs(x));
    }
    const db = (v: number) => 20 * Math.log10(v + 1e-9);
    return { rms: db(Math.sqrt(s / this.meterBuf.length)), peak: db(pk), reduction: this.limiter.reduction };
  }
}
