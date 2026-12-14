"""
Builds the Garden stack tower modules (spec 2026-12-14) and writes them to the output directory:

- storey.glb: one storey: warm slate walls set in from the outline, a ribbon of glass bays, the plain east name panel,
  and on top the cream-edged slab at the full outline with its planter trough and hanging plants;
- lobby.glb: the ground floor: glass set back under the slab on cream pillars, the doors, planters and a bench;
- roof.glb: what stands on the top storey's slab: the helipad and helicopter, the bolt sign, a lawn, a planter and
  the air conditioning.

Each model's origin is the storey's north-west corner at floor level. See common.py for the coordinates.
"""
import math
import os
import random
import sys

import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (  # noqa: E402
    DIMS, beam, box, cut, cylinder, export, glow_warm, material, mesh_object, out_dir, quad, reset, rounded_box,
    sphere, tile,
)

W, H, D = DIMS["storey"]["w"], DIMS["storey"]["h"], DIMS["storey"]["d"]
BAY = DIMS["bay"]
LOBBY = DIMS["lobby"]
GARDEN = DIMS["garden"]
INSET, SLAB_H, SETBACK = GARDEN["wallInset"], GARDEN["slabH"], GARDEN["lobbySetback"]
PANEL = GARDEN["namePanel"]
WALL_TOP = H - SLAB_H
SILL, TOP = GARDEN["ribbon"]["sill"], GARDEN["ribbon"]["top"]

RECESS_DEPTH = 0.4
FRAME = 0.06
GLASS_PROUD = 0.005
DOOR_H, DOOR_SILL = 2.4, 0.02
TROUGH_W, TROUGH_H = 0.3, 0.1  # the planter trough round the slab's top edge
PILLAR = 0.4
PLANTER_H = 0.5


def wall():
    return material("wall", "#6a6584", roughness=0.85)  # warm slate, lit by the sunset


def trim():
    return material("trim", "#eadfc8", roughness=0.7)  # the app lights it while the storey is hovered


def slab_top():
    return material("slab_top", "#9a95a8", roughness=0.9)


def trough():
    return material("trough", "#7a7590", roughness=0.9)


def glass():
    return material("glass", "#1e2a4a", alpha=0.35, roughness=0.1)


def frame():
    return material("frame", "#1f2036", roughness=0.5)


def recess():
    return material("recess", "#1a1830", roughness=0.9)


# The board draws its greens flat; at dusk they would read almost black, so they glow faintly in their own colour.
def plants():
    return material("plants", "#437545", emission="#437545", strength=0.6, roughness=0.9)


def plants_dark():
    return material("plants_dark", "#2b4832", emission="#365c3e", strength=0.5, roughness=0.9)


def pillar():
    return material("pillar", "#cfc5b7", roughness=0.8)


def wood():
    return material("wood", "#8a6a4a", roughness=0.8)


def shrub():
    return material("shrub", "#4f8a4a", roughness=0.9)


def planter():
    return material("planter", "#57536b", roughness=0.8)


def metal():
    return material("metal", "#9d99b3", roughness=0.4, metallic=0.4)


def unit():
    return material("ac_unit", "#dcd8e6", roughness=0.6)


def fan():
    return material("fan", "#1c1a2e", roughness=0.7)


def helipad():
    return material("helipad", "#2a2b3d", roughness=0.9)


def lawn():
    return material("lawn", "#4f7a45", roughness=0.95)


def heli_body():
    return material("heli_body", "#e8e2d4", roughness=0.5)


# Faces, named by the way they face. `u` runs along a face from its west end (south, north) or north end (east, west);
# `o` is out from the face, negative into the wall. `inset` is how far the face stands in from the storey's outline.
OUTWARD = {"south": (0, 1, 0), "north": (0, -1, 0), "east": (1, 0, 0), "west": (-1, 0, 0)}
LENGTH = {"south": W, "north": W, "east": D, "west": D}


def on_face(face, u, o, inset=0.0):
    return {"south": (u, D - inset + o), "north": (u, inset - o), "east": (W - inset + o, u), "west": (inset - o, u)}[face]


def face_box(name, face, u0, u1, h0, h1, o0, o1, mat, inset=0.0):
    (xa, ya), (xb, yb) = on_face(face, u0, o0, inset), on_face(face, u1, o1, inset)
    return box(name, min(xa, xb), min(ya, yb), h0, max(xa, xb), max(ya, yb), h1, mat)


def face_quad(name, face, u0, u1, h0, h1, o, mat, inset=0.0):
    (xa, ya), (xb, yb) = on_face(face, u0, o, inset), on_face(face, u1, o, inset)
    return quad(name, [(xa, ya, h0), (xb, yb, h0), (xb, yb, h1), (xa, ya, h1)], OUTWARD[face], mat)


def bay_centres(face):
    """Bays spread evenly along each face; the east face's south end is the name panel."""
    s = BAY["southNorth"] if face in ("south", "north") else BAY["east"] if face == "east" else BAY["eastWest"]
    return [s["first"] + s["pitch"] * k for k in range(s["count"])]


def doors(u0, u1, inset):
    """Double glass doors filling the lobby's middle south bay, down to the floor."""
    face_quad("door_glass", "south", u0, u1, DOOR_SILL, DOOR_H, 0, glass(), inset)
    for a, b, h0, h1 in ((u0, u0 + FRAME, DOOR_SILL, DOOR_H), (u1 - FRAME, u1, DOOR_SILL, DOOR_H),
                         (u0, u1, DOOR_H - FRAME, DOOR_H)):
        face_box("door_frame", "south", a, b, h0, h1, -0.08, 0.02, frame(), inset)
    mid = (u0 + u1) / 2
    face_box("door_mullion", "south", mid - FRAME / 2, mid + FRAME / 2, DOOR_SILL, DOOR_H - FRAME, -0.08, 0.02, frame(),
             inset)
    for u in (mid - 0.18, mid + 0.18):
        face_box("door_handle", "south", u - 0.025, u + 0.025, 0.9, 1.5, 0.01, 0.06, metal(), inset)


def slab():
    """The cream-edged slab at the full outline, its top inside the planter trough."""
    trough_top = H - 0.02
    box("slab_edge", 0, 0, WALL_TOP, W, D, H - TROUGH_H - 0.02, trim())
    box("slab_top", TROUGH_W, TROUGH_W, H - TROUGH_H - 0.02, W - TROUGH_W, D - TROUGH_W, H, slab_top())
    t = TROUGH_W
    for x0, y0, x1, y1 in ((0, 0, W, t), (0, D - t, W, D), (0, t, t, D - t), (W - t, t, W, D - t)):
        box("trough", x0, y0, H - TROUGH_H - 0.02, x1, y1, trough_top, trough())


def _add(bm, make, at, scale=(1, 1, 1), tilt=(0.0, 0.0)):
    """Adds one primitive to `bm`: `make(bm, matrix)` built at app point `at`, scaled, then tilted (radians about the
    app x and y axes)."""
    m = (Matrix.Translation(tile(*at)) @ Matrix.Rotation(tilt[0], 4, "X") @ Matrix.Rotation(-tilt[1], 4, "Y")
         @ Matrix.Diagonal((*scale, 1)))
    make(bm, m)


def _blob(radius):
    return lambda bm, m: bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius, matrix=m)


def hanging_plants(seed):
    """
    Trailing plants in clumps along the slab's top edge, spaced irregularly but fixed by `seed`: a leafy tuft in the
    trough and two to four drapes hanging over the slab's edge, 0.4 to 1.2 long (shorter over the east name panel, so
    they never reach the name). Each drape is a long leaf mass with a smaller one at its tip. They stay inside the
    outline (at most 0.05 past it). Merged into two meshes, light and dark green.
    """
    rnd = random.Random(seed)
    light, dark = bmesh.new(), bmesh.new()
    top = H - 0.04
    for face in ("south", "east", "north", "west"):
        along = (1, 0, 0) if face in ("south", "north") else (0, 1, 0)
        u = 0.25 + rnd.uniform(0, 0.3)
        while u < LENGTH[face] - 0.25:
            over_panel = face == "east" and u > PANEL["from"] - 0.4
            x, y = on_face(face, u, -0.15)
            w = rnd.uniform(0.22, 0.34)
            # The tuft sits down in the trough, its crown level with the storey's top.
            _add(light, _blob(1.0), (x, y, H - 0.11), scale=(w if along[0] else 0.16, w if along[1] else 0.16, 0.1))
            for k in range(rnd.choice((2, 3, 3))):
                length = rnd.uniform(0.3, 0.5) if over_panel else rnd.uniform(0.4, 1.2)
                half_w = rnd.uniform(0.08, 0.13)
                # Kept on the face: never past either end.
                du = min(max(u + rnd.uniform(-0.25, 0.25), half_w + 0.05), LENGTH[face] - half_w - 0.05) - u
                dx, dy = on_face(face, u + du, -0.06)
                bm = dark if k % 2 == 0 else light
                scale = (half_w if along[0] else 0.1, half_w if along[1] else 0.1, length * 0.42)
                _add(bm, _blob(1.0), (dx, dy, top - length * 0.42), scale=scale)
                tx, ty = on_face(face, u + du, -0.06)
                tip = (half_w * 0.7 if along[0] else 0.08, half_w * 0.7 if along[1] else 0.08, 0.12)
                _add(bm, _blob(1.0), (tx, ty, top - length + 0.1), scale=tip)
            u += rnd.uniform(0.45, 0.9)
    # Smooth everywhere: shared vertices keep the file small, and leaves have no hard edges.
    for bm in (light, dark):
        for f in bm.faces:
            f.smooth = True
    mesh_object("plants", light, plants())
    mesh_object("plants_dark", dark, plants_dark())


def bays(face, inset, lobby, walls):
    """The face's bays: glass, and behind the south and east ones a dark recess where the app hangs the picture."""
    recesses = []
    for i, centre in enumerate(bay_centres(face)):
        u0, u1 = centre - BAY["w"] / 2, centre + BAY["w"] / 2
        name = f"{face}{i}"
        if lobby and face == "south" and i == LOBBY["doorBay"]:
            recesses.append(face_box(name + "_door", face, u0, u1, DOOR_SILL, DOOR_H, -RECESS_DEPTH, 0.1, recess(), inset))
            doors(u0, u1, inset)
            continue
        # The lobby's glass runs down to the floor, lit warm below the picture.
        sill = 0.05 if lobby and face in ("south", "east") else SILL
        if face in ("south", "east"):
            recesses.append(face_box(name + "_recess", face, u0, u1, sill, TOP, -RECESS_DEPTH, 0.1, recess(), inset))
            face_quad(name + "_glass", face, u0, u1, sill, TOP, 0, glass(), inset)
            if lobby:
                face_box(name + "_glow", face, u0 + 0.05, u1 - 0.05, sill, SILL, -RECESS_DEPTH, -RECESS_DEPTH + 0.02,
                         glow_warm(), inset)
        else:
            face_quad(name + "_glass", face, u0, u1, sill, TOP, GLASS_PROUD, glass(), inset)
        # A thin ledge under each bay.
        face_box(name + "_sill", face, u0, u1, sill - 0.04, sill, -0.02, 0.06, frame(), inset)
    cut(walls, recesses)


def lobby_front():
    """Cream pillars under the slab's south and east edges, planters by the doors, a bench and downlights."""
    o = -PILLAR / 2 - 0.1  # the pillars stand just inside the slab's edge
    south = bay_centres("south")
    piers = [(south[k] + south[k + 1]) / 2 for k in (0, 2, 3, 5)]
    for u in [PILLAR / 2 + 0.1] + piers + [W - PILLAR / 2 - 0.1]:
        x, y = on_face("south", u, o)
        box("pillar", x - PILLAR / 2, y - PILLAR / 2, 0, x + PILLAR / 2, y + PILLAR / 2, WALL_TOP, pillar())
    east = bay_centres("east")
    for u in [PILLAR / 2 + 0.1, (east[1] + east[2]) / 2]:
        x, y = on_face("east", u, o)
        box("pillar", x - PILLAR / 2, y - PILLAR / 2, 0, x + PILLAR / 2, y + PILLAR / 2, WALL_TOP, pillar())
    glass_y = D - SETBACK
    for p in LOBBY["planters"]:
        x0, x1 = p["x0"], p["x1"]
        rounded_box("planter", x0, glass_y + 0.05, 0, x1, glass_y + 0.6, PLANTER_H, 0.08, planter())
        for t, r in ((0.25, 0.24), (0.5, 0.3), (0.75, 0.24)):
            sphere("shrub", x0 + t * (x1 - x0), glass_y + 0.33, PLANTER_H + 0.14, r, shrub(), squash=0.85)
    # The bench, west of the doors on the forecourt.
    bx0, bx1, by = 4.6, 6.6, glass_y + 0.55
    box("bench_seat", bx0, by - 0.2, 0.42, bx1, by + 0.2, 0.5, wood())
    for x in (bx0 + 0.15, bx1 - 0.25):
        box("bench_leg", x, by - 0.17, 0, x + 0.1, by + 0.17, 0.42, frame())
    # Warm downlights under the slab over the forecourt.
    for x in (2.5, 6.5, 15.5, 19.5):
        cylinder("downlight", x, D - 0.75, WALL_TOP - 0.03, WALL_TOP, 0.12, glow_warm(), segments=8)


def build_storey(lobby=False):
    front = SETBACK if lobby else INSET
    walls = [box("wall", INSET, INSET, 0, W - front, D - front, WALL_TOP, wall())]
    if lobby:
        # The east name panel keeps the storeys' line, so the lobby's name sits where every other name does.
        walls.append(box("wall_panel", W - SETBACK - 0.01, PANEL["from"], 0, W - INSET, D - SETBACK, WALL_TOP, wall()))
    slab()
    for face in ("south", "east", "north", "west"):
        inset = front if face in ("south", "east") else INSET
        bays(face, inset, lobby, walls)
    if lobby:
        lobby_front()
    hanging_plants(seed=11 if lobby else 7)


def annulus(name, centre, r_in, r_out, depth, mat, upright=False, segments=32):
    """A flat ring: lying on the ground at `centre` (x, y, h), `depth` tall; or `upright`, facing south, `depth` deep."""
    bm = bmesh.new()
    cx, cy, ch = centre

    def at(r, a, d):
        c, s = r * math.cos(a), r * math.sin(a)
        return tile(cx + c, cy + d, ch + s) if upright else tile(cx + c, cy + s, ch + d)
    rings = [[bm.verts.new(at(r, 2 * math.pi * k / segments, d)) for k in range(segments)]
             for r, d in ((r_out, 0), (r_in, 0), (r_in, depth), (r_out, depth))]
    for k in range(segments):
        n = (k + 1) % segments
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
            bm.faces.new((rings[a][k], rings[a][n], rings[b][n], rings[b][k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_object(name, bm, mat)


def prism(name, points, y0, y1, mat):
    """A flat shape in the x-h plane, `points` (x, h) round it, standing from y0 to y1: faces south."""
    bm = bmesh.new()
    back = [bm.verts.new(tile(x, y0, h)) for x, h in points]
    front = [bm.verts.new(tile(x, y1, h)) for x, h in points]
    bm.faces.new(back)
    bm.faces.new(list(reversed(front)))
    n = len(points)
    for k in range(n):
        bm.faces.new((back[k], back[(k + 1) % n], front[(k + 1) % n], front[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_object(name, bm, mat)


def helicopter(cx, cy):
    """A parked helicopter, nose west: cream body, dark rotor and skids."""
    rounded_box("heli_body", cx - 0.9, cy - 0.45, 0.3, cx + 0.7, cy + 0.45, 1.05, 0.3, heli_body())
    box("heli_window", cx - 0.95, cy - 0.35, 0.6, cx - 0.55, cy + 0.35, 0.95, glass())
    beam("heli_tail", (cx + 0.6, cy, 0.8), (cx + 2.3, cy, 0.95), 0.16, heli_body())
    box("heli_fin", cx + 2.15, cy - 0.04, 0.85, cx + 2.45, cy + 0.04, 1.35, heli_body())
    for y in (cy - 0.45, cy + 0.45):
        beam("heli_skid", (cx - 1.0, y, 0.06), (cx + 0.8, y, 0.06), 0.06, fan())
        for x in (cx - 0.5, cx + 0.4):
            beam("heli_strut", (x, y, 0.06), (x, y * 0.6 + cy * 0.4, 0.32), 0.05, fan())
    cylinder("heli_mast", cx - 0.1, cy, 1.05, 1.25, 0.06, fan(), segments=8)
    beam("heli_rotor", (cx - 1.9, cy - 0.3, 1.27), (cx + 1.7, cy + 0.3, 1.27), 0.06, fan())
    beam("heli_rotor", (cx - 0.4, cy - 1.8, 1.27), (cx + 0.2, cy + 1.8, 1.27), 0.06, fan())


def build_roof():
    # The helipad: dark disc, cream ring and an H, warm lights round it.
    cx, cy, r = 16, 10, 2.5
    cylinder("helipad", cx, cy, 0, 0.05, r, helipad(), segments=32)
    annulus("helipad_ring", (cx, cy, 0.05), 2.0, 2.2, 0.01, trim())
    for x0, x1, y0, y1 in ((-0.6, -0.4, -0.7, 0.7), (0.4, 0.6, -0.7, 0.7), (-0.4, 0.4, -0.08, 0.08)):
        box("helipad_h", cx + x0, cy + y0, 0.05, cx + x1, cy + y1, 0.06, trim())
    for k in range(8):
        a = 2 * math.pi * k / 8
        cylinder("helipad_light", cx + 2.35 * math.cos(a), cy + 2.35 * math.sin(a), 0, 0.1, 0.07, glow_warm(), segments=6)
    helicopter(cx, cy)

    # The bolt sign: a glowing ring with the bolt inside, on two posts, facing south.
    sx, sy, sh = 6, 4, 2.15
    for x in (sx - 0.55, sx + 0.55):
        cylinder("sign_post", x, sy, 0, sh - 0.6, 0.06, frame(), segments=8)
    annulus("sign_ring", (sx, sy - 0.04, sh), 0.65, 0.8, 0.08, glow_warm(), upright=True)
    bolt = [(0.12, 0.5), (-0.22, -0.02), (0.0, -0.02), (-0.12, -0.5), (0.22, 0.04), (0.0, 0.04)]
    prism("sign_bolt", [(sx + x, sh + h) for x, h in bolt], sy - 0.04, sy + 0.04, glow_warm())

    # The garden: a lawn along the north edge with two small trees.
    box("lawn", 8, 0.8, 0, 14, 3.8, 0.08, lawn())
    for x in (9.5, 12.5):
        cylinder("tree_trunk", x, 2.3, 0.08, 0.7, 0.07, wood(), segments=6)
        sphere("tree_crown", x, 2.3, 1.1, 0.55, shrub(), squash=1.1)

    # A planter of three shrubs on the west side.
    rounded_box("roof_planter", 2, 6.6, 0, 5, 7.4, 0.45, 0.06, planter())
    for x, r in ((2.6, 0.32), (3.5, 0.38), (4.4, 0.32)):
        sphere("shrub", x, 7, 0.55, r, shrub(), squash=0.85)

    # Air-conditioning units with dark fan discs, on the east side.
    for x, y in ((19, 3), (20.5, 4.5)):
        unit_top = 0.8
        rounded_box("ac", x - 0.6, y - 0.6, 0, x + 0.6, y + 0.6, unit_top, 0.08, unit())
        cylinder("ac_fan", x, y, unit_top, unit_top + 0.03, 0.45, fan())
        cylinder("ac_hub", x, y, unit_top + 0.03, unit_top + 0.06, 0.09, unit())


def main():
    out = out_dir()
    reset()
    build_storey()
    export(os.path.join(out, "storey.glb"))
    reset()
    build_storey(lobby=True)
    export(os.path.join(out, "lobby.glb"))
    reset()
    build_roof()
    export(os.path.join(out, "roof.glb"))


main()
