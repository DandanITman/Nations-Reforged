import type { ArmyOrder } from './types';
import type { World } from './World';

export const PEACE_REASON = 'Peace treaty in effect';

export function peaceDuration(world: World): number {
  return (world.rules.peaceMinutes ?? 0) * 60;
}

/** Simulation seconds. Ignore roundoff from fixed steps at the treaty's last tick. */
export function peaceRemaining(world: World): number {
  const left = peaceDuration(world) - world.time;
  return left > 1e-7 ? left : 0;
}

/** Keep treaty status separate from alliances. Rivals still own their land and have fog of war. */
export function atPeace(world: World): boolean {
  return peaceRemaining(world) > 0;
}

export function offensiveOrder(order: ArmyOrder): boolean {
  switch (order.kind) {
    case 'attackRegion':
    case 'conquer':
    case 'chainConquest':
    case 'captureObjective':
    case 'siege':
    case 'raid':
      return true;
    case 'frontLine':
      return order.push;
    default:
      return false;
  }
}
