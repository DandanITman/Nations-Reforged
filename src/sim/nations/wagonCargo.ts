// Reserving both plots avoids a collision on arrival or a failed journey.
// Kept outside world.buildings so production and all auras really stop.
import type { Vec2 } from '../../core/math';
import type { Cost } from '../../data/resources';
import type { Building, Squad } from '../types';
import type { World } from '../World';

export interface Cargo {
  b: Building;
  /** First launch from the Great Tent, with no original workshop to retreat to. */
  order?: Cost;
  target: Vec2;
  cart: number;
  unpack: number;
  departed: number;
  retry: number;
  deadline: number;
  workers: number[];
}
export const journeys = new WeakMap<World, Cargo[]>();
export const goods = new WeakMap<Squad, string>();
export const movingService = (sq: Squad) => goods.get(sq);
export const cargoOf = (w: World) => journeys.get(w) ?? [];
