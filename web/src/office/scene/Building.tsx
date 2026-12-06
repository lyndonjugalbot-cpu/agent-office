/** The building: floors, walls, furniture and lights, from buildingParts. Suspends while the models load. */
import { memo, useMemo, type JSX } from 'react';
import { ProjectBoard, WaterCooler } from '../models';
import { Coffee, onWallFace, Repeated, Single, Tiles, useFurnitureKit, useTileGeometries, WALL_COLOUR, type Box } from './Floor';
import { Lights } from './Lights';
import type { BuildingParts } from './parts';

export const Building = memo(function Building({ parts }: { parts: BuildingParts }): JSX.Element {
  const kit = useFurnitureKit();
  const geometry = useTileGeometries();

  const floors = useMemo(() => parts.floors.map((t): Box => ({ x: t.x + 0.5, z: t.y + 0.5, w: 1, d: 1, h: 1, color: t.color })), [parts.floors]);
  const walls = useMemo(() => parts.walls.map(({ rect, h }): Box => ({
    x: rect.x + rect.w / 2, z: rect.y + rect.h / 2, w: rect.w, d: rect.h, h, color: WALL_COLOUR,
  })), [parts.walls]);
  const width = Math.max(0, ...parts.walls.map((b) => b.rect.x + b.rect.w));
  const depth = Math.max(0, ...parts.walls.map((b) => b.rect.y + b.rect.h));

  const windows = useMemo(() => onWallFace(parts.windows, kit.windowWall), [parts.windows, kit.windowWall]);

  return (
    <group>
      {/* Height 0: the shadow camera frames the plan as it always has. */}
      <Lights width={width} depth={depth} height={0} />
      <Tiles items={floors} geometry={geometry.floor} receiveOnly />
      <Tiles items={walls} geometry={geometry.wall} />
      <Repeated model={kit.windowWall} at={windows} />
      <Repeated model={kit.desk} at={parts.desks} />
      <Repeated model={kit.screen} at={parts.screens} lift={kit.top} />
      <Repeated model={kit.keyboard} at={parts.keyboards} lift={kit.top} />
      <Repeated model={kit.chair} at={parts.chairs} />
      <Repeated model={kit.sofa} at={parts.sofas} />
      <Repeated model={kit.plant} at={parts.plants} />
      <Single model={kit.hiringDesk} at={parts.hiringDesk} />
      <Coffee model={kit.coffee} at={parts.coffee} top={kit.top} />
      <WaterCooler {...parts.water} />
      <ProjectBoard {...parts.board} />
    </group>
  );
});
