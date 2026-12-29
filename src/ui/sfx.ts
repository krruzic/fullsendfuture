// Menu sounds. The menus only ever call uiSound(name) and menuMusic(on); AUDIO's own UI sound API takes over when
// `Sound` grows `ui(name)` / `music(track)` methods (docs/handoff.md). Until then: short synth blips on a "ui" bus.
// Bus levels follow the options (master x effects / music); the game's world sounds are turned down in the attract
// and the previews.
import type { Sound } from "../app/sound.ts";

export type UiSoundName =
  | "move"
  | "select"
  | "back"
  | "ready"
  | "unready"
  | "join"
  | "leave"
  | "count"
  | "go"
  | "error"
  | "open"
  | "close"
  | "change";

interface AudioHooks {
  ui?: (name: string) => void;
  music?: (track: string | null) => void;
}

let sound: (Sound & AudioHooks) | null = null;
let levels = { master: 0.8, sfx: 0.8, music: 0.8, ambience: 0.8, voice: 0.9 };
let world = 1;

export function bindSound(s: Sound): void {
  sound = s as Sound & AudioHooks;
  applyLevels();
}

export function setLevels(l: typeof levels): void {
  levels = { ...l };
  applyLevels();
}

/** How loud the game world is (1 in a match, low behind the title, 0 behind the menus' previews). */
export function setWorldLevel(v: number): void {
  world = v;
  applyLevels();
}

function applyLevels(): void {
  const a = sound?.audio;
  if (!a) return;
  a.setLevel("sfx", levels.master * levels.sfx * world);
  a.setLevel("ui", levels.master * levels.sfx);
  a.setLevel("music", levels.master * levels.music);
  a.setLevel("ambience", levels.master * levels.ambience * world);
  a.setLevel("voice", levels.master * levels.voice);
}

const BLIPS: Record<UiSoundName, [number, number, number, number, OscillatorType][]> = {
  // [from Hz, to Hz, seconds, gain, wave] per note, played in sequence
  move: [[1320, 1180, 0.05, 0.05, "triangle"]],
  change: [[990, 1180, 0.05, 0.05, "triangle"]],
  select: [
    [880, 880, 0.06, 0.07, "square"],
    [1320, 1320, 0.09, 0.06, "square"],
  ],
  back: [[660, 440, 0.09, 0.06, "triangle"]],
  open: [[520, 1040, 0.12, 0.05, "sawtooth"]],
  close: [[1040, 520, 0.1, 0.05, "sawtooth"]],
  join: [
    [660, 660, 0.06, 0.07, "square"],
    [990, 990, 0.06, 0.07, "square"],
    [1320, 1320, 0.1, 0.06, "square"],
  ],
  leave: [
    [990, 990, 0.06, 0.06, "square"],
    [660, 660, 0.1, 0.06, "square"],
  ],
  ready: [
    [784, 784, 0.07, 0.08, "square"],
    [1175, 1175, 0.07, 0.08, "square"],
    [1568, 1568, 0.16, 0.07, "square"],
  ],
  unready: [[700, 350, 0.14, 0.06, "triangle"]],
  count: [[880, 880, 0.12, 0.09, "square"]],
  go: [[1760, 1760, 0.4, 0.09, "square"]],
  error: [[180, 140, 0.16, 0.08, "sawtooth"]],
};

export function uiSound(name: UiSoundName): void {
  if (!sound) return;
  if (sound.ui) return sound.ui(name);
  const a = sound.audio;
  if (!a.ready) return;
  let at = 0;
  for (const [from, to, dur, gain, type] of BLIPS[name]) {
    a.tone({ from, to, dur, gain, type, at, bus: "ui" });
    at += dur * 0.85;
  }
}

let musicOn: boolean | null = null;

export function menuMusic(on: boolean): void {
  if (musicOn === on) return;
  musicOn = on;
  sound?.music?.(on ? "menu" : null);
}
