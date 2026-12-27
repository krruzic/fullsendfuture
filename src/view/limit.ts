// Nothing on the way into a battle waits for ever: a wait with a time limit, a second try for a download.

/** `p`, or a rejection when it has not settled after `ms`. */
export function limit<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((done, fail) => {
    const t = setTimeout(() => fail(new Error(`${what}: nothing after ${ms / 1000} s`)), ms);
    p.then(done, fail).finally(() => clearTimeout(t));
  });
}

/** Resolves when `p` has settled or `ms` are over; what went wrong goes to the console. */
export function settled(p: Promise<unknown>, ms: number, what: string): Promise<void> {
  return limit(p, ms, what).then(
    () => undefined,
    (e: unknown) => console.error(`${what} failed, going on without:`, e),
  );
}

/** A download, tried once more when it fails. */
export function twice<T>(get: () => Promise<T>): Promise<T> {
  return get().catch(async () => {
    await new Promise((r) => setTimeout(r, 400));
    return get();
  });
}
