"""
Builds the street props (spec 3, section 4.2) and writes each to the output directory:

- bench.glb, bollard.glb, lamp.glb;
- flower-bed-round.glb, flower-bed-long.glb, hedge.glb, rock-a.glb, rock-b.glb;
- crossing.glb, a zebra crossing painted flat on the road.

Each prop's origin is the centre of its footprint, on the ground. Its front faces app +y (glTF +z), which is heading 0.
See common.py for the coordinates.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (  # noqa: E402
    box, cylinder, export, glow_warm, material, mesh_object, out_dir, quad, reset, rounded_box, smooth_by_angle, sphere,
    tile,
)


def wood():
    return material("wood", "#c08a5a", roughness=0.7)


def iron():
    return material("iron", "#2e2b45", roughness=0.5, metallic=0.3)


def stone():
    return material("stone", "#bdb8c6", roughness=0.9)


def leaf():
    return material("leaf", "#5c9a50", roughness=0.9)


def hedge_green():
    return material("hedge", "#4d8a48", roughness=0.9)


def flower_pink():
    return material("flower_pink", "#e879b8", roughness=0.7)


def flower_purple():
    return material("flower_purple", "#a78bfa", roughness=0.7)


def rock_grey():
    return material("rock", "#8f8b9c", roughness=0.9)


def paint():
    return material("paint", "#f4f1e8", roughness=0.8)


# Shapes only the props use.

def bevelled_box(name, x0, y0, h0, x1, y1, h1, width, mat, segments=2, flat_bottom=False):
    """
    A box with its edges rounded off by `width`, shaded smooth over the rounding and flat on its faces. With
    `flat_bottom`, the edges round its base stay square, so it sits flat on the ground.
    """
    obj = box(name, x0, y0, h0, x1, y1, h1, mat)
    mesh = obj.data
    for f in mesh.polygons:
        f.use_smooth = True
    weight = mesh.attributes.new("bevel_weight_edge", "FLOAT", "EDGE")
    for e in mesh.edges:
        square = flat_bottom and all(mesh.vertices[i].co.z < h0 + 1e-6 for i in e.vertices)
        weight.data[e.index].value = 0.0 if square else 1.0
        e.use_edge_sharp = square  # so the sides don't shade smooth round onto the base
    bevel = obj.modifiers.new("round", "BEVEL")
    bevel.width = width
    bevel.segments = segments
    bevel.limit_method = "WEIGHT"
    bevel.affect = "EDGES"
    bevel.harden_normals = True
    return obj


def blob(name, x, y, h, rx, ry, rz, mat, floor=0.0, detail=2, jitter=0.0, seed=0, smooth=True, top=None):
    """
    An ellipsoid centred on app (x, y, h) with radii (rx, ry, rz), cut off flat at height `floor` (it stands on it, so
    the open cut faces down, out of sight). `jitter` moves each vertex up to that fraction of its radius, from a fixed
    seed, for a rough low-poly stone; `top`, if given, then stretches it up or down from the floor to that height.
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1.0)
    for v in bm.verts:
        k = 1 + jitter * (2 * rng.random() - 1)
        v.co = tile(x, y, h) + Vector((v.co.x * rx * k, v.co.y * ry * k, v.co.z * rz * k))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, floor),
                           plane_no=(0, 0, 1), clear_inner=True)
    if top is not None:
        stretch = (top - floor) / (max(v.co.z for v in bm.verts) - floor)
        for v in bm.verts:
            v.co.z = floor + (v.co.z - floor) * stretch
    if smooth:
        smooth_by_angle(bm)
    return mesh_object(name, bm, mat)


def tube(name, points, radius, mat, sides=8):
    """A round bar `radius` thick along the app points (x, y, h) of a curve in one upright plane, shaded smooth."""
    pts = [tile(*p) for p in points]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        along = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = Vector((0, 0, 1)).cross(along) if abs(along.z) < 0.99 else Vector((1, 0, 0))
        side.normalize()
        up = along.cross(side)
        rings.append([bm.verts.new(p + radius * (math.cos(a) * side + math.sin(a) * up))
                      for a in (2 * math.pi * k / sides for k in range(sides))])
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    return mesh_object(name, bm, mat)


def frustum(name, x, y, h0, h1, r0, r1, mat, segments=12):
    """An upright cone cut flat at the top: radius r0 at h0, r1 at h1."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r0, radius2=r1, depth=h1 - h0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=tile(x, y, (h0 + h1) / 2))
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)


def dot(name, x, y, h, r, mat):
    """A flower: a little 20-sided ball, shaded smooth."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
    bmesh.ops.translate(bm, verts=bm.verts, vec=tile(x, y, h))
    for f in bm.faces:
        f.smooth = True
    return mesh_object(name, bm, mat)


def centre_footprint():
    """Moves every mesh so the model's footprint is centred on the origin."""
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    xs = [v.co.x for o in objs for v in o.data.vertices]
    ys = [v.co.y for o in objs for v in o.data.vertices]
    shift = Matrix.Translation((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, 0))
    for o in objs:
        o.data.transform(shift)


# The props.

def build_bench():
    """1.6 x 0.6, 0.8 tall: three wood seat slats and two back slats on dark iron side frames."""
    for y0 in (-0.10, 0.04, 0.18):
        bevelled_box("seat", -0.8, y0, 0.40, 0.8, y0 + 0.12, 0.45, 0.012, wood())
    for h0 in (0.52, 0.67):
        bevelled_box("back", -0.8, -0.24, h0, 0.8, -0.20, h0 + 0.13, 0.012, wood())
    for x in (-0.66, 0.66):
        box("leg_front", x - 0.03, 0.22, 0, x + 0.03, 0.28, 0.40, iron())
        box("leg_back", x - 0.03, -0.30, 0, x + 0.03, -0.24, 0.80, iron())
        box("rail", x - 0.03, -0.24, 0.35, x + 0.03, 0.22, 0.40, iron())


def build_bollard():
    """Radius 0.09, 0.7 tall: a dark post with a warm light ring under its domed cap."""
    cylinder("post", 0, 0, 0, 0.55, 0.09, iron(), segments=12)
    cylinder("light", 0, 0, 0.55, 0.63, 0.092, glow_warm(), segments=12)
    blob("cap", 0, 0, 0.63, 0.09, 0.09, 0.07, iron(), floor=0.62)


def build_lamp():
    """2.6 tall: a post whose arm curls over towards +y, ending in a warm glowing globe."""
    top, bend = 2.2, 0.36  # where the post meets the arm, and the arm's bend radius
    frustum("plinth", 0, 0, 0, 0.18, 0.11, 0.08, iron())
    cylinder("post", 0, 0, 0.18, top, 0.05, iron(), segments=10)
    arc = [(0, bend + bend * math.cos(a), top + bend * math.sin(a))
           for a in (math.pi * (1 - k / 14) for k in range(15))]
    tube("arm", [(0, 0, top - 0.1)] + arc, 0.04, iron())
    end = 2 * bend
    cylinder("collar", 0, end, top - 0.12, top, 0.06, iron(), segments=10)
    sphere("head", 0, end, top - 0.25, 0.14, glow_warm())


def flowers(spots, height):
    """A pink or purple flower at each app spot (x, y), sitting on the leaves at height(x, y)."""
    for i, (x, y) in enumerate(spots):
        dot("flower", x, y, height(x, y) + 0.01, 0.06, flower_pink() if i % 3 != 1 else flower_purple())


def sunflower(n, rx, ry):
    """n spots spread evenly over an ellipse of radii (rx, ry), as a sunflower spreads its seeds."""
    golden = math.pi * (3 - math.sqrt(5))  # the golden angle
    return [(rx * math.sqrt((i + 0.5) / n) * math.cos(i * golden), ry * math.sqrt((i + 0.5) / n) * math.sin(i * golden))
            for i in range(n)]


KERB_H = 0.25
FILL_BASE, FILL_H = 0.2, 0.22  # the leaves are a dome from FILL_BASE, up to FILL_H above it


def build_flower_bed_round():
    """Radius 0.9, 0.5 tall: a stone kerb round a dome of leaves dotted with flowers."""
    r = 0.9
    cylinder("kerb", 0, 0, 0, KERB_H, r, stone(), segments=24)
    fill = r - 0.12
    blob("leaves", 0, 0, FILL_BASE, fill, fill, FILL_H, leaf(), floor=FILL_BASE)

    def height(x, y):
        return FILL_BASE + FILL_H * math.sqrt(max(0.0, 1 - (x * x + y * y) / (fill * fill)))
    flowers(sunflower(16, 0.62, 0.62), height)


def build_flower_bed_long():
    """2.4 x 0.8, 0.5 tall: a stone kerb round a row of leafy mounds dotted with flowers."""
    w, d = 2.4, 0.8
    rounded_box("kerb", -w / 2, -d / 2, 0, w / 2, d / 2, KERB_H, 0.2, stone())
    # Overlapping mounds of leaves, inside the kerb's wall: (x, radius along x).
    mounds = [(-0.76, 0.32), (-0.26, 0.36), (0.26, 0.36), (0.76, 0.32)]
    ry = d / 2 - 0.13
    for x, rx in mounds:
        blob("leaves", x, 0, FILL_BASE, rx, ry, FILL_H, leaf(), floor=FILL_BASE)

    def height(x, y):
        return max(FILL_BASE + FILL_H * math.sqrt(max(0.0, 1 - ((x - mx) / rx) ** 2 - (y / ry) ** 2))
                   for mx, rx in mounds)
    spots = [(-0.9 + 0.2 * i, 0.1 if i % 2 == 0 else -0.06) for i in range(10)]
    spots += [(-0.8 + 0.2 * i, -0.12 if i % 2 == 0 else 0.04) for i in range(9)]
    flowers(spots, height)


def build_hedge():
    """1 x 0.6, 0.7 tall: a rounded block of hedge. Hedges stand end to end in lines."""
    bevelled_box("hedge", -0.5, -0.3, 0, 0.5, 0.3, 0.7, 0.2, hedge_green(), segments=3, flat_bottom=True)


def build_rock_a():
    """One grey stone, 0.6 tall."""
    blob("rock", 0, 0, 0.18, 0.46, 0.36, 0.42, rock_grey(), jitter=0.18, seed=7, smooth=False, top=0.6)


def build_rock_b():
    """A big and a small grey stone together, 0.6 tall."""
    blob("rock", -0.14, 0, 0.18, 0.4, 0.34, 0.42, rock_grey(), jitter=0.18, seed=11, smooth=False, top=0.6)
    blob("rock_small", 0.42, 0.12, 0.08, 0.24, 0.2, 0.26, rock_grey(), detail=1, jitter=0.15, seed=3, smooth=False,
         top=0.3)
    centre_footprint()


def build_crossing():
    """
    6 x 2, flat on the road: six white bars 0.5 wide running along app y, spread evenly across x -3 to 3. That leaves
    gaps of 0.6 between them: with gaps of 0.5 the bars would span only 5.5.
    """
    bar, n, h = 0.5, 6, 0.005
    pitch = (6 - bar) / (n - 1)
    for i in range(n):
        x0 = -3 + i * pitch
        quad("bar", [(x0, -1, h), (x0 + bar, -1, h), (x0 + bar, 1, h), (x0, 1, h)], (0, 0, 1), paint())


PROPS = {
    "bench.glb": build_bench,
    "bollard.glb": build_bollard,
    "lamp.glb": build_lamp,
    "flower-bed-round.glb": build_flower_bed_round,
    "flower-bed-long.glb": build_flower_bed_long,
    "hedge.glb": build_hedge,
    "rock-a.glb": build_rock_a,
    "rock-b.glb": build_rock_b,
    "crossing.glb": build_crossing,
}


def main():
    out = out_dir()
    for file, build in PROPS.items():
        reset()
        build()
        export(os.path.join(out, file))


main()
