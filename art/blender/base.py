"""
Builds the street's base (spec 3, section 4.1) and writes it to the output directory as base.glb: the ground as the top
of a rounded slab with dark sides, and a glowing violet strip round its top edge.

The model's origin is the world origin; its top is the ground, at height 0. See common.py for the coordinates.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import DIMS, apply_modifiers, export, material, out_dir, reset, rounded_box, rounded_ring  # noqa: E402

BASE = DIMS["base"]
X0, Y0, X1, Y1 = BASE["x"], BASE["y"], BASE["x"] + BASE["w"], BASE["y"] + BASE["h"]
R, DEPTH = BASE["r"], BASE["depth"]
SEGMENTS = 12  # the corners are big enough that the tower's 4 bevel segments would show as facets
STRIP_H, STRIP_GAP, STRIP_PROUD, STRIP_T = 0.15, 0.02, 0.03, 0.1  # the strip's top is STRIP_GAP under the ground


def grass():
    return material("grass", "#a9c8a0", roughness=0.9)


def base_side():
    return material("base_side", "#1d1b33", roughness=0.8)


def glow_edge():
    return material("glow_edge", "#8b5cf6", emission="#8b5cf6", strength=4)


def build_base():
    slab = rounded_box("base", X0, Y0, -DEPTH, X1, Y1, 0, R, base_side(), SEGMENTS)
    apply_modifiers(slab)
    mesh = slab.data
    mesh.materials.append(grass())
    for p in mesh.polygons:
        if p.normal.z > 0.99:
            p.material_index = 1
    # The strip stands STRIP_PROUD off the sides; its inner face is buried in the slab.
    p = STRIP_PROUD
    rounded_ring("glow_edge", X0 - p, Y0 - p, -STRIP_GAP - STRIP_H, X1 + p, Y1 + p, -STRIP_GAP, R + p, STRIP_T + p,
                 glow_edge(), SEGMENTS)


def main():
    out = out_dir()
    reset()
    build_base()
    export(os.path.join(out, "base.glb"))


main()
