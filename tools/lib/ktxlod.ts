// KTX2 without its largest mip level, losslessly: the file's remaining levels are the original's bytes, the header,
// the level index and (BasisLZ / ETC1S) the per-image table in the supercompression global data are rewritten. The
// MOBILE preset's textures (vite.config.ts writes them to dist/textures/m/): a quarter of the GPU memory and about a
// third of the download, and exactly the texels the full file shows one mip down.
// Layout (KTX 2.0): identifier 12, header 9 x u32, index (dfd, kvd u32 pairs; sgd u64 pair), level index
// levelCount x 3 u64 (level 0 = largest first; the data itself is stored smallest first), dfd, kvd, sgd, levels.
const ID = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
const BASIS_LZ = 1;
const align = (n: number, a: number) => Math.ceil(n / a) * a;

export function stripTopMip(src: Buffer): Buffer {
  if (!src.subarray(0, 12).equals(ID)) throw new Error("not a KTX2 file");
  const u32 = (o: number) => src.readUInt32LE(o);
  const u64 = (o: number) => Number(src.readBigUInt64LE(o));
  const [vkFormat, w, h, depth, layers, faces, levels, scheme] = [12, 20, 24, 28, 32, 36, 40, 44].map(u32);
  if (levels < 2) throw new Error("no mip levels to drop");
  if (!scheme && !vkFormat) throw new Error("unknown layout");
  const dfd = src.subarray(u32(48), u32(48) + u32(52));
  const kvd = src.subarray(u32(56), u32(56) + u32(60));
  let sgd = src.subarray(u64(64), u64(64) + u64(72));
  const index = Array.from({ length: levels }, (_, i) => ({
    off: u64(80 + i * 24),
    len: u64(80 + i * 24 + 8),
    raw: u64(80 + i * 24 + 16),
  }));
  if (scheme === BASIS_LZ) {
    // global data: a 20-byte header, then 20 bytes per image (level 0's layers x faces x depth first), codebooks
    const images = Math.max(1, layers) * faces * Math.max(1, depth);
    sgd = Buffer.concat([sgd.subarray(0, 20), sgd.subarray(20 + images * 20)]);
  }
  const keep = index.slice(1);
  const head = 80 + keep.length * 24;
  const dfdAt = head;
  const kvdAt = dfdAt + dfd.length;
  const sgdAt = sgd.length ? align(kvdAt + kvd.length, 8) : 0;
  // (an uncompressed level starts on a multiple of its block size; supercompressed ones need no padding)
  const pad = scheme ? 1 : 16;
  let at = sgd.length ? sgdAt + sgd.length : kvdAt + kvd.length;
  const placed: { off: number; l: (typeof keep)[0] }[] = [];
  for (let i = keep.length - 1; i >= 0; i--) {
    at = align(at, pad);
    placed[i] = { off: at, l: keep[i] };
    at += keep[i].len;
  }
  const out = Buffer.alloc(at);
  src.copy(out, 0, 0, 80);
  out.writeUInt32LE(Math.max(1, w >> 1), 20);
  out.writeUInt32LE(h ? Math.max(1, h >> 1) : 0, 24);
  out.writeUInt32LE(depth ? Math.max(1, depth >> 1) : 0, 28);
  out.writeUInt32LE(levels - 1, 40);
  out.writeUInt32LE(dfdAt, 48);
  out.writeUInt32LE(kvd.length ? kvdAt : 0, 56);
  out.writeBigUInt64LE(BigInt(sgdAt), 64);
  out.writeBigUInt64LE(BigInt(sgd.length), 72);
  placed.forEach((p, i) => {
    out.writeBigUInt64LE(BigInt(p.off), 80 + i * 24);
    out.writeBigUInt64LE(BigInt(p.l.len), 80 + i * 24 + 8);
    out.writeBigUInt64LE(BigInt(p.l.raw), 80 + i * 24 + 16);
    src.copy(out, p.off, p.l.off, p.l.off + p.l.len);
  });
  dfd.copy(out, dfdAt);
  kvd.copy(out, kvdAt);
  sgd.copy(out, sgdAt);
  return out;
}
