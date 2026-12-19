"""
Shared helpers for the office-look Blender scripts. build.sh runs each script headless:

    blender -b --factory-startup --python <script> -- <output dir>

Coordinates. The scripts work in app units (tiles): x along the tile x axis, y along the tile y axis (south is +y) and
h up. App point (x, y, h) sits at Blender (x, -y, h), and the glTF exporter's +Y-up conversion then lands it at glTF
(x, h, y), which is the app's three.js space (x, up, tile y). `tile()` does the conversion; every builder below takes
app coordinates and places its vertices directly, so objects carry no transforms.
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "dimensions.json"), encoding="utf-8") as f:
    DIMS = json.load(f)

# Cylinders and spheres are smooth across edges sharper than this, and flat across the edges of their caps.
SMOOTH_ANGLE = math.radians(30)


def out_dir():
    """The output directory: the first argument after `--`, resolved against the working directory."""
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if not args:
        raise SystemExit("usage: blender -b --factory-startup --python <script> -- <output dir>")
    path = os.path.abspath(args[0])
    os.makedirs(path, exist_ok=True)
    return path


def reset():
    """An empty scene: no objects, meshes, materials, cameras or lights."""
    for data in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(data):
            data.remove(block)


def tile(x, y, h=0.0):
    """App (x, y, h) to Blender space."""
    return Vector((x, -y, h))


def linear(hex_colour):
    """'#rrggbb' (sRGB) to linear RGB, which is what Blender and glTF colour factors hold."""
    h = hex_colour.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


def material(name, colour, emission=None, strength=0, alpha=1, roughness=0.6, metallic=0.0):
    """The named material (created on first use): a flat colour, optionally emissive or see-through."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True  # exported as single-sided: every part is a closed solid or an outward-facing pane
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*linear(colour), 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*linear(emission), 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.surface_render_method = "BLENDED"
    return mat


def glow_warm():
    """The warm light of lamps, wall lights and bollards. The app finds glowing parts by this name."""
    return material("glow_warm", "#ffc27a", emission="#ffc27a", strength=4)


def mesh_object(name, bm, mat):
    """Links a new object holding `bm`, with `mat` as its only material."""
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def smooth_by_angle(bm, angle=SMOOTH_ANGLE):
    """Smooth shading, with the edges where faces meet at more than `angle` kept sharp."""
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = not e.is_manifold or e.calc_face_angle() <= angle


def cuboid_between(bm, lo, hi):
    """Adds an axis-aligned cuboid spanning Blender points lo to hi (opposite corners); returns its verts."""
    verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    for v in verts:
        v.co = Vector(lo[i] + (v.co[i] + 0.5) * (hi[i] - lo[i]) for i in range(3))
    return verts


def _cuboid(bm, x0, y0, h0, x1, y1, h1):
    """Adds an axis-aligned cuboid spanning app (x0, y0, h0) to (x1, y1, h1); returns its verts."""
    return cuboid_between(bm, tile(x0, y1, h0), tile(x1, y0, h1))  # app +y is Blender -y: y1 gives the low Blender y


def box(name, x0, y0, h0, x1, y1, h1, mat):
    """An axis-aligned box in app coordinates."""
    bm = bmesh.new()
    _cuboid(bm, x0, y0, h0, x1, y1, h1)
    return mesh_object(name, bm, mat)


def rounded_box(name, x0, y0, h0, x1, y1, h1, r, mat, segments=4):
    """
    A box whose four vertical edges are rounded with radius `r`: a bevel modifier of `segments` segments on those edges
    only. The corners shade smooth; hardened normals keep the flat faces either side of them evenly lit.
    """
    bm = bmesh.new()
    _cuboid(bm, x0, y0, h0, x1, y1, h1)
    weight = bm.edges.layers.float.new("bevel_weight_edge")
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = False  # the box's own edges stay sharp: only the bevel's arcs between them shade smooth
        a, b = e.verts
        if abs(a.co.x - b.co.x) < 1e-6 and abs(a.co.y - b.co.y) < 1e-6:
            e[weight] = 1.0
    obj = mesh_object(name, bm, mat)
    bevel = obj.modifiers.new("round", "BEVEL")
    bevel.width = r
    bevel.segments = segments
    bevel.limit_method = "WEIGHT"
    bevel.affect = "EDGES"
    bevel.harden_normals = True
    return obj


def rounded_ring(name, x0, y0, h0, x1, y1, h1, r, thickness, mat, segments=4):
    """A wall `thickness` thick round the inside of a rounded footprint, like a roof's rim."""
    ring = rounded_box(name, x0, y0, h0, x1, y1, h1, r, mat, segments)
    t = thickness
    hole = rounded_box(name + "_hole", x0 + t, y0 + t, h0 - 0.1, x1 - t, y1 - t, h1 + 0.1, max(r - t, 0.01), mat,
                       segments)
    cut([ring], [hole])
    return ring


def cut(targets, cutters):
    """Cuts every cutter out of every target, then deletes the cutters. The cut faces take the cutter's material."""
    for obj in targets:
        for c in cutters:
            m = obj.modifiers.new("cut", "BOOLEAN")
            m.operation = "DIFFERENCE"
            m.solver = "EXACT"
            m.material_mode = "TRANSFER"
            m.object = c
        apply_modifiers(obj)
    for c in cutters:
        bpy.data.objects.remove(c)


def apply_modifiers(obj):
    """Bakes the object's modifier stack into its mesh."""
    if not obj.modifiers:
        return
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = bpy.data.meshes.new_from_object(evaluated)
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    bpy.data.meshes.remove(old)


def quad(name, corners, outward, mat):
    """A single-sided rectangle through four app-space corners (in order round it), facing the app direction `outward`."""
    bm = bmesh.new()
    verts = [bm.verts.new(tile(*c)) for c in corners]
    face = bm.faces.new(verts)
    bm.normal_update()
    if face.normal.dot(tile(*outward)) < 0:
        face.normal_flip()
    return mesh_object(name, bm, mat)


def cylinder(name, x, y, h0, h1, radius, mat, segments=16):
    """An upright cylinder centred on app (x, y)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=h1 - h0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=tile(x, y, (h0 + h1) / 2))
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)


def sphere(name, x, y, h, radius, mat, squash=1.0):
    """A low-poly sphere centred on app (x, y, h), `squash` times as tall as it is wide."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
    for v in bm.verts:
        v.co = tile(x, y, h) + Vector((v.co.x, v.co.y, v.co.z * squash))
    smooth_by_angle(bm)
    return mesh_object(name, bm, mat)


def pyramid(name, x0, y0, x1, y1, h0, h1, mat):
    """A four-sided pyramid on the rectangle app (x0, y0)-(x1, y1) at height h0, with its apex at h1."""
    bm = bmesh.new()
    base = [bm.verts.new(tile(x, y, h0)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    apex = bm.verts.new(tile((x0 + x1) / 2, (y0 + y1) / 2, h1))
    for i in range(4):
        bm.faces.new((base[i], base[(i + 1) % 4], apex))
    bm.faces.new(base)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_object(name, bm, mat)


def beam(name, a, b, size, mat):
    """A square-section bar `size` across, running between app points a and b (each (x, y, h))."""
    pa, pb = tile(*a), tile(*b)
    axis = pb - pa
    bm = bmesh.new()
    verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    turn = Vector((0, 0, 1)).rotation_difference(axis.normalized())
    for v in verts:
        v.co = turn @ Vector((v.co.x * size, v.co.y * size, v.co.z * axis.length)) + (pa + pb) / 2
    return mesh_object(name, bm, mat)


def _write(path, draco, textures, colours, lossless=False):
    """
    Writes the scene to a GLB. The defaults write no UVs, colours or attributes, and no compression. Textures are
    WebP, lossy unless `lossless` (quality 100, which Blender writes as lossless WebP).
    """
    options = {}
    if draco:
        options.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    if textures:
        options.update(export_texcoords=True, export_image_format="WEBP")
        if lossless:
            options.update(export_image_quality=100)
    if colours:
        options.update(export_vertex_color="ACTIVE")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
        **{
            "export_texcoords": False,
            "export_vertex_color": "NONE",
            **options,
        },
        export_tangents=False,
        export_attributes=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
    )
    print(f"wrote {path} ({os.path.getsize(path)} bytes)")


def export(path, draco=False, textures=False, colours=False):
    """Applies every modifier and transform, joins the scene into one object named after the file, and writes a GLB."""
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        apply_modifiers(o)
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = os.path.splitext(os.path.basename(path))[0]
    _write(path, draco, textures, colours)


def export_parts(path, keep, draco=True, textures=True, colours=False, lossless=False):
    """Joins every mesh object except those named in `keep` into one object named after the file, and writes a GLB.
    The kept objects stay separate nodes: they keep their location but have rotation and scale applied."""
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        apply_modifiers(o)
    kept = [o for o in objs if o.name in keep]
    joined = [o for o in objs if o.name not in keep]
    for o in bpy.context.scene.objects:
        o.select_set(o in kept)
    if kept:
        bpy.context.view_layer.objects.active = kept[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for o in bpy.context.scene.objects:
        o.select_set(o in joined)
    if joined:
        bpy.context.view_layer.objects.active = joined[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if len(joined) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = obj.data.name = os.path.splitext(os.path.basename(path))[0]
    _write(path, draco, textures, colours, lossless)
