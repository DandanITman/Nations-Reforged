// AI siege camps (play-test round 5, sim/camps): a wave out on Conquer City, Chain Conquest or Siege
// has its general pitch a camp once he stands still near the target city (within AI_CAMP.near of its
// centre) but out of reach of its towers (AI_CAMP.towerClear from every known enemy tower and Town
// Hall, and from the city's centre). The sim checks the rest (no enemies close, the price). The camp
// packs up by itself when the general moves on. Looked at every AI_CAMP.every seconds per wave.

import { AI_CAMP } from '../../../data/camps';
import { isSimpleRoster } from '../../../data/roster';
import { campOf } from '../../camps';
import { skillProblem } from '../../generals';
import type { ArmyManager } from './armies';
import { dist } from './ctx';

/** Sim time each manager last looked, so a wave asks at most every AI_CAMP.every seconds. */
const lookedAt = new WeakMap<ArmyManager, number>();

/** One think of the wave's camp: pitch one when the general stands where it helps. True when ordered. */
export function stepCamp(mgr: ArmyManager): boolean {
  const m = mgr.m;
  if (isSimpleRoster(m.nation)) return false;
  const world = m.world;
  const time = world.time;
  if (time - (lookedAt.get(mgr) ?? -Infinity) < AI_CAMP.every) return false;
  lookedAt.set(mgr, time);
  const a = mgr.armyOf(mgr.wave);
  if (a === undefined || a.general < 0) return false;
  const kind = a.order.kind;
  if (kind !== 'conquer' && kind !== 'chainConquest' && kind !== 'siege') return false;
  const g = world.getSquad(a.general);
  if (g === undefined || g.destroyed || campOf(world, g.id) !== undefined) return false;
  const city = world.getCity(mgr.waveTarget);
  if (city === undefined || city.ruined) return false;
  const lead = g.soldiers.find((s) => s.alive);
  if (lead === undefined) return false;
  const x = lead.pos.x;
  const z = lead.pos.z;
  const d = dist(x, z, city.x, city.z);
  if (d > AI_CAMP.near || d < AI_CAMP.towerClear) return false;
  const danger = m.seen.danger;
  for (let i = 0; i + 1 < danger.length; i += 2) if (dist(x, z, danger[i]!, danger[i + 1]!) < AI_CAMP.towerClear) return false;
  if (skillProblem(world, g, 'siegeCamp') !== null) return false;
  return m.issue({ kind: 'generalSkill', player: m.me, squad: g.id, skill: 'siegeCamp' }, 1);
}
