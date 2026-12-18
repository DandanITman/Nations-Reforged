import type { Resource } from '../../data/resources';
import type { World } from '../World';
import { creditIndex } from '../economy/gather';
import { econOf, RES_INDEX } from '../economy/state';

export function earn(w: World, owner: number, resource: Resource, value: number): number {
  return creditIndex(w,econOf(w),owner,RES_INDEX[resource],value);
}
