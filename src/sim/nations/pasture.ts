// An abandoned range only needs its last grazed time to recover, even when the
// farm has moved. UI and render calls never write simulation state.
import type { Vec2 } from '../../core/math';
import type { World } from '../World';

interface Range { grass: number; time: number }
const ranges = new WeakMap<World, Map<number, Range>>();
const keyOf = (point: Vec2) => Math.floor(point.x / 14) + 65536 * Math.floor(point.z / 14);
const RECOVERY = 210;
const FULL_GRAZING = 360;

export function grassLeft(world: World, p: Vec2): number {
  const r = ranges.get(world)?.get(keyOf(p));
  return r ? Math.min(1, r.grass + (world.time-r.time) / RECOVERY) : 1;
}

export function graze(world: World, p: Vec2, dt: number): number {
  let pasture = ranges.get(world);
  if (!pasture) {
    pasture = new Map();
    ranges.set(world,pasture);
  }
  const key = keyOf(p);
  let r = pasture.get(key);
  if (!r) {
    r = {grass:1, time:world.time};
    pasture.set(key,r);
  }
  // One herder leaves the range room to rest. Two deplete it in six minutes.
  const use = dt * (1 / RECOVERY + 1 / FULL_GRAZING) / 2;
  r.grass = Math.max(0, grassLeft(world,p) - use);
  r.time = world.time;
  return grazingYield(r.grass);
}
export const grazingYield = (grass:number) => .78 + .46 * grass;
