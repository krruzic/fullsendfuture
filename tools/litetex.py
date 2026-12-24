"""The MOBILE preset's image textures (vite.config.ts runs it on build): a .webp, or the images inside a .glb, with
the longer side brought down to 1024 px (Lanczos; WebP q85, lossless stays lossless). The preset uploads nothing
larger (src/app/game.ts setQuality), so the phone downloads a third of the bytes and the browser doesn't have to
shrink 2048-3072 px images on the main thread at load. A GLB keeps everything else byte for byte.
Usage: python3 tools/litetex.py <in> <out> [<in> <out> ...]"""
import io, json, struct, sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

CAP = 1024


def shrink(data, fmt_hint="WEBP"):
    im = Image.open(io.BytesIO(data))
    fmt = im.format or fmt_hint
    w, h = im.size
    if max(w, h) <= CAP:
        return data
    k = CAP / max(w, h)
    lossless = fmt == "WEBP" and data[12:16] == b"VP8L"
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "A" in im.mode or "transparency" in im.info else "RGB")
    im = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    out = io.BytesIO()
    if fmt == "WEBP":
        im.save(out, "WEBP", lossless=lossless, quality=100 if lossless else 85, method=6, exact=True)
    elif fmt == "PNG":
        im.save(out, "PNG", optimize=True)
    else:
        im.convert("RGB").save(out, "JPEG", quality=90)
    return out.getvalue()


def glb(data):
    magic, version, _ = struct.unpack("<4sII", data[:12])
    assert magic == b"glTF" and version == 2
    jl, jt = struct.unpack("<I4s", data[12:20])
    doc = json.loads(data[20 : 20 + jl])
    b0 = 20 + jl
    bl, _ = struct.unpack("<I4s", data[b0 : b0 + 8])
    blob = data[b0 + 8 : b0 + 8 + bl]
    views = doc.get("bufferViews", [])
    chunks = [blob[v.get("byteOffset", 0) : v.get("byteOffset", 0) + v["byteLength"]] for v in views]
    for im in doc.get("images", []):
        if "bufferView" in im:
            chunks[im["bufferView"]] = shrink(chunks[im["bufferView"]])
    out = bytearray()
    for v, c in zip(views, chunks):
        out += b"\0" * (-len(out) % 4)
        v["byteOffset"] = len(out)
        v["byteLength"] = len(c)
        out += c
    out += b"\0" * (-len(out) % 4)
    doc["buffers"][0]["byteLength"] = len(out)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    return struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(out), b"BIN\0") + bytes(out)


def conv(pair):
    data = open(pair[0], "rb").read()
    open(pair[1], "wb").write(glb(data) if pair[0].endswith(".glb") else shrink(data))


if __name__ == "__main__":
    a = sys.argv[1:]
    with ProcessPoolExecutor() as ex:
        list(ex.map(conv, zip(a[::2], a[1::2])))
