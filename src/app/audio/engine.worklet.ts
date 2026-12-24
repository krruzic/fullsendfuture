// AudioWorklet: every car's engine in one processor (src/app/audio/engineDsp.ts), one mono output per car. The
// client sets rpm / throttle / level per car as k-rate params every frame and sends the profiles once per match
// ({ profiles: (EngineProfile | null)[] }). A voice at level 0 writes silence and costs next to nothing.
import { EngineVoice, type EngineProfile } from "./engineDsp.ts";

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const MAX_ENGINES = 4;
const RPM = ["rpm0", "rpm1", "rpm2", "rpm3"];
const THR = ["thr0", "thr1", "thr2", "thr3"];
const LVL = ["lvl0", "lvl1", "lvl2", "lvl3"];

class Engines extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const d = [];
    for (let i = 0; i < MAX_ENGINES; i++)
      d.push(
        { name: RPM[i], defaultValue: 800, minValue: 0, maxValue: 30000, automationRate: "k-rate" },
        { name: THR[i], defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
        { name: LVL[i], defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      );
    return d;
  }

  private voices: (EngineVoice | null)[] = [];

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<{ profiles: (EngineProfile | null)[] }>) => {
      this.voices = e.data.profiles.map((p, i) => (p ? new EngineVoice(p, sampleRate, i + 1) : null));
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    for (let i = 0; i < MAX_ENGINES; i++) {
      const out = outputs[i]?.[0];
      const v = this.voices[i];
      if (!out) continue;
      if (!v) {
        out.fill(0);
        continue;
      }
      v.rpm = params[RPM[i]][0];
      v.throttle = params[THR[i]][0];
      v.level = params[LVL[i]][0];
      v.process(out, out.length);
    }
    return true;
  }
}

registerProcessor("rb-engines", Engines);
