import type { ThreeEvent } from '@react-three/fiber';
import { memo } from 'react';
import type { Screen } from '../state/reduce';
import { useOffice } from '../state/store';
import { geometries, materials, toWorld } from './assets';
import { LabelAnchor, type LabelRegistry } from './Labels';
import type { Rect } from './layout';
import { CLICK_SLOP } from './Room';

const label = 'pointer-events-auto whitespace-nowrap rounded bg-slate-900/85 px-2 py-0.5 text-xs font-semibold text-white hover:bg-slate-800';

/** Where the lobby's two objects stand on the floor plan. */
function spots(lobby: Rect) {
  const midZ = lobby.z + lobby.depth / 2;
  return { desk: [lobby.x + lobby.width * 0.25, midZ] as const, board: [lobby.x + lobby.width * 0.75, midZ + 0.5] as const };
}

/**
 * The lobby at the front of the floor: the hiring desk opens the hiring screen and the project board the projects
 * screen.
 */
export const Lobby = memo(function Lobby({ lobby }: { lobby: Rect }) {
  const setScreen = useOffice((s) => s.setScreen);
  const open = (screen: Screen) => (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > CLICK_SLOP) return;
    e.stopPropagation();
    setScreen(screen);
  };
  const { desk, board } = spots(lobby);
  return (
    <>
      <mesh
        geometry={geometries.floor}
        material={materials.lobbyFloor}
        position={toWorld(lobby.x + lobby.width / 2, lobby.z + lobby.depth / 2)}
        scale={[lobby.width, 1, lobby.depth]}
      />
      <mesh geometry={geometries.box} material={materials.reception} position={toWorld(desk[0], desk[1], 0.5)} scale={[3, 1, 1]} onClick={open('hiring')} />
      <group onClick={open('projects')}>
        <mesh geometry={geometries.box} material={materials.boardFrame} position={toWorld(board[0], board[1], 1.2)} scale={[3.2, 2, 0.12]} />
        {/* The pinboard sits just in front of its frame, facing the camera. */}
        <mesh geometry={geometries.box} material={materials.board} position={toWorld(board[0], board[1] - 0.07, 1.25)} scale={[2.9, 1.7, 0.02]} />
      </group>
    </>
  );
});

export const LobbyLabels = memo(function LobbyLabels({ lobby, registry }: { lobby: Rect; registry: LabelRegistry }) {
  const setScreen = useOffice((s) => s.setScreen);
  const { desk, board } = spots(lobby);
  return (
    <>
      <LabelAnchor registry={registry} id="lobby:hiring" align="center" at={toWorld(desk[0], desk[1], 1.5)}>
        <button data-testid="lobby-hiring-desk" className={label} onClick={() => setScreen('hiring')}>Hiring desk</button>
      </LabelAnchor>
      <LabelAnchor registry={registry} id="lobby:board" align="center" at={toWorld(board[0], board[1], 2.5)}>
        <button data-testid="lobby-project-board" className={label} onClick={() => setScreen('projects')}>Project board</button>
      </LabelAnchor>
    </>
  );
});
