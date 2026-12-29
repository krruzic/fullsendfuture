// Draws the venue map's sheets off the main thread (src/ui/venueSheets.ts): one message in, a picture out for each.
import { drawSheet, readStreets, SHEETS, sheetSize } from "./venueSheets.ts";

export interface SheetsAsk {
  url: string;
  scale: number;
  /** sheet ids, the one wanted first at the front */
  order: string[];
}
export type SheetsReply = { id: string; pic: ImageBitmap } | { done: true } | { error: string };

const post = (self as unknown as { postMessage(d: SheetsReply, move?: Transferable[]): void }).postMessage.bind(self);

self.onmessage = async (e: MessageEvent<SheetsAsk>) => {
  try {
    const r = await fetch(e.data.url);
    if (!r.ok) throw new Error(`${e.data.url}: ${r.status}`);
    const L = readStreets(await r.arrayBuffer());
    for (const id of e.data.order) {
      const d = SHEETS.find((s) => s.id === id)!;
      const cv = new OffscreenCanvas(...sheetSize(d, e.data.scale));
      drawSheet(cv.getContext("2d")!, L, d, e.data.scale);
      const pic = cv.transferToImageBitmap();
      post({ id, pic }, [pic]);
    }
    post({ done: true });
  } catch (err) {
    post({ error: String(err) });
  }
};
