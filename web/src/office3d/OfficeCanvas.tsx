import type { HiredAgent, Task } from '@agent-office/shared';
import { Stats } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useOffice } from '../state/store';
import { AgentFigure, AgentTag } from './AgentFigure';
import { disposeAssets } from './assets';
import { FOV } from './camera-math';
import { CameraRig } from './CameraRig';
import { Desks, type DeskSpot } from './Desks';
import { createLabelRegistry, LabelProjector, type LabelRegistry } from './Labels';
import { layoutOffice, type OfficeLayout } from './layout';
import { Lobby, LobbyLabels } from './Lobby';
import { Room, RoomSign } from './Room';
import { agentVisual, nextTickExpiry, type AgentVisual } from './visual';

/** True when the browser can create a WebGL context. The probe context is released straight away. */
function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

function Unavailable() {
  return (
    <div data-testid="office-3d-unavailable" className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-400">
      3D view unavailable. Use the team list and the buttons above.
    </div>
  );
}

/** Any error from the 3D view (a refused or lost WebGL context, say) leaves the panels working. */
class OfficeErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(error: unknown): void {
    console.error('3D view failed:', error);
  }
  render(): ReactNode {
    return this.state.failed ? <Unavailable /> : this.props.children;
  }
}

/** The 3D office behind the panels (§11.1–11.3). Without WebGL it shows a short message instead. */
export function OfficeView() {
  const focused = useOffice((s) => s.focusedDivision);
  const [webgl] = useState(webglAvailable);
  return (
    // `isolate` keeps the labels' z-indexes inside this layer, under the panels drawn over it.
    <div data-testid="office-3d" data-focused={focused ?? ''} className="absolute inset-0 isolate overflow-hidden">
      {webgl ? (
        <OfficeErrorBoundary>
          <Office />
        </OfficeErrorBoundary>
      ) : (
        <Unavailable />
      )}
    </div>
  );
}

/** Everything the office shows, derived from the snapshot. */
interface OfficeModel {
  layout: OfficeLayout;
  desks: DeskSpot[];
  agents: Map<number, HiredAgent>;
  visuals: Map<number, AgentVisual>;
  working: ReadonlySet<number>;
}

/** `Date.now()` as of the last task change, refreshed when a done tick should go (one timer, not one per figure). */
function useTickClock(tasks: Task[]): number {
  const [wake, setWake] = useState(0);
  // Recomputed on purpose when the tasks change or the timer fires.
  const now = useMemo(() => Date.now(), [tasks, wake]);
  useEffect(() => {
    const next = nextTickExpiry(tasks, now);
    if (next === null) return;
    const timer = setTimeout(() => setWake((n) => n + 1), next - now + 20);
    return () => clearTimeout(timer);
  }, [tasks, now]);
  return now;
}

function useOfficeModel(): OfficeModel {
  const team = useOffice((s) => s.snapshot!.team);
  const departments = useOffice((s) => s.snapshot!.departments);
  const tasks = useOffice((s) => s.snapshot!.tasks);
  const seen = useOffice((s) => s.seenAlerts);
  const now = useTickClock(tasks);
  const layout = useMemo(() => layoutOffice(departments, team), [departments, team]);
  const agents = useMemo(() => new Map(team.map((a) => [a.id, a])), [team]);
  const desks = useMemo<DeskSpot[]>(() => layout.rooms.flatMap((r) => r.desks), [layout]);
  const visuals = useMemo(
    () => new Map(desks.map((d) => [d.agentId, agentVisual(d.agentId, tasks, seen, now)])),
    [desks, tasks, seen, now],
  );
  const working = useMemo(
    () => new Set([...visuals].filter(([, v]) => v.status === 'working').map(([id]) => id)),
    [visuals],
  );
  return { layout, desks, agents, visuals, working };
}

function Office() {
  const visible = useOffice((s) => s.screen === 'office');
  const model = useOfficeModel();
  const [labels] = useState(createLabelRegistry);
  const [stats] = useState(() => new URLSearchParams(window.location.search).get('stats') === '1');
  useEffect(() => disposeAssets, []);
  // Frames are drawn on demand (a change, a camera move, a working agent's typing). `?stats=1` draws every frame so the
  // fps counter measures the scene. Nothing is drawn while another screen covers the office.
  const frameloop = !visible ? 'never' : stats ? 'always' : 'demand';
  return (
    <>
      <Canvas frameloop={frameloop} flat dpr={[1, 2]} camera={{ fov: FOV, near: 0.1, far: 1000 }}>
        <color attach="background" args={['#0f1115']} />
        <ambientLight intensity={1.4} />
        <directionalLight position={[8, 20, 12]} intensity={1.6} />
        <OfficeScene model={model} visible={visible} />
        <LabelProjector registry={labels} />
        {stats && <Stats />}
      </Canvas>
      <OfficeLabels model={model} registry={labels} />
    </>
  );
}

const IDLE: AgentVisual = { status: 'idle', action: null, alert: false, tick: false };

function OfficeScene({ model, visible }: { model: OfficeModel; visible: boolean }) {
  const { layout, desks, agents, visuals, working } = model;
  const invalidate = useThree((s) => s.invalidate);
  // Draw a frame for every change the scene shows, and when the office comes back into view.
  useEffect(() => invalidate(), [invalidate, layout, visuals, visible]);
  return (
    <>
      <CameraRig layout={layout} />
      <Lobby lobby={layout.lobby} />
      {layout.rooms.map((r) => <Room key={r.division} room={r} />)}
      <Desks desks={desks} glowing={working} />
      {desks.map((d) => {
        const agent = agents.get(d.agentId);
        return agent && <AgentFigure key={d.agentId} agent={agent} desk={d.position} working={working.has(d.agentId)} />;
      })}
    </>
  );
}

/** The DOM labels over the canvas: lobby buttons, room signs and agent tags. Clicks on them never reach the canvas. */
function OfficeLabels({ model, registry }: { model: OfficeModel; registry: LabelRegistry }) {
  const { layout, desks, agents, visuals } = model;
  return (
    <div className="pointer-events-none absolute inset-0">
      <LobbyLabels lobby={layout.lobby} registry={registry} />
      {layout.rooms.map((r) => <RoomSign key={r.division} room={r} registry={registry} />)}
      {desks.map((d) => {
        const agent = agents.get(d.agentId);
        if (!agent) return null;
        const v = visuals.get(d.agentId) ?? IDLE;
        return (
          <AgentTag key={d.agentId} agent={agent} desk={d.position} status={v.status} action={v.action} alert={v.alert} tick={v.tick} registry={registry} />
        );
      })}
    </div>
  );
}
