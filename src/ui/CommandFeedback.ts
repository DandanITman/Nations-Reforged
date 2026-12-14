// Accepted army commands get a short world marker and an existing HUD notification.
// Only the sim's explicit command snapshot counts: picking a target or an automatic state change does not.
import type { Vec2 } from '../core/math';
import { isAttackOrder } from '../data/armies';
import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { objectiveAt } from '../sim/objectives';
import type { ArmyOrder, SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { ORDER_ICONS, orderIconKey, type OrderIconKey } from './commandIcons';
import { el } from './dom';
import { iconOr } from './iconFiles';
import { objectiveName } from './notifyMap';

const LABELS: Record<OrderIconKey, string> = {
  none: 'Orders cleared',
  attackRegion: 'Attack started',
  defendRegion: 'Region defense started',
  conquer: 'Conquest started',
  chainConquest: 'Conquest route started',
  captureObjective: 'Capture ordered',
  siege: 'Siege started',
  holdArea: 'Holding area',
  defendCity: 'City defense started',
  digIn: 'Digging in',
  frontLine: 'Front line holding',
  frontLinePush: 'Front line advancing',
  patrol: 'Patrol started',
  raid: 'Raid started',
  escort: 'Escort started',
  retreat: 'Retreat started',
  autoScout: 'Scouting started',
};

export interface OrderFeedback {
  label: string;
  target: string;
  icon: string;
  point: Vec2 | null;
  attack: boolean;
}

/** Text names the accepted target, even if the army has since received a different order. */
export function orderFeedback(world: World, order: ArmyOrder): OrderFeedback {
  const attack = isAttackOrder(order);
  const key = orderIconKey(order.kind, order.kind === 'frontLine' && order.push);
  const button = ORDER_ICONS[key];
  const icon = attack ? iconOr('alerts', 'attack', button) : button;
  let point: Vec2 | null = null;
  let target = '';
  switch (order.kind) {
    case 'conquer':
    case 'siege':
    case 'defendCity':
    case 'chainConquest': {
      const id = order.kind === 'chainConquest' ? order.cities[0] : order.city;
      const c = id === undefined ? undefined : world.getCity(id);
      if (c) { point = { x: c.x, z: c.z }; target = c.name; }
      if (order.kind === 'chainConquest' && order.cities.length > 1) target += `, then ${order.cities.length - 1} more`;
      break;
    }
    case 'raid':
    case 'defendRegion': {
      const r = world.map.regions.find(r => r.id === order.region);
      if (r) { point = { x: r.x, z: r.z }; target = r.name; }
      break;
    }
    case 'escort': {
      const sq = world.getSquad(order.squad);
      if (sq) { point = { ...sq.anchor }; target = sq.name; }
      break;
    }
    case 'frontLine':
    case 'patrol':
      point = order.points[0] ? { ...order.points[0] } : null;
      break;
    case 'captureObjective': {
      const objective = objectiveAt(world, order.x, order.z);
      if (objective) target = objectiveName(world, objective.id);
      point = { x: order.x, z: order.z };
      break;
    }
    case 'attackRegion':
    case 'holdArea':
    case 'digIn':
      point = { x: order.x, z: order.z };
      break;
  }
  return { label: LABELS[key], target, icon, point, attack };
}

const LIFE = 2.4;

interface PendingPoint { army: number; key: string; point: Vec2; tick: number; afterSeq: number }
interface Accepted { tick: number; key: string; feedback: OrderFeedback; armies: Map<number, string> }
interface Marker { root: HTMLDivElement; point: Vec2; life: number }

export class CommandFeedback {
  private readonly pending: PendingPoint[] = [];
  private readonly accepted: Accepted[] = [];
  private readonly markers: Marker[] = [];
  private readonly proj = new ScreenProjector();

  constructor(
    private readonly parent: HTMLElement,
    private readonly world: World,
    private readonly camera: RTSCamera,
    private readonly player: number,
    private readonly notify: (text: string) => void,
  ) {}

  /** Remember the actual click location; this does not display success before the sim accepts it. */
  expect(army: number, order: ArmyOrder, point: Vec2): void {
    // A paused player can change the target several times before the next tick. Prefer the last click.
    this.pending.unshift({ army, key: JSON.stringify(order), point: { ...point }, tick: this.world.tick, afterSeq: this.world.events.lastSeq });
    if (this.pending.length > 16) this.pending.pop();
  }

  handle(e: SimEvent): void {
    if (e.kind !== 'armyOrdered' || e.owner !== this.player || e.command === undefined) return;
    const key = JSON.stringify(e.command);
    const name = this.world.getArmy(e.army)?.name ?? (e.army < 0 ? 'Selected squads' : 'Army');
    // Several orders can arrive together on resume. Only the last one per army takes effect.
    for (const a of this.accepted) if (a.tick === e.tick) a.armies.delete(e.army);
    let group = this.accepted.find(a => a.tick === e.tick && a.key === key);
    if (!group) {
      const feedback = orderFeedback(this.world, e.command);
      const click = this.pending.find(p => e.tick === p.tick && e.seq > p.afterSeq && (p.army < 0 || p.army === e.army) && p.key === key);
      if (click) feedback.point = click.point;
      group = { tick: e.tick, key, feedback, armies: new Map() };
      this.accepted.push(group);
    }
    group.armies.set(e.army, name);
  }

  update(dt: number): void {
    for (const a of this.accepted) {
      if (a.armies.size === 0) continue;
      const name = a.armies.size > 1 ? `${a.armies.size} armies` : a.armies.values().next().value!;
      const { label, target, point } = a.feedback;
      this.notify([name, label, target].filter(Boolean).join(' · '));
      if (point) this.show(a.feedback, point, name);
    }
    this.accepted.length = 0;
    // World.step consumes all waiting commands before advancing its tick, including refusals.
    while (this.pending.length && this.pending[this.pending.length - 1]!.tick < this.world.tick) this.pending.pop();
    if (!this.markers.length) return;
    this.proj.begin(this.camera.camera, window.innerWidth || 1, window.innerHeight || 1);
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i]!;
      m.life -= dt;
      if (m.life <= 0) { m.root.remove(); this.markers.splice(i, 1); continue; }
      const p = m.point;
      const visible = this.proj.project(p.x, this.world.surfaceY(p.x, p.z), p.z) && this.proj.onScreen();
      m.root.hidden = !visible;
      if (visible) {
        const x = Math.round(this.proj.sx);
        m.root.style.left = `${x}px`;
        m.root.style.top = `${Math.round(this.proj.sy)}px`;
        // Flip beneath the cursor at the top HUD. Only the banner moves at either screen edge.
        m.root.classList.toggle('below', this.proj.sy < 120);
        m.root.style.setProperty('--shift', `${Math.max(124, Math.min(this.proj.width - 124, x)) - x}px`);
        m.root.style.opacity = String(Math.min(1, m.life / 0.45));
      }
    }
  }

  private show(f: OrderFeedback, point: Vec2, name: string): void {
    // Retargeting the same place replaces the previous confirmation.
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const p = this.markers[i]!.point;
      if (Math.hypot(point.x - p.x, point.z - p.z) < 5) this.markers.splice(i, 1)[0]!.root.remove();
    }
    const root = el('div', `rw-command-feedback${f.attack ? ' attack' : ''}`);
    root.setAttribute('aria-hidden', 'true');
    const banner = el('div', 'rw-command-feedback-banner');
    const icon = el('span', 'rw-command-feedback-icon');
    icon.innerHTML = f.icon;
    banner.append(icon, el('span', 'rw-command-feedback-label', f.label), el('span', 'rw-command-feedback-target', f.target || name));
    root.append(el('span', 'rw-command-feedback-ring'), banner);
    this.parent.append(root);
    this.markers.push({ root, point, life: LIFE });
    if (this.markers.length > 4) this.markers.shift()!.root.remove();
  }

  dispose(): void {
    for (const m of this.markers) m.root.remove();
    this.markers.length = this.pending.length = this.accepted.length = 0;
  }
}
