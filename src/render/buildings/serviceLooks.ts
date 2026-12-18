import type { BuildingTypeId } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import type { Building } from '../../sim/types';
import { woodlandVariants } from './woodlandProjects';

/** A different wing, stall or workshop is an actual change of geometry. Intern
 * only occupied combinations rather than prebuilding a power set of all shops,
 * building levels and construction stages. No service number enters a save. */
export interface ServiceLook {
  nation: NationId;
  type: BuildingTypeId;
  base: number;
  service?: string;
  additions: readonly string[];
  variant: number;
}

const FIRST = 0x10000;
const looks: ServiceLook[] = [];
const indices = new Map<string, ServiceLook>();
const recent = new WeakMap<Building, ServiceLook>();
const empty: readonly string[] = [];

export function serviceLook(variant: number): ServiceLook | undefined {
  return variant >= FIRST ? looks[variant - FIRST] : undefined;
}

export function serviceVariant(nation: NationId, type: BuildingTypeId, base: number,
  service?: string, additions: readonly string[] = empty, b?: Building): number {
  if (!service && !additions.length) return base;
  // A preview has no ongoing project. The first built woodland stage is 0.
  if (nation === 'haudenosaunee' && base < 0 && woodlandVariants(type) > 1) base = 0;
  const prev = b && recent.get(b);
  if (prev && prev.base === base && prev.nation === nation && prev.type === type &&
      prev.service === service && prev.additions.length === additions.length) {
    let match = true;
    for (let i = 0; i < additions.length; i++) if (prev.additions[i] !== additions[i]) match = false;
    if (match) return prev.variant;
  }
  const key = [nation, type, base, service, ...additions].join('/');
  let look = indices.get(key);
  if (!look) {
    look = { nation, type, base, service, additions: additions.slice(), variant: FIRST + looks.length };
    indices.set(key, look);
    looks.push(look);
  }
  if (b) recent.set(b, look);
  return look.variant;
}
