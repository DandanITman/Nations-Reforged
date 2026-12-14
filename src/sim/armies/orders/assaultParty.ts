// Temporary jobs during a player-directed assault. Keep the same members and targets from one
// army decision to the next. The parent order restores the full roster at the end of the decision.
import { BUILDINGS } from '../../../data/buildings';
import { inSquare } from '../../capture/square';
import { hostile } from '../../cities/sides';
import { ditchTarget } from '../../combat/fill';
import { siegeOf } from '../../combat/siegeState';
import { footprintDistance } from '../../combat/structureHits';
import { throwsTorches } from '../../combat/torches';
import { cityInside, insideAt } from '../../forts/inside';
import type { Building, City, Squad } from '../../types';
import { buildingSeenSafe } from '../cityinfo';
import { roleOf, type Ctx } from '../ctx';
import { attackStructure } from '../drive';
import { stanceFor } from './common';

const PARTY_SIZE = 2;
const GATE_GRACE = 10;

function available(c: Ctx, sq: Squad): boolean {
  const role = roleOf(sq);
  return (role === 'melee' || role === 'spear') && throwsTorches(sq) &&
    !sq.engaged && !ditchTarget(c.world, sq) && siegeOf(sq).ladder === null;
}

function send(c: Ctx, sq: Squad, target: Building, detached: Squad[]): boolean {
  if (!attackStructure(c.world, c.st, sq, target.id)) return false;
  stanceFor(sq, 'square');
  c.squads.splice(c.squads.indexOf(sq), 1);
  detached.push(sq);
  return true;
}

/** Send up to two nearby foot squads if no engine is making progress at the gate. A ram
 * rolling into place gets a head start. A stalled one cannot keep the foot waiting forever.
 */
export function torchGate(c: Ctx, gate: Building, detached: Squad[]): number {
  const assigned = (sq: Squad) => sq.order.kind === 'attackBuilding' && sq.targetBuilding === gate.id;
  const engine = c.squads.some(sq => sq.type.gun !== null && assigned(sq));
  const wait = engine && (c.time - c.b.phaseAt < GATE_GRACE || c.time - gate.hitAt < GATE_GRACE);
  let sent = 0;
  for (let i = 0; i < PARTY_SIZE; i++) {
    let pick: Squad | undefined;
    let best = Infinity;
    for (const sq of c.squads) {
      if (!available(c, sq)) continue;
      if (assigned(sq)) {
        pick = sq;
        break;
      }
      if (wait) continue;
      const d = footprintDistance(gate, sq.anchor.x, sq.anchor.z);
      if (d < best) {
        best = d;
        pick = sq;
      }
    }
    if (!pick || !send(c, pick, gate, detached)) break;
    sent++;
  }
  return sent;
}

/** Keep the main force on defenders and capture. Only split off surplus squads once infantry
 * have actually reached the square. Target completed enemy buildings in this city, never its
 * hall, a victory objective, a neutral site or a building outside the occupied centre.
 */
export function razeAfterEntry(c: Ctx, city: City, detached: Squad[]): void {
  const foot = c.squads.filter(sq => roleOf(sq) === 'melee' || roleOf(sq) === 'spear');
  const limit = Math.min(PARTY_SIZE, Math.floor(foot.length / 2));
  if (!limit || !foot.some(sq => inSquare(c.world, city, sq.anchor.x, sq.anchor.z))) return;
  const inside = cityInside(c.world, city);
  const targets = c.world.buildings.filter(b =>
    b.city === city.id && b.id !== city.townHall && b.state === 'done' && !b.concealed && BUILDINGS[b.type].kind === 'normal' &&
    hostile(c.world, c.owner, b.owner) && buildingSeenSafe(c.world, c.owner, b) &&
    (inside ? insideAt(inside, b.x, b.z) : inSquare(c.world, city, b.x, b.z)));
  if (!targets.length) return;
  // Finish a building before picking another. The same two squads keep working even as their
  // distance to the square changes, so incoming reinforcements don't replace them every second.
  let sent = 0;
  for (const sq of foot) {
    if (sq.order.kind !== 'attackBuilding' || !available(c, sq)) continue;
    const target = targets.find(b => b.id === sq.targetBuilding);
    if (target && send(c, sq, target, detached) && ++sent === limit) return;
  }
  for (const sq of foot) {
    if (!c.squads.includes(sq) || !available(c, sq) || !inSquare(c.world, city, sq.anchor.x, sq.anchor.z)) continue;
    const target = targets.reduce((a, b) =>
      footprintDistance(a, sq.anchor.x, sq.anchor.z) <= footprintDistance(b, sq.anchor.x, sq.anchor.z) ? a : b);
    if (send(c, sq, target, detached) && ++sent === limit) return;
  }
}
