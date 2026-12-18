import type { World } from '../World';
import type { City } from '../types';
import type { PlannedPiece } from './index';
import { terrainChanged } from './inside';

export interface Foundation {
  x: number;
  z: number;
  rx: number;
  rz: number;
  gateX: number;
  gateZ: number;
}

/** Use only the enclosing ring. The river spurs stay at grade and inner gates get no ramp. */
export function foundation(ring: readonly PlannedPiece[]): Foundation {
  const gate = ring.find(p => p.type === 'gate')!;
  const xs = ring.map(p => p.x), zs = ring.map(p => p.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return {
    x: (x0 + x1) / 2, z: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2,
    gateX: gate.x, gateZ: gate.z,
  };
}

export const EARTHWORK_STAGES = 6;
const RISE = 4.5;
const applied = new WeakMap<World, Map<number, number>>();
const changed = new WeakMap<World, Set<number>>();

/** The owner sim and replicas both replay the same increments, even when a frame skips stages. */
function raise(world: World, city: City): void {
  const f = city.earthwork;
  if (!f?.stage) return;
  let stages = applied.get(world);
  if (!stages) applied.set(world, stages = new Map());
  const prior = stages.get(city.id) ?? 0;
  if (prior >= f.stage) return;
  stages.set(city.id, f.stage);
  let dirty = changed.get(world);
  if (!dirty) changed.set(world, dirty = new Set());
  const { hw, hd, heightRes: res, heights, waterLevel } = world.map;
  const x0 = Math.max(0, Math.floor((f.x - f.rx - 28) / res));
  const x1 = Math.min(hw - 1, Math.ceil((f.x + f.rx + 28) / res));
  const z0 = Math.max(0, Math.floor((f.z - f.rz - 28) / res));
  const z1 = Math.min(hd - 1, Math.ceil((f.z + f.rz + 28) / res));
  const gx = f.gateX - f.x, gz = f.gateZ - f.z, len = Math.hypot(gx, gz) || 1;
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      const v = iz * hw + ix;
      if (heights[v]! <= waterLevel) continue;
      const dx = ix * res - f.x, dz = iz * res - f.z;
      const outside = Math.hypot(Math.max(0, Math.abs(dx) - f.rx), Math.max(0, Math.abs(dz) - f.rz));
      const across = Math.abs(dx * gz - dz * gx) / len;
      const ramp = dx * gx + dz * gz > 0 ? Math.max(0, 1 - across / 14) : 0;
      const t = Math.max(0, (outside - 3) / (8 + 16 * ramp));
      if (t >= 1) continue;
      const delta = RISE / EARTHWORK_STAGES * (1 - t * t * (3 - 2 * t));
      for (let i = prior; i < f.stage; i++) {
        heights[v] = heights[v]! + delta * Math.min(1, (heights[v]! - waterLevel) / 2);
      }
      dirty.add(v);
    }
  }
  terrainChanged(world);
}

/** Site progress is worker time. No worker, no hill. Demolition never stacks a second hill. */
export function stepEarthworks(world: World): void {
  for (const city of world.cities) {
    const f = city.earthwork;
    if (!f || f.stage >= EARTHWORK_STAGES || !city.fortLayout) continue;
    let work = 0;
    for (const b of world.buildings) {
      if (b.city !== city.id || b.fort?.ring !== f.ring || b.state === 'razed') continue;
      work += b.state === 'site' ? b.progress : b.fort.buildTime;
    }
    const next = Math.min(EARTHWORK_STAGES, Math.floor(work / 5));
    if (next <= f.stage) continue;
    f.stage = next;
    raise(world, city);
  }
}

export function syncEarthworks(world: World): void {
  for (const city of world.cities) if (city.earthwork) raise(world, city);
}

export function takeRaisedGround(world: World): number[] | undefined {
  const dirty = changed.get(world);
  if (!dirty) return;
  changed.delete(world);
  return Array.from(dirty);
}
