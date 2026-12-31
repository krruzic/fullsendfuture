// Runs buildArenaGeo off the main thread (src/view/arenaPrep.ts starts one per arena load and ends it after).
import { buildArenaGeo, buffersOf, type ArenaGeo, type ArenaGeoInput } from "./arenaGeo.ts";

/** What comes back: how many stages are done, then the geometry, or why there is none. */
export type ArenaReply = { stage: number } | { geo: ArenaGeo } | { error: string };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<ArenaGeoInput>) => void) | null;
  postMessage(data: ArenaReply, move?: Transferable[]): void;
};
port.onmessage = (e) => {
  try {
    let stage = 0;
    const geo = buildArenaGeo(e.data, () => port.postMessage({ stage: ++stage }));
    port.postMessage({ geo }, buffersOf(geo));
  } catch (err) {
    port.postMessage({ error: String(err) });
  }
};
