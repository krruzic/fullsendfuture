"""Arena lightmap bake (run by tools/bake.ts): blender -b --factory-startup -P bake_light.py -- in.json out_base

Builds the arena mesh from the exported triangles with the lightmap UVs, a diffuse material per texture layer (its
mean colour, so bounce light is tinted) plus emission where the layer glows, the wall-foot glow strips as emitters,
the arena's lights (data/lights.json), and bakes Cycles DIFFUSE (direct + indirect, no colour) = the light arriving at
each texel. Charts are dilated into their padding, then the result is written as RGBM PNG (rgb * m * RANGE) by a
tiny PNG writer (exact bytes, no colour management), with <out>.json = {hash, size, range}. A second map at half the
size, <out>.d.png, says where that light comes from: rgb = the dominant direction (world, y up, 0.5 + 0.5 d; from how
the irradiance changes when the shading normal is tilted), a = ambient occlusion within a few metres. The arena shader
gets normal-mapped relief, highlights and contact shade from it.
With `base` in the input the two maps are written as <out>.b.png / .b.d.png without the key light's direct part (its
bounce stays): the renderer adds that live, through a shadow map (src/view/gfx/shadows.ts). The key is lights.json
`key` ({"spots": [indices]}), or else the `moon`.
With `day` in the input (an arena with a day and a night: src/view/day) one run writes the light in layers instead, for
the game to mix by the hour: <out>.a.png the lamps that burn all day and what glows, <out>.n.png the lamps that come on
at dusk (both RGBM, the key's direct part left out), <out>.d.png direction + AO of those two together, <out>.s.png a
white sky (r = its light, gba = where that comes from) and <out>.k.png what bounces of a white sun from four places on
its path (rgba); s and k at half size, as square roots. Lamps with `flick` (0..3) are in none of these but in <out>.f.png,
a channel a set, half size, the square root of their light over FLICK_TOP. <out>.json then has `day`: those four directions.
"""
import json, math, os, struct, sys, time, zlib
import bpy
import numpy as np
from mathutils import Vector

RANGE = 8.0
FLICK_TOP = 4.0  # (src/view/lightmap.ts)
T_START = time.time()
argv = sys.argv[sys.argv.index("--") + 1 :]
src, out = argv[0], argv[1]
D = json.load(open(src))
L = D["lights"]
SIZE = D["size"]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def col(h, s=1.0):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (lin[0] * s, lin[1] * s, lin[2] * s)


scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
scene.render.engine = "CYCLES"
# quality / speed knobs from tools/bake.ts (absent = the original full bake: CPU, every thread, fixed samples)
Q = D.get("q", {})
scene.cycles.device = "CPU"
if Q.get("device") == "GPU":
    # Cycles HIP on the Radeon (needs libamdhip64 on the loader path: tools/bake.ts finds it); falls back to the CPU
    try:
        cp = bpy.context.preferences.addons["cycles"].preferences
        cp.compute_device_type = "HIP"
        cp.refresh_devices()
        gpus = [d for d in cp.devices if d.type == "HIP"]
        for d in cp.devices:
            d.use = d.type == "HIP"
        if gpus:
            scene.cycles.device = "GPU"
            print("device: HIP", gpus[0].name)
        else:
            print("device: no HIP device, using the CPU")
    except Exception as e:
        print("device: HIP unavailable, using the CPU:", e)
if scene.cycles.device == "CPU" and Q.get("threads"):
    scene.render.threads_mode = "FIXED"
    scene.render.threads = int(Q["threads"])
scene.cycles.samples = D.get("samples", 256)
if Q.get("adaptive"):
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = float(Q["adaptive"])
    scene.cycles.adaptive_min_samples = int(Q.get("minSamples", 16))
else:
    scene.cycles.use_adaptive_sampling = False
if "lightTree" in Q:
    scene.cycles.use_light_tree = bool(Q["lightTree"])
if Q.get("seed") is not None:
    scene.cycles.seed = int(Q["seed"])
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 5
scene.cycles.glossy_bounces = 0
scene.cycles.transmission_bounces = 0
scene.cycles.use_denoising = False
scene.cycles.sample_clamp_indirect = 8

# world: ambient sky
sky = L.get("sky", ["#000000", 0])
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (*col(sky[0]), 1)
bg.inputs[1].default_value = sky[1]

# layer stats: mean albedo, mean emissive (rgb * alpha)
stats = {}
for i, f in enumerate(D["files"]):
    p = os.path.join(ROOT, f)
    try:
        img = bpy.data.images.load(p)
        a = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(a)
        a = a.reshape(-1, 4)
        alb = a[:, :3].mean(axis=0)
        em = (a[:, :3] * a[:, 3:4]).mean(axis=0)
        stats[i] = (alb, em)
        bpy.data.images.remove(img)
    except Exception as e:
        print("layer", f, e)
        stats[i] = (np.array([0.3, 0.3, 0.3]), np.zeros(3))

lm = bpy.data.images.new("lm", SIZE, SIZE, float_buffer=True, alpha=True)
emit_scale = L.get("emit", 1.0)
mats = {}
emitters = []  # (node, strength): day layers switch them


def material(fi, glow, m):
    key = (fi, round(glow, 3), m)
    if key in mats:
        return mats[key]
    mat = bpy.data.materials.new(f"m{len(mats)}")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    alb, em = stats.get(fi, (np.array([0.3, 0.3, 0.3]), np.zeros(3)))
    alb = np.clip(alb * L.get("albedo", 1.0), 0, 0.85)
    dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
    dif.inputs[0].default_value = (*alb, 1)
    shader = dif
    extra = L.get("emitMats", {}).get(str(m))
    if (glow > 0 and emit_scale > 0) or extra:
        e = nt.nodes.new("ShaderNodeEmission")
        if extra:
            e.inputs[0].default_value = (*col(extra[0]), 1)
            e.inputs[1].default_value = extra[1]
        else:
            e.inputs[0].default_value = (*em, 1)
            e.inputs[1].default_value = glow * 2.0 * emit_scale
        emitters.append((e.inputs[1], e.inputs[1].default_value))
        add = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(dif.outputs[0], add.inputs[0])
        nt.links.new(e.outputs[0], add.inputs[1])
        shader = add
    nt.links.new(shader.outputs[0], outn.inputs[0])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = lm
    nt.nodes.active = tex
    mats[key] = len(mats)
    mesh_mats.append(mat)
    return mats[key]


mesh_mats = []
pos = D["pos"]
n = len(pos) // 9
verts = [(pos[i * 3], -pos[i * 3 + 2], pos[i * 3 + 1]) for i in range(n * 3)]  # three (y up) -> blender (z up)
faces = [(i * 3, i * 3 + 1, i * 3 + 2) for i in range(n)]
me = bpy.data.meshes.new("arena")
me.from_pydata(verts, [], faces)
uvl = me.uv_layers.new(name="lm")
uv = D["uv"]
for poly in me.polygons:
    for k, li in enumerate(poly.loop_indices):
        t = poly.index
        uvl.data[li].uv = (uv[t * 6 + k * 2], 1.0 - uv[t * 6 + k * 2 + 1])
face = D["face"]
for t in range(n):
    me.polygons[t].material_index = material(face[t * 3], face[t * 3 + 1], face[t * 3 + 2])
for m in mesh_mats:
    me.materials.append(m)
arena = bpy.data.objects.new("arena", me)
scene.collection.objects.link(arena)
# the baked surface casts nothing itself: a copy pushed 3 mm behind every face does the shadowing and bounce, so a face
# lying on another (a slab's side flush with a wall) is not half-shadowed by its twin's coplanar triangles
for attr in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
    setattr(arena, attr, False)
occ_verts = []
for t in range(n):
    a, b, c = (Vector(verts[t * 3 + k]) for k in range(3))
    nrm = (b - a).cross(c - a)
    nrm = nrm.normalized() if nrm.length > 1e-9 else Vector((0, 0, 0))
    occ_verts += [tuple(v - nrm * 0.003) for v in (a, b, c)]
ome = bpy.data.meshes.new("occluder")
ome.from_pydata(occ_verts, [], faces)
for t in range(n):
    ome.polygons[t].material_index = me.polygons[t].material_index
for m in mesh_mats:
    ome.materials.append(m)
occ = bpy.data.objects.new("occluder", ome)
occ.visible_camera = False
scene.collection.objects.link(occ)

# emitters: wall-foot strips
foot = L.get("foot")
if foot and D["foot"]:
    fv, ff = [], []
    for q in D["foot"]:
        b = len(fv)
        for k in range(4):
            fv.append((q[k * 3], -q[k * 3 + 2], q[k * 3 + 1]))
        ff.append((b, b + 1, b + 2, b + 3))
    fm = bpy.data.meshes.new("foot")
    fm.from_pydata(fv, [], ff)
    em = bpy.data.materials.new("foot")
    em.use_nodes = True
    e = next(x for x in em.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    e.inputs["Base Color"].default_value = (0, 0, 0, 1)
    e.inputs["Emission Color"].default_value = (*col(foot["color"]), 1)
    e.inputs["Emission Strength"].default_value = foot["strength"]
    emitters.append((e.inputs["Emission Strength"], foot["strength"]))
    fm.materials.append(em)
    fo = bpy.data.objects.new("foot", fm)
    scene.collection.objects.link(fo)


def to_b(p):
    return Vector((p[0], -p[2], p[1]))


# the key's lights: with `base` they shine on the occluder (which bounces) and not on the baked surface
BASE = bool(D.get("base"))
KEY_SPOTS = set((L.get("key") or {}).get("spots", []))
key_receivers = bpy.data.collections.new("key receivers")
key_receivers.objects.link(occ)


DAY = D.get("day")
lamps_of = {"a": [], "n": []}  # day layers: the lights of each
flicks = {}  # and of each set that flickers


def add_light(kind, p, color, power, radius=0.5, at=None, angle=None, size=None, all_day=False, flick=None):
    ld = bpy.data.lights.new("l", kind)
    ld.color = col(color)
    ld.energy = power
    if kind in ("POINT", "SPOT"):
        ld.shadow_soft_size = radius
    if kind == "SPOT":
        ld.spot_size = math.radians(angle or 45)
        ld.spot_blend = 0.6
    if kind == "AREA":
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = size
    ob = bpy.data.objects.new("l", ld)
    ob.location = to_b(p)
    if at is not None:
        d = to_b(at) - ob.location
        ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(ob)
    (flicks.setdefault(flick, []) if DAY and flick is not None else lamps_of["a" if all_day else "n"]).append(ob)
    return ob


moon = L.get("moon")
if moon and not DAY:
    ld = bpy.data.lights.new("moon", "SUN")
    ld.color = col(moon["color"])
    ld.energy = moon["strength"]
    ld.angle = math.radians(moon.get("angle", 5))
    ob = bpy.data.objects.new("moon", ld)
    ob.rotation_euler = to_b(moon["dir"]).to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(ob)
    if BASE and not KEY_SPOTS:
        ob.light_linking.receiver_collection = key_receivers
for l in L.get("lamps", []):
    add_light("POINT", l["p"], l["color"], l["power"], l.get("r", 0.5), all_day=l.get("allDay"), flick=l.get("flick"))
for i, l in enumerate(L.get("spots", [])):
    ob = add_light("SPOT", l["p"], l["color"], l["power"], l.get("r", 1), at=l["at"], angle=l.get("angle", 40), all_day=l.get("allDay"))
    if (BASE or DAY) and i in KEY_SPOTS:
        ob.light_linking.receiver_collection = key_receivers
for l in L.get("rects", []):
    add_light("AREA", l["p"], l["color"], l["power"], at=[l["p"][0], l["p"][1] - 10, l["p"][2] + 0.001], size=l["size"], all_day=l.get("allDay"))
for g in L.get("rings", []):
    for i in range(g["n"]):
        a = math.radians(g.get("off", 0)) + i / g["n"] * math.pi * 2
        p = [math.sin(a) * g["r"], g["y"], math.cos(a) * g["r"]]
        if g.get("spot"):
            k = g.get("aim", 0.0)
            at = [-math.sin(a) * g["r"] * k, 0, -math.cos(a) * g["r"] * k]
            add_light("SPOT", p, g["color"], g["power"], g.get("r0", 1), at=at, angle=g["spot"], all_day=g.get("allDay"))
        else:
            add_light("POINT", p, g["color"], g["power"], g.get("r0", 0.5), all_day=g.get("allDay"))
for g in L.get("grids", []):
    x = g["x0"]
    while x <= g["x1"] + 1e-6:
        z = g["z0"]
        while z <= g["z1"] + 1e-6:
            p = [x, g["y"], z]
            if g.get("size"):
                add_light("AREA", p, g["color"], g["power"], at=[x, g["y"] - 10, z + 0.001], size=g["size"])
            else:
                add_light("POINT", p, g["color"], g["power"], g.get("r0", 0.5))
            z += g["step"][1]
        x += g["step"][0]
# blockers (opt-in, lights.json `blockers`: boxes {p centre, s size}, three coordinates): black shadow casters that are
# not part of the arena (Melee's hangar roof and upper walls: the moon comes in through the skylights and clerestory,
# the apron's floodlight through the open doors)
if L.get("blockers"):
    bv, bf = [], []
    for q in L["blockers"]:
        (cx, cy, cz), (sx, sy, sz) = q["p"], q["s"]
        b0 = len(bv)
        for dx in (-0.5, 0.5):
            for dy in (-0.5, 0.5):
                for dz in (-0.5, 0.5):
                    bv.append((cx + dx * sx, -(cz + dz * sz), cy + dy * sy))
        bf += [(b0 + a, b0 + b, b0 + c, b0 + d) for a, b, c, d in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]
    bm = bpy.data.meshes.new("blockers")
    bm.from_pydata(bv, [], bf)
    bmat = bpy.data.materials.new("blocker")
    bmat.use_nodes = True
    next(x for x in bmat.node_tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0, 0, 0, 1)
    bm.materials.append(bmat)
    bo = bpy.data.objects.new("blockers", bm)
    bo.visible_camera = False
    scene.collection.objects.link(bo)



def chart_guide(SIZE):
    """A flat colour per lightmap chart (charts sit >= 6 texels apart in the atlas: triangles whose texel boxes
    touch are one chart), black between them: the denoiser's albedo guide, so it never mixes two charts."""
    lab = np.zeros((SIZE, SIZE), dtype=np.int32)
    parent = list(range(n + 1))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for t in range(n):
        us = [uv[t * 6 + k * 2] * SIZE for k in range(3)]
        vs = [uv[t * 6 + k * 2 + 1] * SIZE for k in range(3)]
        if max(us) < 3 and max(vs) < 3:
            continue  # faces without lightmap space sit on the reserved texel
        x0, x1 = max(0, int(math.floor(min(us))) - 1), min(SIZE, int(math.ceil(max(us))) + 1)
        y0, y1 = max(0, int(math.floor(min(vs))) - 1), min(SIZE, int(math.ceil(max(vs))) + 1)
        reg = lab[y0:y1, x0:x1]
        for o in np.unique(reg):
            if o:
                parent[find(int(o))] = t + 1
        reg[...] = t + 1
    roots = np.array([find(i) for i in range(n + 1)], dtype=np.int64)
    ids = roots[lab]
    g = np.stack([((ids * k) % 251 + 4) / 255.0 for k in (7919, 104729, 1299709)], axis=2).astype(np.float32)
    g[lab == 0] = 0
    return g


def write_pfm(path, a):
    with open(path, "wb") as f:
        f.write(b"PF\n%d %d\n-1.0\n" % (a.shape[1], a.shape[0]))
        f.write(a[::-1].astype("<f4").tobytes())


def read_pfm(path):
    with open(path, "rb") as f:
        assert f.readline().strip() == b"PF"
        w, h = (int(x) for x in f.readline().split())
        f.readline()
        return np.frombuffer(f.read(), dtype="<f4").reshape(h, w, 3)[::-1].copy()


def spread(a, valid, steps):
    """Grow the valid texels outward `steps` texels (each empty texel takes the mean of its filled 4-neighbours)."""
    a = a.copy()
    valid = valid.copy()
    for _ in range(steps):
        acc = np.zeros_like(a)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            v = np.roll(valid, sh, axis=ax)
            acc += np.roll(a, sh, axis=ax) * v[..., None]
            cnt += v
        fill = ~valid & (cnt > 0)
        a[fill] = acc[fill] / cnt[fill][..., None]
        valid |= fill
    return a


def denoise(px, SIZE=SIZE):
    """OpenImageDenoise over the baked atlas (few samples + this ~ many samples), guided per chart; texels the bake
    left empty stay empty. Falls back to the noisy bake when oidnDenoise is missing."""
    import subprocess, tempfile

    t1 = time.time()
    lit = px.max(axis=2) > 0
    guide = chart_guide(SIZE)
    print(f"chart guide in {time.time() - t1:.1f}s")
    tmp = tempfile.mkdtemp(prefix="rbbake")
    try:
        # no black next to a chart: its edge texels would be averaged with the gap (dark seams)
        write_pfm(tmp + "/c.pfm", spread(px, lit, 4))
        write_pfm(tmp + "/a.pfm", spread(guide, guide.max(axis=2) > 0, 4))
        cmd = ["oidnDenoise", "-d", "cpu", "--clean_aux", "--hdr", tmp + "/c.pfm", "--alb", tmp + "/a.pfm", "-o", tmp + "/o.pfm", "-q", "high"]
        cmd += ["--threads", str(int(Q.get("threads") or 8))]
        t2 = time.time()
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
        print(f"oidn in {time.time() - t2:.1f}s")
        out = np.clip(np.nan_to_num(read_pfm(tmp + "/o.pfm")), 0, None)
        out[~lit] = 0
        print(f"denoised in {time.time() - t1:.1f}s")
        return out
    except Exception as e:
        print("denoise skipped:", e)
        return px
    finally:
        import shutil

        shutil.rmtree(tmp, ignore_errors=True)


# bake
for o in scene.objects:
    o.select_set(False)
arena.select_set(True)
bpy.context.view_layer.objects.active = arena
bk = scene.render.bake
bk.use_pass_direct = True
bk.use_pass_indirect = True
bk.use_pass_color = False
bk.margin = 3
bk.margin_type = "EXTEND"
bk.target = "IMAGE_TEXTURES"
bk.use_clear = True
print(f"scene built in {time.time() - T_START:.1f}s")


def bake_px(size=SIZE, img=lm, passes=("DIRECT", "INDIRECT"), top=RANGE):
    """The diffuse light as rgb, top row first."""
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=set(passes), use_clear=True, margin=3)
    print(f"baked in {time.time() - t0:.1f}s on {scene.cycles.device}")
    q = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(q)
    return np.nan_to_num(np.clip(q.reshape(size, size, 4)[::-1, :, :3], 0, top))


def face_ids(S):
    # each texel's face normal and tangents
    fid = np.zeros((S, S), dtype=np.int32) - 1
    for t in range(n):
        us = np.array([uv[t * 6 + j * 2] * S for j in range(3)])
        vs = np.array([uv[t * 6 + j * 2 + 1] * S for j in range(3)])
        if us.max() < 3 and vs.max() < 3:
            continue
        x0, x1 = max(0, int(us.min()) - 3), min(S, int(us.max()) + 4)
        y0, y1 = max(0, int(vs.min()) - 3), min(S, int(vs.max()) + 4)
        X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        den = (vs[1] - vs[2]) * (us[0] - us[2]) + (us[2] - us[1]) * (vs[0] - vs[2])
        if abs(den) < 1e-9:
            continue
        l0 = ((vs[1] - vs[2]) * (X - us[2]) + (us[2] - us[1]) * (Y - vs[2])) / den
        l1 = ((vs[2] - vs[0]) * (X - us[2]) + (us[0] - us[2]) * (Y - vs[2])) / den
        inside = np.minimum(np.minimum(l0, l1), 1 - l0 - l1)
        reg = fid[y0:y1, x0:x1]
        reg[(inside > -0.02) | ((inside > -0.6) & (reg < 0))] = t
    return fid


half = {}


def half_setup():
    """What the half-size maps share: their image, the tilted normals as attributes, each texel's face."""
    S = SIZE // 2
    img2 = bpy.data.images.new("lmd", S, S, float_buffer=True, alpha=True)
    # the shading normal, tilted: a vector per corner on the baked mesh (the occluder keeps its own normal)
    names = ("n0", "n1", "n2")
    k = 0.6
    nv = np.zeros((n, 3), dtype=np.float32)
    for t in range(n):
        a, b, c = (Vector(verts[t * 3 + j]) for j in range(3))
        w = (b - a).cross(c - a)
        nv[t] = tuple(w.normalized()) if w.length > 1e-9 else (0, 0, 1)
    ref = np.where(np.abs(nv[:, 2:3]) > 0.7, np.array([[1, 0, 0]], np.float32), np.array([[0, 0, 1]], np.float32))
    ta = ref - nv * (ref * nv).sum(axis=1, keepdims=True)
    ta /= np.linalg.norm(ta, axis=1, keepdims=True)
    tb = np.cross(nv, ta)
    tilt = [nv, (nv + k * ta) / math.sqrt(1 + k * k), (nv + k * tb) / math.sqrt(1 + k * k)]
    for o, own in ((me, False), (ome, True)):
        for i, nm in enumerate(names):
            at = o.attributes.new(nm, "FLOAT_VECTOR", "CORNER")
            at.data.foreach_set("vector", np.repeat(nv if own else tilt[i], 3, axis=0).astype(np.float32).ravel())
    attrs = []
    for m in mesh_mats:
        nt = m.node_tree
        for nd in nt.nodes:
            if nd.type == "TEX_IMAGE":
                nd.image = img2
        an = nt.nodes.new("ShaderNodeAttribute")
        an.attribute_type = "GEOMETRY"
        dif = next(x for x in nt.nodes if x.type == "BSDF_DIFFUSE")
        nt.links.new(an.outputs["Vector"], dif.inputs["Normal"])
        attrs.append(an)
    half.update(S=S, img=img2, attrs=attrs, nv=nv, ta=ta, tb=tb, k=k, names=names, fid=face_ids(S))


def aim(img, name):
    """Bakes go to `img`, lit by normal `name`."""
    for m in mesh_mats:
        for nd in m.node_tree.nodes:
            if nd.type == "TEX_IMAGE":
                nd.image = img
    for an in half["attrs"]:
        an.attribute_name = name


def direction_map(with_ao=True):
    """The light's dominant direction and the ambient occlusion, at half size (see the header)."""
    t1 = time.time()
    if not half:
        half_setup()
    S, img2, attrs, nv, ta, tb, k, names, fid = (half[x] for x in ("S", "img", "attrs", "nv", "ta", "tb", "k", "names", "fid"))
    aim(img2, "n0")
    full = scene.cycles.samples
    scene.cycles.samples = max(16, full // 3)
    lum = []
    for nm in names:
        for an in attrs:
            an.attribute_name = nm
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=3)
        q = np.empty(S * S * 4, dtype=np.float32)
        img2.pixels.foreach_get(q)
        q = np.nan_to_num(np.clip(q.reshape(S, S, 4)[::-1, :, :3], 0, 64)) @ np.array([0.3, 0.55, 0.15], np.float32)
        lum.append(q)
    ao = np.ones((S, S), dtype=np.float32)
    if with_ao:
        world.light_settings.distance = float(L.get("aoDist", 5))
        scene.cycles.samples = max(16, full // 4)
        bpy.ops.object.bake(type="AO", use_clear=True, margin=3)
        q = np.empty(S * S * 4, dtype=np.float32)
        img2.pixels.foreach_get(q)
        ao = np.clip(q.reshape(S, S, 4)[::-1, :, 0], 0, 1)
        q = denoise(np.repeat(ao[..., None], 3, axis=2), S)
        ao = q[..., 0]
    e3 = denoise(np.stack(lum, axis=2) + (np.max(lum, axis=0) > 0)[..., None] * 1e-5, S)
    lit = fid >= 0
    f = np.maximum(fid, 0)
    g1 = (e3[..., 1] * math.sqrt(1 + k * k) - e3[..., 0]) / k
    g2 = (e3[..., 2] * math.sqrt(1 + k * k) - e3[..., 0]) / k
    v = nv[f] * np.maximum(e3[..., 0], 1e-5)[..., None] + ta[f] * g1[..., None] + tb[f] * g2[..., None]
    v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-8)
    v = np.stack([v[..., 0], v[..., 2], -v[..., 1]], axis=2)  # blender (z up) -> three (y up)
    # neighbours averaged (inside a chart: the same face normal): noise cancels, and where the light comes from many
    # sides the vector gets shorter, which is how the shader knows it has no highlight there
    acc, cnt = v * lit[..., None], lit.astype(np.float32)
    fn = nv[f]
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            if not (dx or dy):
                continue
            w = np.exp(-(dx * dx + dy * dy) / 3.0) * (np.roll(lit, (dy, dx), (0, 1)) & lit)
            w = w * ((fn * np.roll(fn, (dy, dx), (0, 1))).sum(axis=2) > 0.8)
            acc = acc + np.roll(v, (dy, dx), (0, 1)) * w[..., None]
            cnt = cnt + w
    v = acc / np.maximum(cnt, 1e-4)[..., None]
    o = np.zeros((S, S, 4), dtype=np.float32)
    o[..., :3] = np.where(lit[..., None], v * 0.5 + 0.5, 0.5)
    o[..., 3] = np.where(lit, np.maximum(ao, 0.004), 1)
    scene.cycles.samples = full
    print(f"direction + AO map in {time.time() - t1:.1f}s")
    return np.round(np.clip(o, 0, 1) * 255).astype(np.uint8)


def soften(px):
    """lights.json `denoise` (gaussian sigma in texels): many small lamps under low ceilings leave sampling noise; a blur
    over the lit texels only (normalised by coverage, so charts don't darken at their edges)."""
    sig = float(L.get("denoise", 0) or 0)
    if sig <= 0:
        return px
    valid = (px.sum(axis=2) > 0).astype(np.float32)
    r = int(math.ceil(sig * 2.5))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2).astype(np.float32)
    k /= k.sum()

    def blur(a):
        out = np.zeros_like(a)
        for i, w in enumerate(k):
            out += w * np.roll(a, i - r, axis=0)
        a = out
        out = np.zeros_like(a)
        for i, w in enumerate(k):
            out += w * np.roll(a, i - r, axis=1)
        return out

    wsum = blur(valid)
    acc = np.stack([blur(px[:, :, c] * valid) for c in range(3)], axis=2)
    den = acc / np.maximum(wsum, 1e-4)[..., None]
    return np.where((valid > 0)[..., None], den, px)


def clean(px, size=SIZE):
    """OpenImageDenoise first (on the raw samples), then the arena's own blur."""
    if Q.get("denoise"):
        px = np.clip(denoise(px, size), 0, RANGE)
    return soften(px) if size == SIZE else px


def rgbm(px):
    m = np.clip(px.max(axis=2) / RANGE, 1e-6, 1.0)
    m = np.ceil(m * 255) / 255
    rgb = np.clip(px / (m[..., None] * RANGE), 0, 1)
    img = np.concatenate([np.round(rgb * 255), np.round(m * 255)[..., None]], axis=2).astype(np.uint8)
    img[px.max(axis=2) <= 0] = 0
    return img


def write_png(path, a):
    h, w, c = a.shape
    raw = b"".join(b"\x00" + a[y].tobytes() for y in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 3 if Q.get("draft") else 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(png)


meta = {"hash": D["hash"], "size": SIZE, "density": round(D["density"], 4), "range": RANGE, "exposure": L.get("exposure", 1)}
if Q.get("draft"):
    meta["draft"] = True  # fine while iterating; the release gate (pnpm check --release) wants a full bake


def whole():
    global out
    px = bake_px()
    dmap = direction_map()
    out += ".b" if BASE else ""
    write_png(out + ".png", rgbm(clean(px)))
    write_png(out + ".d.png", dmap)


def day_layers():
    """The light in layers (see the header)."""
    background = bg.inputs[1]

    def burn(a, n, sky, sun=None, flick=None):
        for g, obs in flicks.items():
            for o in obs:
                o.hide_render = g != flick
        for g, on in (("a", a), ("n", n)):
            for o in lamps_of[g]:
                o.hide_render = not on
        for socket, strength in emitters:
            socket.default_value = strength if a else 0.0
        background.default_value = sky
        star.hide_render = sun is None
        if sun:
            star.rotation_euler = to_b(sun).to_track_quat("Z", "Y").to_euler()

    # (a face square on to it is lit at 1 in the bake's units, as is one under the whole of a white sky)
    ld = bpy.data.lights.new("sun", "SUN")
    ld.energy = math.pi
    ld.angle = math.radians(3)
    star = bpy.data.objects.new("sun", ld)
    scene.collection.objects.link(star)
    bg.inputs[0].default_value = (1, 1, 1, 1)
    half_setup()
    S = half["S"]
    grey = np.array([0.3, 0.55, 0.15], np.float32)
    root = lambda v: np.round(np.sqrt(np.clip(v, 0, 1)) * 255).astype(np.uint8)
    for g in ("a", "n"):
        aim(lm, "n0")
        burn(g == "a", g == "n", 0)
        write_png(f"{out}.{g}.png", rgbm(clean(bake_px())))
    burn(True, True, 0)
    write_png(out + ".d.png", direction_map())
    full = scene.cycles.samples
    burn(False, False, 1)
    aim(half["img"], "n0")
    sky = clean(bake_px(S, half["img"], top=4), S) @ grey
    tint = []
    toward = direction_map(with_ao=False)
    write_png(out + ".s.png", np.concatenate([root(sky)[..., None], toward[..., :3]], axis=2))
    print(f"layer sky: mean {sky[sky > 0].mean():.3f}, most {sky.max():.3f}")
    four = []
    for d in DAY:
        burn(False, False, 0, d)
        aim(half["img"], "n0")
        px = clean(bake_px(S, half["img"], passes=("INDIRECT",), top=4), S)
        four.append(root(px @ grey))
        lit = px.max(axis=2) > 0.01
        tint.append([float(x) for x in px[lit].mean(axis=0) / max(float((px[lit] @ grey).mean()), 1e-4)] if lit.any() else [1, 1, 1])
        print(f"layer bounce: mean {px[lit].mean() if lit.any() else 0:.3f}, most {px.max():.3f}")
    scene.cycles.samples = full
    write_png(out + ".k.png", np.stack(four, axis=2))
    if flicks:
        sets = []
        for g in range(4):
            burn(False, False, 0, flick=g)
            aim(half["img"], "n0")
            px = clean(bake_px(S, half["img"], top=FLICK_TOP * 2), S) @ grey
            print(f"layer flicker {g}: mean {px[px > 0].mean():.3f}, most {px.max():.3f}")
            sets.append(root(px / FLICK_TOP))
        write_png(out + ".f.png", np.stack(sets, axis=2))
    meta["day"] = [[round(x, 4) for x in d] for d in DAY]
    # (the colour the arena gives what it throws back)
    meta["tint"] = [round(sum(t[c] for t in tint) / len(DAY), 3) for c in range(3)]


if DAY:
    day_layers()
else:
    whole()
json.dump(meta, open(out + ".json", "w"))
print("wrote", out + ".json")
