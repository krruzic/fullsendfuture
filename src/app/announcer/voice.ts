// The announcer's recordings: packs of short MP3 clips, one download each (tools/announcer/pack.ts writes them to
// public/voice/ and their index to data/voice.json). Nothing is fetched before a screen that needs it asks (`want`): the
// menu pack with the car select, the shared one, the arena's and the mode's with the loading card. A pack stays
// compressed in memory; a clip is decoded when it is about to be said (a second or two of speech: a few ms) and a handful are
// kept. A line whose pack isn't here yet is simply not picked.
import type { Sound } from "../sound.ts";
import index from "../../../data/voice.json" with { type: "json" };

interface Pack {
  file: string;
  /** Clip -> [offset, bytes, seconds]. */
  clips: Record<string, [number, number, number]>;
}
const PACKS = index.packs as unknown as Record<string, Pack>;
/** Decoded clips kept. */
const KEEP = 12;
/** Between the two halves of an address and call. */
const BREATH = 0.12;

export class Voice {
  /** Whether anything is recorded at all. */
  readonly any = Object.keys(PACKS).length > 0;
  private bytes = new Map<string, ArrayBuffer>();
  private asked = new Set<string>();
  private at = new Map<string, { pack: string; clip: [number, number, number] }>();
  private made = new Map<string, Promise<AudioBuffer>>();
  private on: AudioBufferSourceNode[] = [];
  private gain: GainNode | null = null;
  private turn = 0;

  constructor(private sound: Sound) {
    for (const [pack, p] of Object.entries(PACKS))
      for (const [id, clip] of Object.entries(p.clips)) this.at.set(id, { pack, clip });
  }

  /** Fetches packs that aren't here (unknown names are nothing recorded yet). */
  want(packs: string[]): void {
    for (const name of packs) {
      const p = PACKS[name];
      if (!p || this.asked.has(name)) continue;
      this.asked.add(name);
      fetch(`${import.meta.env.BASE_URL}voice/${p.file}`)
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          this.bytes.set(name, await r.arrayBuffer());
        })
        .catch((e: unknown) => {
          console.warn(`no announcer pack ${name}:`, e);
          this.asked.delete(name);
        });
    }
  }

  /** Lets the arenas and modes of other matches go. */
  keep(packs: string[]): void {
    for (const name of [...this.bytes.keys()])
      if (!packs.includes(name)) {
        this.bytes.delete(name);
        this.asked.delete(name);
      }
  }

  has(clips: string[]): boolean {
    return clips.every((c) => {
      const a = this.at.get(c);
      return !!a && this.bytes.has(a.pack);
    });
  }

  /** How long clips take one after the other (s). */
  length(clips: string[]): number | undefined {
    if (!clips.length || !clips.every((c) => this.at.has(c))) return undefined;
    return clips.reduce((s, c) => s + this.at.get(c)!.clip[2], 0) + BREATH * (clips.length - 1);
  }

  private decode(id: string): Promise<AudioBuffer> {
    let b = this.made.get(id);
    if (!b) {
      const { pack, clip } = this.at.get(id)!;
      b = this.sound.audio.ctx!.decodeAudioData(this.bytes.get(pack)!.slice(clip[0], clip[0] + clip[1]));
      this.made.set(id, b);
      if (this.made.size > KEEP) this.made.delete(this.made.keys().next().value!);
    }
    return b;
  }

  /** Plays clips one after the other; their length in seconds, or null (no sound yet, or not recorded). */
  say(clips: string[]): number | null {
    const ctx = this.sound.audio.ctx;
    if (!ctx || !this.sound.ready || !clips.length || !this.has(clips)) return null;
    const secs = this.length(clips)!;
    this.stop();
    const turn = this.turn;
    void Promise.all(clips.map((c) => this.decode(c)))
      .then((bufs) => {
        if (turn !== this.turn) return;
        const g = (this.gain = ctx.createGain());
        g.connect(this.sound.audio.bus("voice"));
        let t = ctx.currentTime + 0.01;
        this.on = bufs.map((buffer) => {
          const s = ctx.createBufferSource();
          s.buffer = buffer;
          s.connect(g);
          s.start(t);
          t += buffer.duration + BREATH;
          return s;
        });
        this.on[this.on.length - 1].onended = () => g.disconnect();
      })
      .catch((e: unknown) => console.warn("announcer clip:", e));
    return secs;
  }

  /** Cut off, quickly but without a click. */
  stop(): void {
    this.turn++;
    const ctx = this.sound.audio.ctx;
    if (!ctx || !this.gain) return;
    this.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    for (const s of this.on) {
      try {
        s.stop(ctx.currentTime + 0.1);
      } catch {
        // already over
      }
    }
    this.on = [];
    this.gain = null;
  }
}
