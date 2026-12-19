// What a building's train buttons offer (docs/TECH.md sections 22.5 and 23.1): each line's current unit
// (or, greyed, the unit a later age brings), then the extra units trained beside the lines (rams, the
// Warwolf), then the civil roles. Plain data, no DOM.

import type { BuildingDef } from '../data/buildings';
import type { NationId } from '../data/nations';
import { trainingLines, campRoster, EXTRA_UNITS, KEPT_UNITS, keptTrainable, trainsExtra, unitForAge } from '../data/roster';
import { UNIT_TYPES, type UnitTypeDef } from '../data/units';
import type { PlayerState } from '../sim/types';
import { civilUnitFor } from '../input/civilQueries';
import { MAX_AGE } from './econText';

export interface TrainEntry {
  type: UnitTypeDef;
  /** Age that unlocks it (the button is greyed until then), or 0 when it can be trained now. */
  unlock: number;
  /** True for an extra unit (never line-upgraded; the sim may cap how many a player has). */
  extra: boolean;
}

const unitById = new Map(UNIT_TYPES.map((u) => [u.id, u]));

/** First age after `age` in which `line` has a unit for `nation`, or 0 when none. */
function nextLineAge(nation: NationId, line: UnitTypeDef['line'], age: number): number {
  for (let a = age + 1; a <= MAX_AGE; a++) if (unitForAge(nation, line, a) !== null) return a;
  return 0;
}

/** The train buttons of a building of type `def` for a player of `nation`, in button order. */
export function trainList(ps: PlayerState, nation: NationId, def: BuildingDef): TrainEntry[] {
  const out: TrainEntry[] = [];
  if (def.id === 'siege_camp') {
    for (const id of campRoster(nation, ps.lineUnit.siege)) {
      const type = unitById.get(id)!;
      out.push({ type, unlock: ps.age < type.age ? type.age : 0, extra: id !== ps.lineUnit.siege });
    }
    return out;
  }
  for (const line of trainingLines(nation, def.id)) {
    const id = ps.lineUnit[line] ?? null;
    const at = id === null ? nextLineAge(nation, line, ps.age) : 0;
    const typeId = id ?? (at > 0 ? unitForAge(nation, line, at) : null);
    const type = typeId === null ? undefined : unitById.get(typeId);
    if (type) out.push({ type, unlock: at, extra: false });
  }
  // Round 10b (B5): horse archers stay trainable beside the line after it moved on.
  for (const k of KEPT_UNITS) {
    const type = unitById.get(k.id);
    if (!type || type.nation !== nation || !trainingLines(nation, def.id).includes(type.line)) continue;
    if (keptTrainable(nation, k.id, ps.lineUnit[type.line], ps.age)) out.push({ type, unlock: 0, extra: true });
  }
  for (const e of EXTRA_UNITS) {
    if (!trainsExtra(def.id, e) || ps.age > e.maxAge) continue;
    const type = unitById.get(e.id);
    if (!type || type.nation !== nation) continue;
    out.push({ type, unlock: ps.age < e.minAge ? e.minAge : 0, extra: true });
  }
  for (const role of def.trainsRoles) {
    const type = civilUnitFor(nation, role);
    if (type) out.push({ type, unlock: 0, extra: false });
  }
  return out;
}
