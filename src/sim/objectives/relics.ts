// Relics (docs/TECH.md section 26.2, GDD 12.2): artifacts on the ground at their sites. A priest picks
// one up, carries it at RELIC_CARRY_SPEED (Squad.speedMult), and houses it in an own temple that is
// not in the capital; a housed relic gives its bonus (the economy's bonuses.ts). An enemy priest at a
// temple for RELIC_STEAL_TIME takes one; a carrier that dies drops it; a razed temple spills it; a
// captured temple's relics change hands with it.

import { RELIC_CARRY_SPEED } from '../../data/relics';
import type { Building, Relic, Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import type { ObjState } from './state';

/** Why a temple cannot take `sq`'s relic (short UI text), or null when it can. */
export function templeProblem(world: World, b: Building | undefined, sq: Squad): string | null {
  if (b === undefined || b.state === 'razed') return 'The temple is gone';
  if (b.type !== 'temple' && !b.additions?.includes('ha_medicine')) return 'Relics go in a temple';
  if (b.owner !== sq.owner) return 'Not your temple';
  if (b.state !== 'done') return 'Not built yet';
  const city = world.getCity(b.city);
  if (city !== undefined && city.capital) return 'Not in your capital';
  return null;
}

/** The relic a squad carries, or undefined. */
export function carriedBy(world: World, squad: number): Relic | undefined {
  const list = world.relics;
  for (let i = 0; i < list.length; i++) if (list[i]!.carrier === squad) return list[i];
  return undefined;
}

/** A priest takes the relic: it rides with him; `relicTaken` (from the ground, or a temple's owner). */
export function takeRelic(world: World, st: ObjState, r: Relic, sq: Squad): void {
  const from = r.owner;
  r.carrier = sq.id;
  r.temple = -1;
  r.owner = sq.owner;
  sq.speedMult = RELIC_CARRY_SPEED;
  const lead = leadOf(sq);
  if (lead !== undefined) {
    r.x = lead.pos.x;
    r.z = lead.pos.z;
  }
  // The site's pedestal stands empty from now on.
  for (const rec of st.recs.values()) if (rec.relic === r.id) rec.o.used = true;
  world.events.push({ kind: 'relicTaken', relic: r.id, owner: sq.owner, from, x: r.x, z: r.z }, world.tick);
}

/** The carrier houses the relic in a temple: `relicHoused`. */
export function houseRelicIn(world: World, r: Relic, sq: Squad, b: Building): void {
  r.carrier = -1;
  r.temple = b.id;
  r.owner = b.owner;
  r.x = b.x;
  r.z = b.z;
  sq.speedMult = 1;
  world.events.push({ kind: 'relicHoused', relic: r.id, owner: b.owner, building: b.id }, world.tick);
}

/** The relic falls to the ground where it is: `relicDropped` for its last holder. */
export function dropRelic(world: World, r: Relic): void {
  const owner = r.owner;
  if (r.carrier >= 0) {
    const sq = world.getSquad(r.carrier);
    if (sq !== undefined && sq.speedMult === RELIC_CARRY_SPEED) sq.speedMult = 1;
  }
  r.carrier = -1;
  r.temple = -1;
  r.owner = -1;
  world.events.push({ kind: 'relicDropped', relic: r.id, owner, x: r.x, z: r.z }, world.tick);
}

/** Every tick: relics ride with their carriers, fall when a carrier dies, and follow their temple's fate. */
export function stepRelics(world: World): void {
  const list = world.relics;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    if (r.carrier >= 0) {
      const sq = world.getSquad(r.carrier);
      const lead = sq !== undefined && !sq.destroyed ? leadOf(sq) : undefined;
      if (sq === undefined || lead === undefined) {
        dropRelic(world, r);
        continue;
      }
      r.x = lead.pos.x;
      r.z = lead.pos.z;
      r.owner = sq.owner;
      // Forced March or any other change of pace never lets a carrier go faster.
      if (sq.speedMult !== RELIC_CARRY_SPEED) sq.speedMult = RELIC_CARRY_SPEED;
      continue;
    }
    if (r.temple >= 0) {
      const b = world.getBuilding(r.temple);
      if (b === undefined || b.state === 'razed') {
        dropRelic(world, r);
        continue;
      }
      if (b.owner !== r.owner) {
        // The temple's city changed hands: so did the relic.
        const from = r.owner;
        r.owner = b.owner;
        world.events.push({ kind: 'relicTaken', relic: r.id, owner: b.owner, from, x: r.x, z: r.z }, world.tick);
      }
    }
  }
}
