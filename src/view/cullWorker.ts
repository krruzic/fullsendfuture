// Runs the culling walks off the main thread (src/view/cull.ts asks, src/view/cullWalk.ts answers).
import { Walker, type Boxes, type Openings, type Source } from "./cullWalk.ts";
import type { Occluder } from "./occluders.ts";

export type Ask =
  | { arena: number; sources: Source[]; occluders: Occluder[]; boxes: Boxes; openings: Openings | null }
  | { arena: number; view: number; answer: Answer; camera: Float64Array; lamp: boolean };
/** What a walk fills in; the arrays go back and forth, none is made twice. */
export interface Answer {
  guard: Float64Array;
  runs: Int32Array;
  at: Int32Array;
  shut: Uint8Array;
}

const port = self as unknown as {
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
  postMessage(data: unknown, move: Transferable[]): void;
};
let walker: Walker | null = null;
port.onmessage = ({ data }) => {
  if ("sources" in data) {
    walker = new Walker(data.sources, data.occluders, data.boxes, data.openings);
    return;
  }
  const { guard, runs, at, shut } = data.answer;
  walker!.run(data.camera, guard, runs, at, shut, data.lamp);
  port.postMessage(data, [guard.buffer, runs.buffer, at.buffer, shut.buffer, data.camera.buffer]);
};
