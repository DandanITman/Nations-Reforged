// The AI's signature power (play-test round 10b, sim/signature, data/signatures.ts). The economy side
// builds the signature building in the Medieval age (economy/builds.ts); this casts its power when it
// pays off, by the same signaturePower command a player gives, so a replayed save does the same:
//   Beacon Fires when an enemy hits the AI within SIG_BEACON_REACH of an own tower, fort or the keep;
//   Legion Muster in a war phase or when the bank holds SIG_MUSTER_SPARE times its price;
//   Swift Relay when an army of SIG_RELAY_SQUADS or more marches (moving, not yet fighting) in a war phase;
//   Nile Inundation as soon as it is ready (the gift alone is worth it).

import { BUILDINGS } from '../../../data/buildings';
import { RESOURCES } from '../../../data/resources';
import { SIGNATURES } from '../../../data/signatures';
import { powerProblem } from '../../signature';
import type { Building } from '../../types';
import type { Mil } from './ctx';

/** Beacon Fires: an attack this close to an own tower, fort or keep lights them (m). */
export const SIG_BEACON_REACH = 120;
/** An attack spot counts while its latest hit is this recent (s). */
export const SIG_ATTACK_FRESH = 8;
/** Legion Muster outside a war: the bank must hold this many times its price. */
export const SIG_MUSTER_SPARE = 2.5;
/** Swift Relay: the moving squads an army needs. */
export const SIG_RELAY_SQUADS = 3;

/** One think: cast the signature power when it is ready and worth it. */
export function useSignature(m: Mil): void {
  const world = m.world;
  const def = SIGNATURES[m.nation];
  const b = ownSignature(m, def.id);
  if (b === undefined || powerProblem(world, m.me, b) !== null) return;
  if (!worth(m)) return;
  m.issue({ kind: 'signaturePower', player: m.me, building: b.id });
}

/** The AI's finished signature building of its nation, or undefined. */
function ownSignature(m: Mil, type: string): Building | undefined {
  for (const b of m.world.buildings) if (b.type === type && b.owner === m.me && b.state === 'done') return b;
  return undefined;
}

/** True when casting now pays off (see the header). */
function worth(m: Mil): boolean {
  const world = m.world;
  const war = m.board.phase === 'attack' || m.board.phase === 'defend';
  switch (SIGNATURES[m.nation].power.id) {
    case 'beaconFires':
      return attackNearDefences(m);
    case 'legionMuster': {
      if (war) return true;
      const cost = SIGNATURES[m.nation].power.cost;
      const ps = world.player(m.me);
      for (const r of RESOURCES) {
        const c = cost[r];
        if (c !== undefined && ps.resources[r] < c * SIG_MUSTER_SPARE) return false;
      }
      return true;
    }
    case 'swiftRelay':
      return war && armyMarching(m);
    case 'nileInundation':
      return true;
  }
}

/** A fresh attack on the AI lies within SIG_BEACON_REACH of one of its finished towers, forts or its keep. */
function attackNearDefences(m: Mil): boolean {
  const world = m.world;
  const r2 = SIG_BEACON_REACH * SIG_BEACON_REACH;
  for (const a of world.attackSpots) {
    if (a.owner !== m.me || world.time - a.last > SIG_ATTACK_FRESH) continue;
    for (const b of world.buildings) {
      if (b.owner !== m.me || b.state !== 'done') continue;
      if (b.type !== 'tower' && b.type !== 'royal_keep' && BUILDINGS[b.type].kind !== 'fort') continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      if (dx * dx + dz * dz <= r2) return true;
    }
  }
  return false;
}

/** An own army has SIG_RELAY_SQUADS or more squads on the move and none of them fighting. */
function armyMarching(m: Mil): boolean {
  const world = m.world;
  for (const a of world.armies) {
    if (a.owner !== m.me) continue;
    let moving = 0;
    let fighting = false;
    for (const id of a.squads) {
      const s = world.getSquad(id);
      if (s === undefined || s.destroyed) continue;
      if (s.engaged) fighting = true;
      else if (s.moving) moving++;
    }
    if (!fighting && moving >= SIG_RELAY_SQUADS) return true;
  }
  return false;
}
