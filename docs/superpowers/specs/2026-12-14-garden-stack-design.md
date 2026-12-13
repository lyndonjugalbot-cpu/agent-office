# The building outside: Garden stack

**Status:** draft for the owner's review · **Date:** 2026-12-14 · **Replaces:** the tower look of
`2026-12-08-office-look-design.md` (its storey, lobby and roof modules). Nothing inside the floors changes, and neither
does the street.

The owner chose option **E2 · Garden stack** from the five exterior options in their Claude Design file. The board is
committed beside this spec as `2026-12-14-garden-stack/e2-garden-stack.png`, with its drawing as `.svg`. The board is
the authority: where this spec and the board disagree, the board wins. This spec settles what the board leaves open.

## What the board shows

- **Facade:** each storey is a graphite block with ribbon windows. A cream-trimmed slab caps it and reaches out past
  the walls on every side.
- **Planting:** a trough runs along the top edge of every slab, with plants hanging over it down the face below.
- **Floor names:** cream letters set into the right-hand (east) face of each block, with a small upright marker in the
  department colour in front of the name.
- **Stacking:** the blocks are staggered. Every other storey sits a little further toward the viewer's left.
- **Lobby:** a glass ground floor, lit warm, set back under the first storey on cream pillars, with double doors,
  planters and a bench.
- **Roof:** a helipad with a parked helicopter, the bolt sign in a warm-white ring on two posts, a small lawn with two
  trees, a planter of shrubs, and two air-conditioning units.

## What changes

### 1. The storey module (`storey.glb`)
- **Walls:** a graphite shell, `#2b2c45` (the board's face colour), set back **0.6 tile** from the storey's 22 × 15
  outline on every side.
- **Slab:** on top of the walls, at the full 22 × 15, a cream-trimmed slab 0.35 tall. Its top is `#494b64` and its
  edge is cream, `#eadfc8`. The overhang is the balcony line the plants hang from.
- **Ribbon windows:** one continuous band of glass from 0.55 to 2.55 up. Thin graphite mullions divide it into bays:
  7 on the south and north faces, 5 on the west face, and 3 on the east face. The lit-office pictures still hang
  behind the south and east bays.
- **Name panel:** the south end of the east face, from y 8 to y 15, is plain graphite with no windows. The floor's
  name sits there (section 5).
- **Trough and plants:** a planter trough 0.3 wide runs round the slab's top edge. Trailing plants hang over it in
  clumps 0.4 to 1.2 tall, three greens from the board (`#2b4832`, `#365c3e`, `#437545`), spaced irregularly but fixed
  per face. They're static, merged into the module and instanced per storey (see Performance).

### 2. The lobby module (`lobby.glb`)
- **Glass:** a full-height glass ground floor, set back **1.5 tiles** on the south and east faces under the first
  storey's slab, lit warm (today's reception pictures behind it).
- **Pillars:** cream pillars, `#cfc5b7`, at the slab's south and east corners and every second bay.
- **Entrance:** the double doors in the middle south bay, as today, and planters beside them.
- **Bench:** one bench on the forecourt, west of the doors.

### 3. The roof module (`roof.glb`)
It replaces today's skylight roof. From the board:
- **Helipad:** a dark circle 5 tiles across with a cream ring and eight small warm lights round it, in the
  south-east quarter.
- **Helicopter:** parked on the pad, cream body, dark rotor. It's static.
- **Bolt sign:** a warm-white ring with the bolt inside, standing on two posts toward the north-west. It glows like
  today's skylight.
- **Garden:** a lawn about 6 × 3 tiles along the north edge, with two small trees.
- **Planter:** a box of three shrubs on the west side.
- **Air conditioning:** two units on the east side, with today's fan discs.

The roof has no cream rim, because its slab is the top storey's slab.

### 4. Staggered storeys
- **Offsets:** each department storey shifts sideways in the view.
  - Odd storeys (1st, 3rd, …) move **0.6 east and 0.65 north**.
  - Even storeys move **0.6 west and 0.65 south**.
  - The lobby (storey 0) stays put.
  - The roof moves with the top storey.
- **Exterior only:** the offset applies only to the outside view. Inside a floor, the plan stays where it is today.
- **Hit boxes:** a storey's hit box and its sign follow the storey's offset.
- **Entering a floor:** while the storey you're entering fades out, its offset eases to zero, so the floor plan takes
  its place without a jump.
- **On the board:** the top storey (Support) sits nearly centred. The app keeps the alternation instead, so a new
  floor doesn't shift the ones below it.

### 5. Floor names set into the east face
- **Where:** each storey's sign sits on its east face's name panel (y 8 to 15), centred on it at y 11.5, 1.5 up
  from the storey floor. It moves with the storey's offset. This takes over PR #35's anchor.
- **How it looks:** there's no plate or glow. The name is in bold cream letters (`#eadfc8`) with a small upright
  marker in the department colour in front. The marker is part of the sign itself, not the 3D model. The text is skewed so it runs along the face, using the angle the camera's
  projection gives that face, so it looks set into the wall rather than floating in front.
- **What stays:** it remains a real button, so clicking it opens that floor and it keeps its test id.
- **Hover:** hovering a storey lights its name and trim.

### 6. Floor state
Today a coloured band round each storey glows in the department's colour, and pulses amber or red while the floor is
waiting for you or has an alert. The board has no band, so:
- **The marker carries the state.** It shows the department colour normally, and turns amber or red and pulses while
  the floor waits or alerts, with the same timing and Reduce Motion rule as today's band.
- **The windows keep today's states:** lit while agents work, dim while idle, washed amber or red.
- **No coloured band.** There is no department-coloured band on the outside any more.

## Unchanged
- the street, trees, cars and ground;
- every floor's inside;
- the number of storeys, one per floor;
- the drop and lift of storeys when you enter or leave a floor;
- the framing and zoom levels;
- the window pictures;
- the fallback drawing if the modules fail to load. Its blocks take the graphite and cream colours and the same
  stagger, so clicking still lines up, but they have no plants or roof garden.

## Performance
- **Plants:** the planting is the biggest risk, because the trees' start-up stutter came from detail. The hanging
  plants are part of the one storey model, shared by every storey, so ten storeys cost one model's worth of loading.
- **Triangle limit:** each storey model stays under **20,000 triangles** including plants, and each `.glb` under
  **400 KB**.
- **Frame rate:** the building view holds today's frame rate with ten storeys, measured the same way as the street
  detail work.

## How we know it works
- **Unit tests:**
  - storey offsets alternate and the lobby has none;
  - the roof follows the top storey;
  - hit boxes and sign anchors include the offset;
  - the marker takes the state colours;
  - the fallback still draws.
- **Model tests:** each new `.glb` exists, is under its size and triangle limits, and has the `trim` material the
  app lightens on hover. There is no `band` material.
- **Parity:** a screenshot of the building view with the same ten floors as the board, compared with the board piece
  by piece. Every difference is fixed or listed in the PR with why.
- **Browser tests:** the full suite passes, including clicking a floor's name and entering every floor.

## Out of scope
- The street and plaza the board draws around the building.
- An animated helicopter.
- Plants that sway.
- Any change to the floor interiors. Those are spec #36's.
