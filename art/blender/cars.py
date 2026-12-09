"""
Builds the street's six modern cars (the street-detail spec, section 4) and writes each to the output directory:

- car-hatchback.glb, an electric hatchback: closed grille panel, full-width light bars front and back, flush door
  handles and aero wheel discs;
- car-saloon.glb, a saloon with a chrome window line and a boot step;
- car-taxi.glb, the saloon with a lit roof sign;
- car-suv.glb, a taller body with roof rails and black wheel-arch trims;
- car-pickup.glb, a crew cab with an open load bed and its inner floor;
- car-van.glb, a tall panel van with a high-roof cargo box and a sliding-door line.

Each is its kind's length, height and width in dimensions.json (the width takes in the mirrors), and is made of three
nodes:

- the body, named after the file, with no transforms. Its materials are paint, glass, trim and lights;
- axle_front and axle_rear, each a pair of wheels (material wheel) at x = +-(w/2 - 0.12). Each node sits on its axle
  line, at glTF (0, wheelR, front) or (0, wheelR, rear), with no rotation or scale, so turning it about its own x axis
  turns the wheels.

The body is lofted from a low-poly cage: a side profile of stations along the car, each a cross-section whose sides
tuck in above the belt (tumblehome), with the bottom raised over each wheel into an arch. Edge creases keep the sills,
the belt, the bonnet line, the door lines and the window edges crisp under a Subdivision Surface (level 2) and a light
bevel. The trim, the lamps and the wheels are small meshes laid on the finished body (some cast onto it, like decals),
then joined into it.

Materials:

- paint: white (the app tints it), metalness 0.5, roughness 0.35 and a clear coat (1, roughness 0.08), which exports
  as KHR_materials_clearcoat;
- glass: opaque near-black blue, roughness 0.05;
- trim, lights and wheel: one shared 16 x 16 palette of flat swatches: a base-colour, a metal/roughness (G roughness,
  B metal) and an emissive image. Each swatch fills a 4 x 4 block and every face's UVs sit on the centre of a texel
  inside its block, sampled nearest (Closest), so no filtering, mip level down to 4 x 4 or chroma subsampling mixes
  swatches. The images are embedded as lossless WebP. The lit swatches (headlight, tail light and taxi sign) glow at
  an emission strength of STRENGTH, which keeps every one above the bloom threshold.

The origin is the centre of the footprint, on the ground. The front faces app +y (glTF +z), which is heading 0. See
common.py for the axes.
"""
import math
import os
import shutil
import sys
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import DIMS, apply_modifiers, cut, export_parts, material, out_dir, reset, tile  # noqa: E402

WHEEL_R = DIMS["cars"]["wheelR"]
KINDS = ("hatchback", "saloon", "taxi", "suv", "pickup", "van")
BODY = 0.47  # the body's half width, as a share of the car's width: the mirrors reach out to w/2
WHEEL_IN = 0.12  # each wheel's centre plane is this far in from w/2
STRENGTH = 5.0  # emission strength of the lit swatches: the tail light, the dimmest, reaches luminance 1.16
LIFT = 0.004  # how far the cast-on trim and lamps stand off the body

# The palette: name, base colour (sRGB), roughness, metalness, emissive colour (sRGB) or None.
SWATCHES = (
    ("plastic", "#16171a", 0.6, 0.0, None),
    ("chrome", "#d8dade", 0.15, 1.0, None),
    ("tyre", "#1b1b1d", 0.9, 0.0, None),
    ("rim", "#c9ccd1", 0.3, 1.0, None),
    ("headlight", "#fff1d6", 0.2, 0.0, "#fff1d6"),
    ("tail", "#ff2a2a", 0.2, 0.0, "#ff2a2a"),
    ("plate", "#eceae4", 0.5, 0.0, None),
    ("sign", "#ffcf3a", 0.4, 0.0, "#ffcf3a"),
    ("gloss", "#0b0c0e", 0.15, 0.0, None),  # piano black: the hatchback's grille panel, the aero discs' slots
)
SWATCH = {name: i for i, (name, *_rest) in enumerate(SWATCHES)}
PALETTE_PX, BLOCK = 16, 4


def texel(name):
    """The UV of the swatch's texel: the centre of the second texel along and up its 4 x 4 block."""
    i = SWATCH[name]
    col, row = i % (PALETTE_PX // BLOCK), i // (PALETTE_PX // BLOCK)
    return ((col * BLOCK + 1.5) / PALETTE_PX, (row * BLOCK + 1.5) / PALETTE_PX)


def way(dx, ds, dh):
    """A direction in car terms (x across, s forward, h up) in Blender space, as tile() does for points."""
    return Vector((dx, -ds, dh))


# Materials.

def hex_rgb(colour):
    h = colour.lstrip("#")
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def palette_images(folder):
    """The palette's three 16 x 16 pictures, saved as PNG in `folder` and loaded: base colour, metal/roughness, glow."""
    count = PALETTE_PX // BLOCK
    pictures = {"base": [], "mr": [], "glow": []}
    for y in range(PALETTE_PX):
        for x in range(PALETTE_PX):
            i = (y // BLOCK) * count + x // BLOCK
            _, base, rough, metal, glow = SWATCHES[i] if i < len(SWATCHES) else SWATCHES[0]
            pictures["base"] += hex_rgb(base) + [1.0]
            pictures["mr"] += [1.0, rough, metal, 1.0]
            pictures["glow"] += (hex_rgb(glow) if glow else [0.0, 0.0, 0.0]) + [1.0]
    images = {}
    for key, px in pictures.items():
        img = bpy.data.images.new(f"car-palette-{key}", PALETTE_PX, PALETTE_PX)
        img.pixels.foreach_set(px)
        img.filepath_raw = os.path.join(folder, f"car-palette-{key}.png")
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
        images[key] = bpy.data.images.load(os.path.join(folder, f"car-palette-{key}.png"))
    images["mr"].colorspace_settings.name = "Non-Color"
    return images


def palette_material(name, images):
    """trim, lights or wheel: the palette's base colour, metal/roughness and glow, sampled nearest."""
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")

    def picture(key):
        n = tree.nodes.new("ShaderNodeTexImage")
        n.image = images[key]
        n.interpolation = "Closest"
        n.extension = "EXTEND"
        return n

    tree.links.new(picture("base").outputs["Color"], bsdf.inputs["Base Color"])
    split = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(picture("mr").outputs["Color"], split.inputs["Color"])
    tree.links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
    tree.links.new(split.outputs["Blue"], bsdf.inputs["Metallic"])
    tree.links.new(picture("glow").outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = STRENGTH
    return mat


def materials(images):
    paint = material("paint", "#ffffff", roughness=0.35, metallic=0.5)
    bsdf = next(n for n in paint.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.08
    return {
        "paint": paint,
        "glass": material("glass", "#0d1420", roughness=0.05),
        "trim": palette_material("trim", images),
        "lights": palette_material("lights", images),
        "wheel": palette_material("wheel", images),
    }


# The models. Each body is a list of key stations along the car, front to back: (s, top, belt, glass top, plan),
# where s is the distance forward of the centre, top the height along the middle, belt the height of the shoulder
# crease, glass top the height of the side windows' top edge in the cabin (None in front of the windscreen and behind
# the rear window), and plan the body's half width there as a share of the full half width (the corners round off in
# plan). Stations over the wheels and at the door lines are added between them.
#
# - clear: the sills' height; gap: the arches' clearance over the tyres;
# - shoulder: how far in the belt crease sits; tumble: how far the side glass leans in per unit of height; roof: the
#   roof's outer edge, as a share of the half width;
# - windscreen and rear: the stretch (front, back) the windscreen and rear window span; side: the side windows;
#   sunroof: a glass roof;
# - doors: the door lines, each an s or "front" (just behind the front arch) or "rear" (just in front of the rear
#   arch); each snaps to a station within 0.035 if there is one;
# - top: the body's height to the roof (less than the car's where the roof carries something).
SALOON = dict(
    clear=0.085, gap=0.03, shoulder=0.945, tumble=0.3, roof=0.74,
    keys=[(1.25, 0.32, 0.30, None, 0.85), (1.24, 0.39, 0.375, None, 0.93), (1.19, 0.435, 0.42, None, 0.975),
          (0.42, 0.505, 0.48, None, 1.0),
          (-0.02, 0.745, 0.49, 0.695, 1.0), (-0.10, 0.75, 0.495, 0.70, 1.0), (-0.145, 0.75, 0.497, 0.70, 1.0),
          (-0.58, 0.735, 0.51, 0.68, 1.0), (-0.72, 0.67, 0.52, 0.53, 1.0),
          (-0.93, 0.585, 0.535, None, 0.995), (-0.96, 0.56, 0.54, None, 0.99), (-1.18, 0.565, 0.545, None, 0.975),
          (-1.23, 0.52, 0.50, None, 0.95), (-1.25, 0.44, 0.42, None, 0.86)],
    windscreen=(0.42, -0.02), rear=(-0.58, -0.93), side=[(0.42, -0.10), (-0.145, -0.72)],
    doors=["front", -0.10, "rear"],
)
MODELS = {
    "hatchback": dict(
        clear=0.09, gap=0.03, shoulder=0.945, tumble=0.3, roof=0.74,
        keys=[(1.10, 0.33, 0.31, None, 0.85), (1.09, 0.40, 0.385, None, 0.93), (1.04, 0.45, 0.435, None, 0.975),
              (0.55, 0.545, 0.515, None, 1.0),
              (0.02, 0.795, 0.525, 0.745, 1.0), (-0.05, 0.80, 0.528, 0.75, 1.0), (-0.12, 0.80, 0.53, 0.75, 1.0),
              (-0.16, 0.80, 0.532, 0.75, 1.0), (-0.60, 0.785, 0.555, 0.735, 1.0), (-0.74, 0.77, 0.565, 0.65, 1.0),
              (-0.82, 0.745, 0.572, 0.68, 0.99),
              (-0.98, 0.585, 0.58, None, 0.975), (-1.07, 0.53, 0.52, None, 0.95), (-1.10, 0.44, 0.42, None, 0.86)],
        windscreen=(0.55, 0.02), rear=(-0.82, -0.98), side=[(0.55, -0.12), (-0.16, -0.74)],
        sunroof=(-0.05, -0.76),  # a panoramic glass roof, behind a painted header
        doors=["front", -0.12, "rear"],
    ),
    "saloon": SALOON,
    "taxi": dict(SALOON),
    "suv": dict(
        clear=0.13, gap=0.04, shoulder=0.95, tumble=0.28, roof=0.76,
        keys=[(1.25, 0.42, 0.40, None, 0.87), (1.24, 0.53, 0.51, None, 0.94), (1.18, 0.60, 0.58, None, 0.98),
              (0.40, 0.66, 0.635, None, 1.0),
              (0.08, 0.85, 0.645, 0.80, 1.0), (-0.05, 0.858, 0.65, 0.805, 1.0), (-0.10, 0.858, 0.652, 0.805, 1.0),
              (-0.95, 0.852, 0.665, 0.79, 0.995), (-1.03, 0.845, 0.67, 0.78, 0.99),
              (-1.13, 0.69, 0.675, None, 0.975), (-1.22, 0.655, 0.63, None, 0.95), (-1.25, 0.57, 0.55, None, 0.87)],
        windscreen=(0.40, 0.08), rear=(-1.03, -1.13), side=[(0.40, -0.05), (-0.10, -0.95)],
        doors=["front", -0.05, "rear"],
    ),
    "pickup": dict(
        clear=0.15, gap=0.04, shoulder=0.95, tumble=0.25, roof=0.76,
        keys=[(1.40, 0.47, 0.45, None, 0.88), (1.39, 0.58, 0.56, None, 0.95), (1.34, 0.645, 0.625, None, 0.985),
              (0.62, 0.685, 0.655, None, 1.0),
              (0.33, 0.94, 0.66, 0.89, 1.0), (0.04, 0.95, 0.662, 0.895, 1.0), (0.00, 0.95, 0.663, 0.895, 1.0),
              (-0.24, 0.945, 0.665, 0.89, 1.0),
              (-0.28, 0.68, 0.665, None, 1.0), (-1.36, 0.68, 0.665, None, 0.99), (-1.40, 0.64, 0.62, None, 0.93)],
        windscreen=(0.62, 0.33), rear=None, side=[(0.62, 0.04), (0.00, -0.24)],
        doors=["front", 0.04, -0.24],
        bed=(-0.32, -1.355, 0.43),  # the load bed: from s, to s, and its floor's height (above the arches)
    ),
    "van": dict(
        clear=0.12, gap=0.03, shoulder=0.975, tumble=0.12, roof=0.86,
        keys=[(1.45, 0.43, 0.41, None, 0.86), (1.435, 0.55, 0.53, None, 0.94), (1.37, 0.625, 0.60, None, 0.98),
              (1.13, 0.70, 0.665, None, 1.0),
              (0.72, 1.175, 0.685, 1.09, 1.0), (0.45, 1.29, 0.69, 1.09, 1.0), (0.36, 1.30, 0.692, 1.09, 1.0),
              (-1.41, 1.30, 0.70, 1.09, 0.995), (-1.45, 1.25, 0.70, 1.09, 0.95)],
        windscreen=(1.13, 0.72), rear=None, side=[(1.13, 0.36)],
        doors=[0.36, 0.30, -0.42],
    ),
}
MODELS["taxi"]["top"] = 0.75  # the sign takes the taxi up to its 0.88
MODELS["suv"]["top"] = 0.858  # the roof rails take it up to 0.9


# The body.

def section_upper(sp, B, top, belt, gtop):
    """A station's cross-section above the widest point, on the +x side: p3 to p7, as (x, h)."""
    sh = sp["shoulder"]
    p3 = (0.99 * B, belt - 0.03)
    p4 = (sh * B, belt)
    if gtop is None:  # bonnet or boot: a gentle dome over the top
        d = top - belt
        return [p3, p4, ((sh - 0.105) * B, belt + 0.5 * d), ((sh - 0.225) * B, belt + 0.8 * d), (0.36 * B, top)]
    x5 = p4[0] - sp["tumble"] * (gtop - belt)  # the glass leans in: tumblehome
    return [p3, p4, (x5, gtop), (min(x5 - 0.02, sp["roof"] * B), top - 0.015), (0.36 * B, top)]


def section_lower(B, zb, p3h):
    """p0 to p2: the underside's edge, the sill and the widest point, over the bottom at zb."""
    rise = p3h - zb
    return [(0.80 * B, zb), (0.975 * B, zb + min(0.035, 0.3 * rise)), (B, zb + 0.55 * rise)]


def arch(sp, a):
    """An arch's outline over the axle at s = a, front to back: (s, bottom height)."""
    R = WHEEL_R + sp["gap"]
    rise = [(0.95, None), (0.86, 0.55), (0.42, 1.0)]
    pts = [(a + d * R, sp["clear"] if r is None else WHEEL_R + r * R) for d, r in rise]
    return pts + [(2 * a - s, h) for s, h in reversed(pts)]


def bottom_at(sp, s, axles):
    """The body's bottom at s: the sills, or the arch over a wheel."""
    for a in axles:
        pts = arch(sp, a)
        if pts[-1][0] <= s <= pts[0][0]:
            for (s0, h0), (s1, h1) in zip(pts, pts[1:]):
                if s1 <= s <= s0:
                    return h0 + (h1 - h0) * (s0 - s) / (s0 - s1)
    return sp["clear"]


def stations(sp, B, axles):
    """Every station front to back: s, the half width there, its 8 (x, h) points on the +x side, and door flag."""
    keys = [dict(s=s, B=B * f, up=section_upper(sp, B * f, top, belt, gtop))
            for s, top, belt, gtop, f in sp["keys"]]
    extra = [s for a in axles for s, _ in arch(sp, a)]
    ends = {"front": arch(sp, axles[0])[-1][0], "rear": arch(sp, axles[1])[0][0]}  # the arches' door-side ends
    doors = []
    for d in (ends.get(d, d) for d in sp["doors"]):
        near = [s for s in [k["s"] for k in keys] + extra if abs(s - d) < 0.035]
        if near:
            doors.append(min(near, key=lambda s: abs(s - d)))
        else:
            extra.append(d)
            doors.append(d)
    out = list(keys)
    for s in extra:
        if any(abs(s - k["s"]) < 0.02 for k in keys) and s not in doors:
            continue
        if any(abs(s - k["s"]) < 1e-6 for k in keys):
            continue
        a = next(k for k in reversed(keys) if k["s"] > s)
        b = next(k for k in keys if k["s"] < s)
        t = (a["s"] - s) / (a["s"] - b["s"])
        out.append(dict(s=s, B=a["B"] + (b["B"] - a["B"]) * t,
                        up=[(pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t)
                            for pa, pb in zip(a["up"], b["up"])]))
    out.sort(key=lambda st: -st["s"])
    for st in out:
        zb = bottom_at(sp, st["s"], axles)
        st["pts"] = section_lower(st["B"], zb, st["up"][0][1]) + st["up"]
        st["door"] = any(abs(st["s"] - d) < 1e-6 for d in doors)
        if st["door"]:  # a shallow groove down the side, kept sharp by its creases: the door's shut line
            st["pts"] = [(x - 0.006, h) if 2 <= i <= 3 else (x, h) for i, (x, h) in enumerate(st["pts"])]
    return out


PAINT, GLASS, TRIM = 0, 1, 2  # the body's material slots
# Each body face's part: what the subdivided face still knows of where it came from.
PART_PAINT, PART_SIDE_GLASS, PART_TOP_GLASS, PART_UNDER = 0, 1, 2, 3


def within(s, span):
    return span is not None and span[1] < s < span[0]


def body_cage(name, sp, B, axles, mats):
    """The cage: a ring of 16 points per station (p0..p7 on the -x side, then p7..p0 on the +x side), joined by
    quads, and closed at each end by a ladder of quads across the ring."""
    sts = stations(sp, B, axles)
    bm = bmesh.new()
    crease = bm.edges.layers.float.new("crease_edge")
    part = bm.faces.layers.int.new("part")
    rings = []
    for st in sts:
        left = [bm.verts.new(tile(-x, st["s"], h)) for x, h in st["pts"]]
        right = [bm.verts.new(tile(x, st["s"], h)) for x, h in reversed(st["pts"])]
        rings.append(left + right)

    def band(j):
        """The band a ring edge j (from point j to j + 1) lies in: 0..6 up a side, 7 across the top, 8 underneath."""
        if j == 7:
            return 7
        if j == 15:
            return 8
        return j if j < 7 else 14 - j

    for i in range(len(sts) - 1):
        a, b = rings[i], rings[i + 1]
        mid = (sts[i]["s"] + sts[i + 1]["s"]) / 2
        for j in range(16):
            k = (j + 1) % 16
            f = bm.faces.new((a[j], b[j], b[k], a[k]))
            bd = band(j)
            if bd in (0, 8):
                f.material_index, f[part] = TRIM, PART_UNDER
            elif bd == 4 and any(within(mid, span) for span in sp["side"]):
                f.material_index, f[part] = GLASS, PART_SIDE_GLASS
            elif bd in (6, 7) and any(within(mid, sp.get(k)) for k in ("windscreen", "rear", "sunroof")):
                f.material_index, f[part] = GLASS, PART_TOP_GLASS
            else:
                f.material_index, f[part] = PAINT, PART_PAINT
    for ring in (rings[0], rings[-1]):
        for k in range(7):
            f = bm.faces.new((ring[k], ring[k + 1], ring[14 - k], ring[15 - k]))
            f.material_index, f[part] = (TRIM, PART_UNDER) if k == 0 else (PAINT, PART_PAINT)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    def edge(u, v, value):
        e = bm.edges.get((u, v))
        if e is not None:
            e[crease] = max(e[crease], value)

    for i in range(len(sts) - 1):
        a, b = rings[i], rings[i + 1]
        low = all(st["pts"][7][1] - st["pts"][4][1] < 0.05 for st in (sts[i], sts[i + 1]))
        # the sills, the belt and the roof's edge
        for j, value in ((1, 0.8), (14, 0.8), (4, 0.9), (11, 0.9), (6, 0.5), (9, 0.5)):
            edge(a[j], b[j], value)
        if low:  # the bonnet's and boot lid's lines
            edge(a[5], b[5], 0.6)
            edge(a[10], b[10], 0.6)
    for i, st in enumerate(sts):
        ring = rings[i]
        if st["door"]:
            for j in (1, 2, 3, 11, 12, 13):
                edge(ring[j], ring[j + 1], 1.0)
    for ring in (rings[0], rings[-1]):
        for j in range(16):
            edge(ring[j], ring[(j + 1) % 16], 0.6)
    corner = bm.verts.layers.float.new("crease_vert")
    for e in bm.edges:  # window edges stay sharp
        faces = e.link_faces
        if len(faces) == 2 and (faces[0].material_index == GLASS) != (faces[1].material_index == GLASS):
            e[crease] = 1.0
    for v in bm.verts:  # and so do the windows' corners, a little
        rims = [e for e in v.link_edges if e[crease] == 1.0 and len(e.link_faces) == 2
                and (e.link_faces[0].material_index == GLASS) != (e.link_faces[1].material_index == GLASS)]
        if len(rims) == 2:
            d0 = (rims[0].other_vert(v).co - v.co).normalized()
            d1 = (rims[1].other_vert(v).co - v.co).normalized()
            if d0.dot(d1) > -0.75:  # the outline turns by more than about 40 degrees here
                v[corner] = 0.7
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            loop[uv].uv = texel("plastic")
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for key in ("paint", "glass", "trim"):
        mesh.materials.append(mats[key])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj, len(sts)


def fit(obj, l, half, top):
    """Scales the subdivided body to exactly its length (centred), half width and height."""
    co = [v.co for v in obj.data.vertices]
    ys = [c.y for c in co]
    k_s = l / (max(ys) - min(ys))
    k_x = half / max(abs(c.x) for c in co)
    k_h = top / max(c.z for c in co)
    mid = (max(ys) + min(ys)) / 2
    obj.data.transform(Matrix.Translation((0, -mid * k_s, 0)) @ Matrix.Diagonal((k_x, k_s, k_h, 1)))


def shade(obj, angle=math.radians(40)):
    """Smooth, but sharp where materials meet and where faces meet at more than `angle`."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        faces = e.link_faces
        e.smooth = not (len(faces) == 2 and (faces[0].material_index != faces[1].material_index
                                              or e.calc_face_angle(0) > angle))
    bm.to_mesh(obj.data)
    bm.free()


def build_body(name, sp, dims, mats):
    """The body: the cage subdivided, bevelled lightly and fitted to size. Returns it and its station count."""
    B = BODY * dims["w"]
    obj, count = body_cage(name, sp, B, (dims["front"], dims["rear"]), mats)
    sub = obj.modifiers.new("smooth", "SUBSURF")
    sub.levels = sub.render_levels = sp.get("levels", 2)
    sub.uv_smooth = "NONE"
    sub.boundary_smooth = "ALL"
    sub.use_creases = True
    apply_modifiers(obj)
    fit(obj, dims["l"], B, sp.get("top", dims["h"]))
    if "bed" in sp:
        s0, s1, floor = sp["bed"]
        cutter = palette_box("bed", -B + 0.032, s0, floor, B - 0.032, s1, 2.0, mats["trim"], "plastic")
        cut([obj], [cutter])
    bevel = obj.modifiers.new("edges", "BEVEL")
    bevel.width = 0.004
    bevel.segments = 2
    bevel.limit_method = "ANGLE"
    bevel.angle_limit = math.radians(60)
    bevel.use_clamp_overlap = True
    apply_modifiers(obj)
    shade(obj)
    return obj, count


def palette_box(name, x0, s0, h0, x1, s1, h1, mat, swatch):
    """An axis-aligned box in car terms (s0 in front of s1), its UVs on one swatch."""
    bm = bmesh.new()
    lo, hi = tile(x0, s0, h0), tile(x1, s1, h1)  # s0 > s1, so lo has the lower Blender y
    for v in bmesh.ops.create_cube(bm, size=1.0)["verts"]:
        v.co = Vector(lo[i] + (v.co[i] + 0.5) * (hi[i] - lo[i]) for i in range(3))
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            loop[uv].uv = texel(swatch)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# Parts laid on the body.

class Parts:
    """Small meshes gathered per material (trim, lights, glass...), each face's UVs on one swatch."""

    def __init__(self, body, mats):
        self.mats = mats
        self.bms = {}
        bm = bmesh.new()
        bm.from_mesh(body.data)
        self.bvh = BVHTree.FromBMesh(bm)
        bm.free()

    def mesh(self, key):
        if key not in self.bms:
            bm = bmesh.new()
            self.bms[key] = (bm, bm.loops.layers.uv.new("UVMap"))
        return self.bms[key]

    def face(self, key, swatch, cos, smooth=True):
        bm, uv = self.mesh(key)
        verts = [bm.verts.new(c) for c in cos]
        f = bm.faces.new(verts)
        f.smooth = smooth
        for loop in f.loops:
            loop[uv].uv = texel(swatch)
        return f

    def hit(self, origin, direction):
        loc, normal, _, _ = self.bvh.ray_cast(origin, direction.normalized(), 20.0)
        return None if loc is None else (loc, normal)

    def cast(self, key, swatch, grid, lift=LIFT):
        """A patch cast onto the body, like a decal: `grid` is rows of (origin, direction) rays; each cell whose four
        rays hit becomes a quad, `lift` off the surface."""
        hits = [[self.hit(o, d) for o, d in row] for row in grid]
        pts = [[None if h is None else h[0] + h[1] * lift for h in row] for row in hits]
        for r in range(len(pts) - 1):
            for c in range(len(pts[r]) - 1):
                quad = (pts[r][c], pts[r][c + 1], pts[r + 1][c + 1], pts[r + 1][c])
                if all(q is not None for q in quad):
                    f = self.face(key, swatch, quad)
                    if f.normal.dot(hits[r][c][1]) < 0:
                        f.normal_flip()
        return hits

    def link(self, name):
        objs = []
        for key, (bm, _) in self.bms.items():
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            mesh = bpy.data.meshes.new(f"{name}_{key}")
            bm.to_mesh(mesh)
            bm.free()
            mesh.materials.append(self.mats[key])
            obj = bpy.data.objects.new(f"{name}_{key}", mesh)
            bpy.context.scene.collection.objects.link(obj)
            objs.append(obj)
        self.bms = {}
        return objs


def lerp(a, b, t):
    return a + (b - a) * t


def steps(a, b, n):
    return [lerp(a, b, i / n) for i in range(n + 1)]


def around(s_c, bearings, h_lo, h_hi, rows=2):
    """Rays at the body's nose or tail: horizontal, aimed at the upright axis through (0, s_c) from each bearing
    (degrees from straight ahead, + towards +x; 180 is straight behind). h_lo and h_hi give the patch's bottom and
    top at a bearing (numbers, or functions of the bearing)."""
    lo = h_lo if callable(h_lo) else (lambda _b: h_lo)
    hi = h_hi if callable(h_hi) else (lambda _b: h_hi)
    grid = []
    for r in range(rows + 1):
        row = []
        for b in bearings:
            t = math.radians(b)
            h = lerp(lo(b), hi(b), r / rows)
            row.append((tile(4 * math.sin(t), s_c + 4 * math.cos(t), h), way(-math.sin(t), -math.cos(t), 0)))
        grid.append(row)
    return grid


def from_side(side, ss, h_lo, h_hi, rows=1):
    """Rays straight at one side of the body (side +1 or -1) along s, between heights h_lo and h_hi (or functions
    of s)."""
    lo = h_lo if callable(h_lo) else (lambda _s: h_lo)
    hi = h_hi if callable(h_hi) else (lambda _s: h_hi)
    return [[(tile(side * 4, s, lerp(lo(s), hi(s), r / rows)), way(-side, 0, 0)) for s in ss] for r in range(rows + 1)]


def outline(parts, body, key, swatch, width, which):
    """A strip `width` wide round the windows of the given parts (PART_SIDE_GLASS, PART_TOP_GLASS), on the paint
    just outside the glass: the window surrounds."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    part = bm.faces.layers.int.get("part")
    bm.verts.ensure_lookup_table()
    side, norm = {}, {}
    edges = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        f0, f1 = e.link_faces
        g0, g1 = f0[part] in which, f1[part] in which
        panes = (PART_SIDE_GLASS, PART_TOP_GLASS)
        if g0 == g1 or (f0[part] in panes and f1[part] in panes):
            continue
        glass = f0 if g0 else f1
        loop = next(lp for lp in glass.loops if lp.edge == e)
        a, b = loop.vert, loop.link_loop_next.vert  # the glass is on the left going from a to b
        t = (b.co - a.co).normalized()
        n = glass.normal
        out = -n.cross(t)  # away from the glass
        for v in (a, b):
            side[v.index] = side.get(v.index, Vector()) + out
            norm[v.index] = norm.get(v.index, Vector()) + n
        edges.append((a.index, b.index))
    co = {i: bm.verts[i].co.copy() for i in side}
    bm.free()
    for a, b in edges:
        pa = [co[a] + norm[a].normalized() * 0.002, co[a] + side[a].normalized() * width + norm[a].normalized() * 0.002]
        pb = [co[b] + norm[b].normalized() * 0.002, co[b] + side[b].normalized() * width + norm[b].normalized() * 0.002]
        f = parts.face(key, swatch, (pa[0], pb[0], pb[1], pa[1]))
        if f.normal.dot(norm[a]) < 0:
            f.normal_flip()


def rounded(parts, key, swatch, lo, hi, level=2):
    """A small box from Blender point lo to hi, rounded off by subdivision into a pebble: a mirror housing."""
    bm = bmesh.new()
    for v in bmesh.ops.create_cube(bm, size=1.0)["verts"]:
        v.co = Vector(lo[i] + (v.co[i] + 0.5) * (hi[i] - lo[i]) for i in range(3))
    mesh = bpy.data.meshes.new("rounded")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("rounded", mesh)
    bpy.context.scene.collection.objects.link(obj)
    sub = obj.modifiers.new("smooth", "SUBSURF")
    sub.levels = level
    apply_modifiers(obj)
    mesh = obj.data
    for poly in mesh.polygons:
        parts.face(key, swatch, [mesh.vertices[i].co.copy() for i in poly.vertices])
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)


def bevelled(parts, key, swatch, lo, hi, width):
    """A box from Blender point lo to hi with every edge rounded off by `width`: the taxi sign."""
    bm = bmesh.new()
    for v in bmesh.ops.create_cube(bm, size=1.0)["verts"]:
        v.co = Vector(lo[i] + (v.co[i] + 0.5) * (hi[i] - lo[i]) for i in range(3))
    bmesh.ops.bevel(bm, geom=bm.edges[:] + bm.verts[:], offset=width, segments=2, affect="EDGES", profile=0.5)
    for f in bm.faces:
        parts.face(key, swatch, [v.co.copy() for v in f.verts])
    bm.free()


def mirror_housings(parts, sp, dims):
    """A wing mirror each side, gloss black, at the foot of the windscreen pillar, reaching out to w/2."""
    cowl = sp["windscreen"][0]
    belt = next(k[2] for k in sp["keys"] if abs(k[0] - cowl) < 1e-6)
    s = cowl - 0.02
    for side in (1, -1):
        h = parts.hit(tile(side * 4, s - 0.04, belt + 0.03), way(-side, 0, 0))
        x0 = abs(h[0].x) - 0.012
        a = tile(side * x0, s, belt + 0.01)
        b = tile(side * dims["w"] / 2, s - 0.07, belt + 0.065)
        rounded(parts, "trim", "gloss", Vector((min(a.x, b.x), min(a.y, b.y), a.z)),
                Vector((max(a.x, b.x), max(a.y, b.y), b.z)))


def handles(parts, ss, h, swatch, flush=False):
    """Door handles each side at the stations ss, height h: small bars standing off the door, or flush ones."""
    for side in (1, -1):
        for s in ss:
            grid = from_side(side, steps(s + 0.03, s - 0.03, 2), h - 0.007, h + 0.007)
            parts.cast("trim", swatch, grid, lift=0.003 if flush else 0.008)


def plate(parts, sign, h0, half=0.12):
    """A blank number plate, front (sign 1) or back (-1): a plain light rectangle, 0.055 tall."""
    grid = [[(tile(x, sign * 4, h), way(0, -sign, 0)) for x in steps(-half, half, 2)] for h in (h0, h0 + 0.055)]
    parts.cast("trim", "plate", grid, lift=0.006)


def arch_trims(parts, sp, dims, width=0.06, lift=0.008):
    """Black wheel-arch trims: a band `width` wide round each arch's edge, standing `lift` off the body like a flare,
    with a lip down to the body along its inner edge. The edge is found by casting at the side, closer in to the axle
    each time, for the last ray that still meets the outside of the body."""
    least = BODY * dims["w"] * 0.85

    def outside(side, s, h):
        hit = parts.hit(tile(side * 4, s, h), way(-side, 0, 0))
        return hit if hit and abs(hit[0].x) > least and hit[1].x * side > 0.2 else None

    for a in (dims["front"], dims["rear"]):
        for side in (1, -1):
            inner, outer = [], []
            for k in range(15):
                t = math.radians(-24 + 228 * k / 14)
                for r in steps(0.16, 0.40, 96):
                    s, h = a + r * math.cos(t), WHEEL_R + r * math.sin(t)
                    if h < sp["clear"] + 0.012:
                        break
                    hi = outside(side, s, h)
                    if hi:
                        ho = outside(side, a + (r + width) * math.cos(t), WHEEL_R + (r + width) * math.sin(t))
                        if ho:
                            inner.append(hi)
                            outer.append(ho)
                        break
            for (i0, o0), (i1, o1) in zip(zip(inner, outer), zip(inner[1:], outer[1:])):
                top = [i0[0] + i0[1] * lift, i1[0] + i1[1] * lift, o1[0] + o1[1] * lift, o0[0] + o0[1] * lift]
                f = parts.face("trim", "plastic", top)
                if f.normal.x * side < 0:
                    f.normal_flip()
                lip = parts.face("trim", "plastic", (i0[0], i1[0], top[1], top[0]))
                if lip.normal.dot((i0[0] + i1[0]) / 2 - Vector((0, -a, WHEEL_R))) < 0:  # facing the wheel
                    lip.normal_flip()


def roof_rails(parts, dims):
    """Two rails along the roof on a foot at each end, satin aluminium. Their tops are the car's height."""
    x = BODY * dims["w"] * 0.6
    ss = steps(0.0, -0.86, 8)
    top = dims["h"] - 0.012
    for side in (1, -1):
        roof = [parts.hit(tile(side * x, s, 4), way(0, 0, -1))[0].z for s in ss]
        ends = (0, len(ss) - 1)
        path = [tile(side * x, s, h + 0.004 if i in ends else top) for i, (s, h) in enumerate(zip(ss, roof))]
        rings = []
        for i, p in enumerate(path):
            along = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            across = Vector((1, 0, 0))
            up = across.cross(along).normalized()
            if up.z < 0:
                up = -up
            rings.append([p + across * dx + up * dz for dx, dz in ((-0.009, 0), (0.009, 0), (0.009, 0.012),
                                                                   (-0.009, 0.012))])
        for a, b in zip(rings, rings[1:]):
            for k in range(4):
                parts.face("trim", "rim", (a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4]))
        parts.face("trim", "rim", rings[0][::-1])
        parts.face("trim", "rim", rings[-1])


def taxi_sign(parts, dims):
    """The taxi's roof sign: a lit yellow box on a black foot, its top the car's height."""
    s = -0.2
    roof = parts.hit(tile(0, s, 4), way(0, 0, -1))[0].z
    bevelled(parts, "trim", "plastic", tile(-0.15, s + 0.055, roof - 0.01), tile(0.15, s - 0.055, roof + 0.025), 0.008)
    bevelled(parts, "lights", "sign", tile(-0.16, s + 0.05, roof + 0.022), tile(0.16, s - 0.05, dims["h"]), 0.014)


# The wheels.

TYRE = [(0.118, -0.050), (0.141, -0.062), (0.160, -0.059), (0.170, -0.042), (0.170, 0.042), (0.160, 0.059),
        (0.141, 0.062), (0.118, 0.050)]  # (radius, offset outward from the wheel's middle), round the tyre
LIP = [(0.118, 0.050), (0.113, 0.054), (0.105, 0.049), (0.103, 0.030)]  # the rim's outer lip
BARREL = [(0.103, 0.030), (0.092, 0.006)]  # the dark inside of the rim, behind the spokes
AERO = [(0.103, 0.030), (0.099, 0.046), (0.072, 0.051), (0.044, 0.053), (0.020, 0.055)]  # the aero disc's dish


def lathe(bm, uv, profile, swatch, x0, side, segments=24, closed=False):
    """Turns a (radius, offset) profile round the x axis at x0, the offset outward along `side`. Returns the rings."""
    rings = []
    for r, dx in profile:
        rings.append([bm.verts.new((x0 + side * dx, r * math.cos(2 * math.pi * k / segments),
                                    r * math.sin(2 * math.pi * k / segments))) for k in range(segments)])
    for a, b in list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else []):
        for k in range(segments):
            facet(bm, uv, (a[k], a[(k + 1) % segments], b[(k + 1) % segments], b[k]), swatch)
    return rings


def facet(bm, uv, verts, swatch):
    f = bm.faces.new(verts)
    for loop in f.loops:
        loop[uv].uv = texel(swatch)
    return f


def spoke_rim(bm, uv, x0, side):
    """Five tapering spokes from a hub to the rim's lip, over the dark barrel."""
    lathe(bm, uv, LIP, "rim", x0, side)
    barrel = lathe(bm, uv, BARREL, "plastic", x0, side)
    facet(bm, uv, barrel[-1], "plastic")
    for k in range(5):
        a = 2 * math.pi * k / 5
        radial = Vector((0, math.cos(a), math.sin(a)))
        across = Vector((0, -math.sin(a), math.cos(a)))
        corners = []
        for r, w, d in ((0.026, 0.017, 0.046), (0.104, 0.012, 0.042)):  # at the hub, and at the lip
            for dd in (d - 0.022, d):
                for ww in (-w, w):
                    corners.append(Vector((x0 + side * dd, 0, 0)) + radial * r + across * ww)
        v = [bm.verts.new(c) for c in corners]
        for quad in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            facet(bm, uv, [v[i] for i in quad], "rim")
    hub = lathe(bm, uv, [(0.034, 0.026), (0.034, 0.048), (0.024, 0.053)], "rim", x0, side, segments=12)
    facet(bm, uv, hub[-1], "gloss")


def aero_rim(bm, uv, x0, side):
    """An aero disc: a near-flat silver dish with five gloss-black slots, and a black centre."""
    lathe(bm, uv, LIP, "rim", x0, side, segments=25)
    dish = lathe(bm, uv, AERO, "rim", x0, side, segments=25)
    for f in bm.faces:  # the slots: two segments in every five of the dish's middle bands
        c = f.calc_center_median()
        if abs(c.x - x0) < 0.07 and 0.05 < math.hypot(c.y, c.z) < 0.097:
            k = int(math.atan2(c.z, c.y) % (2 * math.pi) / (2 * math.pi) * 25)
            if k % 5 in (3, 4):
                for loop in f.loops:
                    loop[uv].uv = texel("gloss")
    facet(bm, uv, dish[-1], "gloss")


def build_axle(name, dims, s, aero):
    """axle_front or axle_rear: two wheels on the axle line, at s, with the node's origin on the axle."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    x0 = dims["w"] / 2 - WHEEL_IN
    for side in (1, -1):
        lathe(bm, uv, TYRE, "tyre", side * x0, side, closed=True)
        (aero_rim if aero else spoke_rim)(bm, uv, side * x0, side)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(35))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(bpy.data.materials["wheel"])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = tile(0, s, WHEEL_R)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# Each model's dressing: lamps, grille, plates, trim, handles and mirrors, and its own parts.

def corners(bearings):
    """The bearings for a pair of corner lamps: as given (the +x side), and mirrored."""
    return [bearings, [-b for b in reversed(bearings)]]


def tail_corners(bearings):
    return [bearings, [360 - b for b in reversed(bearings)]]


def dress(kind, sp, dims, parts, body):
    half = dims["l"] / 2
    nose, tail = half - 0.45, -(half - 0.45)  # the upright axes the nose's and tail's rays aim at
    lead = sp["keys"][2][1]  # the top of the bonnet's leading edge
    deck = sp["keys"][-3][1]  # the top of the tail, under the rear window or the tailgate
    belt = sp["keys"][4][2]  # the belt at the windscreen's top
    low = sp["clear"]

    mirror_housings(parts, sp, dims)
    saloon = kind in ("saloon", "taxi")
    outline(parts, body, "trim", "chrome" if saloon else "plastic", 0.012,
            (PART_SIDE_GLASS,) if saloon else (PART_SIDE_GLASS, PART_TOP_GLASS))

    if kind == "hatchback":
        # A full-width light bar under the bonnet's edge, swelling into the headlamps at the corners, over a closed
        # gloss-black grille panel; at the back, a light bar across the tailgate under the glass.
        parts.cast("lights", "headlight", around(nose, steps(-50, 50, 20), lead - 0.07, lead - 0.055))
        for bs in corners(steps(26, 52, 4)):
            parts.cast("lights", "headlight", around(nose, bs, lead - 0.095, lead - 0.055))
        parts.cast("trim", "gloss", around(nose, steps(-28, 28, 8), 0.255, lead - 0.10))
        parts.cast("trim", "plastic", around(nose, steps(-44, 44, 10), low + 0.03, 0.185))
        plate(parts, 1, 0.195)
        parts.cast("lights", "tail", around(tail, steps(128, 232, 24), deck - 0.05, deck - 0.03))
        parts.cast("trim", "plastic", around(tail, steps(136, 224, 10), low + 0.03, 0.18))
        plate(parts, -1, 0.30)
        handles(parts, (0.16, -0.40), belt - 0.05, "gloss", flush=True)
    elif saloon:
        # Slim swept headlamps either side of a wide grille in a chrome surround; tail lamps wrapping round the
        # corners with a chrome strip between them on the boot lid.
        for bs in corners(steps(22, 54, 6)):
            parts.cast("lights", "headlight",
                       around(nose, bs, lead - 0.055, lambda b: lead - 0.025 - 0.0005 * (abs(b) - 22)))
        for bs in tail_corners(steps(124, 160, 6)):
            parts.cast("lights", "tail", around(tail, bs, deck - 0.06, deck - 0.025))
        parts.cast("trim", "chrome", around(nose, steps(-26, 26, 8), 0.24, lead - 0.07))
        parts.cast("trim", "plastic", around(nose, steps(-24, 24, 8), 0.25, lead - 0.08), lift=0.007)
        parts.cast("trim", "plastic", around(nose, steps(-42, 42, 10), low + 0.03, 0.17))
        parts.cast("trim", "chrome", around(tail, steps(162, 198, 8), deck - 0.05, deck - 0.038))
        parts.cast("trim", "plastic", around(tail, steps(138, 222, 10), low + 0.03, 0.17))
        plate(parts, 1, 0.175)
        plate(parts, -1, 0.30)
        handles(parts, (0.12, -0.44), belt - 0.05, "chrome")
    elif kind == "suv":
        # Slim headlamps over a tall black grille and a silver skid plate; tall tail lamps; black arch trims and
        # roof rails.
        for bs in corners(steps(24, 52, 6)):
            parts.cast("lights", "headlight", around(nose, bs, lead - 0.05, lead - 0.022))
        for bs in tail_corners(steps(126, 156, 6)):
            parts.cast("lights", "tail", around(tail, bs, deck - 0.09, deck - 0.03))
        parts.cast("trim", "plastic", around(nose, steps(-24, 24, 8), 0.29, lead - 0.035))
        parts.cast("trim", "rim", around(nose, steps(-28, 28, 8), low + 0.02, 0.21))
        parts.cast("trim", "plastic", around(tail, steps(136, 224, 10), low + 0.02, 0.24))
        plate(parts, 1, 0.225)
        plate(parts, -1, 0.40)
        handles(parts, (0.12, -0.42), belt - 0.055, "plastic")
        arch_trims(parts, sp, dims)
        for side in (1, -1):  # black cladding along the sills
            parts.cast("trim", "plastic", from_side(side, steps(dims["front"] - 0.26, dims["rear"] + 0.26, 10),
                                                    low + 0.015, low + 0.06), lift=0.006)
        roof_rails(parts, dims)
    elif kind == "pickup":
        # Big headlamps either side of a tall black grille; tall tail lamps at the bed's corners; black bumpers and
        # arch trims; a window in the cab's back wall.
        for bs in corners(steps(22, 50, 6)):
            parts.cast("lights", "headlight", around(nose, bs, lead - 0.075, lead - 0.025))
        for sgn in (1, -1):
            grid = [[(tile(sgn * x, -4, h), way(0, 1, 0)) for x in steps(0.385, 0.465, 2)]
                    for h in steps(0.42, 0.62, 3)]
            parts.cast("lights", "tail", grid)
        parts.cast("trim", "plastic", around(nose, steps(-23, 23, 8), 0.30, lead - 0.03))
        parts.cast("trim", "plastic", around(nose, steps(-46, 46, 12), low + 0.02, 0.27))
        parts.cast("trim", "plastic", around(tail, steps(136, 224, 10), low + 0.02, 0.27))
        plate(parts, 1, 0.20)
        plate(parts, -1, 0.32)
        handles(parts, (0.18, -0.14), belt - 0.05, "plastic")
        arch_trims(parts, sp, dims)
        grid = [[(tile(x, -4, h), way(0, 1, 0)) for x in steps(-0.28, 0.28, 4)] for h in steps(0.75, 0.885, 2)]
        parts.cast("glass", "plastic", grid, lift=0.003)
    elif kind == "van":
        # Headlamps high at the corners beside a big black grille, a black bumper; tall tail lamps either side of the
        # rear doors' split; a rubbing strip along each side and the sliding door's rail behind the door.
        for bs in corners(steps(24, 50, 6)):
            parts.cast("lights", "headlight", around(nose, bs, lead - 0.07, lead - 0.025))
        for sgn in (1, -1):
            grid = [[(tile(sgn * x, -4, h), way(0, 1, 0)) for x in steps(0.40, 0.48, 2)] for h in steps(0.32, 0.72, 4)]
            parts.cast("lights", "tail", grid)
        parts.cast("trim", "plastic", around(nose, steps(-24, 24, 8), 0.36, lead - 0.035))
        parts.cast("trim", "plastic", around(nose, steps(-50, 50, 14), low + 0.02, 0.30))
        parts.cast("trim", "plastic", around(tail, steps(130, 230, 14), low + 0.02, 0.26))
        plate(parts, 1, 0.20)
        plate(parts, -1, 0.28)
        handles(parts, (0.48,), belt - 0.07, "plastic")
        for side in (1, -1):
            parts.cast("trim", "plastic", from_side(side, steps(0.74, -0.70, 12), 0.22, 0.27))
            parts.cast("trim", "plastic", from_side(side, steps(-0.42, -1.38, 8), 0.99, 1.01))
        grid = [[(tile(x, -4, h), way(0, 1, 0)) for x in (-0.006, 0.006)] for h in steps(0.30, 1.22, 4)]
        parts.cast("trim", "plastic", grid)
    if kind == "taxi":
        taxi_sign(parts, dims)


def build(kind, out, mats):
    dims = DIMS["cars"][kind]
    sp = MODELS[kind]
    name = f"car-{kind}"
    body, count = build_body(name, sp, dims, mats)
    parts = Parts(body, mats)
    dress(kind, sp, dims, parts, body)
    parts.link(name)
    build_axle("axle_front", dims, dims["front"], aero=kind == "hatchback")
    build_axle("axle_rear", dims, dims["rear"], aero=kind == "hatchback")
    tris = sum(len(p.vertices) - 2 for o in bpy.context.scene.objects if o.type == "MESH" for p in o.data.polygons)
    print(f"{name}: {count} stations, {tris} triangles")
    export_parts(os.path.join(out, name + ".glb"), keep=["axle_front", "axle_rear"], lossless=True)


def main():
    out = out_dir()
    pictures = tempfile.mkdtemp(prefix="cars-")
    try:
        for kind in KINDS:
            reset()
            for img in list(bpy.data.images):
                bpy.data.images.remove(img)
            build(kind, out, materials(palette_images(pictures)))
    finally:
        shutil.rmtree(pictures, ignore_errors=True)


main()
