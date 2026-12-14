import type { HiredAgent } from '@agent-office/shared';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { AgentStatus } from '../panels/status';
import { useOffice } from '../state/store';
import { FRAME_MIN, toScreen, type Cam, type View } from './camera';
import { depth, FIGURE_H, type WorldPt } from './iso';
import type { FloorMap } from './layout';
import { gridCanvas, ICONS, type IconName } from './icons';
import { bandColour, signAnchor, signSkew, type WindowState } from './tower';
import type { AgentVisual } from './visual';
import type { Walker } from './wander';

/**
 * DOM labels pinned to points on the map (floor signs, lobby buttons, agent tags). Each anchor registers its element;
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
  /**
   * Set for the floor signs: past the furthest framing zoom they shrink with the building, so zooming out never leaves
   * the names bigger than the storeys they label. `ps` is the last applied scale.
   */
  scales?: boolean;
  ps?: number;
}

/** The labels layer: `data-compact` says whether name tags show names, `data-mode` which labels it holds. */
export type LabelLayer = Pick<HTMLElement, 'dataset' | 'style' | 'inert'>;

export interface LabelRegistry {
  anchors: Map<string, Anchor>;
  root: LabelLayer | null;
}
export const createLabelRegistry = (): LabelRegistry => ({ anchors: new Map(), root: null });

/** Below this zoom, name tags show the emoji only (a full floor zoomed out would overlap); the name is in title and aria-label. */
export const COMPACT_BELOW = 36;

/** Tiles above the figure's head at which its tag sits. */
const TAG_RISE = 0.2;
/** Height of the lobby buttons over their piece. */
const LOBBY_SIGN_H = 1.2;
/** The point an agent's tag hangs from when the agent stands on tile (x, y). */
/** Over a figure drawn at floor point (x, y). */
const headOf = (x: number, y: number): WorldPt => ({ x, h: FIGURE_H + TAG_RISE, y });
const MARGIN = 160;
/**
 * Added to an anchor's depth before it becomes a z-index: depth is negative at turns 1-3 (down to about -37 on a
 * 22 x 15 floor), and the z-index must stay positive, still ordered by depth, and under the floor bar (z 100000).
 */
export const DEPTH_OFFSET = 100;

function LabelAnchor({ registry, id, at, agentId = null, align = 'bottom', scales = false, children }: {
  registry: LabelRegistry; id: string; at: WorldPt; agentId?: number | null; align?: 'bottom' | 'center'; scales?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { x, h, y } = at;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const anchor: Anchor = { el, at: { x, h, y }, agentId, px: NaN, py: NaN, shown: el.style.visibility === 'visible', scales };
    registry.anchors.set(id, anchor);
    return () => { if (registry.anchors.get(id) === anchor) registry.anchors.delete(id); };
  }, [registry, id, x, h, y, agentId, scales]);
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
  const signScale = Math.min(1, cam.zoom / FRAME_MIN);
  for (const a of registry.anchors.values()) {
    const w = a.agentId === null ? undefined : byId.get(a.agentId);
    const p = w ? headOf(w.drawX, w.drawY) : a.at;
    const s = toScreen(cam, view, p);
    const visible = s.x > -MARGIN && s.x < view.width + MARGIN && s.y > -MARGIN && s.y < view.height + MARGIN;
    if (visible !== a.shown) { a.el.style.visibility = visible ? 'visible' : 'hidden'; a.shown = visible; }
    if (!visible) continue;
    const px = Math.round(s.x), py = Math.round(s.y);
    const scale = a.scales ? signScale : 1;
    if (px === a.px && py === a.py && scale === (a.ps ?? 1)) continue;
    a.px = px; a.py = py; a.ps = scale;
    // Scaled about the anchor point itself, which the sign is centred on.
    a.el.style.transform = scale === 1 ? `translate(${px}px, ${py}px)` : `translate(${px}px, ${py}px) scale(${scale})`;
    if (a.scales) a.el.style.transformOrigin = '0 0';
    // Anchors nearer the camera (larger depth) draw over those further back.
    a.el.style.zIndex = String(Math.round((depth(p.x, p.y, cam.turn) + DEPTH_OFFSET) * 100));
  }
  const compact = cam.zoom < COMPACT_BELOW ? 'true' : 'false';
  if (registry.root && registry.root.dataset.compact !== compact) registry.root.dataset.compact = compact;
}

/**
 * Called by the office loop each frame: a floor's labels (tags, bubbles, lobby buttons) fade with its contents during a
 * move, and while a move or a turn runs no label takes a click (inert). The building's signs stay at full opacity.
 */
export function stageLabels(registry: LabelRegistry, floorOpacity: number, inert: boolean): void {
  const root = registry.root;
  if (!root) return;
  const alpha = root.dataset.mode === 'floor' ? Math.min(1, Math.max(0, floorOpacity)) : 1;
  const opacity = alpha >= 1 ? '' : String(Math.round(alpha * 1000) / 1000);
  if (root.style.opacity !== opacity) root.style.opacity = opacity;
  if (root.inert !== inert) root.inert = inert;
}

const pixel = 'border border-slate-400 bg-slate-950/90 rounded-none text-[11px] text-white';
const button = `pointer-events-auto whitespace-nowrap px-2 py-0.5 font-semibold hover:bg-slate-800 ${pixel}`;

const icon = (name: IconName): string => gridCanvas(ICONS[name]).toDataURL();

function StatusIcon({ testId, title, name, className = '' }: { testId: string; title: string; name: IconName; className?: string }) {
  const src = useMemo(() => icon(name), [name]);
  return (
    <img data-testid={testId} title={title} alt={title} src={src} width={32} height={32}
      style={{ imageRendering: 'pixelated' }} className={`-my-1 h-8 w-8 ${className}`} />
  );
}

const AgentLabel = memo(function AgentLabel({ agent, x, y, status, action, alert, tick, registry }: {
  agent: HiredAgent; /** The agent's desk seat, where the tag waits until its walker exists. */ x: number; y: number; status: AgentStatus; action: string | null; alert: boolean; tick: boolean; registry: LabelRegistry;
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
        {status === 'waiting_for_plan' && <StatusIcon testId={`agent-plan-clock-${id}`} title="Waiting for your Claude plan" name="iconClock" />}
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

/** `marker`: the state marker's colour: the department's, amber while the floor waits for you, red on an alert. */
export interface FloorSign { id: string; label: string; color: string; windows: WindowState; at: WorldPt; marker: string }

/** The building view's labels: one name per storey, set into its east wall's name panel. */
export function floorSigns(floors: readonly FloorMap[], windows: readonly WindowState[]): FloorSign[] {
  return floors.map((f, i) => {
    const w = windows[i] ?? 'idle';
    return { id: f.id, label: f.label, color: f.color, windows: w, at: signAnchor(i), marker: bandColour(w, f.color) };
  });
}

/** The skew that lays a name along the east face (the same for every storey). */
const SIGN_SKEW = `skewY(${signSkew()}rad)`;

const SignLabel = memo(function SignLabel({ sign, index, hovered, registry, onFloor }: {
  sign: FloorSign; index: number; hovered: boolean; registry: LabelRegistry; onFloor: (i: number) => void;
}) {
  return (
    <LabelAnchor registry={registry} id={`floor:${sign.id}`} at={sign.at} align="center" scales>
      <button data-testid={`floor-sign-${sign.id}`} data-windows={sign.windows} data-hover={hovered ? 'true' : undefined}
        onClick={() => onFloor(index)}
        className="group/sign pointer-events-auto whitespace-nowrap bg-transparent px-1 text-[13px] font-bold text-[#eadfc8] [text-shadow:0_1px_2px_rgb(0_0_0/0.8)] hover:text-white data-[hover=true]:text-white">
        <span className="flex items-center gap-1.5" style={{ transform: SIGN_SKEW }}>
          <span data-marker="" aria-hidden className={`h-4 w-1.5 rounded-sm${sign.windows === 'waiting' || sign.windows === 'alert' ? ' sign-pulse' : ''}`}
            style={{ backgroundColor: sign.marker }} />
          {sign.label}
        </span>
      </button>
    </LabelAnchor>
  );
});

interface Shared {
  agents: ReadonlyMap<number, HiredAgent>;
  visuals: ReadonlyMap<number, AgentVisual>;
  registry: LabelRegistry;
}
type Props = Shared & (
  | {
    mode: 'building'; floors: readonly FloorMap[]; windows: readonly WindowState[];
    /** The storey under the pointer, or null. */
    hovered: number | null;
    /** A floor's sign was clicked. */
    onFloor: (index: number) => void;
  }
  | { mode: 'floor'; floor: FloorMap }
);

const IDLE: AgentVisual = { status: 'idle', action: null, alert: false, tick: false };

/** The DOM labels over the 3D view: floor signs in the building view; agent tags (and the lobby buttons) in a floor. */
export function Labels(props: Props) {
  const { registry } = props;
  const rootRef = useCallback((el: HTMLDivElement | null) => { registry.root = el; }, [registry]);
  return (
    // `isolate`: the anchors' z-indexes stay inside this layer, which paints over the canvas and under the floor bar.
    <div ref={rootRef} data-testid="office-labels" data-mode={props.mode} className="group/labels pointer-events-none absolute inset-0 isolate">
      {props.mode === 'building' ? <BuildingLabels {...props} /> : <FloorLabels {...props} />}
    </div>
  );
}

function BuildingLabels({ floors, windows, hovered, onFloor, registry }: Extract<Props, { mode: 'building' }>) {
  const signs = useMemo(() => floorSigns(floors, windows), [floors, windows]);
  return signs.map((sign, i) => (
    <SignLabel key={sign.id} sign={sign} index={i} hovered={hovered === i} registry={registry} onFloor={onFloor} />
  ));
}

function FloorLabels({ floor, agents, visuals, registry }: Extract<Props, { mode: 'floor' }>) {
  const setScreen = useOffice((s) => s.setScreen);
  const { hiringDesk: hd, projectBoard: pb } = floor;
  return (
    <>
      {hd && (
        <LabelAnchor registry={registry} id="lobby:hiring" at={{ x: hd.x + hd.w / 2, h: LOBBY_SIGN_H, y: hd.y + hd.h / 2 }}>
          <button data-testid="lobby-hiring-desk" className={button} onClick={() => setScreen('hiring')}>Hiring desk</button>
        </LabelAnchor>
      )}
      {pb && (
        <LabelAnchor registry={registry} id="lobby:board" at={{ x: pb.x + pb.w / 2, h: LOBBY_SIGN_H, y: pb.y + pb.h / 2 }}>
          <button data-testid="lobby-project-board" className={button} onClick={() => setScreen('projects')}>Project board</button>
        </LabelAnchor>
      )}
      {floor.desks.map((d) => {
        const agent = agents.get(d.agentId);
        if (!agent) return null;
        const v = visuals.get(d.agentId) ?? IDLE;
        // Everyone on the floor you are in shows their bubble.
        return (
          <AgentLabel key={d.agentId} agent={agent} x={d.seat.x} y={d.seat.y}
            status={v.status} action={v.action} alert={v.alert} tick={v.tick} registry={registry} />
        );
      })}
    </>
  );
}
