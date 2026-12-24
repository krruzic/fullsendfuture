// Which public/ images get a MOBILE copy (tools/litetex.py makes them on build, into <dir>/m/): a .webp, or a .glb
// with an image inside, whose longer side is over 1024 px. Sizes are read from the headers (no decoding).
const CAP = 1024;

/** A WebP's width and height from its header (lossy, lossless or extended), or null. */
export function webpSize(b: Buffer): [number, number] | null {
  if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8L") {
    const v = b.readUInt32LE(21);
    return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
  }
  if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  return null;
}

/** Whether the file has an image over the cap (a .webp itself, or WebP images embedded in a .glb). */
export function wantsLite(path: string, b: Buffer): boolean {
  if (path.endsWith(".webp")) {
    const s = webpSize(b);
    return !!s && Math.max(...s) > CAP;
  }
  if (!path.endsWith(".glb") || b.toString("latin1", 0, 4) !== "glTF") return false;
  const jl = b.readUInt32LE(12);
  const doc = JSON.parse(b.toString("utf8", 20, 20 + jl)) as {
    images?: { bufferView?: number }[];
    bufferViews?: { byteOffset?: number; byteLength: number }[];
  };
  const bin = 20 + jl + 8;
  return (doc.images ?? []).some((im) => {
    const v = im.bufferView === undefined ? null : doc.bufferViews?.[im.bufferView];
    if (!v) return false;
    const s = webpSize(b.subarray(bin + (v.byteOffset ?? 0), bin + (v.byteOffset ?? 0) + v.byteLength));
    return !!s && Math.max(...s) > CAP;
  });
}

/** "models/cars/apex.glb" -> "models/m/cars/apex.glb". */
export function litePath(rel: string): string {
  const i = rel.indexOf("/");
  return `${rel.slice(0, i)}/m/${rel.slice(i + 1)}`;
}
