"""
Builds the tower modules (spec 3, section 3) and writes them to the output directory:

- storey.glb: one storey, a rounded wall shell with its band and glass bays;
- lobby.glb: the storey with entrance doors, a canopy, wall lights and planters;
- roof.glb: the roof slab, its rim and the roof plant.

Each model's origin is the storey's north-west corner at floor level. See common.py for the coordinates.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (  # noqa: E402
    DIMS, beam, box, cut, cylinder, export, material, out_dir, pyramid, quad, reset, rounded_box, rounded_ring, sphere,
)

W, H, D = DIMS["storey"]["w"], DIMS["storey"]["h"], DIMS["storey"]["d"]
R = DIMS["cornerR"]
BAND_H, BAND_PROUD = DIMS["bandH"], DIMS["bandProud"]
BAY = DIMS["bay"]
LOBBY = DIMS["lobby"]
ROOF_TOP = DIMS["roofModuleH"]

RECESS_DEPTH = 0.4
FRAME = 0.06  # the frame's bar width
FRAME_IN, FRAME_OUT = 0.08, 0.02  # how far the frame reaches into the bay and stands proud of the face
GLASS_PROUD = 0.005  # north and west glass sits just off the wall, which has no recess behind it
DOOR_H, DOOR_SILL = 2.4, 0.02
CANOPY_T = 0.15
WALL_LIGHTS_X, WALL_LIGHT_H = (9.4, 12.6), 2.0
PLANTER_H = 0.5
SLAB_H, RIM_H, RIM_T = 0.4, 0.3, 0.2


def wall():
    return material("wall", "#cfc9de", roughness=0.8)


def band():
    return material("band", "#8b5cf6")  # the app recolours and lights it per department


def glass():
    return material("glass", "#1e2a4a", alpha=0.35, roughness=0.1)


def frame():
    return material("frame", "#2a2840", roughness=0.5)


def recess():
    return material("recess", "#1a1830", roughness=0.9)


def glow_warm():
    return material("glow_warm", "#ffc27a", emission="#ffc27a", strength=4)


def rooftop():
    return material("rooftop", "#b9b3cc", roughness=0.9)


def skylight_glass():
    return material("skylight_glass", "#ffd9a0", emission="#ffd9a0", strength=3)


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


# Faces, named by the way they face. `u` runs along a face from its west end (south, north) or north end (east, west);
# `o` is out from the face, negative into the wall.
OUTWARD = {"south": (0, 1, 0), "north": (0, -1, 0), "east": (1, 0, 0), "west": (-1, 0, 0)}


def on_face(face, u, o):
    return {"south": (u, D + o), "north": (u, -o), "east": (W + o, u), "west": (-o, u)}[face]


def face_box(name, face, u0, u1, h0, h1, o0, o1, mat):
    (xa, ya), (xb, yb) = on_face(face, u0, o0), on_face(face, u1, o1)
    return box(name, min(xa, xb), min(ya, yb), h0, max(xa, xb), max(ya, yb), h1, mat)


def face_quad(name, face, u0, u1, h0, h1, o, mat):
    (xa, ya), (xb, yb) = on_face(face, u0, o), on_face(face, u1, o)
    return quad(name, [(xa, ya, h0), (xb, yb, h0), (xb, yb, h1), (xa, ya, h1)], OUTWARD[face], mat)


def bay_centres(face):
    """P1: bays spread evenly along each face."""
    s = BAY["southNorth"] if face in ("south", "north") else BAY["eastWest"]
    return [s["first"] + s["pitch"] * k for k in range(s["count"])]


def window_frame(name, face, u0, u1, h0, h1):
    face_box(name + "_l", face, u0, u0 + FRAME, h0, h1, -FRAME_IN, FRAME_OUT, frame())
    face_box(name + "_r", face, u1 - FRAME, u1, h0, h1, -FRAME_IN, FRAME_OUT, frame())
    face_box(name + "_t", face, u0 + FRAME, u1 - FRAME, h1 - FRAME, h1, -FRAME_IN, FRAME_OUT, frame())
    face_box(name + "_b", face, u0 + FRAME, u1 - FRAME, h0, h0 + FRAME, -FRAME_IN, FRAME_OUT, frame())


def doors(u0, u1):
    """P2: double glass doors filling the lobby's middle south bay."""
    face_quad("door_glass", "south", u0, u1, DOOR_SILL, DOOR_H, 0, glass())
    window_frame("door_frame", "south", u0, u1, DOOR_SILL, DOOR_H)
    mid = (u0 + u1) / 2
    face_box("door_mullion", "south", mid - FRAME / 2, mid + FRAME / 2, DOOR_SILL + FRAME, DOOR_H - FRAME,
             -FRAME_IN, FRAME_OUT, frame())
    for u in (mid - 0.18, mid + 0.18):
        face_box("door_handle", "south", u - 0.025, u + 0.025, 0.9, 1.5, 0.01, 0.06, metal())


def lobby_front(door_mid):
    c = LOBBY["canopy"]
    x0, x1 = door_mid - c["w"] / 2, door_mid + c["w"] / 2
    # The canopy's back runs 0.2 into the wall, burying its rounded back corners.
    rounded_box("canopy", x0, D - 0.2, c["h"], x1, D + c["out"], c["h"] + CANOPY_T, 0.15, frame())
    # The strip light underneath runs out to the canopy's front, so its edge shows from above.
    box("canopy_light", x0 + 0.2, D + 0.1, c["h"] - 0.08, x1 - 0.2, D + c["out"], c["h"], glow_warm())
    for x in WALL_LIGHTS_X:
        face_box("wall_light_plate", "south", x - 0.1, x + 0.1, WALL_LIGHT_H - 0.2, WALL_LIGHT_H + 0.2, 0, 0.04, frame())
        face_box("wall_light", "south", x - 0.06, x + 0.06, WALL_LIGHT_H - 0.15, WALL_LIGHT_H + 0.15, 0.04, 0.1,
                 glow_warm())
    depth = LOBBY["planterDepth"]
    for p in LOBBY["planters"]:
        x0, x1 = p["x0"], p["x1"]
        rounded_box("planter", x0, D, 0, x1, D + depth, PLANTER_H, 0.08, planter())
        for t, r in ((0.25, 0.27), (0.5, 0.33), (0.75, 0.27)):
            sphere("shrub", x0 + t * (x1 - x0), D + depth / 2, PLANTER_H + 0.15, r, shrub(), squash=0.85)


def build_storey(lobby=False):
    shell = rounded_box("wall", 0, 0, BAND_H, W, D, H, R, wall())
    slab = rounded_box("band", -BAND_PROUD, -BAND_PROUD, 0, W + BAND_PROUD, D + BAND_PROUD, BAND_H,
                       R + BAND_PROUD, band())
    sill, top = BAY["sill"], BAY["sill"] + BAY["h"]
    recesses = []
    for face in ("south", "east", "north", "west"):
        for i, centre in enumerate(bay_centres(face)):
            u0, u1 = centre - BAY["w"] / 2, centre + BAY["w"] / 2
            name = f"{face}{i}"
            if lobby and face == "south" and i == LOBBY["doorBay"]:
                # The doorway goes through the band too, down to a thin sill.
                door = face_box(name + "_recess", face, u0, u1, DOOR_SILL, DOOR_H, -RECESS_DEPTH, 0.1, recess())
                cut([shell, slab], [door])
                doors(u0, u1)
                lobby_front(centre)
                continue
            if face in ("south", "east"):
                # P3: a dark recess behind the glass, where the app hangs the window picture.
                recesses.append(face_box(name + "_recess", face, u0, u1, sill, top, -RECESS_DEPTH, 0.1, recess()))
                face_quad(name + "_glass", face, u0, u1, sill, top, 0, glass())
            else:
                face_quad(name + "_glass", face, u0, u1, sill, top, GLASS_PROUD, glass())
            window_frame(name + "_frame", face, u0, u1, sill, top)
    cut([shell], recesses)


def build_roof():
    rounded_box("roof_slab", 0, 0, 0, W, D, SLAB_H, R, rooftop())
    rim_top = SLAB_H + RIM_H
    rounded_ring("rim", 0, 0, SLAB_H, W, D, rim_top, R, RIM_T, wall())
    # The strip light wraps the rim's inner top edge: 0.06 over its top and 0.02 past its inner face.
    s = RIM_T - 0.06
    rounded_ring("rim_light", s, s, rim_top - 0.06, W - s, D - s, rim_top + 0.02, R - s, 0.08, glow_warm())

    # Skylight: a 5 x 3 glazed pyramid on a curb at (11, 7), its apex the top of the module.
    cx, cy, sw, sd, curb_top = 11, 7, 5, 3, SLAB_H + 0.2
    box("skylight_curb", cx - sw / 2, cy - sd / 2, SLAB_H, cx + sw / 2, cy + sd / 2, curb_top, frame())
    x0, y0, x1, y1 = cx - sw / 2 + 0.06, cy - sd / 2 + 0.06, cx + sw / 2 - 0.06, cy + sd / 2 - 0.06
    pyramid("skylight", x0, y0, x1, y1, curb_top, ROOF_TOP, skylight_glass())
    apex = (cx, cy, ROOF_TOP)
    starts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (cx, y0), (x1, cy), (cx, y1), (x0, cy)]
    for x, y in starts:  # hip ribs and one glazing bar down each face, stopping short of the apex
        a = (x, y, curb_top)
        b = tuple(a[i] + 0.88 * (apex[i] - a[i]) for i in range(3))
        beam("skylight_rib", a, b, 0.06, frame())

    # Air-conditioning units with dark fan discs.
    for x, y in ((16, 3.5), (18, 3.5), (17, 11)):
        unit_top = SLAB_H + 0.9
        rounded_box("ac", x - 0.7, y - 0.7, SLAB_H, x + 0.7, y + 0.7, unit_top, 0.08, unit())
        cylinder("ac_fan", x, y, unit_top, unit_top + 0.03, 0.52, fan())
        cylinder("ac_hub", x, y, unit_top + 0.03, unit_top + 0.06, 0.1, unit())

    # Vent pipes with caps.
    for x, y in ((4, 3), (6, 12)):
        cylinder("vent", x, y, SLAB_H, SLAB_H + 0.75, 0.14, metal())
        cylinder("vent_cap", x, y, SLAB_H + 0.75, SLAB_H + 0.82, 0.24, metal())

    # Planter boxes with shrubs.
    for x, y in ((3.5, 11), (14, 12.5)):
        box_top = SLAB_H + 0.4
        rounded_box("roof_planter", x - 1.25, y - 0.4, SLAB_H, x + 1.25, y + 0.4, box_top, 0.06, planter())
        for t, r in ((-0.85, 0.32), (-0.3, 0.38), (0.28, 0.34), (0.85, 0.3)):
            sphere("shrub", x + t, y, box_top + 0.12, r, shrub(), squash=0.85)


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
