import type { HiredAgent } from '@agent-office/shared';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { AgentStatus } from '../panels/status';
import { useOffice } from '../state/store';
import { toScreen, type Cam, type View } from './camera';
import { FIGURE_H, WALL_HIGH, type WorldPt } from './iso';
import type { OfficeMap, RoomMap } from './layout';
import { gridCanvas } from './render';
import { CUSTOM, type CustomName } from './sprites';
import { ROOM_BACK } from './tiles';
import type { AgentVisual } from './visual';
import type { Walker } from './wander';

/**
 * DOM labels pinned to points on the map (lobby buttons, room signs, agent tags). Each anchor registers its element;
 * the office loop moves them every frame with a transform, so nothing re-renders while the camera or agents move.
 */
interface Anchor {
  el: HTMLElement;
  /** A world point (tiles, height, tiles). */
  at: WorldPt;
  /** When set, the anchor follows this agent's walker instead. */
  agentId: number | null;
  /** Last applied screen position; NaN forces the next frame to write. */
  px: number;
  py: number;
  shown: boolean;
}

export interface LabelRegistry {
  anchors: Map<string, Anchor>;
  /** The labels layer; its `data-compact` says whether name tags show names. */
  root: Pick<HTMLElement, 'dataset'> | null;
}
export const createLabelRegistry = (): LabelRegistry => ({ anchors: new Map(), root: null });

/** Below this zoom, name tags show the emoji only (full rooms in Overview would overlap); the name is in title and aria-label. */
export const COMPACT_BELOW = 36;

/** Tiles above the figure's head at which its tag sits. */
const TAG_RISE = 0.2;
/** Height of the lobby buttons over their piece. */
const LOBBY_SIGN_H = 1.2;
/** The point an agent's tag hangs from when the agent stands on tile (x, y). */
const headOf = (x: number, y: number): WorldPt => ({ x: x + 0.5, h: FIGURE_H + TAG_RISE, y: y + 0.5 });
const MARGIN = 160;

function LabelAnchor({ registry, id, at, agentId = null, align = 'bottom', children }: {
  registry: LabelRegistry; id: string; at: WorldPt; agentId?: number | null; align?: 'bottom' | 'center'; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { x, h, y } = at;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const anchor: Anchor = { el, at: { x, h, y }, agentId, px: NaN, py: NaN, shown: el.style.visibility === 'visible' };
    registry.anchors.set(id, anchor);
    return () => { if (registry.anchors.get(id) === anchor) registry.anchors.delete(id); };
  }, [registry, id, x, h, y, agentId]);
  return (
    // Hidden until the loop has placed it.
    <div ref={ref} className="pointer-events-none invisible absolute left-0 top-0 w-max will-change-transform">
      <div className={align === 'bottom' ? '-translate-x-1/2 -translate-y-full' : '-translate-x-1/2 -translate-y-1/2'}>{children}</div>
    </div>
  );
}

/** Called by the office loop after the camera and walkers have moved for this frame. */
export function positionLabels(registry: LabelRegistry, cam: Cam, view: View, walkers: readonly Walker[]): void {
  const byId = new Map(walkers.map((w) => [w.agentId, w]));
  for (const a of registry.anchors.values()) {
    const w = a.agentId === null ? undefined : byId.get(a.agentId);
    const p = w ? headOf(w.x, w.y) : a.at;
    const s = toScreen(cam, view, p);
    const visible = s.x > -MARGIN && s.x < view.width + MARGIN && s.y > -MARGIN && s.y < view.height + MARGIN;
    if (visible !== a.shown) { a.el.style.visibility = visible ? 'visible' : 'hidden'; a.shown = visible; }
    if (!visible) continue;
    const px = Math.round(s.x), py = Math.round(s.y);
    if (px === a.px && py === a.py) continue;
    a.px = px; a.py = py;
    a.el.style.transform = `translate(${px}px, ${py}px)`;
    // Anchors nearer the camera (larger x + y) draw over those further back.
    a.el.style.zIndex = String(Math.round((p.x + p.y) * 100));
  }
  const compact = cam.zoom < COMPACT_BELOW ? 'true' : 'false';
  if (registry.root && registry.root.dataset.compact !== compact) registry.root.dataset.compact = compact;
}

const pixel = 'border border-slate-400 bg-slate-950/90 rounded-none text-[11px] text-white';
const button = `pointer-events-auto whitespace-nowrap px-2 py-0.5 font-semibold hover:bg-slate-800 ${pixel}`;

const icon = (name: CustomName): string => gridCanvas(CUSTOM[name]).toDataURL();

function StatusIcon({ testId, title, name, className = '' }: { testId: string; title: string; name: CustomName; className?: string }) {
  const src = useMemo(() => icon(name), [name]);
  return (
    <img data-testid={testId} title={title} alt={title} src={src} width={32} height={32}
      style={{ imageRendering: 'pixelated' }} className={`-my-1 h-8 w-8 ${className}`} />
  );
}

const AgentLabel = memo(function AgentLabel({ agent, x, y, status, action, alert, tick, registry }: {
  agent: HiredAgent; /** The agent's chair tile, where the tag waits until its walker exists. */ x: number; y: number; status: AgentStatus; action: string | null; alert: boolean; tick: boolean; registry: LabelRegistry;
}) {
  const selectAgent = useOffice((s) => s.selectAgent);
  const id = agent.id;
  return (
    <LabelAnchor registry={registry} id={`agent:${id}`} at={headOf(x, y)} agentId={id}>
      <div className="flex flex-col items-center gap-0.5">
        {action && <p data-testid={`agent-bubble-${id}`} className={`max-w-40 truncate px-1.5 py-0.5 ${pixel}`}>{action}</p>}
        {status === 'waiting_for_you' && (
          <StatusIcon testId={`agent-flag-${id}`} title="Waiting for you" name="iconFlag" className="motion-safe:animate-pulse" />
        )}
        {status === 'queued' && <StatusIcon testId={`agent-clock-${id}`} title="Queued" name="iconClock" />}
        {alert && <StatusIcon testId={`agent-alert-${id}`} title="Needs a look" name="iconAlert" />}
        {tick && <StatusIcon testId={`agent-tick-${id}`} title="Done" name="iconTick" />}
        <button
          data-testid={`agent-tag-${id}`}
          data-status={status}
          title={agent.nickname}
          aria-label={agent.nickname}
          onClick={() => selectAgent(id)}
          className={`pointer-events-auto max-w-28 truncate whitespace-nowrap px-1.5 hover:bg-slate-700 ${pixel}`}
        >
          {agent.emoji}
          {/* Zoomed out (data-compact on the labels layer), the tag is the emoji alone. */}
          <span className="group-data-[compact=true]/labels:hidden"> {agent.nickname}</span>
        </button>
      </div>
    </LabelAnchor>
  );
});

const RoomSign = memo(function RoomSign({ room, registry, onRoom }: {
  room: RoomMap; registry: LabelRegistry; onRoom: (division: string) => void;
}) {
  return (
    <LabelAnchor registry={registry} id={`room:${room.division}`} align="center"
      at={{ x: room.inner.x + room.inner.w / 2, h: WALL_HIGH, y: room.inner.y + ROOM_BACK }}>
      <button data-testid={`room-sign-${room.division}`} onClick={() => onRoom(room.division)}
        style={{ borderColor: room.color }} className={`${button} border-2`}>
        {room.label}
      </button>
    </LabelAnchor>
  );
});

interface Props {
  map: OfficeMap;
  agents: ReadonlyMap<number, HiredAgent>;
  visuals: ReadonlyMap<number, AgentVisual>;
  focused: string | null;
  registry: LabelRegistry;
  /** A room sign was clicked: focus that room, or frame it again when it is already focused. */
  onRoom: (division: string) => void;
}

const IDLE: AgentVisual = { status: 'idle', action: null, alert: false, tick: false };

/** The DOM labels over the 3D view. Clicks on them never reach the view below. */
export function Labels({ map, agents, visuals, focused, registry, onRoom }: Props) {
  const setScreen = useOffice((s) => s.setScreen);
  const rootRef = useCallback((el: HTMLDivElement | null) => { registry.root = el; }, [registry]);
  const { hiringDesk: hd, projectBoard: pb } = map;
  const inFocus = useMemo(
    () => new Set(map.rooms.find((r) => r.division === focused)?.desks.map((d) => d.agentId) ?? []),
    [map, focused],
  );
  return (
    <div ref={rootRef} className="group/labels pointer-events-none absolute inset-0">
      <LabelAnchor registry={registry} id="lobby:hiring" at={{ x: hd.x + hd.w / 2, h: LOBBY_SIGN_H, y: hd.y + hd.h / 2 }}>
        <button data-testid="lobby-hiring-desk" className={button} onClick={() => setScreen('hiring')}>Hiring desk</button>
      </LabelAnchor>
      <LabelAnchor registry={registry} id="lobby:board" at={{ x: pb.x + pb.w / 2, h: LOBBY_SIGN_H, y: pb.y + pb.h / 2 }}>
        <button data-testid="lobby-project-board" className={button} onClick={() => setScreen('projects')}>Project board</button>
      </LabelAnchor>
      {map.rooms.map((r) => <RoomSign key={r.division} room={r} registry={registry} onRoom={onRoom} />)}
      {map.rooms.flatMap((r) => r.desks).map((d) => {
        const agent = agents.get(d.agentId);
        if (!agent) return null;
        const v = visuals.get(d.agentId) ?? IDLE;
        // Bubbles show in the focused room; in the overview only for agents waiting on the owner.
        const talking = focused ? inFocus.has(d.agentId) : v.status === 'waiting_for_you';
        return (
          <AgentLabel key={d.agentId} agent={agent} x={d.chair.x} y={d.chair.y}
            status={v.status} action={talking ? v.action : null} alert={v.alert} tick={v.tick} registry={registry} />
        );
      })}
    </div>
  );
}
