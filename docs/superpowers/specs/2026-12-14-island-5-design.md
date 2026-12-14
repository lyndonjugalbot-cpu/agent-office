# Island 5 · Archipelago: the city as a floating island

**Status:** draft for review · **Date:** 2026-12-14 · **Board:** `2026-12-14-island-5/island-5-archipelago.png` (from the owner's Claude Design file, board "Island 5 · Archipelago") · **Data:** `2026-12-14-island-5/island-5-outline.json`

The board wins wherever it and this text disagree.

## Goal

The city stops being a flat square of ground. It becomes the largest island of a small archipelago floating in the sunset sky. The building, its storeys, the floors inside and the camera framing stay exactly as they are. This is the first step of the owner's "mini island world". The wheel's far zoom steps (11, 7, 5) now show the whole archipelago.

From the board:
- **Main island:** an organic shape with bays and headlands. Today's crossroads, streets, trees and lamps sit on top, with a sea and a beach round its back two sides.
- **Underneath:** layered, faceted rock, with roots and grass hanging from the rim.
- **Water:** two long waterfalls pour off the sea at the island's left and right corners.
- **Around it:** four small islets drift at different heights. One has a lighthouse, and two sailboats sit on the sea.

## Units and the board

- **Units:** the board's tiles are the app's tiles. The tower's plaza on the board is 22 tiles wide, the same as `FLOOR_W`.
- **Roads:** the board draws them narrower than the app does. The front road is 4 tiles wide there instead of 6, and the side road 3.6 instead of 6.
- **Ruling:** the app keeps its 6-tile roads, 2-tile pavements and crossroads exactly where they are. The island outline is converted with that difference added back: +2.4 tiles east of the side road, +2.0 south of the front road. The outline then sits the same distance from the roads as on the board.

Every figure below is in app tiles, with the tower at x 0–22, y 0–15 and the crossroads at x 24–30, y 17–23. Turn 0 is the board's view: +x runs down-right on screen and +y down-left.

## 1. The main island's top

**Outline.** The `island` polygon in the data file: 56 points, spanning x −16.4 to 37.0 and y −17.4 to 30.4, about 53 × 48 tiles. It replaces `GROUND` (the 70 × 70 square) as the city's ground. Nothing on the ground is drawn outside it.

**Land and sea.** The `land` polygon in the data file is the shoreline, which bends with bays and headlands:
- **Back sides:** it runs about 5 tiles west of the tower (x ≈ −4 to −7) and about 6 tiles north of it (y ≈ −5 to −8). Between the shoreline and the outline is sea, roughly 10 tiles wide.
- **Front sides:** on the south and east the land reaches the rim, so there is grass all the way to the edge.

The water and shore are drawn in this order, from the outline inwards. Each width is measured out from the shoreline:

| Layer | Colour | Width from the shoreline |
|---|---|---|
| Sea, filling the outline | gradient `#2f6f9c` (back) to `#4c9bb8` (near the shore) | out to the rim |
| Outer shallows | `#8fe0dc` at 20% | 5.2 tiles |
| Inner shallows | `#a8ece4` at 30% | 3.4 tiles |
| Foam line | `#ffffff` at 55% | 2.3 tiles |
| Beach | `#c8b79a` | 1.9 tiles |
| Grass, inside the shoreline | `#62805f` | the land itself |

The bands follow the shoreline's bends, so the beach and shallows wave as they do on the board. The sea is flat and slightly lower than the grass, as today's ground. Its surface may shimmer gently, but no waves move it.

**Roads and pavements** keep today's positions and are cut to the island:
- **Back ends:** they stop at the beach. The front road starts at x ≈ −3 and the side road at y ≈ −4, each finished with a kerb, with no road in the sand or the sea.
- **Front ends:** both run on to the rim (the front road to x ≈ 36, the side road to y ≈ 28), where they end at the island's edge.
- **Markings:** crossings, dashes and the traffic lights are unchanged.

**What stays on top.** Every tree, lamp, bench, flower bed, hedge, rock, bollard and person route is kept only where it stands on grass or pavement, at least 1 tile in from the rim and clear of the beach. Anything in the sea, on the sand or past the rim is dropped. Today's eleven groves are cut the same way; none are added or moved.

## 2. The rim and the underside

**Rim:** wherever the land reaches the edge (front sides), the island shows a 0.4-tile soil band:
- **Soil band:** faces in `#563a2c` (top), `#4b3227` (lit side) and `#3e2922` (shade side).
- **Grass fringe:** hangs down the band in strands of `#35603a`, `#47803f` and `#62984a`, 0.8 to 3.5 tiles long, a strand about every 0.6 tiles.
- **Sea edge:** where the sea meets the rim (the back sides), the sea's edge is the rim, with no soil band.

**Underside:** a single faceted, low-poly rock mass hung under the whole outline.
- **Depth:** about 8 tiles deep at the rim, falling to stalactite points up to 13 tiles down, with the deepest part toward the front middle, as drawn.
- **Colours:** facets in `#3c3647`, `#2f2a38`, `#443d4b` and `#352f3c`, warming to the soil browns in the top 2 tiles.
- **Light:** the rock takes the scene's sun and sky light like the building does.

## 3. Waterfalls

There are two, each pouring from the sea over the rim:
- **Left fall:** at the island's west corner (about x −16, y 10).
- **Right fall:** at its east corner (about x 36, y 6).

Each fall is:
- **Shape:** about 1.5 tiles wide, dropping about 22 tiles, past the bottom of the rock.
- **Colour:** a gradient from `#d9f6fb` at 95% at the lip to clear at the bottom.
- **Motion:** a slow downward scroll of its texture.
- **Light:** unlit, with no shadow.

The positions are read off the board and are approximate; the screenshot check settles them.

## 4. The islets

These are four separate small islands. Each has:
- **Top:** an irregular grass top, `#62805f`.
- **Rim:** the same soil band and grass fringe as the main island.
- **Underside:** a faceted rock cone underneath, about 1.5 times as deep as the islet is wide.

The board can't separate an islet's height from its distance. The positions below are the board's islets converted at a chosen height, so they are approximate; the screenshot check settles them.

| Islet (as seen at turn 0) | Centre (x, y) | Top height | Radius | On it |
|---|---|---|---|---|
| Upper left | −24, 21 | +4 | 5 | one round tree and one pine |
| Lower left | −4, 36 | −14 | 7.5 | four pines and one round tree |
| Front | 32, 30 | −22 | 4.5 | one round tree |
| Right | 40, 7 | −12 | 6.5 | the lighthouse and one round tree |

**Trees:** they reuse today's street tree models (`round` and `pine` species).

**Lighthouse:** about 4 tiles tall.
- **Tower:** a white tower with two red bands and a dark railed gallery.
- **Lamp:** a warm lamp room that glows like the lit windows, with a dark cap.
- **Beam:** one soft beam turns slowly, once every 12 seconds.

**Motion:** the islets bob very slowly up and down, by 0.3 tiles over 8 to 11 seconds, each out of step with the others. The main island doesn't move.

## 5. Sailboats and clouds

**Sailboats:** two small boats, each with a white sail and a dark hull. They rock gently in place and don't sail anywhere.
- **First boat:** on the sea west of the tower's beach (about x −10, y 2).
- **Second boat:** at the sea's edge by the right waterfall (about x 37, y 0).

**Clouds:** soft, flat, pale clusters of overlapping ellipses in `#fff6ee` at 35–40% opacity.
- **Placement:** one cluster high behind the tower, and about three below the islands, like the faint ones on the board.
- **Motion:** they drift sideways very slowly and wrap round.

## 6. What doesn't change

- **The building:** the tower, storeys, lobby, roof, floor names and their scaling, plus the floors and everything inside.
- **Framing:** the camera framing and zoom steps. The overview still frames the tower and the crossroads (`STREET_FRAME`).
- **Light and sky:** the sunset sky, the lights and the warm building.
- **Street life:** the traffic lights, the cars' look and speed, and the people's look and speed.

## 7. Behaviour changes that follow

- **Cars:** each lane runs the length of its road on the island. That is from the beach kerb to the rim for the front and side roads; today every lane is 70 tiles. Cars fade in and out over the last 2 tiles at each end, as today at the ground's edges, and the spacing between them is unchanged.
- **People:** each pavement route is cut to the island in the same way, and people fade in and out at each end.
- **Camera clamp:** in the building view, the camera's centre is kept over the island's outline instead of the old square. The tower's own screen box stays allowed, so its roof can still be centred close up. Far out, the islets may sit off-centre; that's fine.

## 8. How it's built

**In code:** the island's top is drawn from the outline data: the sea, the shore bands, the grass, and the roads and pavements cut to the outline. The data is kept as a typed module (for example `web/src/office/island.ts`). Tests and the drawing both read the same numbers.

**In Blender:** a scripted file (for example `art/blender/island.py`, built by `pnpm art`) builds the remaining models into `web/public/assets/office-look/`:
- the main underside with the soil band and fringe, fitted to the same outline;
- the four islets with their rock, without trees, since trees are placed in code;
- the lighthouse;
- a sailboat.

If any model fails to load, the island still shows its top and a plain dark slab underneath, as the building has a plain fallback today.

**Speed limits** (the trees once caused a start-up stutter, so these are firm):
- **Island top:** one merged mesh for the grass, shore bands and sea.
- **Underside:** at most 6,000 triangles.
- **Each islet:** at most 2,500 triangles.
- **Lighthouse and sailboat:** at most 1,500 triangles each.
- **Waterfalls and clouds:** flat planes, with no extra lights.
- **Frame rate:** the building view must hold the same frame rate as today with all agents working.

## 9. Checks

- **The island's shape:** tests check that the outline is a simple polygon and contains the tower, its plaza, the crossroads and every traffic light.
- **Roads:** tests check that each road ends at the beach kerb at the back and at the rim at the front.
- **Things on the island:** every kept tree, prop and person route lies on grass or pavement, inside the land, at least 1 tile from the rim.
- **Cars and people:** lane lengths match their roads, and cars and people fade at both ends.
- **Camera:** the building-view clamp keeps the centre over the island, and the roof can still be centred.
- **Models:** each model stays within its triangle limit.
- **Browser tests:** the full suite passes.
- **Against the board:** screenshots of the building view at turn 0, at the overview zoom and at zoom 7, are compared with the board piece by piece. The island's shape, the sea and beach, the rim, the underside, the waterfalls, the islets, the lighthouse, the boats and the clouds should all match the board. The approximate positions are settled here.

## 10. Build split

The build splits into two PRs, so finished work lands even if the owner's plan limit runs out:
- **PR A, the island top:** the outline, sea, shore, grass, roads and props cut to the island, plus the car and people lanes and the camera clamp. The plain dark slab shows underneath until PR B.
- **PR B, the rest:** the Blender underside and rim, the waterfalls, the islets, the lighthouse, the sailboats and the clouds.
