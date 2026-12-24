// The move from rushbattle.couchbox.games to fsf.couchbox.games (the rename to FULL SEND FUTURE). Browser storage
// doesn't cross origins, so the old host serves only public/moved.html: it packs this game's keys (the setup save and
// the tag book) into the URL fragment (#import=..., never sent to a server) and sends the player to the same path on
// the new host. Here, at boot, a key from the fragment is taken in only where this host has none of its own yet, then
// the fragment is dropped. As Heroes in a Hurry's handoff (quicklore src/app/handoff.ts).
import { TAGS_KEY } from "../tags/book.ts";
import { SAVE_KEY } from "../ui/setup.ts";

/** The keys that move (public/moved.html packs the same list). */
export const MOVED_KEYS = [SAVE_KEY, TAGS_KEY];
const TAG = "#import=";

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const fromB64 = (s: string): Uint8Array => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** The fragment's payload ("z" + deflated base64url, or "j" + base64url) back to JSON text (null: unreadable). */
export async function decodeMoved(s: string): Promise<string | null> {
  try {
    const bytes = fromB64(s.slice(1));
    if (s[0] === "j") return new TextDecoder().decode(bytes);
    if (s[0] === "z") {
      const out = new Response(
        new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")),
      );
      return new TextDecoder().decode(await out.arrayBuffer());
    }
  } catch {
    // unreadable
  }
  return null;
}

/** Takes the moved keys ({ key: raw value }) into storage where it has none; returns the keys taken. */
export function importMoved(storage: Store, json: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!data || typeof data !== "object") return [];
  const taken: string[] = [];
  for (const k of MOVED_KEYS) {
    const v = (data as Record<string, unknown>)[k];
    if (typeof v !== "string" || storage.getItem(k) !== null) continue;
    try {
      JSON.parse(v);
    } catch {
      continue;
    }
    storage.setItem(k, v);
    taken.push(k);
  }
  return taken;
}

/** At boot, before the saves load: a handed-over save taken in and the fragment dropped. */
export async function takeHandoff(loc: Location = location, storage: Store = localStorage): Promise<void> {
  if (!loc.hash.startsWith(TAG)) return;
  const json = await decodeMoved(loc.hash.slice(TAG.length));
  if (json) importMoved(storage, json);
  history.replaceState(null, "", loc.pathname + loc.search);
}
