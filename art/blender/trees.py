"""
Grows the street's trees (the street-detail spec, section 3) and writes each to the output directory:

- tree-plane-a.glb and tree-plane-b.glb, the avenues' plane trees;
- tree-oak-a.glb to tree-maple-b.glb, the groves' oaks, birches, pines and maples.

Each species is grown twice, from seeds 1 (a) and 2 (b), to the height, crown width and crown base in dimensions.json.
Every model is one mesh with two materials:

- bark: the trunk, limbs, branches and twigs, as tapered tubes, under a rendered bark texture that tiles;
- leaves: square cards 0.3 to 0.6 across, alpha-masked and two-sided, under a rendered leaf-cluster texture. The
  texture is pale; each card's vertex colour (COLOR_0) gives it its green. Wood is white in COLOR_0, so the bark
  texture shows as it is.

The second UV map, "sway" (TEXCOORD_1), is what the app's breeze reads. u is the sway weight: 0 up to the crown base,
rising with height to exactly 1 at the tree's highest twig tip. A twig and its leaves all take the weight of the
twig's tip. v is a leaf card's flutter phase, 0 to 1, and 0 on wood.

The textures are rendered with EEVEE, as the window pictures are: procedural bark, and leaves cut out on a
transparent film. They are saved as PNG to a temporary folder, and the exporter embeds them as WebP.

The origin is the centre of the trunk's base, on the ground, and a tree grows up Blender +Z (app height, glTF +Y). A
tree has no front, so unlike the other scripts this one builds in Blender's space directly. See common.py for the
axes.
"""
import colorsys
import math
import os
import random
import shutil
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Quaternion, Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import DIMS, export, linear, out_dir, reset  # noqa: E402

TAU = 2 * math.pi
GOLDEN = math.radians(137.5)  # the spiral angle between successive limbs
UP = Vector((0, 0, 1))
WHITE = (1.0, 1.0, 1.0, 1.0)
BARK, LEAVES = 0, 1  # material slots
OVERHANG = 0.15  # crowns are grown this much inside their width, which the leaf cards' corners then reach out over

LEAF_PX = 512  # the leaf-cluster texture is LEAF_PX square
BARK_W, BARK_H = 256, 512  # the bark texture: once round a tube, and twice its girth along it

# Per species:
# - radius: the trunk's radius above the root flare; trunk: how far up the tree it runs (broadleaf species; a
#   birch's leader runs further up than the others' trunks);
# - leaf: the leaves' colour (sRGB), which each card varies;
# - cards: how many leaf cards to grow, and card: the range of their sizes;
# - limbs, branches, twigs: how many grow from the trunk, from each limb and from each branch (broadleaf species);
# - limb_angle: the range of the limbs' angles from vertical, the lowest limb flattest;
# - widest, blunt, lumps: the crown's shape (see Crown);
# - curl: how far each limb and branch turns up along its length (radians); wobble: how much it wanders;
# - droop: how far the twigs hang down;
# - spread: how far cards scatter round the wood; shell: the share of cards spread through the crown's outer layer
#   rather than clustered on the wood, and gap: how far those may be from the nearest twig or branch;
# - whorl, whorl_step, branch_droop: the pine's branches in each whorl, the height between whorls, and how far below
#   level its branches set off;
# - hang: how far below the crown base the lowest leaves may reach (0 if not given): the pine's lowest tier, drooping.
SPECIES = {
    "plane": dict(radius=0.16, trunk=0.7, leaf="#6a8c3c", cards=2400, card=(0.36, 0.56), limbs=(4, 6),
                  branches=(3, 5), twigs=(3, 4), limb_angle=(40, 60), widest=0.4, blunt=0.8, lumps=0.25, curl=0.25,
                  wobble=0.12, droop=0.0, spread=0.26, shell=0.5, gap=0.6),
    "oak": dict(radius=0.22, trunk=0.7, leaf="#4a5f2c", cards=2700, card=(0.4, 0.6), limbs=(5, 6), branches=(4, 5),
                twigs=(3, 4), limb_angle=(48, 60), widest=0.35, blunt=0.45, lumps=0.12, curl=0.1, wobble=0.25,
                droop=0.0, spread=0.3, shell=0.75, gap=0.7),
    "birch": dict(radius=0.10, trunk=0.8, leaf="#8aa64a", cards=2000, card=(0.3, 0.42), limbs=(5, 5),
                  branches=(3, 4), twigs=(3, 4), limb_angle=(35, 48), widest=0.42, blunt=0.7, lumps=0.12, curl=0.3,
                  wobble=0.1, droop=0.9, spread=0.18, shell=0.45, gap=0.5),
    "pine": dict(radius=0.16, leaf="#36553a", cards=2600, card=(0.32, 0.5), whorl=(5, 7), whorl_step=0.45,
                 branch_droop=math.radians(10), spread=0.14, hang=0.25),
    "maple": dict(radius=0.15, trunk=0.7, leaf="#3d6e2a", cards=2600, card=(0.38, 0.58), limbs=(5, 6),
                  branches=(4, 5), twigs=(3, 4), limb_angle=(35, 60), widest=0.5, blunt=0.55, lumps=0.1, curl=0.2,
                  wobble=0.12, droop=0.0, spread=0.26, shell=0.8, gap=0.6),
}


# Node-tree helpers for the texture renders.

def connect(tree, socket, value):
    """Feeds `socket` from another node's output, or sets its value."""
    if isinstance(value, bpy.types.NodeSocket):
        tree.links.new(value, socket)
    else:
        socket.default_value = value


def node(tree, kind, inputs=None, **props):
    """A new node of `kind` with `props` set and `inputs` (by name or index) fed."""
    n = tree.nodes.new(kind)
    for k, v in props.items():
        setattr(n, k, v)
    for k, v in (inputs or {}).items():
        connect(tree, n.inputs[k], v)
    return n


def by_id(sockets, identifier):
    """The socket with this identifier: a Mix node has several sockets of each name, one per data type."""
    return next(s for s in sockets if s.identifier == identifier)


def maths(tree, op, a, b=0.0):
    """A Math node: a `op` b."""
    n = node(tree, "ShaderNodeMath", operation=op)
    connect(tree, n.inputs[0], a)
    connect(tree, n.inputs[1], b)
    return n.outputs[0]


def mix(tree, factor, a, b, blend="MIX"):
    """Colour a mixed towards colour b by `factor`."""
    n = node(tree, "ShaderNodeMix", data_type="RGBA", blend_type=blend)
    connect(tree, by_id(n.inputs, "Factor_Float"), factor)
    connect(tree, by_id(n.inputs, "A_Color"), a)
    connect(tree, by_id(n.inputs, "B_Color"), b)
    return by_id(n.outputs, "Result_Color")


def remap(tree, value, lo, hi, to_lo=0.0, to_hi=1.0):
    """`value` mapped from lo..hi to to_lo..to_hi, clamped."""
    n = node(tree, "ShaderNodeMapRange", {"Value": value, "From Min": lo, "From Max": hi, "To Min": to_lo,
                                          "To Max": to_hi}, clamp=True)
    return n.outputs[0]


def ramp(tree, value, stops, constant=False):
    """A colour ramp over `value`: stops are (position, sRGB hex)."""
    n = node(tree, "ShaderNodeValToRGB")
    n.color_ramp.interpolation = "CONSTANT" if constant else "LINEAR"
    els = n.color_ramp.elements
    while len(els) < len(stops):
        els.new(0.5)
    for e, (pos, colour) in zip(els, stops):
        e.position = pos
        e.color = (*linear(colour), 1)
    connect(tree, n.inputs[0], value)
    return n.outputs[0]


def torus(tree, ru, rv):
    """
    The picture's (u, v) wrapped round a torus in 4D, as a vector and a W, so noise of it tiles both ways. ru and rv
    are the torus's radii: rv = 2 ru keeps features round on the 1:2 bark picture; less stretches them along v.
    """
    gen = node(tree, "ShaderNodeTexCoord").outputs["Generated"]
    sep = node(tree, "ShaderNodeSeparateXYZ", {0: gen})
    u = maths(tree, "MULTIPLY", sep.outputs[0], TAU)
    v = maths(tree, "MULTIPLY", sep.outputs[1], TAU)
    x = maths(tree, "MULTIPLY", maths(tree, "COSINE", u), ru)
    y = maths(tree, "MULTIPLY", maths(tree, "SINE", u), ru)
    z = maths(tree, "MULTIPLY", maths(tree, "COSINE", v), rv)
    w = maths(tree, "MULTIPLY", maths(tree, "SINE", v), rv)
    return node(tree, "ShaderNodeCombineXYZ", {0: x, 1: y, 2: z}).outputs[0], w


def noise(tree, vec, w, scale, detail=2.0, roughness=0.5):
    """4D noise; returns (factor, colour)."""
    n = node(tree, "ShaderNodeTexNoise", {"Vector": vec, "W": w, "Scale": scale, "Detail": detail,
                                           "Roughness": roughness}, noise_dimensions="4D")
    return n.outputs[0], n.outputs[1]


def voronoi(tree, vec, w, scale, feature="F1"):
    """4D Voronoi cells; returns the node (Distance, Color, ...)."""
    return node(tree, "ShaderNodeTexVoronoi", {"Vector": vec, "W": w, "Scale": scale}, voronoi_dimensions="4D",
                feature=feature)


def warp(tree, vec, w, scale, amount):
    """`vec` pushed about by noise, so cell edges wander."""
    _, colour = noise(tree, vec, w, scale, detail=2)
    centred = node(tree, "ShaderNodeVectorMath", {0: colour, 1: (0.5, 0.5, 0.5)}, operation="SUBTRACT").outputs[0]
    scaled = node(tree, "ShaderNodeVectorMath", {0: centred, 3: amount}, operation="SCALE").outputs[0]
    return node(tree, "ShaderNodeVectorMath", {0: vec, 1: scaled}, operation="ADD").outputs[0]


# The bark pictures: each returns the colour socket of its recipe.

def bark_plane(tree):
    """Mottled patches of grey-green, olive and cream, where the old bark has flaked away."""
    vec, w = torus(tree, 1.0, 2.0)
    warped = warp(tree, vec, w, 1.2, 0.6)
    cells = voronoi(tree, warped, w, 0.9)
    pick = node(tree, "ShaderNodeSeparateColor", {0: cells.outputs["Color"]}).outputs[0]
    patches = ramp(tree, pick, [(0.0, "#6e6d5a"), (0.18, "#8e8b70"), (0.36, "#b8ad8a"), (0.52, "#8f957f"),
                                (0.68, "#c4b994"), (0.84, "#767a66")], constant=True)
    edges = voronoi(tree, warped, w, 0.9, feature="DISTANCE_TO_EDGE")
    rim = remap(tree, edges.outputs["Distance"], 0.0, 0.03, 0.35, 0.0)  # a faint darker rim round each patch
    grain, _ = noise(tree, vec, w, 6.0, detail=6)
    patches = mix(tree, 1.0, patches, ramp(tree, grain, [(0.3, "#c4c4c4"), (0.7, "#ffffff")]), blend="MULTIPLY")
    return mix(tree, rim, patches, (*linear("#4a4a3c"), 1))


def bark_oak(tree):
    """Grey-brown ridges split by deep, dark vertical furrows."""
    vec, w = torus(tree, 1.0, 0.55)
    edges = voronoi(tree, warp(tree, vec, w, 1.5, 0.3), w, 1.2, feature="DISTANCE_TO_EDGE")
    furrow = remap(tree, edges.outputs["Distance"], 0.03, 0.2, 1.0, 0.0)
    tone, _ = noise(tree, vec, w, 4.0, detail=5)
    ridges = ramp(tree, tone, [(0.3, "#4a3d32"), (0.55, "#685a4b"), (0.75, "#7d7262")])
    return mix(tree, furrow, ridges, (*linear("#1a1410"), 1))


def bark_birch(tree):
    """White, with thin dark horizontal marks and a few black patches."""
    vec, w = torus(tree, 1.0, 2.0)
    tone, _ = noise(tree, vec, w, 3.0, detail=4)
    base = ramp(tree, tone, [(0.35, "#d4cfc4"), (0.65, "#efece5")])
    flat_vec, flat_w = torus(tree, 0.45, 7.0)
    dashes, _ = noise(tree, flat_vec, flat_w, 1.4, detail=3)
    marks = remap(tree, dashes, 0.6, 0.67)
    blots, _ = noise(tree, vec, w, 0.9, detail=4)
    patches = remap(tree, blots, 0.64, 0.68)
    return mix(tree, maths(tree, "MAXIMUM", marks, patches), base, (*linear("#2f2b28"), 1))


def bark_pine(tree):
    """Red-brown plates, flaking orange, between dark cracks."""
    vec, w = torus(tree, 1.0, 1.4)
    warped = warp(tree, vec, w, 1.0, 0.25)
    plates = voronoi(tree, warped, w, 1.0)
    pick = node(tree, "ShaderNodeSeparateColor", {0: plates.outputs["Color"]}).outputs[0]
    colour = ramp(tree, pick, [(0.0, "#7a3f26"), (0.3, "#9a5233"), (0.6, "#b4693f"), (0.85, "#8a4a2c")])
    edges = voronoi(tree, warped, w, 1.0, feature="DISTANCE_TO_EDGE")
    crack = remap(tree, edges.outputs["Distance"], 0.01, 0.07, 1.0, 0.0)
    grain, _ = noise(tree, vec, w, 8.0, detail=6)
    colour = mix(tree, 1.0, colour, ramp(tree, grain, [(0.3, "#c4c4c4"), (0.7, "#ffffff")]), blend="MULTIPLY")
    return mix(tree, crack, colour, (*linear("#2e1a12"), 1))


def bark_maple(tree):
    """Grey, in long narrow ridges between thin dark fissures."""
    vec, w = torus(tree, 1.0, 0.3)
    edges = voronoi(tree, warp(tree, vec, w, 2.0, 0.2), w, 1.6, feature="DISTANCE_TO_EDGE")
    fissure = remap(tree, edges.outputs["Distance"], 0.01, 0.08, 1.0, 0.0)
    tone, _ = noise(tree, vec, w, 3.0, detail=5)
    ridges = ramp(tree, tone, [(0.3, "#76726b"), (0.55, "#8f8a82"), (0.75, "#a39e95")])
    grain, _ = noise(tree, vec, w, 7.0, detail=6)
    ridges = mix(tree, 1.0, ridges, ramp(tree, grain, [(0.3, "#d0d0d0"), (0.7, "#ffffff")]), blend="MULTIPLY")
    return mix(tree, fissure, ridges, (*linear("#3a3734"), 1))


BARKS = {"plane": bark_plane, "oak": bark_oak, "birch": bark_birch, "pine": bark_pine, "maple": bark_maple}


# Leaf outlines, in a leaf's own space: its stalk joins at the origin and it points up +y, 1 long. Each returns the two
# halves either side of the midrib as polygons, and the veins as polylines.

def palmate(lobes, body, teeth):
    """
    A hand-shaped leaf, from its outline's radius round the stalk. `lobes` are (angle from the tip in degrees, length,
    half-width in degrees, sharpness: 1 pointed, 2 rounded); each but the first is mirrored. `body` is the radius
    between lobes; `teeth` (count round, depth) nick the edge.
    """
    lobes = [lb for a, *rest in lobes for lb in ([(a, *rest)] if a == 0 else [(a, *rest), (-a, *rest)])]

    def radius(theta):
        r = body * min(1.0, (180 - abs(theta)) / 45) ** 0.5 + 0.05  # a notch where the stalk joins
        for angle, length, width, sharp in lobes:
            x = abs(theta - angle) / width
            if x < 1:
                r = max(r, body + (length - body) * (1 - x ** sharp))
        count, depth = teeth
        return r * (1 - depth * ((theta / 360 * count) % 1))

    def point(theta):
        r = radius(theta)
        return (r * math.sin(math.radians(theta)), r * math.cos(math.radians(theta)))

    right = [(0.0, 0.0)] + [point(t * 1.5) for t in range(121)]
    left = [(0.0, 0.0)] + [point(-t * 1.5) for t in range(121)]
    veins = [[(0.0, 0.0), point(a)] for a, length, *_ in lobes if length > body * 1.3]
    for v in veins:
        v[1] = (v[1][0] * 0.9, v[1][1] * 0.9)
    return [right, left], veins


def elongated(width, side_veins):
    """A leaf longer than wide, from its half-width at each point along the midrib: width(y, side), side ±1."""
    halves = []
    for side in (1, -1):
        halves.append([(side * width(i / 80, side), i / 80) for i in range(81)])
    veins = [[(0.0, 0.0), (0.0, 0.97)]]
    for y in side_veins:
        for side in (1, -1):
            end = min(y + 0.1, 0.95)
            veins.append([(0.0, y), (side * 0.85 * width(end, side), end)])
    return halves, veins


def oak_leaf():
    """Wider towards the tip, with four or five rounded lobes a side, alternating."""
    def width(y, side):
        env = math.sin(math.pi * y ** 1.5) ** 0.8 * 0.4
        phase = 0.0 if side > 0 else 0.5
        return env * (0.42 + 0.58 * abs(math.sin(math.pi * (4.5 * y + phase))) ** 0.6)
    return elongated(width, [(k + 0.5) / 4.5 - 0.08 for k in range(1, 4)])


def birch_leaf():
    """A small pointed oval, widest near its base, with a doubly toothed edge."""
    def width(y, side):
        env = math.sin(math.pi * y ** 0.6) ** 0.9 * 0.36
        return env * (1 + 0.07 * ((y * 16) % 1) + 0.035 * ((y * 32) % 1))
    return elongated(width, [0.15 + 0.11 * k for k in range(7)])


def plane_leaf():
    """Five broad, shallow lobes, with a few teeth."""
    return palmate([(0, 1.0, 30, 1.2), (52, 0.95, 28, 1.2), (104, 0.62, 24, 1.2)], 0.5, (30, 0.05))


def maple_leaf():
    """Five pointed lobes between deep rounded gaps, each lobe with a pair of side points."""
    return palmate([(0, 1.0, 22, 0.75), (14, 0.72, 7, 0.8), (52, 0.95, 21, 0.75), (40, 0.66, 6, 0.8),
                    (64, 0.66, 6, 0.8), (108, 0.6, 19, 0.75), (98, 0.44, 6, 0.8), (118, 0.42, 6, 0.8)],
                   0.4, (60, 0.02))


LEAF_SHAPES = {"plane": (plane_leaf, 18, 0.25), "oak": (oak_leaf, 20, 0.3), "birch": (birch_leaf, 20, 0.2),
               "maple": (maple_leaf, 18, 0.27)}  # (outline, how many in a cluster, each one's length on the picture)
LEAF_TEX = "#e4ebcf"  # pale: the card's vertex colour gives the green
VEIN = 0.6  # veins and midribs are this much darker than their leaf
HALO = 0.42  # the leaf pictures' faint halo, under the alpha cutoff of 0.5 (see bleed)
STALK = "#a39a74"


def texture_scene(width, height, transparent):
    """Render settings for a texture, and an orthographic camera looking down at the picture's plane (z = 0)."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 16
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1.0
    scene.render.film_transparent = transparent
    scene.render.dither_intensity = 0
    for setting in [a for a in dir(scene.render) if a.startswith("use_stamp_")]:
        setattr(scene.render, setting, False)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    out = scene.render.image_settings
    out.file_format = "PNG"
    out.color_mode = "RGBA" if transparent else "RGB"
    out.color_depth = "8"
    out.compression = 90
    cam = bpy.data.cameras.new("camera")
    cam.type = "ORTHO"
    cam.ortho_scale = max(width, height) / min(width, height)  # the picture's short side is 1 across
    obj = bpy.data.objects.new("camera", cam)
    obj.location = (0, 0, 5)
    scene.collection.objects.link(obj)
    scene.camera = obj


def paint_material():
    """Flat colour from the vertex colours, unlit, so the picture holds exactly the colours painted."""
    mat = bpy.data.materials.new("paint")
    tree = mat.node_tree
    tree.nodes.clear()
    col = node(tree, "ShaderNodeVertexColor", layer_name="Col")
    glow = node(tree, "ShaderNodeEmission", {"Color": col.outputs["Color"], "Strength": 1.0})
    tree.links.new(glow.outputs[0], node(tree, "ShaderNodeOutputMaterial").inputs["Surface"])
    return mat


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


class Painter:
    """Flat coloured polygons for a texture picture, gathered into one mesh."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")

    def polygon(self, points, z, colours):
        """A polygon through 2D `points` at height z; `colours` is one linear RGBA per point."""
        verts = []
        for (x, y), c in zip(points, colours):
            v = self.bm.verts.new((x, y, z))
            v[self.col] = c
            verts.append(v)
        self.bm.faces.new(verts)

    def strip(self, a, b, w0, w1, z, colour):
        """A thin tapering bar from 2D point a (w0 wide) to b (w1 wide)."""
        a, b = Vector(a), Vector(b)
        if (b - a).length < 1e-6:
            return
        side = Vector((-(b - a).y, (b - a).x)).normalized()
        self.polygon([a - side * w0 / 2, a + side * w0 / 2, b + side * w1 / 2, b - side * w1 / 2], z, [colour] * 4)

    def finish(self):
        mesh = bpy.data.meshes.new("picture")
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.materials.append(paint_material())
        bpy.context.scene.collection.objects.link(bpy.data.objects.new("picture", mesh))


def rgba(hex_colour, k=1.0):
    return (*[c * k for c in linear(hex_colour)], 1.0)


def scale_into_picture(points_of, base, angle, length, mirror):
    """The largest length, up to `length`, at which the leaf's points stay inside the picture."""
    while length > 0.05:
        ok = True
        for x, y in points_of:
            px, py = place(x * mirror, y, base, angle, length)
            if abs(px) > 0.49 or abs(py) > 0.49:
                ok = False
                break
        if ok:
            return length
        length *= 0.93
    return length


def place(x, y, base, angle, length):
    """A leaf-space point placed on the picture: scaled, turned to point along `angle` and moved to `base`."""
    c, s = math.cos(angle), math.sin(angle)
    x, y = x * length, y * length
    return base[0] + x * s + y * c, base[1] - x * c + y * s


def leaf(paint, halves, veins, base, turn, size, mirror, bright, z):
    """One leaf on the picture: its two halves, one a little darker, paling from the stalk, and darker veins."""
    for k, half in enumerate(halves):
        shade = bright * (0.86 if (k == 0) == (mirror > 0) else 1.0)
        pts = [place(x * mirror, y, base, turn, size) for x, y in half]
        paint.polygon(pts, z, [rgba(LEAF_TEX, shade * (0.8 if j == 0 else 1.0)) for j in range(len(pts))])
    for vein in veins:
        main = vein[0] == (0.0, 0.0)
        a = place(vein[0][0] * mirror, vein[0][1], base, turn, size)
        b = place(vein[1][0] * mirror, vein[1][1], base, turn, size)
        paint.strip(a, b, (0.022 if main else 0.01) * size, 0.004 * size, z + 0.002, rgba(LEAF_TEX, bright * VEIN))


def render_leaves(species, path):
    """
    The leaf-cluster picture, with a transparent background: a pine's fan of needles, a birch's spray of small leaves
    along hanging twigs, or a clump of 12 to 20 leaves whose stalks meet near the middle. Leaves further back are
    darker. The middle is solid where the leaves overlap, so a card still shows as leaves where the GPU draws it from
    its smallest mipmaps.
    """
    reset()
    texture_scene(LEAF_PX, LEAF_PX, transparent=True)
    rng = random.Random(f"{species} leaves")
    paint = Painter()
    if species == "pine":
        needles(paint, rng)
    else:
        outline, count, length = LEAF_SHAPES[species]
        halves, veins = outline()
        every = [p for h in halves for p in h]
        stems, twigs = spray(rng, count) if species == "birch" else clump(rng, count)
        for a, b in twigs:
            paint.strip(a, b, 0.012, 0.006, 0.0, rgba("#6b5a4a"))
        depth = list(range(count))
        rng.shuffle(depth)
        for (stalk_from, base, turn), d in zip(stems, depth):
            mirror = rng.choice((1, -1))
            size = scale_into_picture(every, base, turn, length * rng.uniform(0.8, 1.1), mirror)
            bright = 0.66 + 0.32 * d / count + rng.uniform(-0.04, 0.04)
            z = 0.01 + 0.01 * d
            paint.strip(stalk_from, base, 0.01, 0.007, z - 0.005, rgba(STALK, 0.8 * bright))
            leaf(paint, halves, veins, base, turn, size, mirror, bright, z)
    paint.finish()
    render(path)
    bleed(path)


def clump(rng, count):
    """
    Leaves round the middle, each on a short stalk. Returns, for each leaf, (stalk start, leaf base, the way the leaf
    points), and no twigs.
    """
    out = []
    for i in range(count):
        angle = TAU * (i + rng.random()) / count
        reach = rng.uniform(0.03, 0.22)
        at = angle + rng.uniform(-0.6, 0.6)
        base = (reach * math.cos(at), reach * math.sin(at))
        stalk = 0.06
        out.append(((base[0] - stalk * math.cos(angle), base[1] - stalk * math.sin(angle)), base,
                    angle + math.radians(rng.uniform(-40, 40))))
    return out, []


def spray(rng, count):
    """
    Five thin twigs from near the middle, small leaves alternating along each. Returns, for each leaf, (stalk start,
    leaf base, the way the leaf points), and the twigs as (start, end).
    """
    out, lines = [], []
    twigs = 5
    per = math.ceil(count / twigs)
    for j in range(twigs):
        heading = TAU * (j + rng.uniform(0.3, 0.7)) / twigs
        lines.append(((0.02 * math.cos(heading), 0.02 * math.sin(heading)),
                      (0.36 * math.cos(heading), 0.36 * math.sin(heading))))
        for k in range(per):
            if len(out) == count:
                break
            t = 0.06 + 0.28 * k / (per - 1)
            on = (t * math.cos(heading), t * math.sin(heading))
            side = 1 if k % 2 else -1
            turn = heading + side * math.radians(rng.uniform(35, 55))
            out.append((on, (on[0] + 0.03 * math.cos(turn), on[1] + 0.03 * math.sin(turn)), turn))
    return out, lines


def needles(paint, rng):
    """A pine twig up the middle of the picture, with needles fanning from it and a tuft at its tip."""
    paint.strip((0, -0.49), (0, 0.12), 0.022, 0.012, 0.0, rgba("#8a6a4c", 0.8))
    for i in range(330):
        tip_tuft = i >= 260
        y = 0.12 if tip_tuft else rng.uniform(-0.46, 0.12)
        spread = rng.uniform(-75, 75) if tip_tuft else rng.choice((1, -1)) * rng.uniform(22, 70)
        a = math.radians(spread)
        length = rng.uniform(0.24, 0.38)
        length = min(length, (0.48 - y) / max(math.cos(a), 1e-3), 0.48 / max(abs(math.sin(a)), 1e-3))
        start = (rng.uniform(-0.006, 0.006), y)
        end = (start[0] + length * math.sin(a), y + length * math.cos(a))
        shade = rng.uniform(0.62, 1.0)
        paint.strip(start, end, 0.011, 0.004, 0.001 + 0.0001 * i, rgba(LEAF_TEX, shade))


def blur(a, radius):
    """A soft blur of a 2D array: a box blur `radius` pixels each way, twice over, along each axis."""
    kernel = np.ones(2 * radius + 1) / (2 * radius + 1)
    for _ in range(2):
        for axis in (0, 1):
            a = np.apply_along_axis(lambda row: np.convolve(row, kernel, mode="same"), axis, a)
    return a


def bleed(path):
    """
    Readies the leaf picture for mipmaps and the alpha cutoff of 0.5.

    - The empty pixels take the leaves' average colour, so filtering at the leaves' edges blends towards green rather
      than black.
    - A faint halo, at most HALO alpha, fills the gaps between and round the leaves. Below the cutoff, it never shows
      up close; but the GPU's small mipmaps average it in, so a far-off card still shows as a clump of leaves rather
      than thinning to nothing.

    Prints how much of the picture is solid, and how much of it the 16 x 16 mipmap keeps over the cutoff.
    """
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    alpha = px[..., 3].copy()
    mean = px[alpha > 0.5][:, :3].mean(axis=0)
    px[alpha < 1 / 255, :3] = mean
    halo = HALO * np.clip(blur(alpha, 14) / 0.15, 0.0, 1.0)
    px[..., 3] = np.maximum(alpha, halo)
    img.pixels.foreach_set(px.ravel())
    img.save()
    cells = px[..., 3].reshape(16, h // 16, 16, w // 16).mean(axis=(1, 3))
    print(f"{os.path.basename(path)}: {np.mean(alpha > 0.5):.0%} solid, {np.mean(cells >= 0.5):.0%} of 16x16 cells")
    bpy.data.images.remove(img)


def render_bark(species, path):
    """The bark picture, BARK_W x BARK_H, tiling both ways: unlit procedural colour on a 1 x 2 plane."""
    reset()
    texture_scene(BARK_W, BARK_H, transparent=False)
    mat = bpy.data.materials.new("paint")
    tree = mat.node_tree
    tree.nodes.clear()
    glow = node(tree, "ShaderNodeEmission", {"Color": BARKS[species](tree), "Strength": 1.0})
    tree.links.new(glow.outputs[0], node(tree, "ShaderNodeOutputMaterial").inputs["Surface"])
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(co) for co in ((-0.5, -1, 0), (0.5, -1, 0), (0.5, 1, 0), (-0.5, 1, 0))])
    mesh = bpy.data.meshes.new("picture")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("picture", mesh))
    render(path)


# Growing a tree.

class Tree:
    """A tree's vertices and faces, in Blender space, before they become a mesh."""

    def __init__(self):
        self.co, self.normals, self.colours, self.anchors, self.phases = [], [], [], [], []
        self.faces, self.uvs, self.mats = [], [], []
        self.weights = []  # each vertex's sway weight, which fit() sets
        self.cards = 0

    def vertex(self, co, normal, anchor, colour=WHITE, phase=0.0):
        """A vertex; `anchor` is the height whose sway weight it takes."""
        self.co.append(Vector(co))
        self.normals.append(Vector(normal).normalized())
        self.anchors.append(anchor)
        self.colours.append(colour)
        self.phases.append(phase)
        return len(self.co) - 1

    def face(self, verts, uvs, mat):
        self.faces.append(verts)
        self.uvs.append(uvs)
        self.mats.append(mat)


def tube(tree, points, radii, sides, anchor=None, flat_base=False):
    """
    A tapered tube through `points`, radii[i] round at each, with `sides` sides and open ends. Each ring sways with
    its own height, or all with `anchor`'s if given. The bark's u runs once round; its v runs along at the texture's
    1:2 aspect for the girth at the tube's start. With `flat_base`, the first ring lies flat, for a trunk's foot.
    """
    girth = TAU * radii[0]
    normal = None
    rings = []
    run = 0.0
    for i, p in enumerate(points):
        if i:
            run += (p - points[i - 1]).length
        ahead = points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
        t = UP if flat_base and i == 0 else ahead.normalized()
        normal = t.orthogonal() if normal is None else normal - t * normal.dot(t)  # carried along without twisting
        normal.normalize()
        side = t.cross(normal)
        ring = []
        for k in range(sides):
            a = TAU * k / sides
            out = math.cos(a) * normal + math.sin(a) * side
            ring.append(tree.vertex(p + radii[i] * out, out, p.z if anchor is None else anchor))
        rings.append((ring, run / (2 * girth)))
    for (ra, va), (rb, vb) in zip(rings, rings[1:]):
        for k in range(sides):
            k1 = (k + 1) % sides
            tree.face([ra[k], ra[k1], rb[k1], rb[k]],
                      [(k / sides, va), ((k + 1) / sides, va), ((k + 1) / sides, vb), (k / sides, vb)], BARK)


def card(tree, centre, facing, size, roll, anchor, colour, phase, middle, floor):
    """
    A square leaf card `size` across, centred on `centre` and facing `facing`, lifted if need be so that no corner is
    below `floor`. Its vertex normals lean out from the crown's `middle`, so the crown shades as one rounded mass
    rather than as flat cards.
    """
    s = Quaternion(facing, roll) @ facing.orthogonal().normalized()
    t = facing.cross(s)
    corners = [size / 2 * (cs * s + ct * t) for cs, ct in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    centre = centre + Vector((0, 0, max(0.0, floor - min(centre.z + c.z for c in corners))))
    verts = []
    for c in corners:
        co = centre + c
        verts.append(tree.vertex(co, 0.4 * facing + 0.6 * (co - middle).normalized(), anchor, colour, phase))
    tree.face(verts, [(0, 0), (1, 0), (1, 1), (0, 1)], LEAVES)
    tree.cards += 1


class Crown:
    """
    The space a crown fills, round a vertical axis through `axis` (x, y), from the crown base up to the top. Its
    radius at each height peaks at `widest` of the way up; `blunt` below 1 squares it off at the top and bottom; and
    `lumps` pushes its edge in and out, round and up it, from the seed, so that its outline is not a perfect round.
    """

    def __init__(self, rng, axis, base, top, radius, widest, blunt, lumps):
        self.axis, self.base, self.top, self.radius = axis, base, top, radius
        self.power = math.log(0.5) / math.log(widest)
        self.blunt, self.lumps = blunt, lumps
        self.waves = [(k, rng.uniform(0, TAU), rng.uniform(-4, 4)) for k in (2, 3, 5)]
        self.middle = Vector((axis[0], axis[1], base + widest * (top - base)))

    def profile(self, t):
        """The crown's radius t of the way up it, as a share of its full radius."""
        return math.sin(math.pi * t ** self.power) ** self.blunt

    def edge(self, p):
        """The crown's radius at p's height, in p's direction from the axis."""
        t = (p.z - self.base) / (self.top - self.base)
        if not 0 < t < 1:
            return 0.0
        phi = math.atan2(p.y - self.axis[1], p.x - self.axis[0])
        bumps = sum(math.sin(k * phi + a + c * t) / math.sqrt(k) for k, a, c in self.waves) / 1.6
        return self.radius * self.profile(t) * (1 + self.lumps * bumps)

    def off_axis(self, p):
        return math.hypot(p.x - self.axis[0], p.y - self.axis[1])

    def out(self, p):
        """How far out p is, as a share of the crown's radius there (over 1 is outside)."""
        r = self.edge(p)
        return self.off_axis(p) / r if r > 0 else math.inf

    def inside(self, p, margin):
        return self.off_axis(p) + margin <= self.edge(p)

    def reach(self, p, d, margin):
        """How far from p along d before leaving the crown, `margin` in from its edge."""
        last, s, entered = 0.0, 0.0, False
        while s < 8.0:
            s += 0.04
            if self.inside(p + d * s, margin):
                entered, last = True, s
            elif entered:
                break
        return last

    def outward(self, p):
        """The horizontal direction from the crown's axis to p."""
        o = Vector((p.x - self.axis[0], p.y - self.axis[1], 0))
        return o.normalized() if o.length > 1e-6 else Vector((1, 0, 0))


class Cone(Crown):
    """A pine's crown: a cone from its full radius at the crown base to a point at the top."""

    def __init__(self, axis, base, top, radius):
        self.axis, self.base, self.top, self.radius = axis, base, top, radius
        self.lumps, self.waves = 0.0, []
        self.middle = Vector((axis[0], axis[1], base + 0.35 * (top - base)))

    def profile(self, t):
        return 1 - t


def turned(d, rng, angle):
    """d turned by `angle` (radians) about a random axis across it."""
    axis = Quaternion(d, rng.uniform(0, TAU)) @ d.orthogonal().normalized()
    return (Quaternion(axis, angle) @ d).normalized()


def bend_up(d, angle):
    """d turned up by `angle` (down if negative), keeping its heading."""
    across = d.cross(UP)
    if across.length < 1e-6:
        return d.copy()
    return (Quaternion(across.normalized(), -angle) @ d).normalized()


def line(rng, start, d, length, segments, curl, wobble):
    """A polyline of `segments` steps, `length` in all, setting off along d, turning up by `curl` and wandering."""
    pts, p = [start.copy()], start.copy()
    for _ in range(segments):
        d = bend_up(d, curl / segments)
        if wobble:
            d = turned(d, rng, rng.uniform(0, wobble))
        p = p + d * (length / segments)
        pts.append(p)
    return pts


def path_length(points):
    return sum((b - a).length for a, b in zip(points, points[1:]))


def along(points, t):
    """The point t of the way along a polyline, and the polyline's direction there."""
    goal = t * path_length(points)
    for a, b in zip(points, points[1:]):
        ln = (b - a).length
        if goal <= ln or b is points[-1]:
            return a.lerp(b, min(goal / ln, 1.0) if ln > 0 else 0.0), (b - a).normalized()
        goal -= ln


def taper(r0, r1, n):
    return [r0 + (r1 - r0) * i / (n - 1) for i in range(n)]


def trunk(tree, rng, r0, top, lean, bend):
    """
    The trunk, up to `top`: leaning up to `lean` degrees, with a seeded bend `bend` across, a root flare (radius x1.4
    at the ground, easing to x1 at 0.3 up) and a taper to a third of its radius at the top. Returns its centre line,
    as a function of height, and its radius, as a function of height.
    """
    heading = rng.uniform(0, TAU)
    tilt = math.tan(math.radians(rng.uniform(0.3, 1.0) * lean))
    lean_dir = Vector((math.cos(heading), math.sin(heading), 0))
    bend_dir = Vector((-math.sin(heading), math.cos(heading), 0)) * rng.choice((1, -1))

    def centre(z):
        return lean_dir * tilt * z + bend_dir * bend * math.sin(math.pi * min(z / top, 1.0)) + Vector((0, 0, z))

    def radius(z):
        flare = 1 + 0.4 * max(0.0, 1 - z / 0.3) ** 2
        return r0 * flare * (1 - 0.66 * min(z / top, 1.0))

    heights = [0.0, 0.08, 0.17, 0.3]
    steps = max(2, round((top - 0.3) / 0.4))
    heights += [0.3 + (top - 0.3) * i / steps for i in range(1, steps + 1)]
    tube(tree, [centre(z) for z in heights], [radius(z) for z in heights], 8, flat_base=True)
    return centre, radius


def grow_broadleaf(rng, sp, size):
    """
    A trunk to about 70% of the height, 4 to 6 limbs from the crown base up on a 137.5 degree spiral, 3 to 5 branches
    fanning from each limb and 2 to 4 twigs from each branch. Each is as long as a share of the room left inside the
    crown in its direction, so the twigs end near the crown's edge. Then the leaf cards.
    """
    h, cb, radius = size["h"], size["crownBase"], size["crown"] / 2
    tree = Tree()
    top = sp["trunk"] * h
    centre, trunk_radius = trunk(tree, rng, sp["radius"], top, 4.0, rng.uniform(0.02, 0.06) * top)
    axis = centre(top)
    crown = Crown(rng, (axis.x, axis.y), cb, h, radius - OVERHANG, sp["widest"], sp["blunt"], sp["lumps"])
    twigs, outer = [], []  # where leaves grow: (polyline, the height of its tip)
    drooping = sp["droop"] > 0

    n = rng.randint(*sp["limbs"])
    heading = rng.uniform(0, TAU)
    lo, hi = sp["limb_angle"]
    for i in range(n):
        f = i / (n - 1)
        z = min(cb + (top - cb) * (0.9 * f + rng.uniform(0.0, 0.06)), top - 0.05)
        start = centre(z)
        phi = heading + i * GOLDEN + rng.uniform(-0.15, 0.15)
        alpha = math.radians(min(max(hi - (hi - lo) * f + rng.uniform(-4, 4), lo), hi))  # the lowest limbs flattest
        d = Vector((math.sin(alpha) * math.cos(phi), math.sin(alpha) * math.sin(phi), math.cos(alpha)))
        length = max(0.4, crown.reach(start, d, 0.3) * (0.4 + 0.3 * f) * rng.uniform(0.9, 1.1))  # upper ones longer
        limb = line(rng, start, d, length, 4, sp["curl"], sp["wobble"])
        r_limb = min(trunk_radius(z) * 0.65, sp["radius"] * 0.6)
        tube(tree, limb, taper(r_limb, r_limb * 0.4, len(limb)), 6)

        nb = rng.randint(*sp["branches"])
        roll = rng.uniform(0, TAU)
        for j in range(nb):
            t = 0.2 + 0.8 * (j + 1) / nb
            p, tangent = along(limb, t)
            if j == nb - 1:
                bd = turned(tangent, rng, math.radians(rng.uniform(10, 25)))
            else:  # fanned out round the limb on the same spiral
                across = Quaternion(tangent, roll + j * GOLDEN) @ tangent.orthogonal().normalized()
                bd = (Quaternion(across, math.radians(rng.uniform(30, 60))) @ tangent).normalized()
            bd = (bd + 0.35 * crown.outward(p) + (0.1 + 0.6 * f) * UP).normalized()  # the upper ones reach up
            blen = min(max(crown.reach(p, bd, 0.25) * rng.uniform(0.75, 0.95), 0.3), 3.0)
            branch = line(rng, p, bd, blen, 3, sp["curl"] * 0.7, sp["wobble"])
            r_branch = min(r_limb * (1 - 0.6 * t) * 0.75, 0.06)
            tube(tree, branch, taper(r_branch, 0.012, len(branch)), 4)
            outer.append(([along(branch, 0.5)[0]] + branch[2:], branch[-1].z))

            nt = rng.randint(*sp["twigs"])
            for k in range(nt):
                q, tq = along(branch, 0.3 + 0.7 * (k + 1) / nt)
                td = (turned(tq, rng, math.radians(rng.uniform(30, 65))) + 0.3 * crown.outward(q)).normalized()
                if drooping:  # less so towards the top, where they reach up before they bend over
                    up_crown = (q.z - cb) / (h - cb)
                    td = (td - sp["droop"] * min(max((0.9 - up_crown) / 0.4, 0.0), 1.0) * UP).normalized()
                tlen = min(max(crown.reach(q, td, 0.15) * rng.uniform(0.8, 1.0), 0.2), 1.0 if drooping else 0.8)
                twig = line(rng, q, td, tlen, 2 if drooping else 1, -0.6 if drooping else 0.0, 0.0)
                tube(tree, twig, taper(0.012, 0.006, len(twig)), 3, anchor=twig[-1].z)
                twigs.append((twig, twig[-1].z))

    leaf_cards(tree, rng, sp, size, crown, twigs, outer)
    return tree


def leaf_colour(rng, sp, darker):
    """The species' leaf colour, its lightness varied by up to 8% and its hue by up to 3 degrees; 0.75 if `darker`."""
    r, g, b = (int(sp["leaf"][i:i + 2], 16) / 255 for i in (1, 3, 5))
    hue, light, sat = colorsys.rgb_to_hls(r, g, b)
    hue = (hue + rng.uniform(-3, 3) / 360) % 1
    light = min(light * (1 + rng.uniform(-0.08, 0.08)), 1.0)
    srgb = "#%02x%02x%02x" % tuple(round(c * 255) for c in colorsys.hls_to_rgb(hue, light, sat))
    return rgba(srgb, 0.75 if darker else 1.0)


def scatter(rng, radius, flat=1.0):
    """A random offset inside a ball of `radius`, squashed to `flat` of it vertically."""
    while True:
        v = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
        if v.length <= 1:
            return Vector((v.x, v.y, v.z * flat)) * radius


def leaf_card(tree, rng, sp, size, crown, centre, anchor, facing_from=None):
    """
    One leaf card at `centre`, facing out from the crown's middle (or from `facing_from`), give or take 40 degrees,
    and kept above the crown base (less the species' `hang`). Cards in the crown's lower or inner third are darker.
    """
    h, cb = size["h"], size["crownBase"]
    source = crown.middle if facing_from is None else facing_from
    facing = turned((centre - source).normalized(), rng, math.radians(rng.uniform(0, 40)))
    darker = (centre.z - cb) / (h - cb) < 1 / 3 or crown.out(centre) < 1 / 3
    card(tree, centre, facing, rng.uniform(*sp["card"]), rng.uniform(0, TAU), anchor, leaf_colour(rng, sp, darker),
         rng.random(), crown.middle, cb - sp.get("hang", 0.0))


def leaf_cards(tree, rng, sp, size, crown, twigs, outer):
    """
    4 to 8 cards round each twig's end. Of the rest, a share (`shell`) is scattered through the crown's outer layer,
    each hung from the nearest twig or outer branch within `gap`, whose tip's sway it takes, so the crown fills out
    evenly; the others cluster along the twigs and outer branches.
    """
    spread = sp["spread"]
    for twig, tip_z in twigs:
        for _ in range(rng.randint(4, 8)):
            leaf_card(tree, rng, sp, size, crown, twig[-1] + scatter(rng, spread * 0.7), tip_z)
    holds = []  # points along the wood that leaves hang from, each with the height of its tip
    for pts, tip_z in twigs + outer:
        n = max(2, round(path_length(pts) / 0.1))
        holds += [(along(pts, 0.2 + 0.8 * i / (n - 1))[0], tip_z) for i in range(n)]
    near = KDTree(len(holds))
    for i, (p, _) in enumerate(holds):
        near.insert(p, i)
    near.balance()
    goal = tree.cards + round((sp["cards"] - tree.cards) * sp["shell"])
    farthest = max(crown.radius, crown.top - crown.middle.z, crown.middle.z - crown.base)
    for _ in range(100 * sp["cards"]):
        if tree.cards >= goal:
            break
        d = scatter(rng, 1.0)
        if d.length < 0.1:
            continue
        d.normalize()
        room = crown.reach(crown.middle, d, 0.1)
        if rng.random() > (room / farthest) ** 2:
            continue  # so the cards spread evenly over the crown's surface rather than bunching where it is narrow
        p = crown.middle + d * room * rng.uniform(0.6, 1.0)
        hold, i, gap = near.find(p)
        if gap <= sp["gap"]:
            leaf_card(tree, rng, sp, size, crown, p.lerp(hold, 0.25), holds[i][1])
    while tree.cards < sp["cards"]:
        p, tip_z = rng.choice(holds)
        leaf_card(tree, rng, sp, size, crown, p + scatter(rng, spread), tip_z)


def grow_pine(rng, sp, size):
    """
    One straight trunk nearly to the top, with a whorl of 5 to 7 near-level branches every 0.45 from the crown base,
    drooping 10 degrees and turning up at their tips, shorter towards the top. Needle-tuft cards grow along each
    branch, face out and up, and keep close to their whorl, so the tiers show; a tuft crowns the leader.
    """
    h, cb, radius = size["h"], size["crownBase"], size["crown"] / 2
    tree = Tree()
    top = h - 0.3  # the leader's tip, which its tuft of needles hides
    centre, trunk_radius = trunk(tree, rng, sp["radius"], top, 1.5, 0.0)
    axis = centre(top)
    crown = Cone((axis.x, axis.y), cb, h, radius - OVERHANG)
    z = cb
    branches = []
    while z < h - 0.6:
        n = rng.randint(*sp["whorl"])
        heading = rng.uniform(0, TAU)
        f = (z - cb) / (h - cb)
        reach = (radius - 0.3) * (1 - f) + 0.2
        for j in range(n):
            phi = heading + TAU * j / n + rng.uniform(-0.2, 0.2)
            droop = sp["branch_droop"]
            d = Vector((math.cos(phi) * math.cos(droop), math.sin(phi) * math.cos(droop), -math.sin(droop)))
            start = centre(z)
            branch = line(rng, start, d, reach * rng.uniform(0.85, 1.1), 3, math.radians(14), 0.05)
            r = min(trunk_radius(z) * 0.45, 0.05)
            tube(tree, branch, taper(r, 0.01, len(branch)), 4)
            branches.append((branch, branch[-1].z))
        z += sp["whorl_step"]

    def tuft(centre_at, anchor, spread):
        out_from = Vector((axis.x, axis.y, centre_at.z - 1.6))  # mostly up, so each tier lies flat
        leaf_card(tree, rng, sp, size, crown, centre_at + spread, anchor, facing_from=out_from)

    for branch, tip_z in branches:
        for _ in range(rng.randint(4, 8)):
            tuft(branch[-1], tip_z, scatter(rng, sp["spread"], 0.25))
    leader = [centre(top - 0.9), centre(top)]
    for _ in range(40):
        tuft(along(leader, rng.uniform(0, 1))[0], top, scatter(rng, 0.12, 0.6))
    weights = [path_length(pts) for pts, _ in branches]
    for pts, tip_z in rng.choices(branches, weights, k=max(sp["cards"] - tree.cards, 0)):
        tuft(along(pts, rng.uniform(0.12, 1.0))[0], tip_z, scatter(rng, sp["spread"], 0.25))
    return tree


def fit(tree, size):
    """
    Scales the tree to its species' size exactly: across, about the trunk, so its widest extent is the crown's width,
    and up, above the crown base only, so its top is the height. Then sets each vertex's sway weight from its anchor
    height: 0 at and below the crown base, rising to exactly 1 at the highest anchor (the highest twig tip), so every
    tree sways its full amount at its crown top. Returns the two scales.
    """
    h, cb = size["h"], size["crownBase"]
    xs, ys, zs = [c.x for c in tree.co], [c.y for c in tree.co], [c.z for c in tree.co]
    across = size["crown"] / max(max(xs) - min(xs), max(ys) - min(ys))
    up = (h - cb) / (max(zs) - cb)

    def lift(z):
        return z if z <= cb else cb + (z - cb) * up

    for c in tree.co:
        c.x, c.y, c.z = c.x * across, c.y * across, lift(c.z)
    highest = max(lift(a) for a in tree.anchors)
    tree.weights = [min(max((lift(a) - cb) / (highest - cb), 0.0), 1.0) for a in tree.anchors]
    return across, up


def mesh_from(tree, name, bark, leaves):
    """The tree as a mesh object: UVMap (the textures), sway, the colour Col and the normals set per vertex."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(c) for c in tree.co], [], tree.faces)
    mesh.materials.append(bark)
    mesh.materials.append(leaves)
    mesh.polygons.foreach_set("material_index", tree.mats)
    uv = mesh.uv_layers.new(name="UVMap")
    uv.uv.foreach_set("vector", [x for face in tree.uvs for corner in face for x in corner])
    sway = mesh.uv_layers.new(name="sway")
    # The exporter writes v as 1 - v, so the phase goes in flipped and comes out as it is.
    sway.uv.foreach_set("vector", [x for face in tree.faces for i in face
                                   for x in (tree.weights[i], 1 - tree.phases[i])])
    mesh.uv_layers.active = uv
    uv.active_render = True
    col = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    col.data.foreach_set("color", [x for c in tree.colours for x in c])
    mesh.color_attributes.active_color = col
    mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
    mesh.shade_smooth()
    mesh.normals_split_custom_set_from_vertices([tuple(n) for n in tree.normals])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bark_material(image):
    """bark: the bark picture, rough."""
    mat = bpy.data.materials.new("bark")
    mat.use_backface_culling = True  # exported single-sided: the tubes are only seen from outside
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.9
    tex = node(tree, "ShaderNodeTexImage", image=image, extension="REPEAT")
    tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def leaves_material(image):
    """
    leaves: the leaf picture times the vertex colour, two-sided. The picture's alpha is rounded into the Alpha input,
    which the exporter writes as alphaMode MASK with a cutoff of 0.5.
    """
    mat = bpy.data.materials.new("leaves")
    mat.use_backface_culling = False
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.8
    tex = node(tree, "ShaderNodeTexImage", image=image, extension="CLIP")
    tint = node(tree, "ShaderNodeVertexColor", layer_name="Col")
    tree.links.new(mix(tree, 1.0, tex.outputs["Color"], tint.outputs["Color"], blend="MULTIPLY"),
                   bsdf.inputs["Base Color"])
    tree.links.new(maths(tree, "ROUND", tex.outputs["Alpha"]), bsdf.inputs["Alpha"])
    return mat


def main():
    out = out_dir()
    pictures = tempfile.mkdtemp(prefix="trees-")
    try:
        for species, sp in SPECIES.items():
            leaf_png = os.path.join(pictures, f"leaves-{species}.png")
            bark_png = os.path.join(pictures, f"bark-{species}.png")
            render_leaves(species, leaf_png)
            render_bark(species, bark_png)
            for variant, seed in (("a", 1), ("b", 2)):
                reset()
                rng = random.Random(seed)
                size = DIMS["trees"][species]
                tree = grow_pine(rng, sp, size) if species == "pine" else grow_broadleaf(rng, sp, size)
                across, up = fit(tree, size)
                name = f"tree-{species}-{variant}"
                bark = bark_material(bpy.data.images.load(bark_png, check_existing=True))
                leaves = leaves_material(bpy.data.images.load(leaf_png, check_existing=True))
                mesh_from(tree, name, bark, leaves)
                wood = sum(len(f) - 2 for f, m in zip(tree.faces, tree.mats) if m == BARK)
                print(f"{name}: {tree.cards} cards, {wood} wood + {2 * tree.cards} leaf triangles, "
                      f"scaled x{across:.2f} across and x{up:.2f} up")
                export(os.path.join(out, name + ".glb"), draco=True, textures=True, colours=True)
    finally:
        shutil.rmtree(pictures, ignore_errors=True)


main()
