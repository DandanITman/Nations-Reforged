import { gatherLimit } from '../data/buildings';
// One non-interactive readout over the selected workplace or placement ghost.
import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { BUILDING_PICK_HEIGHT } from '../input/buildingPick';
import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { WOOD_RADIUS, WOOD_TREES } from '../sim/cities/placement';
import { treesNear } from '../sim/cities/site';
import { countJobs, standingNear, TREE } from '../sim/economy';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';
import { el, setText } from './dom';
import './workerBadge.css';

const person = '<svg viewBox="0 0 14 20" aria-hidden="true"><circle cx="7" cy="4" r="3"/><path d="M5 9h4q3 0 3 4v2h-2l-.5 4h-5L4 15H2v-2q0-4 3-4Z"/></svg>';

export function workplaceReadout(world: World, type: BuildingTypeId, x: number, z: number, building?: Building) {
  const slots = building ? gatherLimit(building) : BUILDINGS[type].workers;
  const ready = building?.state === 'done';
  const assigned = ready ? countJobs(world, building, 'gather') : 0;
  const role = type === 'university' ? 'scholar slots' : 'worker slots';
  const label = ready ? `${assigned} / ${slots}` : `${slots} ${role}`;
  let detail = '';
  if (type === 'woodcutter') {
    if (!building) {
      // Placement counts tree locations, including regrowth. Working camps need standing trees.
      const near = treesNear(world.map, x, z, WOOD_RADIUS);
      detail = `${near} trees within ${WOOD_RADIUS} m · ${WOOD_TREES} needed`;
    } else {
      const near = standingNear(world, x, z, TREE.reach);
      const far = near === 0 ? standingNear(world, x, z, TREE.far) : 0;
      const n = near || far;
      detail = n ? `${n} standing ${n === 1 ? 'tree' : 'trees'} within ${near ? TREE.reach : TREE.far} m` : 'Waiting for trees to regrow';
    }
  }
  return { slots, assigned, label, detail };
}

export class WorkerBadge {
  private readonly root = el('div', 'rw-workplace');
  private readonly icons = el('span', 'rw-workplace-people');
  private readonly count = el('strong');
  private readonly detail = el('div', 'rw-workplace-detail');
  private readonly proj = new ScreenProjector();
  private key = '';
  private nextRefresh = 0;

  constructor(parent: HTMLElement, private readonly world: World, private readonly camera: RTSCamera) {
    const row = el('div', 'rw-workplace-row');
    row.append(this.icons, this.count);
    this.root.append(row, this.detail);
    this.hide();
    parent.append(this.root);
  }

  hide(): void {
    this.root.hidden = true;
    this.key = '';
  }

  selected(id: number, player: number): void {
    const b = id >= 0 ? this.world.getBuilding(id) : undefined;
    if (!b || b.owner !== player || b.state === 'razed') return this.hide();
    this.show(b.type, b.x, b.z, b);
  }

  show(type: BuildingTypeId, x: number, z: number, building?: Building): void {
    if (!BUILDINGS[type].workers) return this.hide();
    const p = this.proj;
    p.begin(this.camera.camera, window.innerWidth, window.innerHeight);
    const y = this.world.groundY(x, z);
    if (!p.project(x, y, z) || !p.onScreen()) return this.hide();
    const base = p.sy;
    if (!p.project(x, y + BUILDING_PICK_HEIGHT[type] + 0.8, z)) return this.hide();
    const top = Math.max(96, Math.min(base - 36, p.sy - 8));
    const left = Math.max(115, Math.min(p.width - 115, p.sx));
    this.root.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px) translate(-50%,-100%)`;
    const key = `${type}/${x}/${z}/${building?.id}/${building?.state}`;
    if (key === this.key && this.world.time < this.nextRefresh) return;
    this.key = key;
    this.nextRefresh = this.world.time + 0.2;
    const { slots, assigned, label, detail } = workplaceReadout(this.world, type, x, z, building);
    if (this.icons.childElementCount !== slots) this.icons.innerHTML = person.repeat(slots);
    for (let i = 0; i < slots; i++) this.icons.children[i]!.classList.toggle('filled', i < assigned);
    setText(this.count, label);
    setText(this.detail, detail);
    this.detail.hidden = !detail;
    this.root.hidden = false;
  }
}
