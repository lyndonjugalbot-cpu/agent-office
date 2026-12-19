"""
Renders the window pictures (spec 3, section 5.1) with EEVEE and writes them to the output directory: four lit offices,
office-a.png to office-d.png, and two lit receptions, reception-a.png and reception-b.png.

Each is a small room, 3.0 wide, 2.3 tall and 2.0 deep, seen through its open front. The camera frames a window of the
bay's shape (2.6 x 2.0) on the room's front, so the picture fits the bay without stretching even though the image is
512 x 384. The furniture is the Kenney Furniture Kit (CC0) already in the repo. The light is kept strong and simple, a
warm ceiling pool and a glowing screen, so each picture still reads as a lit office when the app shows it small.

The scene is in Blender's own space: x across the room, y into it from the open front (y = 0) to the back wall
(y = ROOM_D), z up.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from common import DIMS, box, linear, material, out_dir, reset  # noqa: E402

KIT = os.path.join(HERE, "..", "..", "web", "public", "assets", "kenney", "furniture-kit")

ROOM_W, ROOM_H, ROOM_D = 3.0, 2.3, 2.0
BAY_W, BAY_H = DIMS["bay"]["w"], DIMS["bay"]["h"]
WIDTH, HEIGHT = 512, 384
CAMERA_BACK, CAMERA_Z, FRAME_Z = 3.5, 1.7, 1.15  # the camera's distance from the front, its height, the frame's centre
SCALE = 2.0  # kit models are about half size against the room; the corner desk is drawn smaller to fit
KEY = "#ffcf99"  # the warm ceiling light
SCREEN = "#a5ecff"  # cyan-white


# The walls and ceiling glow faintly in their own colour. A dark navy wall lit only by warm light would render a muddy
# brown; this keeps it navy where the ceiling light does not reach.
def back_wall():
    return material("back_wall", "#22203f", emission="#22203f", strength=0.6, roughness=0.9)


def side_wall():
    return material("side_wall", "#2b2850", emission="#2b2850", strength=0.5, roughness=0.9)


def floor():
    return material("floor", "#9c6c4a", roughness=0.7)


def ceiling():
    return material("ceiling", "#3a3658", emission="#3a3658", strength=0.5, roughness=0.9)


def ceiling_light():
    return material("ceiling_light", KEY, emission=KEY, strength=6)


def screen_glow():
    return material("screen_glow", "#0d1b2a", emission=SCREEN, strength=1.0)  # all glow: the room's light adds none


def counter_top():
    return material("counter", "#e8e2d6", roughness=0.5)


def dark():
    return material("dark", "#1c1a2e", roughness=0.6)


def slab(name, x0, y0, z0, x1, y1, z1, mat):
    """A box in this scene's space: x0..x1 across, y0..y1 into the room, z0..z1 up."""
    return box(name, x0, -y1, z0, x1, -y0, z1, mat)  # common.box takes app coordinates, whose y is Blender's -y


def room():
    """The floor, ceiling and three walls, each 0.1 thick; the front is open."""
    t = 0.1
    slab("floor", -ROOM_W / 2 - t, 0, -t, ROOM_W / 2 + t, ROOM_D + t, 0, floor())
    slab("ceiling", -ROOM_W / 2 - t, 0, ROOM_H, ROOM_W / 2 + t, ROOM_D + t, ROOM_H + t, ceiling())
    slab("back", -ROOM_W / 2 - t, ROOM_D, 0, ROOM_W / 2 + t, ROOM_D + t, ROOM_H, back_wall())
    slab("left", -ROOM_W / 2 - t, 0, 0, -ROOM_W / 2, ROOM_D, ROOM_H, side_wall())
    slab("right", ROOM_W / 2, 0, 0, ROOM_W / 2 + t, ROOM_D, ROOM_H, side_wall())


def light(name, kind, at, colour, power, tilt=0, **settings):
    """
    A light at `at`. It points straight down, tilted `tilt` degrees about x: towards the back wall when positive, out
    of the room towards the camera when negative.
    """
    data = bpy.data.lights.new(name, kind)
    data.color = linear(colour)
    data.energy = power
    for k, v in settings.items():
        setattr(data, k, v)
    obj = bpy.data.objects.new(name, data)
    obj.location = at
    obj.rotation_euler = (math.radians(tilt), 0, 0)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def ceiling_pool(x, y, power=400):
    """
    The warm ceiling light over (x, y): a glowing panel, and a soft spot that pools its light below. A dimmer warm fill
    from the front lights the furniture's faces, which the camera sees.
    """
    slab("lamp_panel", x - 0.45, y - 0.2, ROOM_H - 0.03, x + 0.45, y + 0.2, ROOM_H, ceiling_light())
    light("pool", "SPOT", (x, y, ROOM_H - 0.05), KEY, power, spot_size=math.radians(95), spot_blend=0.9,
          shadow_soft_size=0.3)
    light("fill", "AREA", (x, 0.3, ROOM_H - 0.15), KEY, 50, tilt=40, size=1.6)


def place(model, x, y, turn=0, on=0.0, scale=SCALE):
    """
    Imports a kit model, scaled and turned `turn` degrees about the vertical, with its footprint centred on (x, y) and
    its base at height `on`. Returns its objects.
    """
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(KIT, model + ".glb"))
    parts = [o for o in bpy.data.objects if o not in before]
    holder = bpy.data.objects.new(model, None)
    bpy.context.scene.collection.objects.link(holder)
    for o in parts:
        if o.parent is None:
            o.parent = holder
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(c) for o in parts if o.type == "MESH" for c in o.bound_box]
    lo = Vector([min(c[i] for c in corners) for i in range(3)])
    hi = Vector([max(c[i] for c in corners) for i in range(3)])
    to_origin = Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
    holder.matrix_world = (Matrix.Translation((x, y, on)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
                           @ Matrix.Scale(scale, 4) @ to_origin)
    return parts


def top_of(parts):
    """The height of the top of a placed model."""
    bpy.context.view_layer.update()
    return max((o.matrix_world @ Vector(c)).z for o in parts if o.type == "MESH" for c in o.bound_box)


def screen(x, y, on):
    """A computer screen standing at height `on`. Its display, the kit model's 'metal' material, glows."""
    for part in place("computerScreen", x, y, on=on):
        for slot in part.material_slots:
            if slot.material and slot.material.name.split(".")[0] == "metal":
                slot.material = screen_glow()
    light("screen_light", "AREA", (x, y - 0.35, on + 0.3), SCREEN, 6, tilt=-90, size=0.6)


def wall_screen(x, z, w=0.9, h=0.55):
    """A screen hung on the back wall: a dark bezel round a glowing display."""
    slab("wall_screen", x - w / 2, ROOM_D - 0.05, z - h / 2, x + w / 2, ROOM_D, z + h / 2, dark())
    slab("wall_display", x - w / 2 + 0.04, ROOM_D - 0.055, z - h / 2 + 0.04, x + w / 2 - 0.04, ROOM_D - 0.05,
         z + h / 2 - 0.04, screen_glow())
    light("screen_light", "AREA", (x, ROOM_D - 0.1, z), SCREEN, 10, tilt=-90, size=0.8)


def office_a():
    ceiling_pool(-0.3, 1.3)
    desk = place("desk", -0.35, 1.5)
    screen(-0.45, 1.55, on=top_of(desk))
    place("chairDesk", 0.2, 0.85, turn=200)
    place("pottedPlant", 1.1, 1.6)


def office_b():
    ceiling_pool(0, 1.3, power=550)
    for x, chair in ((-0.75, -0.2), (0.75, 1.1)):
        desk = place("desk", x, 1.5)
        screen(x - 0.1, 1.55, on=top_of(desk))
        place("chairDesk", chair, 0.85, turn=195)


def office_c():
    ceiling_pool(-0.3, 1.3)
    desk = place("deskCorner", -0.65, 1.2, turn=90, scale=1.6)
    screen(-0.4, 1.65, on=top_of(desk))
    place("chairDesk", 0.25, 0.9, turn=210)
    place("pottedPlant", 1.1, 1.55)


def office_d():
    ceiling_pool(-0.2, 1.3)
    place("loungeSofa", -0.35, 1.5)
    wall_screen(0.75, 1.45)
    place("pottedPlant", -1.25, 1.6)


def reception_a():
    ceiling_pool(0.1, 1.3, power=500)
    desk = place("deskCorner", 0.2, 1.2, scale=1.6)
    screen(0.3, 1.55, on=top_of(desk))
    place("pottedPlant", -1.0, 1.6)
    place("pottedPlant", -1.3, 1.35)


def reception_b():
    ceiling_pool(-0.1, 1.3, power=500)
    place("loungeSofa", -0.55, 1.5)
    counter_h = 0.9
    slab("counter", 0.65, 1.45, 0, 1.4, 1.95, counter_h, counter_top())
    place("kitchenCoffeeMachine", 1.0, 1.7, on=counter_h)
    place("pottedPlant", -1.3, 1.65)


PICTURES = {
    "office-a.png": office_a,
    "office-b.png": office_b,
    "office-c.png": office_c,
    "office-d.png": office_d,
    "reception-a.png": reception_a,
    "reception-b.png": reception_b,
}


def setup_render():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 128
    scene.eevee.shadow_ray_count = 4  # smooth soft shadows: their grain would also make the PNGs bigger
    scene.eevee.shadow_step_count = 16
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    scene.render.resolution_percentage = 100
    # Pixels a little taller than wide, so the 4:3 image holds the bay's 2.6:2.0 view without stretching.
    scene.render.pixel_aspect_x = 1.0
    scene.render.pixel_aspect_y = (WIDTH / HEIGHT) / (BAY_W / BAY_H)
    scene.render.dither_intensity = 0  # dither noise would make the PNGs much bigger
    for setting in [a for a in dir(scene.render) if a.startswith("use_stamp_")]:
        setattr(scene.render, setting, False)  # no render date, time or file name written into the PNGs
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    out = scene.render.image_settings
    out.file_format = "PNG"
    out.color_mode = "RGB"
    out.color_depth = "8"
    out.compression = 90

    world = bpy.data.worlds.get("night") or bpy.data.worlds.new("night")
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*linear("#1a1838"), 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world


def camera():
    """Looks straight into the room. The frame is the bay's shape at the room's front, centred at FRAME_Z."""
    cam = bpy.data.cameras.new("camera")
    cam.sensor_fit = "HORIZONTAL"
    cam.lens = cam.sensor_width * CAMERA_BACK / BAY_W
    cam.shift_y = (FRAME_Z - CAMERA_Z) / BAY_W  # shift is a fraction of the frame's width
    cam.clip_start = 0.1
    obj = bpy.data.objects.new("camera", cam)
    obj.location = (0, -CAMERA_BACK, CAMERA_Z)
    obj.rotation_euler = (math.radians(90), 0, 0)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.scene.camera = obj


def main():
    out = out_dir()
    setup_render()
    for file, build in PICTURES.items():
        reset()
        camera()
        room()
        build()
        path = os.path.join(out, file)
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print(f"wrote {path} ({os.path.getsize(path)} bytes)")


main()
