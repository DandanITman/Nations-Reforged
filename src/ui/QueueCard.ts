// The production queues on the map (HUD review ideas 1 and 2). The selected building's queue strips, made by the
// building panel, hang under the building; when it is out of view they go back to the panel, as a tab on the dock.
// Other own buildings that train or research show a thin ring with their progress over the roof.

import { BUILDING_PICK_HEIGHT } from '../input/buildingPick';
import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';
import { unitTypeIconUrl } from './badge';
import { researchIcon, unitTypeOrNull, type BuildingPanel } from './BuildingPanel';
import { el, hudScale, isolatePointer, playerColor } from './dom';
import type { PausedProduction } from './pausedProduction';
import './queueCard.css';

/** Most rings on screen: the ones nearest to the middle. */
export const MAX_RINGS = 12;
/** Rings and the card hide past this strategic zoom level. */
const ZOOM_OUT = 0.5;
/** Seconds between looks for busy buildings and new progress. */
const LOOK = 0.25;
/** Room the dock, the top bar and the minimap take, in unscaled HUD pixels. */
const DOCK = 150;
const TOP = 64;
const MAP = 256;
/** Card size in unscaled HUD pixels: the item in progress, then two rows of waiting items. */
const CARD_HEIGHT = 74;
const cardWidth = (items: number): number => 152 + 30 * Math.ceil((items - 1) / 2);

/** What a building works at now, its progress 0..1, and how many items it holds. */
export function busyWith(b: Building): { id: string; typeId: string | null; research: boolean; progress: number } | null {
  if (b.state !== 'done') return null;
  const unit = b.queue[0];
  if (unit) return { id: unit.typeId, typeId: unit.typeId, research: false, progress: Math.min(1, unit.progress / Math.max(0.01, unit.time)) };
  const r = b.research;
  return r && { id: r.id, typeId: r.typeId ?? null, research: true, progress: Math.min(1, r.progress / Math.max(0.01, r.time)) };
}

interface Ring {
  root: HTMLDivElement;
  arc: HTMLDivElement;
  icon: HTMLSpanElement;
  b: Building | null;
  key: string;
  pct: number;
  at: string;
}

export interface QueueCardDeps {
  world: World;
  camera: RTSCamera;
  humanPlayer: number;
  production?: PausedProduction;
}

export class QueueCard {
  /** Holds the panel's strips while the building is in view. */
  readonly card = el('div', 'rw-queuecard');
  private readonly layer = el('div', 'rw-rings');
  private readonly rings: Ring[] = [];
  private readonly proj = new ScreenProjector();
  private wait = 0;
  private at = '';

  constructor(parent: HTMLElement, private readonly deps: QueueCardDeps) {
    this.card.hidden = true;
    isolatePointer(this.card);
    parent.append(this.layer, this.card);
  }

  /** Rings shown now (tests and debug). */
  get shown(): number {
    return this.rings.filter((r) => r.b !== null).length;
  }

  /** Follow the camera (every frame). `selected` is the building in `panel`, or -1. Writes only what moved. */
  update(dt: number, selected: number, panel: Pick<BuildingPanel, 'hostQueues'>): void {
    const { camera } = this.deps;
    this.proj.begin(camera.camera, window.innerWidth || 1, window.innerHeight || 1);
    this.placeCard(selected, panel);
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = LOOK;
      this.look(selected);
    }
    for (const r of this.rings) if (r.b) this.placeRing(r, r.b);
  }

  private get queues() {
    return this.deps.production?.queues ?? this.deps.world;
  }

  private placeCard(selected: number, panel: Pick<BuildingPanel, 'hostQueues'>): void {
    const b = selected >= 0 ? this.queues.getBuilding(selected) : undefined;
    const items = b && b.owner === this.deps.humanPlayer && b.state === 'done'
      ? Math.max(b.queue.length, (b.research ? 1 : 0) + b.researchQueue.length) : 0;
    const at = b && items > 0 ? this.cardAt(b, items) : '';
    if (at === this.at) return;
    this.at = at;
    this.card.hidden = at === '';
    panel.hostQueues(at === '' ? null : this.card);
    if (at !== '') this.card.style.transform = at;
  }

  /** The card's transform under the building's near edge, or '' when the building is out of view. */
  private cardAt(b: Building, items: number): string {
    const { world, camera } = this.deps;
    const p = this.proj;
    const s = hudScale(p.width, p.height);
    const floor = p.height - DOCK * s;
    if (camera.strategicT > ZOOM_OUT || !p.project(b.x, world.groundY(b.x, b.z), b.z)) return '';
    const { sx, sy } = p;
    if (sx < 0 || sx > p.width || sy < TOP * s || sy > floor || (sx > p.width - MAP * s && sy > p.height - MAP * s)) return '';
    const reach = Math.hypot(b.w, b.d) * 0.42;
    const x = b.x - Math.sin(camera.yaw) * reach;
    const z = b.z - Math.cos(camera.yaw) * reach;
    const base = p.project(x, world.groundY(x, z), z) ? p.sy : sy;
    const size = Math.max(1, s);
    const half = (cardWidth(items) / 2) * size + 6;
    const strips = b.queue.length > 0 && b.research ? 2 : 1;
    const left = Math.max(half, Math.min(p.width - half, sx));
    const top = Math.max(TOP * s, Math.min(floor - CARD_HEIGHT * strips * size, base + 8));
    return `translate(${Math.round(left)}px,${Math.round(top)}px) translateX(-50%)`;
  }

  /** Give the rings to the busy buildings nearest to the middle of the screen, and move their arcs. */
  private look(selected: number): void {
    const { world, camera, humanPlayer } = this.deps;
    const p = this.proj;
    const busy: { b: Building; d: number }[] = [];
    if (camera.strategicT <= ZOOM_OUT) {
      for (const b of this.queues.buildings) {
        if (b.owner !== humanPlayer || b.id === selected || (b.queue.length === 0 && !b.research)) continue;
        if (b.state !== 'done' || !p.project(b.x, world.groundY(b.x, b.z), b.z) || !p.onScreen()) continue;
        busy.push({ b, d: Math.hypot(p.sx - p.width / 2, p.sy - p.height / 2) });
      }
    }
    busy.sort((a, b) => a.d - b.d || a.b.id - b.b.id);
    busy.length = Math.min(busy.length, MAX_RINGS);
    // A building keeps its ring, so rings do not swap places while the view moves.
    const left = new Map(busy.map(({ b }) => [b.id, b]));
    for (const r of this.rings) {
      const b = r.b && left.get(r.b.id);
      if (b) left.delete(b.id);
      r.b = b || null;
    }
    for (const b of left.values()) {
      let r = this.rings.find((x) => x.b === null);
      if (!r) this.rings.push((r = this.makeRing()));
      r.b = b;
    }
    for (const r of this.rings) {
      const now = r.b && busyWith(r.b);
      const off = !now;
      if (r.root.hidden !== off) r.root.hidden = off;
      if (now) this.dress(r, now);
    }
  }

  private makeRing(): Ring {
    const root = el('div', 'rw-ring');
    const arc = el('div', 'rw-ring-arc');
    const icon = el('span', 'rw-ring-icon');
    root.append(arc, icon);
    root.hidden = true;
    this.layer.append(root);
    return { root, arc, icon, b: null, key: '', pct: -1, at: '' };
  }

  private dress(r: Ring, now: NonNullable<ReturnType<typeof busyWith>>): void {
    const pct = Math.floor(now.progress * 50) * 2;
    if (pct !== r.pct) {
      r.pct = pct;
      r.arc.style.setProperty('--done', `${pct}%`);
    }
    if (now.id === r.key) return;
    r.key = now.id;
    r.root.classList.toggle('rw-ring-research', now.research);
    const { world, humanPlayer } = this.deps;
    const type = unitTypeOrNull(now.typeId);
    if (type) {
      const img = el('img');
      img.alt = '';
      img.src = unitTypeIconUrl(playerColor(world.players, humanPlayer), type);
      r.icon.replaceChildren(img);
    } else r.icon.innerHTML = researchIcon(now.id, world.player(humanPlayer).age + 1);
  }

  private placeRing(r: Ring, b: Building): void {
    const p = this.proj;
    const y = this.deps.world.groundY(b.x, b.z) + BUILDING_PICK_HEIGHT[b.type] + 0.8;
    const at = p.project(b.x, y, b.z) ? `translate(${Math.round(p.sx)}px,${Math.round(p.sy)}px) translate(-50%,-100%)` : 'translate(-99px,-99px)';
    if (at === r.at) return;
    r.at = at;
    r.root.style.transform = at;
  }
}
