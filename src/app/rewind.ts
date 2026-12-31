// A battle put back exactly as it was: every number, list and map that can be reached from some objects (the World, what
// draws it) noted once, and written back in place, so whoever holds on to one of those objects sees the old state again.
// Photo mode steps a paused local battle on for a picture and takes it all back (src/app/photo.ts). What never changes in
// a battle (`still`: the arena, the tuning), textures and what is on the graphics card are left alone; a vertex buffer
// or a texture of numbers that was written to since is sent again.
import type * as THREE from "three";

type Any = Record<string, unknown>;
type Undo = () => void;

const typed = (o: object): o is Float32Array => ArrayBuffer.isView(o) && !(o instanceof DataView);

// One line that writes to every sort of array makes V8 turn each it touches into an array of objects: a thousand matrices,
// and the arithmetic on them costs four times as much from then on. So: a line for each sort.
type Write = (o: unknown[], was: readonly unknown[]) => void;
const matrix: Write = (o, was) => {
  for (let i = 0; i < 16; i++) if (!Object.is(o[i], was[i])) o[i] = was[i];
};
const numbers: Write = (o, was) => {
  for (let i = 0; i < was.length; i++) if (!Object.is(o[i], was[i])) o[i] = was[i];
};
const things: Write = (o, was) => {
  for (let i = 0; i < was.length; i++) if (!Object.is(o[i], was[i])) o[i] = was[i];
};

export class Rewind {
  private undo: Undo[] = [];
  private seen: Set<object>;

  constructor(roots: readonly unknown[], still: readonly unknown[] = []) {
    this.seen = new Set(still.filter((o): o is object => !!o && typeof o === "object"));
    const todo: unknown[] = [...roots];
    // (a stack of its own: a battle's graph is deeper than the call stack likes)
    while (todo.length) this.note(todo.pop(), todo);
    this.seen.clear();
  }

  /** Everything as it was. As often as wanted. */
  restore(): void {
    for (const f of this.undo) f();
  }

  private note(o: unknown, todo: unknown[]): void {
    if (!o || typeof o !== "object" || this.seen.has(o)) return;
    this.seen.add(o);
    if (o instanceof WeakMap || o instanceof WeakSet || o instanceof Promise) return;
    if (typed(o)) {
      const was = o.slice();
      this.undo.push(() => o.set(was));
      return;
    }
    if (o instanceof Map) {
      const was = [...o];
      for (const [k, v] of was) todo.push(k, v);
      this.undo.push(() => {
        o.clear();
        for (const [k, v] of was) o.set(k, v);
      });
      return;
    }
    if (o instanceof Set) {
      const was = [...o];
      todo.push(...was);
      this.undo.push(() => {
        o.clear();
        for (const v of was) o.add(v);
      });
      return;
    }
    if (Array.isArray(o)) {
      const was = o.slice() as unknown[];
      for (const v of was) if (v && typeof v === "object") todo.push(v);
      const write = was.every((v) => typeof v === "number") ? (was.length === 16 ? matrix : numbers) : things;
      this.undo.push(() => {
        if (o.length !== was.length) o.length = was.length;
        write(o, was);
      });
      return;
    }
    const t = o as Any;
    if (t.isDataTexture) return this.sent(o as THREE.DataTexture);
    if (t.isTexture || t.isScene || t.isWebGLRenderTarget || (typeof Node !== "undefined" && o instanceof Node)) return;
    if (t.isMaterial) return this.material(o as THREE.Material, todo);
    if (t.isBufferAttribute || t.isInterleavedBuffer) return this.buffer(o as THREE.BufferAttribute, todo);
    this.fields(o, todo);
  }

  /** Its uniforms are worked out for every frame; what a car's paint keeps (src/view/carPaint.ts) is not. */
  private material(m: THREE.Material, todo: unknown[]): void {
    const { opacity, visible } = m;
    this.undo.push(() => ((m.opacity = opacity), (m.visible = visible)));
    todo.push(m.userData.u);
  }

  /** (its numbers are noted where they are worked out) */
  private sent(x: THREE.DataTexture): void {
    const was = x.version;
    this.undo.push(() => {
      if (x.version !== was) x.needsUpdate = true;
    });
  }

  private buffer(b: THREE.BufferAttribute & { isInterleavedBuffer?: boolean }, todo: unknown[]): void {
    const live = b as unknown as { isInstancedBufferAttribute?: boolean; usage: number };
    // (35044: STATIC_DRAW)
    if (!b.isInterleavedBuffer && !live.isInstancedBufferAttribute && live.usage === 35044) return;
    if (b.array) todo.push(b.array);
    const was = b.version;
    this.undo.push(() => {
      if (b.version === was) return;
      // (all of it, said in so many words: what is hidden now is only sent when it next shows, with the ranges added since)
      b.clearUpdateRanges();
      b.addUpdateRange(0, b.array.length);
      b.needsUpdate = true;
    });
  }

  private fields(o: object, todo: unknown[]): void {
    const t = o as Any,
      node = !!t.isObject3D;
    const keys: string[] = [],
      was: unknown[] = [];
    for (const k of Object.keys(o)) {
      // (three.js's own notes, vite.three.ts: what the graphics card was sent is not taken back)
      if (k.startsWith("__")) continue;
      const d = Object.getOwnPropertyDescriptor(o, k)!;
      if (d.get || d.set || typeof d.value === "function") continue;
      // (an interleaved attribute's `data` is a buffer of its own; a node's parent leads out of what is noted)
      keys.push(k);
      was.push(d.value);
      if (d.value && typeof d.value === "object" && !(node && k === "parent")) todo.push(d.value);
    }
    const plain = Object.getPrototypeOf(o) === Object.prototype;
    this.undo.push(() => {
      for (let i = 0; i < keys.length; i++) if (!Object.is(t[keys[i]], was[i])) t[keys[i]] = was[i];
      if (!plain) return;
      const now = Object.keys(o);
      if (now.length > keys.length)
        for (const k of now) if (!keys.includes(k) && typeof t[k] !== "function") delete t[k];
    });
  }
}
