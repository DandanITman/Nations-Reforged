// Reserving both plots avoids a collision on arrival or a failed journey.
// Kept outside world.buildings so production and all auras really stop.
import type { Vec2 } from '../../core/math';
import type { Building, Squad } from '../types';
import type { World } from '../World';

export interface Cargo {
  b: Building;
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
