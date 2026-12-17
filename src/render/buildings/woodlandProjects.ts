import type { BuildingTypeId } from '../../data/buildings';
import type { Building } from '../../sim/types';

// The four quarters of a project show the work itself. Only the finished
// building gets the last details. A second sowing starts from that same mesh.
export const FINISHED = 5;
export const MAPLE = 1, BASKET = 2;

export function woodlandVariants(type: BuildingTypeId): number {
  switch (type) {
    case 'farm': return 2 * FINISHED + 1;
    case 'house': case 'temple': return FINISHED + 1;
    case 'woodcutter': return 3;
    default: return 1;
  }
}

export function woodlandVariant(b: Building): number {
  if (b.type === 'woodcutter') return b.practice === 'maple' ? MAPLE : b.practice === 'basket' ? BASKET : 0;
  const p = b.project;
  const stage = p ? Math.min(FINISHED - 1, 1 + Math.floor(4 * p.progress / p.time)) : 0;
  if (b.type === 'farm') return ((b.gardenSections ?? 1) - 1) * FINISHED + stage;
  if (b.type === 'house') return b.practice === 'extension' ? FINISHED : stage;
  if (b.type === 'temple') return b.practice === 'herbs' ? FINISHED : stage;
  return -1;
}
