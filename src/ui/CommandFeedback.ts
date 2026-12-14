// Accepted army commands get a short world marker and an existing HUD notification.
// Only the sim's explicit command snapshot counts: picking a target or an automatic state change does not.
import type { Vec2 } from '../core/math';
import { ARMY_ORDERS } from '../data/armies';
import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { ArmyOrder, SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { el } from './dom';

export interface OrderFeedback {
  label: string;
  text: string;
  point: Vec2 | null;
  attack: boolean;
}

/** Text names the accepted target, even if the army has since received a different order. */
export function orderFeedback(world: World, order: ArmyOrder): OrderFeedback {
  const attack = ['conquer', 'chainConquest', 'siege', 'attackRegion', 'raid'].includes(order.kind) || (order.kind === 'frontLine' && order.push);
  let label = `${ARMY_ORDERS[order.kind].name} started`;
  let point: Vec2 | null = null;
  let target = '';
  switch (order.kind) {
    case 'conquer':
    case 'siege':
    case 'defendCity':
    case 'chainConquest': {
      const id = order.kind === 'chainConquest' ? order.cities[0] : order.city;
      const c = id === undefined ? undefined : world.getCity(id);
      label = order.kind === 'conquer' ? 'Conquest started' : order.kind === 'siege' ? 'Siege started' : order.kind === 'defendCity' ? 'City defense started' : 'Conquest route started';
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
      if (order.kind === 'frontLine') label = order.push ? 'Front line advancing' : 'Front line holding';
      break;
    case 'attackRegion':
    case 'captureObjective':
    case 'holdArea':
    case 'digIn':
      point = { x: order.x, z: order.z };
      break;
    case 'none': label = 'Orders cleared'; break;
    case 'retreat': label = 'Retreat started'; break;
    case 'autoScout': label = 'Scouting started'; break;
  }
  return { label, text: target ? `${label}: ${target}` : label, point, attack };
}

const SWORDS = '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="currentColor" stroke="#171b20" stroke-width="1.4" stroke-linejoin="round"><path d="M7 3l10 5 20 25-6 5L11 13z"/><path d="M30 29l11 12-4 4-11-12z"/><path d="M41 3L31 8 11 33l6 5 20-25z"/><path d="M18 29L7 41l4 4 11-12z"/></g></svg>';
const TARGET = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 4l16 6v14c0 10-16 20-16 20S8 34 8 24V10z" fill="#1c2929" stroke="currentColor" stroke-width="3"/><path d="M15 23l6 6 12-14" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LIFE = 2.4;

interface PendingPoint { army: number; key: string; point: Vec2; tick: number; afterSeq: number }
interface Accepted { key: string; feedback: OrderFeedback; names: string[]; armies: number[] }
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
    this.pending.push({ army, key: JSON.stringify(order), point: { ...point }, tick: this.world.tick, afterSeq: this.world.events.lastSeq });
    if (this.pending.length > 16) this.pending.shift();
  }

  handle(e: SimEvent): void {
    if (e.kind !== 'armyOrdered' || e.owner !== this.player || e.command === undefined) return;
    const key = `${e.tick}|${JSON.stringify(e.command)}`;
    const name = this.world.getArmy(e.army)?.name ?? (e.army < 0 ? 'Selected squads' : 'Army');
    const group = this.accepted.find(a => a.key === key);
    if (group) {
      if (!group.armies.includes(e.army)) { group.names.push(name); group.armies.push(e.army); }
      return;
    }
    const feedback = orderFeedback(this.world, e.command);
    const at = this.pending.findIndex(p => e.seq > p.afterSeq && (p.army < 0 || p.army === e.army) && p.key === JSON.stringify(e.command) && e.tick >= p.tick && e.tick - p.tick <= 40);
    if (at >= 0) feedback.point = this.pending.splice(at, 1)[0]!.point;
    this.accepted.push({ key, feedback, names: [name], armies: [e.army] });
  }

  update(dt: number): void {
    for (const a of this.accepted) {
      this.notify(`${a.names.length > 1 ? `${a.names.length} armies` : a.names[0]}: ${a.feedback.text}`);
      if (a.feedback.point) this.show(a.feedback);
    }
    this.accepted.length = 0;
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.world.tick - this.pending[i]!.tick > 40) this.pending.splice(i, 1);
    if (!this.markers.length) return;
    this.proj.begin(this.camera.camera, window.innerWidth || 1, window.innerHeight || 1);
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i]!;
      m.life -= dt;
      if (m.life <= 0) { m.root.remove(); this.markers.splice(i, 1); continue; }
      const p = m.point;
      const visible = this.proj.project(p.x, this.world.surfaceY(p.x, p.z) + 2, p.z) && this.proj.onScreen();
      m.root.hidden = !visible;
      if (visible) {
        m.root.style.left = `${Math.round(this.proj.sx)}px`;
        m.root.style.top = `${Math.round(this.proj.sy)}px`;
        m.root.style.opacity = String(Math.min(1, m.life / 0.45));
      }
    }
  }

  private show(f: OrderFeedback): void {
    const root = el('div', `rw-command-feedback${f.attack ? ' attack' : ''}`);
    root.setAttribute('aria-hidden', 'true');
    const icon = el('span', 'rw-command-feedback-icon');
    icon.innerHTML = f.attack ? SWORDS : TARGET;
    root.append(el('span', 'rw-command-feedback-ring'), icon, el('span', 'rw-command-feedback-label', f.label));
    this.parent.append(root);
    this.markers.push({ root, point: f.point!, life: LIFE });
    if (this.markers.length > 4) this.markers.shift()!.root.remove();
  }

  dispose(): void {
    for (const m of this.markers) m.root.remove();
    this.markers.length = this.pending.length = this.accepted.length = 0;
  }
}
