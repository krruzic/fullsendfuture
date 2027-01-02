// Runs buildArenaGeo off the main thread (src/view/arenaPrep.ts starts one per arena load and ends it after).
import {
  buildArenaGeo,
  buildAside,
  buffersOf,
  type ArenaAside,
  type ArenaGeo,
  type ArenaGeoInput,
} from "./arenaGeo.ts";

/** What it is asked for: an arena's geometry (`alone`: all of it, else without what a second worker makes: buildAside), or that. */
export type ArenaAsk = { q: ArenaGeoInput; alone: boolean } | { aside: Pick<ArenaGeoInput, "def" | "files"> };

/** What comes back: how many stages are done, then the geometry, or why there is none. */
export type ArenaReply = { stage: number } | { geo: ArenaGeo } | { aside: ArenaAside } | { error: string };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<ArenaAsk>) => void) | null;
  postMessage(data: ArenaReply, move?: Transferable[]): void;
};
port.onmessage = (e) => {
  try {
    if ("aside" in e.data) {
      const aside = buildAside(e.data.aside);
      return port.postMessage({ aside }, buffersOf(aside));
    }
    let stage = 0;
    const { q, alone } = e.data;
    const geo = buildArenaGeo(
      q,
      () => port.postMessage({ stage: ++stage }),
      alone ? undefined : { nav: null as never, navPile: null, seams: null },
    );
    port.postMessage({ geo }, buffersOf(geo));
  } catch (err) {
    port.postMessage({ error: String(err) });
  }
};
