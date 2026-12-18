"""
Builds the Island 5 models (spec 2026-12-14, sections 2, 4, 5 and 8) into the output directory:

- island-under.glb: the main island's underside, fitted to its outline. A 0.4-tile soil band with grass strands hanging
  from it where the land reaches the rim, then a faceted rock mass about 8 tiles deep at the rim, falling to stalactite
  points up to 13 down, deepest toward the front middle. Its top is just under the ground (h -0.01): the app paints the
  island's top itself.
- islet-1.glb .. islet-4.glb: the four islets, each with an irregular grass top at h 0, the soil band and strands, and
  a faceted rock cone under it. Their trees are placed by the app.
- lighthouse.glb: a white tower with two red bands, a dark railed gallery, a warm lamp room and a dark cap, about 4 tall.
- sailboat.glb: a dark hull, a mast and a white sail.

Every model is in app tiles with its origin as described (see common.py for the coordinates). Shapes are seeded, so a
rebuild gives the same models.
"""
import json
import math
import os
import random
import sys

import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import cylinder, export, material, mesh_object, out_dir, reset, tile  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUTLINE = os.path.join(HERE, "..", "..", "docs", "superpowers", "specs", "2026-12-14-island-5", "island-5-outline.json")
with open(OUTLINE, encoding="utf-8") as f:
    _data = json.load(f)
ISLAND = [tuple(p) for p in _data["island"]]
LAND = [tuple(p) for p in _data["land"]]

SOIL_H = 0.4
ROCK = ["#3c3647", "#2f2a38", "#443d4b", "#352f3c"]
WARM_ROCK = ["#4b3227", "#3e2922"]  # the top 2 tiles of rock warm to the soil browns
FRINGE = ["#35603a", "#47803f", "#62984a"]
STRAND_EVERY, STRAND_W = 0.6, 0.16

# The islets: (file, radius, seed). Their places are the app's (island.ts).
ISLETS = [("islet-1", 5.0, 11), ("islet-2", 7.5, 12), ("islet-3", 4.5, 13), ("islet-4", 6.5, 14)]


def one_material(obj):
    """
    Bakes each face's material colour into a per-corner colour and gives the object the one white material the island
    models share, so a whole model draws in one call (the app reads the colours as vertex colours).
    """
    mesh = obj.data
    colours = []
    for m in mesh.materials:
        bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        colours.append(tuple(bsdf.inputs["Base Color"].default_value))
    col = mesh.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for poly in mesh.polygons:
        c = colours[poly.material_index]
        for li in poly.loop_indices:
            col.data[li].color = c
    mesh.color_attributes.active_color = col
    mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
    mesh.materials.clear()
    mesh.materials.append(material("island_vc", "#ffffff", roughness=0.95))
    for poly in mesh.polygons:
        poly.material_index = 0
    return obj


def mats(names, prefix):
    return [material(f"{prefix}_{i}", c, roughness=0.95) for i, c in enumerate(names)]


def in_poly(poly, x, y):
    inside, j = False, len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def signed_area(poly):
    return sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1]
               for i in range(len(poly))) / 2


def outward(poly, i):
    """The outward normal (app x, y) of edge i -> i+1."""
    (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % len(poly)]
    dx, dy = x1 - x0, y1 - y0
    n = math.hypot(dx, dy) or 1
    # For a polygon wound with positive signed area in (x, y), the outward normal is (dy, -dx).
    s = 1 if signed_area(poly) > 0 else -1
    return s * dy / n, -s * dx / n


def assign(bm, faces, index):
    for f in faces:
        f.material_index = index


def rock_mass(name, ring, top_h, rim_depth, apex, apex_depth, rng, warm=True, grass_edges=None):
    """
    A faceted rock hung under `ring` (app x, y points): a soil band, then rings narrowing toward `apex` (x, y) at
    growing depth, closed by a fan to the apex at -apex_depth. Some lower verts are pulled down into stalactite points.
    `grass_edges[i]` says whether edge i is land (soil band and strands) or sea (rock to the top).
    Materials: 0 soil top, 1 soil lit, 2 soil shade, 3-6 rock, 7-8 warm rock, 9-11 fringe.
    """
    # Faces are wound so they face out from the mass: the ring runs clockwise seen from above in Blender space (app y
    # flipped), so each band quad (top i, top i+1, bottom i+1, bottom i) faces outward and down.
    if signed_area([(x, -y) for x, y in ring]) > 0:
        ring = list(reversed(ring))
        if grass_edges is not None:
            # Reversed, edge k joins old points n-1-k and n-2-k: old edge n-2-k (and the closing edge stays put).
            grass_edges = list(reversed(grass_edges[:-1])) + [grass_edges[-1]]
    bm = bmesh.new()
    n = len(ring)
    cx = sum(p[0] for p in ring) / n
    cy = sum(p[1] for p in ring) / n
    # (fraction of the way to the apex, depth below the top). As the board draws it, the rock drops almost straight
    # down from the rim to `rim_depth`, so its walls face the raised camera, then tapers to its points.
    levels = [
        (0.0, top_h),
        (0.0, top_h - SOIL_H),
        (0.03, top_h - 2.0),
        (0.08, -rim_depth * 0.6),
        (0.16, -rim_depth),
        (0.48, -(rim_depth + apex_depth) / 2),
    ]
    rings = []
    for li, (t, h) in enumerate(levels):
        row = []
        for i, (x, y) in enumerate(ring):
            ax, ay = cx + (apex[0] - cx) * t, cy + (apex[1] - cy) * t
            px, py = x + (ax - x) * t, y + (ay - y) * t
            hh = h
            if li >= 2:
                px += rng.uniform(-0.35, 0.35)
                py += rng.uniform(-0.35, 0.35)
                hh += rng.uniform(-0.6, 0.4) * (li - 1)
            if li == 5 and rng.random() < 0.25:
                hh -= rng.uniform(1.0, 3.0)  # a stalactite point
            row.append(bm.verts.new(tile(px, py, hh)))
        rings.append(row)
    tip = bm.verts.new(tile(apex[0], apex[1], -apex_depth))
    for li in range(len(rings) - 1):
        a, b = rings[li], rings[li + 1]
        for i in range(n):
            j = (i + 1) % n
            face = bm.faces.new((a[i], a[j], b[j], b[i]))
            if li == 0:
                if grass_edges is None or grass_edges[i]:
                    nx, ny = outward(ring, i)
                    face.material_index = 1 if nx + ny > 0 else 2  # lit toward the camera's south-east, else shade
                else:
                    face.material_index = 3 + (i % 4)
            elif li == 1 and warm:
                face.material_index = 7 + rng.randrange(2)
            else:
                face.material_index = 3 + rng.randrange(4)
    last = rings[-1]
    for i in range(n):
        f = bm.faces.new((last[i], last[(i + 1) % n], tip))
        f.material_index = 3 + rng.randrange(4)
    for f in bm.faces:
        f.smooth = False
    obj = mesh_object(name, bm, material("soil_top", "#563a2c", roughness=0.95))
    for m in [material("soil_lit", "#4b3227", roughness=0.95), material("soil_shade", "#3e2922", roughness=0.95),
              *mats(ROCK, "rock"), *mats(WARM_ROCK, "rock_warm")]:
        obj.data.materials.append(m)
    return one_material(obj)


def strands(name, ring, top_h, grass_edges, rng):
    """Grass strands hanging down the soil band on land edges: thin outward-facing blades, 0.8 to 3.5 long."""
    bm = bmesh.new()
    fringe = mats(FRINGE, "fringe")
    n = len(ring)
    for i in range(n):
        if grass_edges is not None and not grass_edges[i]:
            continue
        (x0, y0), (x1, y1) = ring[i], ring[(i + 1) % n]
        length = math.hypot(x1 - x0, y1 - y0)
        nx, ny = outward(ring, i)
        k = 0
        while (k + 0.5) * STRAND_EVERY < length:
            t = (k + 0.5) * STRAND_EVERY / length
            x, y = x0 + (x1 - x0) * t + nx * 0.03, y0 + (y1 - y0) * t + ny * 0.03
            tx, ty = (x1 - x0) / length * STRAND_W / 2, (y1 - y0) / length * STRAND_W / 2
            drop = rng.uniform(0.8, 3.5)
            a = bm.verts.new(tile(x - tx, y - ty, top_h))
            b = bm.verts.new(tile(x + tx, y + ty, top_h))
            c = bm.verts.new(tile(x + nx * 0.05, y + ny * 0.05, top_h - drop))
            face = bm.faces.new((a, b, c))
            face.normal_update()
            if face.normal.dot(tile(nx, ny, 0)) < 0:
                face.normal_flip()
            face.material_index = rng.randrange(3)
            k += 1
    obj = mesh_object(name, bm, fringe[0])
    for m in fringe[1:]:
        obj.data.materials.append(m)
    return one_material(obj)


def grass_edges_of(ring):
    """An edge of the main island's rim is land when the point just inside its middle is inside the shoreline."""
    out = []
    for i in range(len(ring)):
        (x0, y0), (x1, y1) = ring[i], ring[(i + 1) % len(ring)]
        nx, ny = outward(ring, i)
        mx, my = (x0 + x1) / 2 - nx * 0.3, (y0 + y1) / 2 - ny * 0.3
        out.append(in_poly(LAND, mx, my))
    return out


def build_under():
    rng = random.Random(5)
    edges = grass_edges_of(ISLAND)
    # The board's rock hangs deeper than the spec's first reading (8 at the rim, 13 at the points): 12 and 21.
    rock_mass("island_rock", ISLAND, -0.01, 12.0, (16.0, 18.0), 21.0, rng, grass_edges=edges)
    strands("island_fringe", ISLAND, -0.01, edges, rng)


def islet_ring(r, rng, n=12):
    ring = []
    for i in range(n):
        a = 2 * math.pi * i / n + rng.uniform(-0.12, 0.12)
        rr = r * rng.uniform(0.78, 1.08)
        ring.append((math.cos(a) * rr, math.sin(a) * rr * 0.85))
    return ring


def build_islet(r, seed):
    rng = random.Random(seed)
    ring = islet_ring(r, rng)
    # The grass top: a fan over the ring at h 0.
    bm = bmesh.new()
    centre = bm.verts.new(tile(0, 0, 0))
    vs = [bm.verts.new(tile(x, y, 0)) for x, y in ring]
    for i in range(len(vs)):
        f = bm.faces.new((centre, vs[i], vs[(i + 1) % len(vs)]))
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    one_material(mesh_object("islet_top", bm, material("islet_grass", "#62805f", roughness=0.9)))
    rock_mass("islet_rock", ring, 0.0, r * 0.9, (rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6)), r * 2.4, rng)
    strands("islet_fringe", ring, 0.0, None, rng)


def build_lighthouse():
    white = material("lighthouse_white", "#f3ead8", roughness=0.6)
    red = material("lighthouse_red", "#c8473d", roughness=0.6)
    dark = material("lighthouse_dark", "#2b2a38", roughness=0.7)
    lamp = material("glow_warm", "#ffc27a", emission="#ffc27a", strength=4)
    cylinder("tower", 0, 0, 0.0, 3.0, 0.45, white, segments=12)
    cylinder("band_low", 0, 0, 0.9, 1.3, 0.47, red, segments=12)
    cylinder("band_high", 0, 0, 2.0, 2.4, 0.47, red, segments=12)
    cylinder("gallery", 0, 0, 3.0, 3.1, 0.62, dark, segments=12)
    cylinder("rail", 0, 0, 3.1, 3.3, 0.6, dark, segments=12)
    cylinder("lamp_room", 0, 0, 3.1, 3.6, 0.32, lamp, segments=10)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.42, radius2=0.0, depth=0.45)
    bmesh.ops.translate(bm, verts=bm.verts, vec=tile(0, 0, 3.6 + 0.225))
    mesh_object("cap", bm, dark)


def build_sailboat():
    hull = material("boat_hull", "#2b2f3a", roughness=0.7)
    sail = material("boat_sail", "#f6f1e6", roughness=0.8)
    bm = bmesh.new()
    # A tapered hull: a deck outline at h 0.25 and a narrower keel line at h -0.1; the bow points along +x.
    deck = [(-0.7, -0.25), (0.45, -0.25), (0.8, 0.0), (0.45, 0.25), (-0.7, 0.25)]
    keel = [(-0.55, -0.1), (0.35, -0.1), (0.6, 0.0), (0.35, 0.1), (-0.55, 0.1)]
    top = [bm.verts.new(tile(x, y, 0.25)) for x, y in deck]
    bot = [bm.verts.new(tile(x, y, -0.1)) for x, y in keel]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for i in range(len(top)):
        j = (i + 1) % len(top)
        bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_object("hull", bm, hull)
    cylinder("mast", 0.05, 0, 0.25, 2.0, 0.03, hull, segments=6)
    # The sail: a thin wedge (two triangles back to back, both drawn) from the mast to the boom.
    bm = bmesh.new()
    a, b, c = tile(0.08, 0, 1.95), tile(0.08, 0, 0.4), tile(-0.6, 0, 0.4)
    for side in (0.015, -0.015):
        vs = [bm.verts.new(p + tile(0, side, 0)) for p in (a, b, c)]
        f = bm.faces.new(vs)
        f.normal_update()
        if f.normal.dot(tile(0, side, 0)) < 0:
            f.normal_flip()
    mesh_object("sail", bm, sail)


def main():
    out = out_dir()
    reset()
    build_under()
    export(os.path.join(out, "island-under.glb"), colours=True)
    for name, r, seed in ISLETS:
        reset()
        build_islet(r, seed)
        export(os.path.join(out, f"{name}.glb"), colours=True)
    reset()
    build_lighthouse()
    export(os.path.join(out, "lighthouse.glb"))
    reset()
    build_sailboat()
    export(os.path.join(out, "sailboat.glb"))


main()
