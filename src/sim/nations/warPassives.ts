// Two passives of the expansion nations (data/horizonWar.ts). Ambush (Haudenosaunee foot): a squad that
// stands still among trees is hidden (heroes/index.ts stepStealth asks ambushAt), and its first strike is
// hard (warEdges.ts). Undying (Persian shock foot): out of combat a squad fills its ranks back up, anywhere
// on the map, for a little food a man.

import { AMBUSH, UNDYING } from '../../data/horizonWar';
import { pushWarMove } from '../abilities/warMove';
import { squadCombatOf } from '../combat/state';
import { reinforce } from '../economy/cityHeal';
import { econOf } from '../economy/state';
import { standingNear } from '../economy/trees';
import { terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import { atPeace } from '../peace';
import type { Squad } from '../types';
import type { World } from '../World';
import { warMarks } from './warState';

/** True while a Haudenosaunee foot squad has stood still among trees for AMBUSH.still s. */
export function ambushAt(world: World, sq: Squad): boolean {
  const t = sq.type;
  if (t.nation !== 'haudenosaunee' || t.mount !== 'none' || t.role !== 'military' || t.special !== null || sq.gun !== null || sq.destroyed) return false;
  const m = warMarks(sq);
  const { x, z } = sq.anchor;
  if (sq.path.length > 0 || Math.hypot(x - m.x, z - m.z) > 0.5 || Number.isNaN(m.x)) {
    m.x = x;
    m.z = z;
    m.since = world.time;
    m.wooded = false;
    return false;
  }
  if (world.time - m.since < AMBUSH.still) return false;
  // Trees are counted when the squad settles and every few seconds after: someone may cut them.
  if (!m.wooded || (world.tick + sq.id) % 100 < 5) {
    m.wooded = terrainAt(world.map, x, z) === TerrainKind.Forest || standingNear(world, x, z, AMBUSH.near) >= AMBUSH.trees;
  }
  return m.wooded;
}

/** Undying: each Persian shock squad looks once a second. */
export function stepUndying(world: World): void {
  if (atPeace(world)) return;
  const time = world.time;
  for (const sq of world.squads) {
    const t = sq.type;
    if (t.nation !== 'persians' || t.line !== 'shock' || t.special !== null || (world.tick + sq.id) % 20 !== 0 || sq.destroyed) continue;
    const rule = t.id === UNDYING.elite ? UNDYING.immortals : UNDYING.others;
    const sc = squadCombatOf(sq);
    const m = warMarks(sq);
    const busy = sq.engaged || sq.charging || sq.retreating || sq.garrison >= 0 || time - Math.max(sc.attackedAt, sc.shotAt, sc.struckAt) < rule.after;
    const food = world.player(sq.owner).resources;
    if (busy || sc.alive >= t.squadSize) {
      m.rest = time;
      m.raising = false;
      continue;
    }
    if (time - m.rest < rule.every - 1e-9 || food.food < rule.food) continue;
    food.food -= rule.food;
    m.rest = time;
    reinforce(world, econOf(world), sq, null);
    if (!m.raising) pushWarMove(world, sq);
    m.raising = true;
  }
}
