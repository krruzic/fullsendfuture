// Runs the culling walks off the main thread (src/view/cull.ts asks, src/view/cullWalk.ts answers).
import { Walker, type Source } from "./cullWalk.ts";
import type { Occluder } from "./occluders.ts";

export type Ask =
  | { arena: number; sources: Source[]; occluders: Occluder[] }
  | { arena: number; view: number; answer: Answer; camera: Float64Array };
/** What a walk fills in; the arrays go back and forth, none is made twice. */
export interface Answer {
  guard: Float64Array;
  runs: Int32Array;
  at: Int32Array;
}

const port = self as unknown as {
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
  postMessage(data: unknown, move: Transferable[]): void;
};
let walker: Walker | null = null;
port.onmessage = ({ data }) => {
  if ("sources" in data) {
    walker = new Walker(data.sources, data.occluders);
    return;
  }
  const { guard, runs, at } = data.answer;
  walker!.run(data.camera, guard, runs, at);
  port.postMessage(data, [guard.buffer, runs.buffer, at.buffer, data.camera.buffer]);
};
