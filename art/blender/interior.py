"""
Builds the interior prop kit (interior-*.glb) for the department-designed floors, modelled
after the concept render: chunky rounded furniture, cushions, patterned rugs, easels, server
racks, chart boards, bookshelves, pendant lamps, plants with real leaves, desk clutter.

Each prop's origin is the centre of its footprint on the ground; its front faces app +y.
Materials named main / accent / accent2 / rug / rug_border are tinted by the app per
department theme; the rest (wood, dark, white, leaf, glow_warm, screen...) are baked.
See common.py for coordinates. Run via build.sh / pnpm art, or directly:
    blender -b --factory-startup --python art/blender/interior.py -- web/public/assets/office-look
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
    beam, box, cylinder, export, glow_warm, material, mesh_object, out_dir, quad, reset,
    rounded_box, smooth_by_angle, sphere, tile,
)

# --- materials (main/accent/accent2/rug/rug_border are placeholders the app tints) ---

def main(): return material("main", "#8a6bb5", roughness=0.85)
def accent(): return material("accent", "#facc15", roughness=0.8)
def accent2(): return material("accent2", "#f472b6", roughness=0.8)
def rug(): return material("rug", "#f3e2c7", roughness=0.95)
def rug_border(): return material("rug_border", "#d96f4e", roughness=0.95)
def wood(): return material("wood", "#b07a4a", roughness=0.7)
def wood_dark(): return material("wood_dark", "#7c5233", roughness=0.75)
def white(): return material("white", "#f8f5ee", roughness=0.6)
def paper(): return material("paper", "#fffdf5", roughness=0.9)
def dark(): return material("dark", "#2e3440", roughness=0.55, metallic=0.25)
def metal(): return material("metal", "#9aa3ad", roughness=0.35, metallic=0.7)
def steel(): return material("steel", "#d3d8de", roughness=0.4, metallic=0.3)
def leaf(): return material("leaf", "#4d8a48", roughness=0.9)
def leaf_dark(): return material("leaf_dark", "#38663a", roughness=0.9)
def terracotta(): return material("terracotta", "#b56545", roughness=0.85)
def screen(): return material("screen", "#12242e", emission="#2dd4ee", strength=0.9, roughness=0.3)
def screen_off(): return material("screen_off", "#151c24", roughness=0.35)
def screen_warm(): return material("screen_warm", "#2e2412", emission="#ffb86b", strength=0.9, roughness=0.3)

BOOKS = ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#f78c6b", "#a78bfa", "#f4f1e8", "#2a9d8f"]
def book(i): return material(f"book_{i % len(BOOKS)}", BOOKS[i % len(BOOKS)], roughness=0.85)

# --- extra shapes ---

def soft_box(name, x0, y0, h0, x1, y1, h1, mat, width=0.05):
    """A box with every edge rounded (cushions, chunky furniture): the concept render's look."""
    obj = box(name, x0, y0, h0, x1, y1, h1, mat)
    mesh = obj.data
    for f in mesh.polygons:
        f.use_smooth = True
    bevel = obj.modifiers.new("round", "BEVEL")
    bevel.width = min(width, (x1 - x0) / 2.2, (y1 - y0) / 2.2, (h1 - h0) / 2.2)
    bevel.segments = 3
    bevel.harden_normals = True
    return obj

def cone(name, x, y, h0, h1, r0, r1, mat, segments=20):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r0, radius2=r1, depth=h1 - h0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=tile(x, y, (h0 + h1) / 2))
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)

def ellipsoid(name, x, y, h, rx, ry, rz, mat, yaw=0.0, pitch=0.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    m = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "X")
    for v in bm.verts:
        v.co = tile(x, y, h) + m @ Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)

def torus(name, x, y, h, radius, tube, mat, flat=True):
    bm = bmesh.new()
    rings, sides = 20, 8
    verts = []
    for i in range(rings):
        a = 2 * math.pi * i / rings
        for j in range(sides):
            b = 2 * math.pi * j / sides
            px = x + (radius + tube * math.cos(b)) * math.cos(a)
            py = y + (radius + tube * math.cos(b)) * math.sin(a)
            ph = h + tube * math.sin(b)
            verts.append(bm.verts.new(tile(px, py, ph)))
    for i in range(rings):
        for j in range(sides):
            a = verts[i * sides + j]
            b = verts[i * sides + (j + 1) % sides]
            c = verts[((i + 1) % rings) * sides + (j + 1) % sides]
            d = verts[((i + 1) % rings) * sides + j]
            bm.faces.new((a, b, c, d))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)

def mug(x, y, h, mat):
    cylinder("mug", x, y, h, h + 0.11, 0.05, mat, segments=14)
    cylinder("coffee_top", x, y, h + 0.095, h + 0.105, 0.042, material("coffee", "#4a2c1a", roughness=0.4), segments=14)
    torus("mug_handle", x + 0.065, y, h + 0.055, 0.032, 0.011, mat)

def book_stack(x, y, h, n=3, seed=0):
    rng = random.Random(seed)
    for i in range(n):
        w, d = 0.3 - i * 0.03, 0.22 - i * 0.02
        dx, dy = (rng.random() - 0.5) * 0.04, (rng.random() - 0.5) * 0.04
        soft_box("book", x - w / 2 + dx, y - d / 2 + dy, h + i * 0.055, x + w / 2 + dx, y + d / 2 + dy,
                 h + (i + 1) * 0.055, book(seed + i), width=0.015)

def book_row(x, y0, y1, h, depth=0.16, seed=0):
    """Upright books standing side by side along y, centred on x, from y0 to y1, on a shelf at height h."""
    rng = random.Random(seed)
    y, i = y0, 0
    while True:
        t = 0.045 + rng.random() * 0.03
        if y + t > y1:
            break
        top = h + 0.26 + rng.random() * 0.1
        box("book", x - depth / 2, y, h, x + depth / 2, y + t, top, book(seed + i))
        y += t + 0.006
        i += 1

def pencil_cup(x, y, h):
    cylinder("cup", x, y, h, h + 0.13, 0.055, accent2(), segments=14)
    for i, (dx, dy, lean) in enumerate(((-0.02, 0, -0.12), (0.02, 0.01, 0.1), (0, -0.02, 0.05), (0.01, 0.02, -0.06))):
        beam("pencil", (x + dx, y + dy, h + 0.05), (x + dx + lean, y + dy, h + 0.3), 0.018, book(i + 2))

def small_plant(x, y, h, s=1.0):
    cone("pot", x, y, h, h + 0.14 * s, 0.075 * s, 0.095 * s, terracotta(), segments=14)
    for i in range(6):
        a = i * math.pi / 3 + 0.4
        ellipsoid("leaf", x + 0.09 * s * math.cos(a), y + 0.09 * s * math.sin(a), h + 0.24 * s,
                  0.05 * s, 0.11 * s, 0.035 * s, leaf() if i % 2 else leaf_dark(), yaw=-a, pitch=0.7)

def papers(x, y, h, n=3, seed=1):
    rng = random.Random(seed)
    for i in range(n):
        dx, dy = (rng.random() - 0.5) * 0.08, (rng.random() - 0.5) * 0.08
        box("paper", x - 0.16 + dx, y - 0.22 + dy, h + i * 0.008, x + 0.16 + dx, y + 0.22 + dy, h + (i + 1) * 0.008, paper())

# --- props ---

def build_sofa():
    # 2 wide, front +y, seat height ~0.42 like the render's chunky sofa.
    soft_box("base", -1.0, -0.42, 0.12, 1.0, 0.42, 0.42, main(), 0.09)
    soft_box("back", -1.0, -0.48, 0.12, 1.0, -0.24, 0.95, main(), 0.1)
    soft_box("arm_l", -1.02, -0.46, 0.12, -0.76, 0.46, 0.72, main(), 0.1)
    soft_box("arm_r", 0.76, -0.46, 0.12, 1.02, 0.46, 0.72, main(), 0.1)
    for sx in (-0.38, 0.38):
        soft_box("seat", sx - 0.36, -0.2, 0.4, sx + 0.36, 0.4, 0.55, main(), 0.08)
        soft_box("back_cushion", sx - 0.35, -0.3, 0.52, sx + 0.35, -0.08, 0.92, main(), 0.09)
    soft_box("pillow_a", -0.68, -0.14, 0.52, -0.34, 0.02, 0.86, accent(), 0.07)
    soft_box("pillow_b", 0.36, -0.14, 0.52, 0.7, 0.02, 0.86, accent2(), 0.07)
    for sx in (-0.88, 0.88):
        for sy in (-0.32, 0.32):
            cylinder("leg", sx, sy, 0, 0.13, 0.04, wood_dark(), segments=10)

def build_coffee_table():
    soft_box("top", -0.55, -0.32, 0.38, 0.55, 0.32, 0.46, wood(), 0.04)
    box("shelf", -0.48, -0.26, 0.12, 0.48, 0.26, 0.17, wood_dark())
    for sx in (-0.48, 0.48):
        for sy in (-0.25, 0.25):
            cylinder("leg", sx, sy, 0, 0.4, 0.035, wood_dark(), segments=10)
    mug(-0.32, 0.08, 0.46, accent())
    book_stack(0.26, -0.05, 0.46, 2, seed=3)
    small_plant(0.05, 0.16, 0.46, 0.8)

def build_rug():
    # 4 x 3 patterned rug: border, field, diamond motif grid, fringe at both short ends.
    box("border", -2, -1.5, 0, 2, 1.5, 0.025, rug_border())
    box("field", -1.78, -1.28, 0.012, 1.78, 1.28, 0.037, rug())
    box("inner_border", -1.55, -1.05, 0.024, 1.55, 1.05, 0.045, rug_border())
    box("inner_field", -1.42, -0.92, 0.034, 1.42, 0.92, 0.052, rug())
    for ix in range(-2, 3):
        for iy in range(-1, 2):
            cx, cy = ix * 0.62, iy * 0.62
            s = 0.2
            quad("diamond", [(cx, cy - s, 0.056), (cx + s, cy, 0.056), (cx, cy + s, 0.056), (cx - s, cy, 0.056)],
                 (0, 0, 1), rug_border())
            s2 = 0.09
            quad("diamond_core", [(cx, cy - s2, 0.06), (cx + s2, cy, 0.06), (cx, cy + s2, 0.06), (cx - s2, cy, 0.06)],
                 (0, 0, 1), accent())
    for sx in (-2.12, 2.12):
        for i in range(13):
            y = -1.44 + i * 0.24
            box("fringe", sx - 0.09, y - 0.035, 0.004, sx + 0.09, y + 0.035, 0.018, rug())

def build_desk():
    # 1.9 x 0.9 desk, front +y (chair side), monitor at the back. Origin centre footprint.
    soft_box("top", -0.95, -0.45, 0.68, 0.95, 0.45, 0.76, wood(), 0.035)
    soft_box("drawers", 0.45, -0.4, 0.08, 0.9, 0.4, 0.68, main(), 0.04)
    for i, h in enumerate((0.18, 0.38, 0.55)):
        box("drawer_face", 0.5, 0.4, h, 0.85, 0.43, h + 0.14, accent() if i == 1 else main())
        cylinder("handle", 0.675, 0.45, h + 0.06, h + 0.08, 0.02, metal(), segments=8)
    for sx in (-0.86,):
        for sy in (-0.36, 0.36):
            cylinder("leg", sx, sy, 0, 0.7, 0.045, wood_dark(), segments=10)
    box("modesty", -0.9, -0.44, 0.15, 0.42, -0.38, 0.66, main())
    # monitor: dark when nobody sits here (the app draws the lit panel for an owner)
    soft_box("monitor", -0.62, -0.38, 0.86, 0.02, -0.31, 1.32, dark(), 0.03)
    quad("screen_face", [(-0.57, -0.305, 0.91), (-0.03, -0.305, 0.91), (-0.03, -0.305, 1.27), (-0.57, -0.305, 1.27)],
         (0, 1, 0), screen_off())
    cylinder("stand", -0.3, -0.34, 0.76, 0.88, 0.035, dark(), segments=10)
    soft_box("stand_foot", -0.45, -0.42, 0.76, -0.15, -0.26, 0.8, dark(), 0.02)
    # keyboard, mug, lamp, clutter
    soft_box("keyboard", -0.58, 0.02, 0.76, -0.02, 0.24, 0.8, white(), 0.02)
    for r in range(3):
        for c in range(8):
            box("key", -0.54 + c * 0.065, 0.05 + r * 0.06, 0.8, -0.5 + c * 0.065, 0.09 + r * 0.06, 0.82,
                accent() if (r + c) % 7 == 0 else metal())
    mug(0.18, 0.12, 0.76, accent2())
    pencil_cup(0.34, -0.28, 0.76)
    book_stack(0.68, 0.18, 0.76, 3, seed=5)
    papers(-0.78, 0.18, 0.76, 2, seed=2)
    small_plant(-0.8, -0.3, 0.76, 0.85)
    # desk lamp
    cylinder("lamp_base", 0.82, -0.3, 0.76, 0.8, 0.09, dark(), segments=14)
    beam("lamp_arm", (0.82, -0.3, 0.8), (0.6, -0.18, 1.22), 0.035, dark())
    cone("lamp_shade", 0.56, -0.16, 1.14, 1.3, 0.13, 0.06, accent(), segments=16)
    sphere("lamp_bulb", 0.56, -0.16, 1.13, 0.05, glow_warm())

def build_chair():
    # Office chair facing -y (toward a desk in front of it); app yaws it as needed.
    soft_box("seat", -0.3, -0.28, 0.42, 0.3, 0.3, 0.56, main(), 0.07)
    soft_box("back", -0.28, 0.2, 0.56, 0.28, 0.36, 1.18, main(), 0.08)
    soft_box("headrest", -0.18, 0.22, 1.18, 0.18, 0.34, 1.34, accent(), 0.05)
    for sx in (-0.36, 0.36):
        beam("arm_post", (sx, 0.05, 0.5), (sx, 0.05, 0.74), 0.045, dark())
        soft_box("arm", sx - 0.05, -0.22, 0.74, sx + 0.05, 0.22, 0.8, dark(), 0.025)
    cylinder("post", 0, 0.02, 0.14, 0.44, 0.045, metal(), segments=12)
    for i in range(5):
        a = i * 2 * math.pi / 5 + 0.5
        ex, ey = 0.34 * math.cos(a), 0.02 + 0.34 * math.sin(a)
        beam("spoke", (0, 0.02, 0.13), (ex, ey, 0.09), 0.04, dark())
        sphere("wheel", ex, ey, 0.055, 0.055, dark())

def build_easel():
    for sx in (-0.42, 0.42):
        beam("leg", (sx, 0.18, 0), (sx * 0.8, -0.05, 1.55), 0.055, wood_dark())
    beam("back_leg", (0, -0.42, 0), (0, -0.05, 1.5), 0.055, wood_dark())
    box("tray", -0.5, 0.08, 0.52, 0.5, 0.2, 0.58, wood())
    soft_box("canvas", -0.48, -0.02, 0.58, 0.48, 0.05, 1.52, white(), 0.02)
    # geometric art on the canvas
    quad("art_tri", [(-0.4, 0.055, 0.7), (0.05, 0.055, 0.7), (-0.18, 0.055, 1.15)], (0, 1, 0), accent2())
    quad("art_tri2", [(0.02, 0.055, 1.0), (0.42, 0.055, 1.0), (0.42, 0.055, 1.44)], (0, 1, 0), accent())
    cylinder("art_sun", 0.24, 0.06, 0.68, 0.72, 0.13, book(1), segments=20)
    for i in range(4):
        cylinder("paint_pot", -0.36 + i * 0.24, 0.14, 0.58, 0.68, 0.055, book(i), segments=12)

def build_server():
    soft_box("rack", -0.42, -0.3, 0.04, 0.42, 0.3, 1.78, dark(), 0.04)
    for i in range(6):
        h = 0.18 + i * 0.26
        box("unit", -0.36, 0.28, h, 0.36, 0.32, h + 0.2, metal())
        for j in range(4):
            sphere("led", -0.28 + j * 0.13, 0.33, h + 0.1, 0.022, glow_warm() if j else screen())
        box("vent", 0.08, 0.32, h + 0.04, 0.32, 0.335, h + 0.16, dark())
    soft_box("top_box", -0.3, -0.2, 1.78, 0.3, 0.2, 1.94, metal(), 0.03)
    torus("cable", 0.1, 0.55, 0.035, 0.2, 0.032, dark())
    torus("cable2", -0.25, 0.62, 0.03, 0.14, 0.028, accent())

def build_chart_board():
    soft_box("board", -0.95, -0.05, 0.55, 0.95, 0.02, 1.85, material("cork", "#c9a06c", roughness=0.9), 0.02)
    box("frame", -0.98, -0.06, 1.85, 0.98, 0.03, 1.92, wood_dark())
    # pinned chart cards with bars
    for ci, cx in enumerate((-0.55, 0.05, 0.6)):
        quad("card", [(cx - 0.24, 0.03, 1.05), (cx + 0.24, 0.03, 1.05), (cx + 0.24, 0.03, 1.68), (cx - 0.24, 0.03, 1.68)],
             (0, 1, 0), paper())
        for j, bh in enumerate((0.18, 0.32, 0.24, 0.42)):
            x = cx - 0.17 + j * 0.11
            quad("bar", [(x, 0.04, 1.14), (x + 0.07, 0.04, 1.14), (x + 0.07, 0.04, 1.14 + bh), (x, 0.04, 1.14 + bh)],
                 (0, 1, 0), book(ci + j))
        sphere("pin", cx, 0.05, 1.64, 0.03, accent2())
    for i in range(6):
        x = -0.8 + i * 0.32
        h = 0.72 + (i % 2) * 0.16
        quad("sticky", [(x - 0.1, 0.035, h - 0.1), (x + 0.1, 0.035, h - 0.1), (x + 0.1, 0.035, h + 0.1),
                        (x - 0.1, 0.035, h + 0.1)], (0, 1, 0), book(i))
    for sx in (-0.85, 0.85):
        beam("leg", (sx, 0, 0.55), (sx, 0.22, 0), 0.05, wood_dark())
        beam("leg_b", (sx, 0, 0.55), (sx, -0.22, 0), 0.05, wood_dark())

def build_bookshelf():
    soft_box("case", -0.85, -0.22, 0, 0.85, 0.22, 1.7, wood(), 0.03)
    rng = random.Random(4)
    for shelf in range(4):
        h = 0.14 + shelf * 0.4
        box("shelf_board", -0.78, 0.2, h + 0.34, 0.78, 0.24, h + 0.38, wood_dark())
        x = -0.72
        while x < 0.55:
            w = 0.07 + rng.random() * 0.05
            bh = 0.26 + rng.random() * 0.07
            box("book", x, 0.08, h, x + w, 0.22, h + bh, book(rng.randrange(8)))
            x += w + 0.015
        if shelf == 1:
            small_plant(0.62, 0.14, h, 0.9)
        if shelf == 3:
            book_stack(0.58, 0.14, h, 2, seed=8)


def build_stool():
    soft_box("seat", -0.27, -0.27, 0.4, 0.27, 0.27, 0.54, accent(), 0.07)
    soft_box("back", -0.25, 0.18, 0.54, 0.25, 0.3, 0.95, accent(), 0.07)
    for sx in (-0.2, 0.2):
        for sy in (-0.2, 0.2):
            cylinder("leg", sx, sy, 0, 0.42, 0.032, wood_dark(), segments=10)

def build_plant_large():
    cone("pot", 0, 0, 0, 0.42, 0.24, 0.3, terracotta(), segments=18)
    cylinder("soil", 0, 0, 0.4, 0.44, 0.27, material("soil", "#3a2a1e", roughness=1), segments=18)
    rng = random.Random(9)
    for i in range(9):
        a = i * 2 * math.pi / 9 + rng.random() * 0.4
        top = 0.95 + rng.random() * 0.55
        ex, ey = 0.42 * math.cos(a), 0.42 * math.sin(a)
        beam("stem", (0, 0, 0.42), (ex, ey, top), 0.03, leaf_dark())
        ellipsoid("leaf", ex * 1.25, ey * 1.25, top + 0.12, 0.16, 0.3, 0.05,
                  leaf() if i % 2 else leaf_dark(), yaw=-a, pitch=0.85)
    ellipsoid("leaf_top", 0, 0, 1.62, 0.17, 0.32, 0.05, leaf(), yaw=0.6, pitch=0.5)

def build_pendant():
    # Hangs from h=2.5 (wall top) down; origin on the ground under it.
    cylinder("cord", 0, 0, 2.14, 2.5, 0.014, dark(), segments=8)
    cone("shade", 0, 0, 1.92, 2.16, 0.24, 0.07, accent(), segments=22)
    sphere("bulb", 0, 0, 1.9, 0.075, glow_warm())

def build_art_frame():
    soft_box("frame", -0.42, -0.035, 0, 0.42, 0.035, 1.05, wood_dark(), 0.02)
    quad("canvas", [(-0.36, 0.04, 0.06), (0.36, 0.04, 0.06), (0.36, 0.04, 0.99), (-0.36, 0.04, 0.99)], (0, 1, 0), paper())
    quad("shape_a", [(-0.36, 0.05, 0.06), (0.1, 0.05, 0.06), (-0.36, 0.05, 0.62)], (0, 1, 0), accent2())
    quad("shape_b", [(0.36, 0.05, 0.45), (0.36, 0.05, 0.99), (-0.08, 0.05, 0.99)], (0, 1, 0), accent())
    cylinder("shape_c", 0.12, 0.055, 0.3, 0.34, 0.16, book(3), segments=22)

def build_coffee_counter():
    soft_box("counter", -0.6, -0.3, 0.0, 0.6, 0.3, 0.82, main(), 0.04)
    soft_box("counter_top", -0.66, -0.36, 0.82, 0.66, 0.36, 0.9, wood(), 0.03)
    box("stripe", -0.6, 0.3, 0.55, 0.6, 0.315, 0.68, accent())
    # espresso machine
    soft_box("machine", -0.42, -0.24, 0.9, 0.05, 0.16, 1.32, dark(), 0.04)
    box("machine_face", -0.36, 0.16, 1.08, -0.02, 0.19, 1.26, metal())
    sphere("machine_light", -0.19, 0.2, 1.2, 0.03, glow_warm())
    cylinder("spout", -0.19, 0.14, 0.98, 1.08, 0.03, metal(), segments=10)
    mug(-0.19, 0.14, 0.9, accent2())
    # cups, beans jar, pastry dome
    for i in range(3):
        cylinder("cup_stack", 0.28, -0.18 + i * 0.001, 0.9 + i * 0.07, 0.97 + i * 0.07, 0.055, white(), segments=12)
    cylinder("jar", 0.48, 0.12, 0.9, 1.12, 0.09, material("beans", "#5a3a22", roughness=0.5), segments=14)
    cylinder("jar_lid", 0.48, 0.12, 1.12, 1.16, 0.095, wood_dark(), segments=14)
    sphere("dome", 0.3, 0.18, 0.92, 0.14, material("glass", "#cfe8ef", roughness=0.15, alpha=0.45), squash=0.75)
    torus("pastry", 0.3, 0.18, 0.93, 0.07, 0.035, material("pastry", "#d9a05b", roughness=0.8))

def build_water_cooler():
    soft_box("body", -0.22, -0.22, 0, 0.22, 0.22, 0.95, white(), 0.05)
    box("stripe", -0.22, 0.22, 0.6, 0.22, 0.235, 0.72, accent())
    cylinder("bottle", 0, 0, 0.95, 1.42, 0.17, material("water", "#7ec8e3", roughness=0.2, alpha=0.75), segments=18)
    cone("bottle_neck", 0, 0, 0.88, 0.98, 0.07, 0.15, material("water", "#7ec8e3", roughness=0.2, alpha=0.75), segments=14)
    for sx, mat in ((-0.09, accent2()), (0.09, accent())):
        cylinder("tap", sx, 0.24, 0.78, 0.86, 0.035, mat, segments=10)
    box("drip_tray", -0.16, 0.2, 0.42, 0.16, 0.3, 0.47, metal())

def build_floor_lamp():
    cylinder("base", 0, 0, 0, 0.05, 0.2, dark(), segments=18)
    cylinder("pole", 0, 0, 0.05, 1.5, 0.028, metal(), segments=10)
    cone("shade", 0, 0, 1.42, 1.78, 0.27, 0.19, accent(), segments=22)
    sphere("bulb", 0, 0, 1.48, 0.09, glow_warm())

def build_side_table():
    cylinder("top", 0, 0, 0.52, 0.58, 0.34, wood(), segments=22)
    cylinder("post", 0, 0, 0.06, 0.52, 0.04, wood_dark(), segments=10)
    cylinder("foot", 0, 0, 0, 0.06, 0.24, wood_dark(), segments=18)
    book_stack(0.05, 0, 0.58, 2, seed=12)
    mug(-0.16, 0.12, 0.58, accent())


def build_fruit_bowl():
    cone("bowl", 0, 0, 0, 0.14, 0.12, 0.26, accent2(), segments=20)
    for i, (x, y) in enumerate(((-0.1, 0), (0.1, 0.02), (0, -0.11), (0.02, 0.12), (0, 0))):
        sphere("fruit", x, y, 0.17 + (0.07 if i == 4 else 0), 0.085, book(i + 1))


PROPS = {
    "sofa": build_sofa,
    "coffee-table": build_coffee_table,
    "rug": build_rug,
    "desk": build_desk,
    "chair": build_chair,
    "easel": build_easel,
    "server": build_server,
    "chart-board": build_chart_board,
    "bookshelf": build_bookshelf,
    "stool": build_stool,
    "plant-large": build_plant_large,
    "pendant": build_pendant,
    "art-frame": build_art_frame,
    "coffee-counter": build_coffee_counter,
    "water-cooler": build_water_cooler,
    "floor-lamp": build_floor_lamp,
    "side-table": build_side_table,
    "fruit-bowl": build_fruit_bowl,
}



# --- detail pass: extra props ---


def build_clock():
    # Wall clock facing +y, origin at its centre base (place with a lift).
    ellipsoid("rim", 0, 0, 0.36, 0.36, 0.045, 0.36, wood_dark())
    ellipsoid("face", 0, 0.03, 0.36, 0.31, 0.04, 0.31, white())
    for i in range(12):
        a = i * math.pi / 6
        box("tick", 0.25 * math.cos(a) - 0.016, 0.06, 0.36 + 0.25 * math.sin(a) - 0.016,
            0.25 * math.cos(a) + 0.016, 0.08, 0.36 + 0.25 * math.sin(a) + 0.016, dark())
    beam("hour_hand", (0, 0.085, 0.36), (0.14, 0.085, 0.47), 0.035, dark())
    beam("minute_hand", (0, 0.09, 0.36), (-0.06, 0.09, 0.58), 0.025, accent2())
    sphere("pin", 0, 0.09, 0.36, 0.035, accent())



def build_fridge():
    soft_box("body", -0.42, -0.34, 0.05, 0.42, 0.34, 1.72, steel(), 0.06)
    box("door_split", -0.42, 0.34, 1.18, 0.42, 0.355, 1.21, dark())
    cylinder("handle_top", 0.32, 0.38, 1.28, 1.58, 0.025, metal(), segments=10)
    cylinder("handle_bottom", 0.32, 0.38, 0.78, 1.1, 0.025, metal(), segments=10)
    for i, (x, h) in enumerate(((-0.24, 1.42), (-0.05, 1.5), (-0.18, 1.28), (0.08, 1.34))):
        quad("magnet_note", [(x - 0.07, 0.36, h - 0.09), (x + 0.07, 0.36, h - 0.09),
                             (x + 0.07, 0.36, h + 0.09), (x - 0.07, 0.36, h + 0.09)], (0, 1, 0), book(i + 2))
        sphere("magnet", x, 0.37, h + 0.07, 0.025, accent2())
    for sx in (-0.32, 0.32):
        cylinder("foot", sx, 0.22, 0, 0.06, 0.045, dark(), segments=10)

def build_ottoman():
    soft_box("cushion", -0.42, -0.32, 0.16, 0.42, 0.32, 0.46, accent2(), 0.1)
    soft_box("base", -0.38, -0.28, 0.06, 0.38, 0.28, 0.18, main(), 0.05)
    for sx in (-0.3, 0.3):
        for sy in (-0.2, 0.2):
            cylinder("leg", sx, sy, 0, 0.08, 0.035, wood_dark(), segments=10)
    book_stack(0.1, 0, 0.46, 2, seed=33)


def build_neon_sign():
    # A glowing bolt in a ring on the back wall, facing +y. Origin at base centre.
    neon = material("neon", "#ff5da2", emission="#ff5da2", strength=3.2)
    cyan = material("neon_cyan", "#38e1ff", emission="#38e1ff", strength=3.2)
    for i in range(24):
        a0, a1 = i * 2 * math.pi / 24, (i + 1) * 2 * math.pi / 24
        beam("ring", (0.48 * math.cos(a0), 0, 0.55 + 0.48 * math.sin(a0)),
             (0.48 * math.cos(a1), 0, 0.55 + 0.48 * math.sin(a1)), 0.04, neon)
    pts = [(0.08, 0.92), (-0.14, 0.52), (0.02, 0.52), (-0.1, 0.16), (0.2, 0.6), (0.04, 0.6)]
    for a, b in zip(pts, pts[1:] + pts[:1]):
        beam("bolt", (a[0], 0.02, a[1]), (b[0], 0.02, b[1]), 0.045, cyan)

def build_snack_shelf():
    soft_box("case", -0.55, -0.2, 0, 0.55, 0.2, 1.25, wood(), 0.03)
    rng = random.Random(41)
    for shelf in range(3):
        h = 0.12 + shelf * 0.38
        box("board", -0.48, 0.18, h + 0.3, 0.48, 0.22, h + 0.34, wood_dark())
        x = -0.42
        while x < 0.32:
            w = 0.1 + rng.random() * 0.06
            soft_box("snack", x, 0.02, h, x + w, 0.18, h + 0.24 + rng.random() * 0.05, book(rng.randrange(8)), width=0.015)
            x += w + 0.03


PROPS.update({
    "clock": build_clock,
    "fridge": build_fridge,
    "ottoman": build_ottoman,
    "neon-sign": build_neon_sign,
    "snack-shelf": build_snack_shelf,
})

# --- hotel lobby props ---

def brass(): return material("brass", "#b08d3e", roughness=0.3, metallic=0.85)
def marble(): return material("marble", "#ece5d8", roughness=0.25)

def build_reception():
    """Grand hotel reception desk: marble top, panelled front, brass trim, bell, key board behind is separate."""
    soft_box("body", -1.7, -0.4, 0.08, 1.7, 0.4, 0.95, wood_dark(), 0.03)
    soft_box("top", -1.85, -0.52, 0.95, 1.85, 0.52, 1.06, marble(), 0.03)
    box("kick", -1.6, 0.38, 0, 1.6, 0.44, 0.1, brass())
    for i in range(5):
        x = -1.36 + i * 0.68
        box("panel", x - 0.26, 0.4, 0.22, x + 0.26, 0.44, 0.82, white())
        box("panel_trim", x - 0.29, 0.395, 0.19, x + 0.29, 0.405, 0.85, brass())
    # desk bell + ledger + small lamp + flower vase
    cone("bell", 0.9, 0.15, 1.06, 1.16, 0.09, 0.03, brass())
    sphere("bell_top", 0.9, 0.15, 1.18, 0.025, brass())
    book_stack(-0.9, 0.1, 1.06, 2, seed=7)
    papers(0.1, 0.15, 1.06, 2, seed=3)
    cone("vase", -1.45, -0.1, 1.06, 1.3, 0.07, 0.045, accent2())
    for dx, dy, c in ((-0.06, 0, 0), (0.06, 0.03, 1), (0, -0.06, 3)):
        sphere("flower", -1.45 + dx, -0.1 + dy, 1.42, 0.07, book(c))
    cylinder("lamp_stem", 1.5, -0.15, 1.06, 1.38, 0.02, brass())
    cone("lamp_shade", 1.5, -0.15, 1.34, 1.52, 0.14, 0.09, accent())
    sphere("lamp_bulb", 1.5, -0.15, 1.36, 0.045, glow_warm())

def build_key_board():
    soft_box("board", -1.1, -0.06, 0, 1.1, 0.06, 1.15, wood_dark(), 0.03)
    box("inner", -1.0, 0.05, 0.1, 1.0, 0.07, 1.05, wood_dark())
    for r in range(4):
        for c in range(8):
            x = -0.84 + c * 0.24; h = 0.22 + r * 0.22
            sphere("hook", x, 0.1, h + 0.12, 0.018, brass())
            if (r * 8 + c) % 3 != 0:
                box("keytag", x - 0.045, 0.08, h - 0.04, x + 0.045, 0.11, h + 0.1, accent() if (r + c) % 2 else accent2())

def build_chandelier():
    cylinder("rod", 0, 0, 2.15, 2.6, 0.025, brass())
    sphere("hub", 0, 0, 2.12, 0.09, brass())
    for ring_r, ring_h, n in ((0.55, 1.95, 8), (0.34, 2.18, 6)):
        torus("ring", 0, 0, ring_h, ring_r, 0.025, brass())
        for i in range(n):
            a = i / n * math.tau
            x, y = math.cos(a) * ring_r, math.sin(a) * ring_r
            cylinder("candle", x, y, ring_h, ring_h + 0.14, 0.022, white())
            sphere("flame", x, y, ring_h + 0.19, 0.035, glow_warm())
            cone("crystal", x * 0.92, y * 0.92, ring_h - 0.16, ring_h - 0.03, 0.008, 0.03, marble())

def build_luggage_cart():
    box("deck", -0.55, -0.3, 0.16, 0.55, 0.3, 0.24, accent())
    for sx in (-0.5, 0.5):
        for sy in (-0.26, 0.26):
            cylinder("post", sx, sy, 0.24, 1.45, 0.03, brass())
            sphere("wheel", sx, sy, 0.09, 0.09, dark())
    beam("top_l", (-0.5, -0.26, 1.45), (-0.5, 0.26, 1.45), 0.03, brass())
    beam("top_r", (0.5, -0.26, 1.45), (0.5, 0.26, 1.45), 0.03, brass())
    beam("top_c", (-0.5, 0, 1.58), (0.5, 0, 1.58), 0.03, brass())
    sphere("finial", 0, 0, 1.64, 0.05, brass())
    # suitcases stacked
    soft_box("case1", -0.42, -0.22, 0.24, 0.3, 0.22, 0.62, accent2(), 0.04)
    box("strap", -0.1, -0.23, 0.24, -0.02, 0.23, 0.63, wood_dark())
    soft_box("case2", -0.3, -0.18, 0.62, 0.38, 0.18, 0.94, book(3), 0.04)
    box("strap2", 0.0, -0.19, 0.62, 0.08, 0.19, 0.95, wood_dark())

def build_suitcase():
    soft_box("case", -0.3, -0.11, 0, 0.3, 0.11, 0.72, accent(), 0.05)
    box("stripe", -0.31, -0.05, 0.3, 0.31, 0.05, 0.42, accent2())
    beam("handle", (-0.12, 0, 0.72), (-0.12, 0, 0.84), 0.025, dark())
    beam("handle2", (0.12, 0, 0.72), (0.12, 0, 0.84), 0.025, dark())
    beam("grip", (-0.12, 0, 0.84), (0.12, 0, 0.84), 0.03, dark())
    for sx in (-0.2, 0.2):
        sphere("wheel", sx, 0, 0.04, 0.045, dark())

def build_stanchion():
    cylinder("base", 0, 0, 0, 0.05, 0.17, brass())
    cylinder("post", 0, 0, 0.05, 0.82, 0.03, brass())
    sphere("ball", 0, 0, 0.88, 0.055, brass())

def build_rope():
    """Velvet rope sagging between two stanchions 1.6 apart (place stanchions at ends)."""
    pts = []
    for i in range(9):
        t = i / 8
        pts.append((-0.8 + t * 1.6, 0, 0.82 - math.sin(t * math.pi) * 0.22))
    for a, b in zip(pts, pts[1:]):
        beam("rope", a, b, 0.035, accent())

def build_armchair():
    soft_box("seat", -0.42, -0.38, 0.28, 0.42, 0.4, 0.52, main(), 0.09)
    soft_box("back", -0.42, 0.22, 0.45, 0.42, 0.44, 1.05, main(), 0.09)
    soft_box("arm_l", -0.52, -0.38, 0.45, -0.34, 0.4, 0.78, main(), 0.07)
    soft_box("arm_r", 0.34, -0.38, 0.45, 0.52, 0.4, 0.78, main(), 0.07)
    soft_box("cushion", -0.3, -0.34, 0.5, 0.3, 0.24, 0.62, accent(), 0.06)
    soft_box("pillow", -0.2, 0.08, 0.6, 0.2, 0.26, 0.92, accent2(), 0.07)
    for sx in (-0.36, 0.36):
        for sy in (-0.3, 0.32):
            cylinder("leg", sx, sy, 0, 0.3, 0.035, wood_dark())

PROPS.update({
    "reception": build_reception,
    "key-board": build_key_board,
    "chandelier": build_chandelier,
    "luggage-cart": build_luggage_cart,
    "suitcase": build_suitcase,
    "stanchion": build_stanchion,
    "rope": build_rope,
    "armchair": build_armchair,
})

def build_big_tv():
    """Massive wall TV showing a movie: glowing screen with a little film scene, soundbar below."""
    soft_box("frame", -1.7, -0.07, 0, 1.7, 0.07, 1.9, dark(), 0.03)
    box("screen", -1.58, 0.06, 0.12, 1.58, 0.09, 1.78, material("movie_sky", "#1d3557", emission="#2a5a8a", strength=0.9, roughness=0.3))
    # film scene: moon, mountains, city lights, hero silhouette
    sphere("moon", 1.05, 0.11, 1.45, 0.17, material("movie_moon", "#f4e8c8", emission="#ffe9b0", strength=1.4))
    for x, w, h, c in ((-1.2, 1.1, 0.75, "#274060"), (-0.35, 1.2, 0.95, "#1e3350"), (0.55, 1.15, 0.7, "#274060")):
        cone("mountain", x, 0.1, 0.12, 0.12 + h, w / 2, 0.02, material(f"movie_m{c}", c, emission=c, strength=0.35), segments=4)
    for i in range(14):
        x = -1.45 + i * 0.22
        box("city_light", x, 0.1, 0.2 + (i % 3) * 0.09, x + 0.07, 0.12, 0.3 + (i % 3) * 0.09,
            material("movie_light", "#ffd166", emission="#ffb86b", strength=1.6))
    box("subtitle", -0.55, 0.1, 0.16, 0.55, 0.12, 0.24, material("movie_sub", "#ffffff", emission="#ffffff", strength=0.8))
    soft_box("soundbar", -1.1, 0.02, -0.22, 1.1, 0.16, -0.08, dark(), 0.04)
    for i in range(7):
        sphere("speaker_dot", -0.9 + i * 0.3, 0.17, -0.15, 0.035, metal())
    sphere("led", 1.58, 0.09, 0.05, 0.02, material("movie_led", "#ff5a5a", emission="#ff5a5a", strength=2.0))

PROPS.update({"big-tv": build_big_tv})

# --- redesigned floors (docs/superpowers/specs/2026-12-13-floors-redesign-design.md) ---
# Sizes are in tiles; each origin is the centre of the footprint on the ground, front +y.

def quarter_turn():
    """Turns everything built so far a quarter turn about the origin, so a model laid out along y runs along x."""
    turn = Matrix.Rotation(math.pi / 2, 4, "Z")
    for o in bpy.context.scene.objects:
        o.matrix_world = turn @ o.matrix_world

def build_low_shelf():
    """Waist-high spine shelf, 0.45 deep, 3.6 long, open on both sides: a wood frame, a thin centre back,
    books in every cubby on both faces, plants and mugs on top. Laid out along y, then turned to run along x:
    the app stretches it along its area's long side."""
    box("plinth", -0.225, -1.8, 0, 0.225, 1.8, 0.1, wood_dark())
    soft_box("top", -0.25, -1.82, 0.9, 0.25, 1.82, 0.95, wood(), 0.02)
    box("back", -0.015, -1.8, 0.1, 0.015, 1.8, 0.9, wood_dark())
    for i in range(5):
        y = -1.8 + i * 0.9
        box("divider", -0.225, max(-1.8, y - 0.03), 0.1, 0.225, min(1.8, y + 0.03), 0.9, wood())
    for i in range(4):
        yc = -1.35 + i * 0.9
        for j, sx in enumerate((-0.12, 0.12)):
            book_row(sx, yc - 0.4, yc + 0.4, 0.1, seed=7 * i + 3 * j)
        if i % 2 == 0:
            small_plant(0.0, yc, 0.95, 0.9)
        else:
            mug(0.0, yc, 0.95, accent())
    quarter_turn()

def build_round_rug():
    """Round rug, radius 2.35, with a border ring and an inner ring."""
    cylinder("border", 0, 0, 0, 0.025, 2.35, rug_border(), segments=48)
    cylinder("field", 0, 0, 0.012, 0.037, 2.12, rug(), segments=48)
    torus("ring", 0, 0, 0.04, 1.55, 0.05, rug_border())
    cylinder("centre", 0, 0, 0.024, 0.05, 0.6, accent(), segments=32)

def build_island():
    """Pantry island 3.0 x 0.9 x 1.0, stone top, coffee machine and fruit bowl."""
    soft_box("body", -1.45, -0.42, 0, 1.45, 0.42, 0.92, main(), 0.04)
    soft_box("top", -1.5, -0.45, 0.92, 1.5, 0.45, 1.0, white(), 0.02)
    for i in range(3):
        x = -0.95 + i * 0.95
        box("door", x - 0.4, 0.42, 0.1, x + 0.4, 0.44, 0.84, accent2())
        cylinder("handle", x, 0.46, 0.7, 0.72, 0.02, metal(), segments=8)
    soft_box("machine", -1.25, -0.25, 1.0, -0.8, 0.15, 1.42, dark(), 0.04)
    box("machine_face", -1.18, 0.15, 1.1, -0.87, 0.16, 1.32, metal())
    mug(-0.95, 0.25, 1.0, accent())
    cylinder("bowl", 0.75, 0.0, 1.0, 1.08, 0.2, wood(), segments=16)
    for i, (dx, dy) in enumerate(((-0.08, 0), (0.08, 0.04), (0, -0.08))):
        sphere("fruit", 0.75 + dx, dy, 1.13, 0.07, book(i))

def build_tv_unit():
    """Low 3.0 cabinet with the big TV standing on it, facing +y."""
    soft_box("cabinet", -1.5, -0.3, 0, 1.5, 0.3, 0.45, wood_dark(), 0.03)
    for i in range(3):
        x = -1.0 + i * 1.0
        box("front", x - 0.45, 0.3, 0.06, x + 0.45, 0.32, 0.4, wood_dark())
    soft_box("tv_frame", -1.4, -0.08, 0.6, 1.4, 0.0, 2.1, dark(), 0.03)
    box("tv_screen", -1.32, 0.0, 0.68, 1.32, 0.02, 2.02,
        material("tv_glow", "#1d3557", emission="#2a5a8a", strength=0.9, roughness=0.3))
    sphere("moon", 0.8, 0.03, 1.7, 0.15, material("movie_moon", "#f4e8c8", emission="#ffe9b0", strength=1.4))
    cylinder("stand", 0, -0.04, 0.45, 0.6, 0.06, dark(), segments=10)
    small_plant(1.3, 0.0, 0.45, 0.8)

def build_arcade_cabinet():
    """Upright arcade cabinet, 0.8 x 0.9, screen and controls facing +y."""
    soft_box("body", -0.38, -0.42, 0, 0.38, 0.3, 1.8, main(), 0.04)
    box("side_art_l", -0.4, -0.4, 0.3, -0.38, 0.28, 1.6, accent())
    box("side_art_r", 0.38, -0.4, 0.3, 0.4, 0.28, 1.6, accent())
    soft_box("panel", -0.36, 0.1, 0.95, 0.36, 0.45, 1.05, dark(), 0.02)
    box("screen", -0.3, 0.29, 1.15, 0.3, 0.31, 1.6, material("arcade_glow", "#14213d", emission="#7dd3fc", strength=1.1))
    box("marquee", -0.34, 0.25, 1.65, 0.34, 0.31, 1.78, material("arcade_marquee", "#f472b6", emission="#f472b6", strength=1.3))
    cylinder("stick", -0.15, 0.3, 1.05, 1.15, 0.015, metal(), segments=8)
    sphere("stick_ball", -0.15, 0.3, 1.16, 0.035, accent2())
    for i in range(3):
        cylinder("button", 0.05 + i * 0.09, 0.3, 1.05, 1.07, 0.025, book(i), segments=10)

def build_pinball_table():
    """Pinball machine, 0.7 x 1.8, backbox at the far (-y) end, player side +y."""
    soft_box("cabinet", -0.33, -0.85, 0.65, 0.33, 0.85, 0.95, main(), 0.03)
    box("glass", -0.3, -0.82, 0.95, 0.3, 0.82, 0.96, material("pinball_field", "#1e293b", emission="#38bdf8", strength=0.5))
    for sx in (-0.28, 0.28):
        for sy in (-0.8, 0.8):
            cylinder("leg", sx, sy, 0, 0.65, 0.03, metal(), segments=8)
    soft_box("backbox", -0.33, -0.9, 0.95, 0.33, -0.72, 1.7, dark(), 0.03)
    box("backglass", -0.29, -0.72, 1.05, 0.29, -0.71, 1.62, material("pinball_back", "#f59e0b", emission="#fbbf24", strength=1.2))
    for i, (x, y) in enumerate(((-0.12, -0.3), (0.12, -0.25), (0.0, 0.0))):
        cylinder("bumper", x, y, 0.96, 1.02, 0.06, book(i), segments=12)

def build_planter_box():
    """Long planter 1.6 x 0.6 with shrubs."""
    soft_box("box", -0.8, -0.3, 0, 0.8, 0.3, 0.5, wood_dark(), 0.03)
    box("soil", -0.74, -0.24, 0.45, 0.74, 0.24, 0.5, material("soil", "#3b2a1e", roughness=1.0))
    for i in range(4):
        x = -0.57 + i * 0.38
        ellipsoid("shrub", x, 0, 0.72, 0.24, 0.22, 0.26, leaf() if i % 2 else leaf_dark())

def build_credenza():
    """Low cabinet 2.3 x 0.6 under the projects board."""
    soft_box("body", -1.15, -0.3, 0.1, 1.15, 0.3, 0.8, wood(), 0.03)
    for i in range(3):
        x = -0.76 + i * 0.76
        box("door", x - 0.35, 0.3, 0.16, x + 0.35, 0.32, 0.74, wood())
        cylinder("knob", x + 0.25, 0.33, 0.44, 0.46, 0.02, brass(), segments=8)
    for sx in (-1.05, 1.05):
        for sy in (-0.22, 0.22):
            cylinder("leg", sx, sy, 0, 0.1, 0.03, wood_dark(), segments=8)
    book_stack(-0.8, 0, 0.8, 3, seed=9)
    small_plant(0.85, 0, 0.8, 0.9)

def build_standing_table():
    """Standing table 1.9 x 0.9 x 1.05."""
    soft_box("top", -0.95, -0.45, 1.0, 0.95, 0.45, 1.05, wood(), 0.02)
    for sx in (-0.8, 0.8):
        box("leg", sx - 0.05, -0.35, 0, sx + 0.05, 0.35, 1.0, dark())
    papers(-0.4, 0.0, 1.05, 3, seed=4)
    mug(0.5, 0.1, 1.05, accent())

def build_side_cabinet():
    """Small cabinet beside the lift, 0.4 x 0.5."""
    soft_box("body", -0.2, -0.25, 0, 0.2, 0.25, 0.75, wood(), 0.03)
    box("door", -0.17, 0.25, 0.06, 0.17, 0.27, 0.7, wood())
    small_plant(0, 0, 0.75, 0.8)

def build_team_table():
    """Team table 2.6 x 1.2 in the round bay."""
    soft_box("top", -1.3, -0.6, 0.7, 1.3, 0.6, 0.78, wood(), 0.04)
    for sx in (-1.1, 1.1):
        box("leg", sx - 0.06, -0.45, 0, sx + 0.06, 0.45, 0.7, dark())
    papers(-0.5, 0.1, 0.78, 3, seed=6)
    book_stack(0.6, -0.15, 0.78, 2, seed=2)
    mug(0.15, 0.25, 0.78, accent())

def build_window_wide():
    """Wide dusk window, 2.8 x 1.5, its sill at h 0, the pane facing +y (into the room)."""
    soft_box("frame", -1.4, -0.06, 0, 1.4, 0.04, 1.5, dark(), 0.02)
    dusk = [("#f4a261", "#f4a261"), ("#e76f51", "#e9846b"), ("#7b5ea7", "#8f6fc0"), ("#2b3a67", "#3d5a99")]
    for i, (c, e) in enumerate(dusk):
        h0 = 0.08 + i * 0.335
        box("pane", -1.32, 0.04, h0, 1.32, 0.05, h0 + 0.335, material(f"dusk_{i}", c, emission=e, strength=0.6, roughness=0.2))
    for x in (-0.44, 0.44):
        box("mullion", x - 0.03, 0.04, 0.08, x + 0.03, 0.07, 1.42, dark())
    box("sill", -1.45, 0.0, -0.04, 1.45, 0.16, 0.02, wood())

def build_feature_wall():
    """Feature wall panel 4.8 x 2.0, facing +y, with rug_border trim."""
    soft_box("panel", -2.4, -0.05, 0, 2.4, 0.04, 2.0, dark(), 0.02)
    box("trim_top", -2.42, 0.03, 1.94, 2.42, 0.07, 2.02, rug_border())
    box("trim_bottom", -2.42, 0.03, -0.02, 2.42, 0.07, 0.06, rug_border())
    for x in (-1.6, -0.8, 0, 0.8, 1.6):
        box("slat", x - 0.04, 0.04, 0.1, x + 0.04, 0.07, 1.9, accent())

def build_project_board():
    """Projects board 2.3 wide, 1.0 high, facing +y, with coloured cards."""
    soft_box("board", -1.15, -0.04, 0, 1.15, 0.03, 1.0, white(), 0.02)
    box("frame", -1.18, -0.05, -0.03, 1.18, 0.0, 1.03, wood_dark())
    for col in range(4):
        x = -0.85 + col * 0.57
        box("lane", x - 0.25, 0.03, 0.86, x + 0.25, 0.04, 0.93, accent())
        for row in range(3 - col % 2):
            h = 0.68 - row * 0.22
            box("card", x - 0.2, 0.035, h - 0.08, x + 0.2, 0.05, h + 0.08, book(col * 3 + row))

PROPS.update({
    "low-shelf": build_low_shelf,
    "round-rug": build_round_rug,
    "island": build_island,
    "tv-unit": build_tv_unit,
    "arcade-cabinet": build_arcade_cabinet,
    "pinball-table": build_pinball_table,
    "planter-box": build_planter_box,
    "credenza": build_credenza,
    "standing-table": build_standing_table,
    "side-cabinet": build_side_cabinet,
    "team-table": build_team_table,
    "window-wide": build_window_wide,
    "feature-wall": build_feature_wall,
    "project-board": build_project_board,
})


# --- floors redesign 2, PR A: the shared kit and the Academic, Design and Engineering pieces ---

def walnut(): return material("walnut", "#5a3a24", roughness=0.6)
def honey(): return material("honey", "#c08a4e", roughness=0.6)
def green_glass(): return material("green_glass", "#2f7a4a", emission="#7fdc9a", strength=0.35, roughness=0.25)
def chalkboard(): return material("chalkboard", "#2c4a3a", roughness=0.9)
def chalk(): return material("chalk", "#ece8dc", roughness=0.9)
def globe_blue(): return material("globe_blue", "#3d6fa8", roughness=0.5)
def table_green(): return material("table_green", "#2f7d57", roughness=0.7)
def mat_green(): return material("mat_green", "#3f7d4a", roughness=0.8)
def glass(): return material("glass", "#a9c4d6", alpha=0.35, roughness=0.1)
def toolbox_red(): return material("toolbox_red", "#c0392b", roughness=0.5)
def glow_cyan(): return material("glow_cyan", "#0e2a33", emission="#22d3ee", strength=1.0, roughness=0.3)
def glow_purple(): return material("glow_purple", "#1d1530", emission="#a855f7", strength=1.0, roughness=0.3)
def glow_green(): return material("glow_green", "#0f2a17", emission="#4ade80", strength=1.0, roughness=0.3)
def glow_amber(): return material("glow_amber", "#2e2108", emission="#f59e0b", strength=1.0, roughness=0.3)
def glow_red(): return material("glow_red", "#2e0e0e", emission="#ef4444", strength=1.0, roughness=0.3)
def cork(): return material("cork", "#c9a06c", roughness=0.9)

def desk_monitor(x):
    """A dark monitor whose face sits where the app lights an owned desk's screen (KIT_SCREEN, moved by x)."""
    soft_box("monitor", x - 0.32, -0.38, 0.86, x + 0.32, -0.31, 1.32, dark(), 0.03)
    quad("screen_face", [(x - 0.27, -0.305, 0.91), (x + 0.27, -0.305, 0.91), (x + 0.27, -0.305, 1.27), (x - 0.27, -0.305, 1.27)],
         (0, 1, 0), screen_off())
    cylinder("stand", x, -0.34, 0.76, 0.88, 0.035, dark(), segments=10)

def keyboard(x, y, h):
    soft_box("keyboard", x - 0.26, y - 0.1, h, x + 0.26, y + 0.1, h + 0.035, white(), 0.015)

def banker_lamp_at(x, y, h):
    box("lamp_foot", x - 0.1, y - 0.07, h, x + 0.1, y + 0.07, h + 0.03, brass())
    beam("lamp_stem", (x, y, h + 0.03), (x, y, h + 0.3), 0.025, brass())
    rounded_box("lamp_shade", x - 0.14, y - 0.07, h + 0.28, x + 0.14, y + 0.07, h + 0.38, 0.04, green_glass())
    sphere("lamp_bulb", x, y, h + 0.27, 0.035, glow_warm())

def build_reading_desk():
    """One 1.92 x 0.92 reading-table segment, chair side +y, modesty panel along the back."""
    soft_box("top", -0.96, -0.46, 0.7, 0.96, 0.46, 0.78, walnut(), 0.025)
    box("modesty", -0.9, -0.46, 0.18, 0.9, -0.42, 0.7, walnut())
    for sx in (-0.86, 0.86):
        for sy in (-0.36, 0.36):
            cone("leg", sx, sy, 0, 0.7, 0.03, 0.05, wood_dark(), segments=10)
    desk_monitor(-0.3)
    keyboard(-0.3, 0.12, 0.78)
    banker_lamp_at(0.62, -0.22, 0.78)
    papers(0.2, 0.16, 0.78, 1, seed=3)

def build_banker_lamp():
    banker_lamp_at(0, 0, 0)

def build_lectern():
    box("foot", -0.36, -0.22, 0, 0.36, 0.22, 0.06, wood_dark())
    box("post", -0.12, -0.1, 0.06, 0.12, 0.1, 0.92, wood())
    top = box("top", -0.4, -0.25, 0.92, 0.4, 0.25, 0.98, wood())
    top.rotation_euler = (math.radians(-14), 0, 0)
    box("lip", -0.38, 0.2, 0.98, 0.38, 0.25, 1.08, wood_dark())

def build_lecture_bench():
    """3.7 x 0.45 backless bench in the theme's accent2 (Academic: maroon)."""
    soft_box("seat", -1.85, -0.225, 0.4, 1.85, 0.225, 0.5, accent2(), 0.03)
    for sx in (-1.6, 0, 1.6):
        box("leg", sx - 0.05, -0.18, 0, sx + 0.05, 0.18, 0.4, wood_dark())

def build_globe():
    for i in range(3):
        a = i * 2 * math.pi / 3
        beam("foot", (0, 0, 0.45), (0.28 * math.cos(a), 0.28 * math.sin(a), 0), 0.04, brass())
    cylinder("stem", 0, 0, 0.45, 0.75, 0.03, brass(), segments=10)
    sphere("globe", 0, 0, 1.0, 0.25, globe_blue())
    torus("meridian", 0, 0, 1.0, 0.29, 0.018, brass())

def build_library_ladder():
    """A ladder leaning back (-y) onto a shelf: 0.4 wide, 2.0 tall."""
    for sx in (-0.17, 0.17):
        beam("rail", (sx, 0.22, 0), (sx, -0.22, 2.0), 0.04, wood())
    for i in range(7):
        t = (i + 1) / 8
        beam("rung", (-0.17, 0.22 - 0.44 * t, 2.0 * t), (0.17, 0.22 - 0.44 * t, 2.0 * t), 0.03, wood_dark())

def build_wall_blackboard():
    """Green chalkboard 4.3 x 1.1 in a wood frame, facing +y, bottom at h 0."""
    box("frame", -2.15, -0.04, 0, 2.15, 0.02, 1.1, wood_dark())
    box("board", -2.07, 0.02, 0.07, 2.07, 0.04, 1.03, chalkboard())
    for i in range(6):
        x0 = -1.8 + i * 0.3
        beam("wave", (x0, 0.045, 0.7 + 0.1 * (i % 2)), (x0 + 0.3, 0.045, 0.7 + 0.1 * ((i + 1) % 2)), 0.015, chalk())
    for a, b in (((0.4, 0.3), (1.2, 0.3)), ((1.2, 0.3), (0.8, 0.85)), ((0.8, 0.85), (0.4, 0.3))):
        beam("tri", (a[0], 0.045, a[1]), (b[0], 0.045, b[1]), 0.015, chalk())
    box("ledge", -2.1, 0.02, 0.0, 2.1, 0.1, 0.05, wood())

def build_plotter():
    soft_box("body", -0.85, -0.25, 0.62, 0.85, 0.25, 0.95, white(), 0.05)
    box("top_slot", -0.75, 0.1, 0.95, 0.75, 0.2, 1.0, steel())
    quad("print", [(-0.6, 0.26, 0.3), (0.6, 0.26, 0.3), (0.6, 0.26, 0.62), (-0.6, 0.26, 0.62)], (0, 1, 0), accent())
    quad("print_back", [(0.6, 0.255, 0.3), (-0.6, 0.255, 0.3), (-0.6, 0.255, 0.62), (0.6, 0.255, 0.62)], (0, -1, 0), paper())
    box("panel", 0.55, 0.25, 0.8, 0.75, 0.27, 0.9, screen())
    for sx in (-0.78, 0.78):
        box("leg", sx - 0.04, -0.2, 0, sx + 0.04, 0.2, 0.62, steel())
    beam("bar", (-0.78, 0, 0.15), (0.78, 0, 0.15), 0.04, steel())

def build_paper_roll_rack():
    box("bin", -0.35, -0.3, 0, 0.35, 0.3, 0.45, wood_dark())
    rng = random.Random(4)
    for i in range(7):
        x, y = -0.24 + (i % 4) * 0.16, -0.15 + (i // 4) * 0.28
        cylinder("roll", x, y, 0.05, 0.75 + rng.random() * 0.15, 0.06, accent2() if i % 2 else paper(), segments=10)

def build_cutting_table():
    soft_box("top", -1.3, -0.6, 0.76, 1.3, 0.6, 0.85, wood(), 0.03)
    box("mat", -1.1, -0.45, 0.85, 1.1, 0.45, 0.86, accent2())
    box("ruler", -0.9, 0.3, 0.86, 0.6, 0.36, 0.875, steel())
    papers(0.6, -0.1, 0.86, 2, seed=8)
    for sx in (-1.18, 1.18):
        for sy in (-0.5, 0.5):
            box("leg", sx - 0.04, sy - 0.04, 0, sx + 0.04, sy + 0.04, 0.76, wood_dark())

def build_desk_divider():
    """Low dark panel 1.92 x 0.08 that rests on a table seam (bottom at the desk top, h 0.78)."""
    soft_box("panel", -0.96, -0.04, 0.78, 0.96, 0.04, 1.23, wood_dark(), 0.015)

def build_wall_swatch_wall():
    box("frame", -1.2, -0.04, 0, 1.2, 0.02, 1.2, white())
    for r in range(4):
        for c in range(8):
            x0, h0 = -1.1 + c * 0.275, 0.1 + r * 0.26
            box("swatch", x0, 0.02, h0, x0 + 0.22, 0.035, h0 + 0.2, book(r * 8 + c))

def build_wall_pin_board():
    box("frame", -1.75, -0.04, 0, 1.75, 0.0, 1.1, wood_dark())
    box("cork", -1.69, 0.0, 0.06, 1.69, 0.02, 1.04, cork())
    rng = random.Random(9)
    for i in range(16):
        x, h = -1.5 + (i % 8) * 0.42 + rng.random() * 0.08, 0.25 + (i // 8) * 0.45 + rng.random() * 0.1
        box("note", x - 0.11, 0.02, h - 0.11, x + 0.11, 0.03, h + 0.11, book(i))

def build_bench_desk():
    """One 1.92 x 0.92 bench seat, chair side +y: honey top, steel side panel, two monitors on arms."""
    soft_box("top", -0.96, -0.46, 0.72, 0.96, 0.46, 0.78, honey(), 0.02)
    box("side_l", -0.96, -0.42, 0, -0.9, 0.42, 0.72, accent2())
    box("side_r", 0.9, -0.42, 0, 0.96, 0.42, 0.72, steel())
    box("divider", -0.96, -0.46, 0.78, 0.96, -0.42, 1.2, dark())
    for x in (-0.7, 0.1):
        desk_monitor(x)
    keyboard(-0.3, 0.12, 0.78)
    mug(0.55, 0.15, 0.78, accent())

def build_server_rack():
    soft_box("cabinet", -0.4, -0.385, 0, 0.4, 0.385, 1.9, dark(), 0.03)
    for i in range(8):
        h = 0.15 + i * 0.21
        box("unit", -0.34, 0.385, h, 0.34, 0.4, h + 0.17, metal())
        for j in range(5):
            box("led", -0.28 + j * 0.06, 0.4, h + 0.07, -0.25 + j * 0.06, 0.41, h + 0.1, accent() if (i + j) % 2 else accent2())

def build_ping_pong_table():
    box("top", -1.37, -0.82, 0.72, 1.37, 0.82, 0.78, table_green())
    box("line_mid", -1.37, -0.01, 0.78, 1.37, 0.01, 0.785, white())
    for sy in (-0.8, 0.8):
        box("edge", -1.37, sy - 0.02, 0.78, 1.37, sy + 0.02, 0.785, white())
    box("net", -0.015, -0.9, 0.78, 0.015, 0.9, 0.93, white())
    for sx in (-1.1, 1.1):
        for sy in (-0.6, 0.6):
            box("leg", sx - 0.03, sy - 0.03, 0, sx + 0.03, sy + 0.03, 0.72, steel())

def build_whiteboard_wheeled():
    """Wheeled steel-frame whiteboard 3.2 wide with sticky notes, facing +y."""
    soft_box("board", -1.55, -0.03, 0.45, 1.55, 0.02, 1.55, white(), 0.015)
    box("frame_top", -1.6, -0.04, 1.55, 1.6, 0.03, 1.6, steel())
    box("tray", -1.5, 0.02, 0.42, 1.5, 0.09, 0.46, steel())
    rng = random.Random(11)
    for i in range(14):
        x, h = -1.35 + (i % 7) * 0.45 + rng.random() * 0.08, 0.7 + (i // 7) * 0.45 + rng.random() * 0.1
        box("sticky", x - 0.09, 0.02, h - 0.09, x + 0.09, 0.03, h + 0.09, book(i + 1))
    for sx in (-1.5, 1.5):
        box("post", sx - 0.025, -0.025, 0.08, sx + 0.025, 0.025, 1.55, steel())
        box("foot", sx - 0.04, -0.09, 0.05, sx + 0.04, 0.09, 0.09, steel())
        for sy in (-0.07, 0.07):
            sphere("wheel", sx, sy, 0.04, 0.04, dark())

def build_maker_bench():
    soft_box("top", -2.0, -0.425, 0.86, 2.0, 0.425, 0.95, wood(), 0.03)
    for sx in (-1.9, 0, 1.9):
        box("leg", sx - 0.04, -0.35, 0, sx + 0.04, 0.35, 0.86, steel())
    box("mat", -1.6, -0.3, 0.95, -0.4, 0.3, 0.96, mat_green())
    # 3D printer: dark body in an accent frame
    box("printer_base", 0.2, -0.3, 0.95, 0.8, 0.3, 1.05, dark())
    for x in (0.22, 0.78):
        box("printer_post", x - 0.02, -0.02, 1.05, x + 0.02, 0.02, 1.5, accent())
    box("printer_beam", 0.2, -0.03, 1.5, 0.8, 0.03, 1.54, accent())
    box("print", 0.42, -0.1, 1.05, 0.58, 0.1, 1.15, paper())
    soft_box("toolbox", 1.2, -0.2, 0.95, 1.75, 0.2, 1.2, toolbox_red(), 0.02)

def build_beanbag():
    ellipsoid("bag", 0, 0, 0.3, 0.42, 0.42, 0.3, main())
    ellipsoid("dent", 0, -0.05, 0.42, 0.28, 0.24, 0.14, main())

def build_drinks_cooler():
    soft_box("body", -0.42, -0.385, 0, 0.42, 0.385, 1.8, dark(), 0.03)
    box("door", -0.36, 0.385, 0.12, 0.36, 0.4, 1.68, glow_cyan())
    for r in range(4):
        h = 0.3 + r * 0.35
        for c in range(5):
            cylinder("bottle", -0.28 + c * 0.14, 0.33, h, h + 0.22, 0.04, book(r * 5 + c), segments=8)
    box("handle", 0.3, 0.4, 0.6, 0.33, 0.44, 1.2, steel())

def build_wall_build_wall():
    box("screen", -1.6, -0.04, 0, 1.6, 0.02, 1.1, dark())
    for i, g in enumerate((glow_green, glow_amber, glow_red)):
        x0 = -1.45 + i * 1.0
        box("card", x0, 0.02, 0.55, x0 + 0.85, 0.03, 0.95, g())
        for j in range(3):
            box("bar", x0, 0.02, 0.12 + j * 0.13, x0 + 0.3 + 0.18 * ((i + j) % 3), 0.03, 0.2 + j * 0.13, g())

def build_wall_sprint_board():
    box("board", -1.15, -0.04, 0, 1.15, 0.02, 1.05, material("pale", "#eef0ea", roughness=0.8))
    for col in range(4):
        x = -0.85 + col * 0.57
        box("lane", x - 0.25, 0.02, 0.9, x + 0.25, 0.03, 0.96, dark())
        for row in range(3 - col % 2):
            h = 0.7 - row * 0.24
            box("note", x - 0.18, 0.02, h - 0.09, x + 0.18, 0.03, h + 0.09, book(col * 3 + row))

def build_wall_screen():
    """A dark wall display with two line charts, 2.8 x 1.0, facing +y."""
    box("display", -1.4, -0.04, 0, 1.4, 0.02, 1.0, dark())
    box("bezel_glow", -1.32, 0.02, 0.08, 1.32, 0.025, 0.92, material("display_face", "#0b1220", roughness=0.3))
    for k, (g, base) in enumerate(((glow_cyan, 0.25), (glow_purple, 0.55))):
        pts = [(-1.2 + i * 0.3, base + 0.15 * math.sin(i * 0.9 + k)) for i in range(9)]
        for a, b in zip(pts, pts[1:]):
            beam("chart", (a[0], 0.03, a[1]), (b[0], 0.03, b[1]), 0.02, g())

def build_glass_wall():
    """One tile of glass partition (1.0 along x, 0.14 deep, 2.2 high); the app stretches it along its run."""
    box("pane", -0.5, -0.02, 0.05, 0.5, 0.02, 2.15, glass())
    box("rail_bottom", -0.5, -0.07, 0, 0.5, 0.07, 0.05, steel())
    box("rail_top", -0.5, -0.07, 2.15, 0.5, 0.07, 2.2, steel())

PROPS.update({
    "whiteboard": build_whiteboard_wheeled,
    "reading-desk": build_reading_desk,
    "banker-lamp": build_banker_lamp,
    "lectern": build_lectern,
    "lecture-bench": build_lecture_bench,
    "globe": build_globe,
    "library-ladder": build_library_ladder,
    "wall-blackboard": build_wall_blackboard,
    "plotter": build_plotter,
    "paper-roll-rack": build_paper_roll_rack,
    "cutting-table": build_cutting_table,
    "desk-divider": build_desk_divider,
    "wall-swatch-wall": build_wall_swatch_wall,
    "wall-pin-board": build_wall_pin_board,
    "bench-desk": build_bench_desk,
    "server-rack": build_server_rack,
    "ping-pong-table": build_ping_pong_table,
    "maker-bench": build_maker_bench,
    "beanbag": build_beanbag,
    "drinks-cooler": build_drinks_cooler,
    "wall-build-wall": build_wall_build_wall,
    "wall-sprint-board": build_wall_sprint_board,
    "wall-screen": build_wall_screen,
    "glass-wall": build_glass_wall,
})

# --- Floors redesign 2, PR B: Finance, Game Development and Healthcare ---
def leather(): return material("leather", "#5a3a26", roughness=0.55)
def stone(): return material("stone", "#e4e0d8", roughness=0.5)
def black_matte(): return material("black_matte", "#16161c", roughness=0.6)
def pitch_green(): return material("pitch_green", "#2f8f4e", roughness=0.8)
def laminate(): return material("laminate", "#e6e9ea", roughness=0.5)
def steel_grey(): return material("steel_grey", "#8d969e", roughness=0.5, metallic=0.4)
def panel_grey(): return material("panel_grey", "#b9c0c4", roughness=0.8)
def red_cross(): return material("red_cross", "#e5484d", roughness=0.6)

def build_trading_desk():
    """One 1.92 x 0.92 trading desk, chair side +y: walnut top, a dim pedestal, two lit-able monitors under a
    second, raised tier of dark screens on the outer (-y) edge."""
    soft_box("top", -0.96, -0.46, 0.7, 0.96, 0.46, 0.78, walnut(), 0.025)
    box("pedestal", 0.45, -0.3, 0, 0.9, 0.3, 0.7, material("pedestal", "#3b4656", roughness=0.7))
    for sx in (-0.88, 0.88):
        box("leg", sx - 0.03, -0.4, 0, sx + 0.03, 0.4, 0.7, wood_dark())
    for x in (-0.7, 0.1):
        desk_monitor(x)
    beam("tier_post", (-0.3, -0.42, 0.78), (-0.3, -0.42, 1.55), 0.04, dark())
    for x in (-0.55, -0.05):
        soft_box("tier_screen", x - 0.24, -0.46, 1.36, x + 0.24, -0.4, 1.62, dark(), 0.02)
        quad("tier_face", [(x - 0.2, -0.395, 1.39), (x + 0.2, -0.395, 1.39), (x + 0.2, -0.395, 1.59), (x - 0.2, -0.395, 1.59)],
             (0, 1, 0), screen_off())
    keyboard(-0.3, 0.14, 0.78)
    mug(0.6, 0.16, 0.78, white())
    papers(0.25, 0.2, 0.78, 1, seed=5)

def build_desk_corner():
    """A 1 x 1 walnut corner return of the trading ring, one dark monitor, no seat; the app stretches it."""
    soft_box("top", -0.5, -0.5, 0.7, 0.5, 0.5, 0.78, walnut(), 0.025)
    box("base", -0.42, -0.42, 0, 0.42, 0.42, 0.7, wood_dark())
    soft_box("monitor", -0.25, -0.3, 0.86, 0.25, -0.24, 1.2, dark(), 0.02)
    cylinder("stand", 0, -0.28, 0.78, 0.86, 0.03, dark(), segments=10)

def build_brass_bull():
    """Stone plinth 1.4 x 0.84 x 0.35 with a brass (accent) bull standing on it, facing +y."""
    soft_box("plinth", -0.7, -0.42, 0, 0.7, 0.42, 0.35, stone(), 0.03)
    ellipsoid("body", 0, 0, 0.7, 0.42, 0.2, 0.17, accent())
    ellipsoid("head", 0, 0.32, 0.72, 0.12, 0.13, 0.11, accent(), pitch=-0.3)
    for sx in (-0.11, 0.11):
        beam("horn", (sx, 0.36, 0.8), (sx * 2.2, 0.42, 0.92), 0.03, stone())
    for sx in (-0.28, 0.28):
        for sy in (-0.1, 0.1):
            beam("leg", (sx, sy, 0.62), (sx, sy, 0.35), 0.07, accent())
    beam("tail", (0, -0.42, 0.74), (0.05, -0.55, 0.55), 0.025, accent())

def build_wall_ticker_tape():
    """A black LED strip 1.0 long and 0.3 high with red, green and amber dashes; the app stretches it."""
    box("strip", -0.5, -0.04, 0, 0.5, 0.02, 0.3, black_matte())
    for i, g in enumerate((glow_red, glow_green, glow_amber, glow_green, glow_red)):
        x = -0.45 + i * 0.19
        box("dash", x, 0.02, 0.12, x + 0.12, 0.03, 0.18, g())

def vdisc(name, x, h, y0, y1, r, mat, segments=32):
    """An upright disc facing +y, centred on (x, h), from y0 (back) to y1 (front)."""
    bm = bmesh.new()
    ring = [(x + r * math.cos(2 * math.pi * i / segments), h + r * math.sin(2 * math.pi * i / segments)) for i in range(segments)]
    front = [bm.verts.new(tile(px, y1, ph)) for px, ph in ring]
    back = [bm.verts.new(tile(px, y0, ph)) for px, ph in ring]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    for i in range(segments):
        j = (i + 1) % segments
        bm.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_object(name, bm, mat)

def build_wall_vault_door():
    """A round steel vault door, about 1.9 across, in a dark frame, facing +y; rim and wheel in accent (brass)."""
    box("frame", -1.0, -0.05, 0, 1.0, 0.02, 1.9, dark())
    vdisc("door", 0, 0.95, 0.0, 0.08, 0.85, steel())
    for i in range(32):
        a0, a1 = i * 2 * math.pi / 32, (i + 1) * 2 * math.pi / 32
        beam("rim", (0.86 * math.cos(a0), 0.1, 0.95 + 0.86 * math.sin(a0)),
             (0.86 * math.cos(a1), 0.1, 0.95 + 0.86 * math.sin(a1)), 0.06, accent())
    vdisc("hub", 0, 0.95, 0.08, 0.18, 0.1, accent(), segments=16)
    for k in range(6):
        a = k * math.pi / 3
        beam("spoke", (0, 0.16, 0.95), (0.42 * math.cos(a), 0.16, 0.95 + 0.42 * math.sin(a)), 0.035, accent())
    for k in range(12):
        a = k * math.pi / 6
        sphere("rivet", 0.72 * math.cos(a), 0.09, 0.95 + 0.72 * math.sin(a), 0.03, steel())

def build_battle_desk():
    """One 1.92 x 0.92 battle station, chair side +y: matte black top with a glowing front edge (accent; the app
    swaps it for every other station), one lit-able monitor, and a PC tower.
    The glow disc is the gaming chair's, so the desk stays centred on its footprint."""
    box("top", -0.96, -0.46, 0.7, 0.96, 0.46, 0.76, black_matte())
    box("edge_glow", -0.96, 0.46, 0.7, 0.96, 0.48, 0.74, accent())
    for sx in (-0.9, 0.9):
        box("leg", sx - 0.03, -0.4, 0, sx + 0.03, 0.4, 0.7, black_matte())
    box("tower", 0.55, -0.3, 0, 0.8, 0.2, 0.5, black_matte())
    box("tower_glow", 0.55, 0.2, 0.05, 0.8, 0.21, 0.45, accent())
    desk_monitor(-0.3)
    keyboard(-0.3, 0.14, 0.76)
    mug(0.35, 0.15, 0.76, white())

def build_gaming_chair():
    """Racing bucket seat on a round base, facing +y; black with accent and accent2 stripes up the back, on a glowing
    accent floor disc (radius 0.8) that the app swaps to accent2 with its desk."""
    cylinder("glow_disc", 0, 0, 0, 0.01, 0.8, accent(), segments=32)
    cylinder("base", 0, 0, 0.01, 0.06, 0.28, black_matte(), segments=16)
    beam("post", (0, 0, 0.05), (0, 0, 0.42), 0.05, steel())
    soft_box("seat", -0.25, -0.22, 0.42, 0.25, 0.24, 0.55, black_matte(), 0.05)
    soft_box("back", -0.24, -0.28, 0.55, 0.24, -0.16, 1.1, black_matte(), 0.05)
    box("stripe_a", -0.13, -0.16, 0.62, -0.07, -0.155, 1.05, accent())
    box("stripe_b", 0.07, -0.16, 0.62, 0.13, -0.155, 1.05, accent2())
    for sx in (-0.27, 0.27):
        soft_box("arm", sx - 0.03, -0.15, 0.55, sx + 0.03, 0.18, 0.7, black_matte(), 0.02)

def build_foosball_table():
    """Foosball table 2.2 x 1.64 x 0.9, long axis along x: green pitch, wood sides, rods with accent and accent2 players."""
    box("pitch", -1.0, -0.5, 0.78, 1.0, 0.5, 0.8, pitch_green())
    for sy in (-0.55, 0.55):
        box("side", -1.05, sy - 0.05, 0.6, 1.05, sy + 0.05, 0.9, wood_dark())
    for sx in (-1.05, 1.05):
        box("end", sx - 0.05, -0.55, 0.6, sx + 0.05, 0.55, 0.9, wood_dark())
    for sx in (-0.9, 0.9):
        for sy in (-0.45, 0.45):
            box("leg", sx - 0.05, sy - 0.05, 0, sx + 0.05, sy + 0.05, 0.6, wood_dark())
    for i, x in enumerate((-0.75, -0.25, 0.25, 0.75)):
        beam("rod", (x, -0.82, 0.86), (x, 0.82, 0.86), 0.025, steel())
        for k in range(3):
            y = -0.3 + k * 0.3
            box("player", x - 0.04, y - 0.03, 0.8, x + 0.04, y + 0.03, 0.92, accent() if i % 2 else accent2())

def build_vr_pad():
    """A flat glowing pad 2.2 across: a ring and a faint disc, on `main` so each pad takes its own accent."""
    cylinder("disc", 0, 0, 0, 0.015, 1.05, material("pad_dark", "#1a1530", roughness=0.4), segments=40)
    torus("ring", 0, 0, 0.03, 1.05, 0.04, main())
    torus("ring_inner", 0, 0, 0.02, 0.6, 0.02, main())

def _neon(points, colour, closed=False, name="neon"):
    mat = material(f"neon_{name}", colour, emission=colour, strength=3.2)
    pts = points + points[:1] if closed else points
    for a, b in zip(pts, pts[1:]):
        beam(name, (a[0], 0.02, a[1]), (b[0], 0.02, b[1]), 0.04, mat)

def _ring(colour, name, r=0.46, h=0.5):
    _neon([(r * math.cos(i * math.pi / 12), h + r * math.sin(i * math.pi / 12)) for i in range(24)], colour, True, name)

def build_neon_gamepad():
    _neon([(-0.45, 0.35), (-0.3, 0.7), (0.3, 0.7), (0.45, 0.35), (0.25, 0.25), (0.1, 0.42), (-0.1, 0.42), (-0.25, 0.25)],
          "#38e1ff", True, "gamepad")
    _neon([(-0.3, 0.52), (-0.18, 0.52)], "#38e1ff", name="gamepad_dpad")
    _neon([(-0.24, 0.46), (-0.24, 0.58)], "#38e1ff", name="gamepad_dpad")
    for x in (0.18, 0.3):
        _neon([(x - 0.03, 0.53), (x + 0.03, 0.53)], "#38e1ff", name="gamepad_btn")

def build_neon_star():
    pts = []
    for i in range(10):
        r = 0.45 if i % 2 == 0 else 0.19
        a = math.pi / 2 + i * math.pi / 5
        pts.append((r * math.cos(a), 0.5 + r * math.sin(a)))
    _neon(pts, "#facc15", True, "star")

def build_neon_heart():
    pts = []
    for i in range(32):
        t = i * 2 * math.pi / 32
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x * 0.027, 0.52 + y * 0.027))
    _neon(pts, "#ff5da2", True, "heart")

def build_neon_play():
    _ring("#4ade80", "play")
    _neon([(-0.14, 0.27), (-0.14, 0.73), (0.24, 0.5)], "#4ade80", True, "play_tri")

def build_neon_bolt():
    _ring("#ff5da2", "bolt_ring")
    pts = [(0.08, 0.86), (-0.14, 0.48), (0.02, 0.48), (-0.1, 0.14), (0.2, 0.56), (0.04, 0.56)]
    _neon(pts, "#38e1ff", True, "bolt")

def build_clinic_desk():
    """One 1.92 x 0.92 clinic desk, chair side +y: pale laminate top, an accent (teal) drawer pedestal, one monitor."""
    soft_box("top", -0.96, -0.46, 0.7, 0.96, 0.46, 0.76, laminate(), 0.02)
    box("pedestal", 0.45, -0.38, 0, 0.92, 0.38, 0.7, accent())
    for k in range(3):
        box("drawer_line", 0.47, 0.38, 0.2 + k * 0.2, 0.9, 0.39, 0.21 + k * 0.2, white())
    for sx in (-0.9,):
        box("leg", sx - 0.03, -0.4, 0, sx + 0.03, 0.4, 0.7, steel())
    desk_monitor(-0.3)
    keyboard(-0.3, 0.14, 0.76)
    small_plant(0.7, -0.25, 0.76, 0.6)

def build_lab_bench():
    """One 1.92 x 0.92 lab bench segment, chair side +y: white top over accent (teal) cabinet doors, monitor, tube rack."""
    soft_box("top", -0.96, -0.46, 0.8, 0.96, 0.46, 0.86, white(), 0.02)
    box("cabinet", -0.92, -0.42, 0, 0.92, 0.3, 0.8, white())
    for x in (-0.7, -0.24, 0.22, 0.68):
        box("door", x - 0.21, 0.3, 0.08, x + 0.21, 0.32, 0.74, accent())
    soft_box("monitor", -0.62, -0.38, 0.94, 0.02, -0.31, 1.4, dark(), 0.03)
    quad("screen_face", [(-0.57, -0.305, 0.99), (-0.03, -0.305, 0.99), (-0.03, -0.305, 1.35), (-0.57, -0.305, 1.35)],
         (0, 1, 0), screen_off())
    keyboard(-0.3, 0.14, 0.86)
    box("rack", 0.4, -0.25, 0.86, 0.75, -0.1, 0.92, steel())
    for k in range(5):
        cylinder("tube", 0.44 + k * 0.07, -0.175, 0.88, 1.02, 0.018, (glow_cyan, glow_amber, glow_red)[k % 3](), segments=8)

def build_partition_panel():
    """A grey bay partition 0.10 thick, 3.8 long along x, 1.7 high, with an accent (teal) cap rail; the app
    stretches it along its area's long side."""
    box("panel", -1.9, -0.05, 0, 1.9, 0.05, 1.62, panel_grey())
    box("cap", -1.9, -0.06, 1.62, 1.9, 0.06, 1.7, accent())

def build_exam_bed():
    """Exam bed 2.0 x 0.74 x 0.55: grey base, white mattress, pillow, accent (teal) blanket stripe."""
    box("base", -0.95, -0.33, 0, 0.95, 0.33, 0.4, steel_grey())
    soft_box("mattress", -1.0, -0.37, 0.4, 1.0, 0.37, 0.55, white(), 0.04)
    soft_box("pillow", -0.95, -0.28, 0.55, -0.6, 0.28, 0.63, white(), 0.04)
    box("blanket", 0.2, -0.375, 0.42, 0.45, 0.375, 0.56, accent())

def build_curtain():
    """A see-through accent (teal) curtain on a grey ceiling rail, 1.0 long along x; the app stretches it.
    It hangs from h 1.75 down to h 0.15, so it is drawn, but its bottom clears the floor."""
    box("rail", -0.5, -0.02, 1.75, 0.5, 0.02, 1.8, steel_grey())
    curtain = material("accent", "#2a9d8f", alpha=0.5, roughness=0.8)
    for k in range(5):
        x = -0.45 + k * 0.2
        box("fold", x, -0.03 + 0.02 * (k % 2), 0.15, x + 0.18, 0.0 + 0.02 * (k % 2), 1.75, curtain)

def build_iv_stand():
    """Steel IV pole 1.6 high on a star base, with a drip bag."""
    for k in range(5):
        a = k * 2 * math.pi / 5
        beam("foot", (0, 0, 0.05), (0.14 * math.cos(a), 0.14 * math.sin(a), 0.02), 0.02, steel())
    beam("pole", (0, 0, 0.02), (0, 0, 1.6), 0.02, steel())
    beam("hook", (0, 0, 1.55), (0.12, 0, 1.55), 0.015, steel())
    ellipsoid("bag", 0.12, 0, 1.42, 0.06, 0.03, 0.1, material("iv_bag", "#dff3f1", alpha=0.7, roughness=0.3))

def build_sink_counter():
    """White scrub-sink counter 2.4 x 0.7 x 0.9 with a steel basin and tap."""
    soft_box("counter", -1.2, -0.35, 0, 1.2, 0.35, 0.9, white(), 0.02)
    box("basin", -0.35, -0.2, 0.84, 0.35, 0.2, 0.91, steel())
    beam("tap", (0, -0.28, 0.9), (0, -0.28, 1.15), 0.025, steel())
    beam("spout", (0, -0.28, 1.15), (0, -0.12, 1.12), 0.02, steel())
    cylinder("cup", 0.7, 0.05, 0.9, 1.02, 0.04, red_cross(), segments=10)
    papers(-0.75, 0.0, 0.9, 2, seed=8)

def build_pharmacy_shelf():
    """Wood shelving 3.0 x 0.44 x 2.0 with four shelves of coloured medicine boxes, facing +y."""
    box("back", -1.5, -0.22, 0, 1.5, -0.18, 2.0, wood_dark())
    for sx in (-1.5, 0, 1.5):
        box("side", sx - 0.03, -0.22, 0, sx + 0.03, 0.22, 2.0, wood())
    rng = random.Random(21)
    for r in range(5):
        h = 0.05 + r * 0.48
        box("shelf", -1.5, -0.2, h, 1.5, 0.22, h + 0.03, wood())
        if r == 4:
            continue
        x = -1.42
        while x < 1.35:
            w = 0.1 + rng.random() * 0.12
            if abs(x) < 0.06:
                x += 0.08
                continue
            box("box", x, -0.12, h + 0.03, x + w, 0.14, h + 0.2 + rng.random() * 0.15, book(rng.randrange(12)))
            x += w + 0.03

def build_filing_cabinet():
    """White three-drawer cabinet 0.84 x 0.78 x 1.1 with dark handles, facing +y."""
    soft_box("body", -0.42, -0.39, 0, 0.42, 0.39, 1.1, white(), 0.02)
    for k in range(3):
        h = 0.2 + k * 0.34
        box("handle", -0.15, 0.39, h, 0.15, 0.42, h + 0.04, dark())

def build_nurses_counter():
    """The nurses' counter's front run, 8.8 x 0.54 x 1.0: an accent (teal) front panel under a pale top cap,
    open behind so the desks it wraps show."""
    box("front", -4.4, -0.27, 0, 4.4, 0.27, 0.96, accent())
    soft_box("cap", -4.42, -0.3, 0.96, 4.42, 0.29, 1.04, laminate(), 0.02)
    small_plant(-2.6, 0.0, 1.04, 0.5)
    papers(1.8, 0.0, 1.04, 2, seed=4)

def build_counter_ledge():
    """The raised ledge at the counter's west end, 0.44 x 1.06 x 1.15, accent (teal) with a pale top."""
    box("body", -0.22, -0.53, 0, 0.22, 0.53, 1.08, accent())
    soft_box("cap", -0.23, -0.54, 1.08, 0.23, 0.54, 1.15, laminate(), 0.02)

def build_waiting_bench():
    """Four seat-and-back modules on a steel frame, 3.1 x 0.58 x 0.8, facing +y, on `main`."""
    box("rail", -1.5, -0.05, 0.3, 1.5, 0.05, 0.36, steel())
    for sx in (-1.35, 1.35):
        box("leg", sx - 0.04, -0.22, 0, sx + 0.04, 0.22, 0.3, steel())
    for k in range(4):
        x = -1.16 + k * 0.775
        soft_box("seat", x - 0.34, -0.25, 0.36, x + 0.34, 0.29, 0.46, main(), 0.04)
        soft_box("back", x - 0.34, -0.29, 0.46, x + 0.34, -0.19, 0.8, main(), 0.04)

def build_desk_lamp():
    """A small accent (teal) dome lamp whose foot rests on a 0.78-high desk top (it is placed on the floor plan)."""
    h = 0.78
    cylinder("foot", 0, 0, h, h + 0.02, 0.08, accent(), segments=12)
    beam("stem", (0, 0, h + 0.02), (0.03, 0, h + 0.32), 0.018, steel())
    cone("shade", 0.03, 0, h + 0.24, h + 0.38, 0.12, 0.04, accent(), segments=16)
    sphere("bulb", 0.03, 0, h + 0.25, 0.03, glow_warm())

def build_wall_first_aid_sign():
    """A white square plate 0.7 x 0.7 with an accent2 (coral red) cross, facing +y."""
    box("plate", -0.35, -0.03, 0, 0.35, 0.01, 0.7, white())
    box("cross_v", -0.08, 0.01, 0.12, 0.08, 0.02, 0.58, accent2())
    box("cross_h", -0.23, 0.01, 0.27, 0.23, 0.02, 0.43, accent2())

def build_wall_cabinet():
    """A white three-door glass medicine cabinet 3.7 x 0.35 x 0.9 with bottles, facing +y."""
    box("carcass", -1.85, -0.35, 0, 1.85, -0.31, 0.9, white())
    box("top", -1.85, -0.35, 0.86, 1.85, 0.0, 0.9, white())
    box("bottom", -1.85, -0.35, 0, 1.85, 0.0, 0.04, white())
    box("shelf", -1.85, -0.35, 0.44, 1.85, 0.0, 0.47, white())
    for sx in (-1.85, -0.62, 0.62, 1.85):
        box("stile", sx - 0.02, -0.35, 0, sx + 0.02, 0.0, 0.9, white())
    rng = random.Random(5)
    bottle = (glow_cyan, glow_amber, glow_red)
    for k in range(18):
        x = -1.7 + k * 0.2
        h = 0.04 if k % 2 else 0.47
        cylinder("bottle", x, -0.17, h, h + 0.18 + rng.random() * 0.1, 0.045, bottle[k % 3](), segments=8)
    box("glass", -1.83, -0.01, 0.04, 1.83, 0.0, 0.86, glass())

PROPS.update({
    "trading-desk": build_trading_desk,
    "desk-corner": build_desk_corner,
    "brass-bull": build_brass_bull,
    "wall-ticker-tape": build_wall_ticker_tape,
    "wall-vault-door": build_wall_vault_door,
    "battle-desk": build_battle_desk,
    "gaming-chair": build_gaming_chair,
    "foosball-table": build_foosball_table,
    "vr-pad": build_vr_pad,
    "neon-gamepad": build_neon_gamepad,
    "neon-star": build_neon_star,
    "neon-heart": build_neon_heart,
    "neon-play": build_neon_play,
    "neon-bolt": build_neon_bolt,
    "clinic-desk": build_clinic_desk,
    "lab-bench": build_lab_bench,
    "partition-panel": build_partition_panel,
    "exam-bed": build_exam_bed,
    "curtain": build_curtain,
    "iv-stand": build_iv_stand,
    "sink-counter": build_sink_counter,
    "pharmacy-shelf": build_pharmacy_shelf,
    "filing-cabinet": build_filing_cabinet,
    "nurses-counter": build_nurses_counter,
    "counter-ledge": build_counter_ledge,
    "waiting-bench": build_waiting_bench,
    "desk-lamp": build_desk_lamp,
    "wall-first-aid-sign": build_wall_first_aid_sign,
    "wall-cabinet": build_wall_cabinet,
})

# --- Floors redesign 2, PR C: Marketing, Paid Media and Support ---

def build_stage():
    """Low dark-purple pitch platform 6.0 x 2.0 x 0.30 under the big screen, using rug + accent top edge."""
    box("deck", -3.0, -1.0, 0, 3.0, 0.86, 0.27, rug())
    box("trim", -3.0, -1.0, 0.27, 3.0, 0.86, 0.30, accent())
    box("step", -2.8, 0.86, 0, 2.8, 1.0, 0.15, rug())

def build_mic_stand():
    """Black boom mic stand 0.28 x 0.28 x 1.5 with round base and mic capsule."""
    cylinder("base", 0, 0, 0, 0.03, 0.14, black_matte(), segments=14)
    beam("pole", (0, 0, 0.03), (0, 0, 1.32), 0.018, black_matte())
    beam("boom", (0, -0.06, 1.28), (0, 0.12, 1.46), 0.014, black_matte())
    sphere("mic", 0, 0.13, 1.48, 0.035, steel())

def build_photo_sweep():
    """Flat pink (accent2) paper floor sweep 2.7 x 2.3 x 0.02 under the backdrop."""
    box("sheet", -1.35, -1.15, 0, 1.35, 1.15, 0.02, accent2())
    box("cove", -1.35, -1.15, 0.02, 1.35, -1.05, 0.08, accent2())

def build_softbox():
    """Black softbox head with warm glowing front face on a thin black stand, 0.70 x 0.30 x 1.80, facing +y."""
    cylinder("base", 0, 0, 0, 0.03, 0.15, black_matte(), segments=14)
    beam("pole", (0, 0, 0.03), (0, 0, 1.35), 0.02, black_matte())
    box("hood", -0.35, -0.15, 1.32, 0.35, 0.12, 1.80, black_matte())
    box("diffuser", -0.31, 0.12, 1.36, 0.31, 0.15, 1.76, glow_warm())

def build_camera_tripod():
    """Black tripod with small box camera 0.28 x 0.34 x 1.30, lens facing +y."""
    for a in (math.pi / 2, math.pi / 2 + 2 * math.pi / 3, math.pi / 2 + 4 * math.pi / 3):
        beam("leg", (0.14 * math.cos(a), 0.14 * math.sin(a), 0), (0, 0, 1.08), 0.018, black_matte())
    cylinder("head", 0, 0, 1.05, 1.12, 0.045, dark(), segments=10)
    soft_box("body", -0.10, -0.10, 1.12, 0.10, 0.08, 1.28, black_matte(), 0.02)
    beam("lens", (0, 0.08, 1.20), (0, 0.18, 1.20), 0.055, dark())
    beam("ring", (0, 0.16, 1.20), (0, 0.19, 1.20), 0.058, steel())

def build_prop_stand():
    """Small grey post on a round dark base, 0.40 x 0.40 x 0.60."""
    cylinder("base", 0, 0, 0, 0.04, 0.18, dark(), segments=14)
    cylinder("post", 0, 0, 0.04, 0.56, 0.035, steel_grey(), segments=10)
    cylinder("cap", 0, 0, 0.56, 0.60, 0.12, steel_grey(), segments=14)

def build_brainstorm_board():
    """Whiteboard 3.2 x 0.18 x 1.7 on two legs with pastel sticky notes on the +y front."""
    for sx in (-1.45, 1.45):
        box("foot", sx - 0.04, -0.09, 0, sx + 0.04, 0.09, 0.05, steel())
        box("leg", sx - 0.03, -0.03, 0.05, sx + 0.03, 0.03, 1.65, steel())
    box("frame", -1.60, -0.04, 0.45, 1.60, 0.04, 1.70, steel())
    box("board", -1.54, 0.04, 0.51, 1.54, 0.05, 1.64, white())
    box("tray", -1.2, 0.04, 0.45, 1.2, 0.09, 0.49, steel())
    rng = random.Random(17)
    note_mats = (accent, accent2, lambda: book(1), lambda: book(2), lambda: book(3), lambda: book(5))
    for r in range(4):
        for c in range(10):
            x = -1.35 + c * 0.29 + (rng.random() - 0.5) * 0.05
            h = 0.66 + r * 0.25 + (rng.random() - 0.5) * 0.04
            box("note", x - 0.08, 0.05, h - 0.07, x + 0.08, 0.06, h + 0.07, note_mats[(r * 10 + c) % len(note_mats)]())

def build_pouf():
    """Rounded stacked cushion pouf 0.84 x 0.84 x 0.60 on `main` (tinted per seat)."""
    ellipsoid("bottom", 0, 0, 0.20, 0.42, 0.42, 0.20, main())
    ellipsoid("top", 0, 0, 0.44, 0.36, 0.36, 0.16, main())

def build_wall_backdrop():
    """Pink (accent2) paper roll hanging from a grey roller bar, 2.7 x 0.1 x 2.2, facing +y."""
    for sx in (-1.35, 1.35):
        box("bracket", sx - 0.03, -0.04, 2.08, sx + 0.03, 0.05, 2.20, steel_grey())
    beam("roller", (-1.36, 0.01, 2.15), (1.36, 0.01, 2.15), 0.045, steel_grey())
    box("paper", -1.30, 0.0, 0.0, 1.30, 0.02, 2.14, accent2())

def build_neon_arrow():
    """Gold trend-arrow neon rising left to right."""
    _neon([(-0.42, 0.24), (-0.12, 0.52), (0.06, 0.38), (0.40, 0.78)], "#facc15", False, "arrow")
    _neon([(0.20, 0.78), (0.40, 0.78), (0.40, 0.58)], "#facc15", False, "arrow_head")

def build_console_desk():
    """One 1.92 x 0.92 x 0.80 dark control console, chair side +y: flat top, amber (accent) front strip,
    two lit-able monitors."""
    soft_box("top", -0.96, -0.46, 0.72, 0.96, 0.46, 0.78, black_matte(), 0.02)
    box("front_strip", -0.96, 0.46, 0.73, 0.96, 0.48, 0.77, accent())
    for sx in (-0.88, 0.88):
        box("leg", sx - 0.05, -0.42, 0, sx + 0.05, 0.42, 0.72, black_matte())
    box("modesty", -0.84, -0.42, 0.10, 0.84, -0.36, 0.72, dark())
    for x in (-0.7, 0.1):
        desk_monitor(x)
    keyboard(-0.3, 0.14, 0.78)

def build_console_end():
    """Dark end panel 0.40 x 0.92 x 0.80 closing a row of consoles, with accent edge strip."""
    soft_box("body", -0.20, -0.46, 0, 0.20, 0.46, 0.78, black_matte(), 0.02)
    box("edge", -0.20, 0.46, 0.72, 0.20, 0.48, 0.77, accent())
    box("side_trim", -0.21, -0.42, 0.10, -0.19, 0.42, 0.72, dark())

def build_broadcast_desk():
    """Dark studio counter 2.00 x 0.70 x 0.95 with a broadcast mic and small desk lamp, facing +y."""
    soft_box("body", -1.0, -0.35, 0, 1.0, 0.35, 0.88, black_matte(), 0.02)
    soft_box("top", -1.02, -0.36, 0.88, 1.02, 0.36, 0.95, dark(), 0.02)
    box("trim", -0.98, 0.35, 0.80, 0.98, 0.365, 0.85, accent())
    cylinder("mic_base", -0.25, 0.0, 0.95, 0.98, 0.06, black_matte(), segments=12)
    beam("mic_arm", (-0.25, 0.0, 0.98), (-0.20, -0.05, 1.24), 0.016, steel())
    sphere("mic_head", -0.19, -0.06, 1.27, 0.038, black_matte())
    cylinder("lamp_foot", 0.60, -0.12, 0.95, 0.98, 0.07, dark(), segments=12)
    beam("lamp_stem", (0.60, -0.12, 0.98), (0.56, -0.08, 1.28), 0.016, steel())
    cone("lamp_shade", 0.56, -0.08, 1.20, 1.32, 0.10, 0.04, dark(), segments=12)
    sphere("lamp_bulb", 0.56, -0.08, 1.21, 0.028, glow_warm())

def build_vending_fridge():
    """Tall dark-brown cabinet 0.84 x 0.77 x 1.70 with amber backlit glass front and drinks inside."""
    soft_box("body", -0.42, -0.385, 0, 0.42, 0.385, 1.70, wood_dark(), 0.03)
    box("door_glow", -0.35, 0.385, 0.16, 0.35, 0.40, 1.56, glow_amber())
    box("trim", -0.37, 0.38, 1.56, 0.37, 0.405, 1.62, accent())
    for r in range(4):
        h = 0.28 + r * 0.32
        for c in range(4):
            cylinder("bottle", -0.24 + c * 0.16, 0.32, h, h + 0.20, 0.04, book(r * 4 + c), segments=8)
    box("handle", 0.31, 0.40, 0.65, 0.34, 0.44, 1.15, steel())

def build_light_box():
    """Freestanding street-size ad panel 1.20 x 0.23 x 1.90, long axis along x, lit ad blocks on both faces."""
    box("base", -0.56, -0.115, 0, 0.56, 0.115, 0.18, black_matte())
    box("frame", -0.60, -0.09, 0.18, 0.60, 0.09, 1.90, black_matte())
    for sy in (-0.095, 0.095):
        y0, y1 = (sy - 0.01, sy) if sy < 0 else (sy, sy + 0.01)
        box("face", -0.54, y0, 0.24, 0.54, y1, 1.84, accent())
        by0, by1 = (y0 - 0.006, y0) if sy < 0 else (y1, y1 + 0.006)
        box("block_a", -0.46, by0, 1.15, 0.12, by1, 1.72, accent2())
        box("block_b", 0.18, by0, 1.00, 0.46, by1, 1.72, book(3))
        box("block_c", -0.46, by0, 0.36, 0.02, by1, 0.98, book(2))
        box("block_d", 0.08, by0, 0.36, 0.46, by1, 0.88, paper())

def build_supervisor_rail():
    """Long dark high counter 6.0 x 0.70 x 1.05 with accent front trim and one cyan monitor, facing +y."""
    soft_box("top", -3.0, -0.35, 0.98, 3.0, 0.35, 1.05, dark(), 0.02)
    box("apron", -2.92, -0.32, 0.18, 2.92, 0.26, 0.98, black_matte())
    box("trim", -2.96, 0.26, 0.88, 2.96, 0.28, 0.94, accent())
    for sx in (-2.9, -1.0, 1.0, 2.9):
        box("leg", sx - 0.04, -0.32, 0, sx + 0.04, 0.32, 0.98, black_matte())
    soft_box("monitor", -0.38, -0.24, 1.15, 0.38, -0.18, 1.60, dark(), 0.02)
    quad("screen_face", [(-0.34, -0.175, 1.19), (0.34, -0.175, 1.19), (0.34, -0.175, 1.56), (-0.34, -0.175, 1.56)],
         (0, 1, 0), screen())
    cylinder("stand", 0, -0.21, 1.05, 1.16, 0.03, dark(), segments=10)

def build_wall_foam_panel():
    """Dark acoustic foam tile grid 2.2 x 0.1 x 1.45, facing +y."""
    box("backing", -1.10, -0.04, 0, 1.10, 0.01, 1.45, black_matte())
    for r in range(4):
        for c in range(6):
            x0 = -1.04 + c * 0.35
            h0 = 0.05 + r * 0.35
            mat = dark() if (r + c) % 2 == 0 else black_matte()
            box("tile", x0, 0.01, h0, x0 + 0.31, 0.05, h0 + 0.31, mat)

def build_wall_on_air_sign():
    """Glowing red ON AIR bar 0.9 x 0.16 x 0.3, facing +y; stands proud of wall-foam-panel."""
    box("casing", -0.45, -0.04, 0, 0.45, 0.09, 0.30, black_matte())
    box("bezel", -0.43, 0.09, 0.02, 0.43, 0.105, 0.28, accent2())
    box("glow_bar", -0.38, 0.105, 0.06, 0.38, 0.12, 0.24, glow_red())

def build_cubicle_panel():
    """One tile of felt cubicle partition 1.0 x 0.05 x 1.30 (app stretches along its long side);
    felt in rug, top cap in panel_grey."""
    box("felt", -0.50, -0.025, 0, 0.50, 0.025, 1.25, rug())
    box("cap", -0.50, -0.03, 1.25, 0.50, 0.03, 1.30, panel_grey())

def build_status_light():
    """Small post with a glowing green beacon dot, 0.12 x 0.12 x 1.40."""
    cylinder("base", 0, 0, 0, 0.03, 0.055, dark(), segments=10)
    cylinder("post", 0, 0, 0.03, 1.30, 0.022, dark(), segments=10)
    sphere("beacon", 0, 0, 1.35, 0.055, glow_green())

def build_quiet_booth():
    """Closed acoustic pod 1.02 x 1.10 x 1.90, open front +y: felt sides (rug), dark flat roof,
    warm under-roof light, accent2 seat inside."""
    box("back", -0.51, -0.55, 0, 0.51, -0.47, 1.82, rug())
    for sx in (-0.47, 0.47):
        box("side", sx - 0.04, -0.55, 0, sx + 0.04, 0.55, 1.82, rug())
    box("roof", -0.52, -0.56, 1.82, 0.52, 0.56, 1.90, black_matte())
    box("light_strip", -0.40, 0.42, 1.79, 0.40, 0.50, 1.82, glow_warm())
    soft_box("seat", -0.42, -0.46, 0.36, 0.42, 0.05, 0.48, accent2(), 0.04)
    box("seat_base", -0.40, -0.46, 0, 0.40, 0.0, 0.36, dark())
    box("shelf", -0.42, 0.12, 0.72, 0.42, 0.36, 0.76, wood())

def build_gong():
    """Dark wood frame 1.12 x 0.08 x 1.40 with a brass (accent) gong disc, facing +y."""
    for sx in (-0.52, 0.52):
        box("foot", sx - 0.05, -0.14, 0, sx + 0.05, 0.14, 0.05, wood_dark())
        box("post", sx - 0.04, -0.04, 0.05, sx + 0.04, 0.04, 1.34, wood_dark())
    box("top_bar", -0.60, -0.045, 1.32, 0.60, 0.045, 1.40, wood_dark())
    for sx in (-0.18, 0.18):
        beam("cord", (sx, 0, 1.32), (sx, 0, 1.06), 0.012, steel())
    vdisc("disc", 0, 0.74, -0.025, 0.025, 0.36, accent(), segments=28)
    vdisc("boss", 0, 0.74, 0.025, 0.05, 0.10, accent(), segments=16)

def build_help_bar():
    """Long walk-up help counter 4.40 x 0.87 x 1.05, facing +y: accent2 front panel, yellow accent sign,
    light grey top, monitor, tiny plant and bell."""
    box("front", -2.20, -0.435, 0, 2.20, 0.435, 0.98, accent2())
    soft_box("top", -2.22, -0.45, 0.98, 2.22, 0.45, 1.05, panel_grey(), 0.02)
    box("sign", -0.55, 0.435, 0.55, 0.55, 0.455, 0.82, accent())
    soft_box("monitor", -1.40, -0.25, 1.14, -0.76, -0.18, 1.56, dark(), 0.02)
    quad("screen_face", [(-1.35, -0.175, 1.18), (-0.81, -0.175, 1.18), (-0.81, -0.175, 1.52), (-1.35, -0.175, 1.52)],
         (0, 1, 0), screen())
    cylinder("stand", -1.08, -0.21, 1.05, 1.15, 0.03, dark(), segments=10)
    small_plant(1.55, 0.05, 1.05, 0.65)
    cylinder("bell_base", 0.55, 0.15, 1.05, 1.07, 0.07, dark(), segments=12)
    sphere("bell_dome", 0.55, 0.15, 1.08, 0.06, accent())

PROPS.update({
    "stage": build_stage,
    "mic-stand": build_mic_stand,
    "photo-sweep": build_photo_sweep,
    "softbox": build_softbox,
    "camera-tripod": build_camera_tripod,
    "prop-stand": build_prop_stand,
    "brainstorm-board": build_brainstorm_board,
    "pouf": build_pouf,
    "wall-backdrop": build_wall_backdrop,
    "neon-arrow": build_neon_arrow,
    "console-desk": build_console_desk,
    "console-end": build_console_end,
    "broadcast-desk": build_broadcast_desk,
    "vending-fridge": build_vending_fridge,
    "light-box": build_light_box,
    "supervisor-rail": build_supervisor_rail,
    "wall-foam-panel": build_wall_foam_panel,
    "wall-on-air-sign": build_wall_on_air_sign,
    "cubicle-panel": build_cubicle_panel,
    "status-light": build_status_light,
    "quiet-booth": build_quiet_booth,
    "gong": build_gong,
    "help-bar": build_help_bar,
})

def main_build():
    out = out_dir()
    only = os.environ.get("INTERIOR_ONLY", "")
    for name, build in PROPS.items():
        if only and name not in only.split(","):
            continue
        reset()
        build()
        export(os.path.join(out, f"interior-{name}.glb"))

if __name__ == "__main__":
    main_build()
