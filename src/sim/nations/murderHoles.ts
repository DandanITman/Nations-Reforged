// Murder Holes (England, play-test round 10b, data/techs.ts murder_holes; tuning MURDER_HOLES in
// data/nationTechs.ts). Finished English gates, towers and standalone forts drop stones and hot oil on
// enemy men at their foot, where a tower cannot shoot and rams and ladder crews work: every
// MURDER_HOLES.period seconds (each piece on its own phase), up to MURDER_HOLES.men enemy men within
// MURDER_HOLES.reach of the footprint are each struck. Play-test round 13: a stone takes MURDER_HOLES.hit
// of a man's HP off his squad's pool, less his armour's share (by MURDER_HOLES.pierce); the retreat and
// hero shares come off in the pool (damage.ts takenShare), and the usual death and wound events go out,
// so render shows them. Men up on a wall and men sheltered inside are not hit.
// Runs after combat in the same tick, on combat's soldier hash and structure list of that tick.
// No state of its own (the phase is the tick), allocation free, no rng (round 13).

import { BUILDINGS } from '../../data/buildings';
import { MURDER_HOLES } from '../../data/nationTechs';
import { ARMOR_RANGED } from '../../data/weapons';
import { hitShare, markShotAt, struck } from '../combat/damage';
import { armorBonus } from '../combat/gear';
import { siegeStateOf } from '../combat/siegeState';
import { foe } from '../combat/sides';
import { combatStateOf, squadCombatOf } from '../combat/state';
import { boundRadius, footprintDistance } from '../combat/structureHits';
import { mounted } from '../combat/tables';
import { wallLift } from '../combat/wallMen';
import type { Building } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** Push of a man killed by a falling stone (death event force). */
const FORCE = 0.3;

/** Scratch for soldier hash queries (a footprint and its foot hold far fewer men). */
const qbuf = new Int32Array(512);

/** True for the pieces that have murder holes: gates, towers and standalone forts. */
export function hasMurderHoles(b: Building): boolean {
  return b.type === 'gate' || b.type === 'tower' || BUILDINGS[b.type].kind === 'fort';
}

/** True when some player has Murder Holes (cheap early out: players are few). */
function anyHoles(world: World): boolean {
  for (let p = 0; p < world.players.length; p++) if (nationFx(world, p).murderHoles) return true;
  return false;
}

/** One sim tick: every English piece with murder holes whose phase comes up drops on the men at its foot. */
export function stepMurderHoles(world: World, dt: number): void {
  if (!(dt > 0) || !anyHoles(world)) return;
  const ticks = Math.max(1, Math.round(MURDER_HOLES.period / dt));
  const list = siegeStateOf(world).structures;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    // Each piece on its own phase, so a ring does not drop all at once.
    if ((world.tick + b.id * 7) % ticks !== 0) continue;
    if (b.state !== 'done' || b.concealed || !hasMurderHoles(b) || !nationFx(world, b.owner).murderHoles) continue;
    drop(world, b);
  }
}

/** Drop stones and oil from `b` on up to MURDER_HOLES.men enemy men at its foot. Returns how many were struck. */
export function drop(world: World, b: Building): number {
  const cs = combatStateOf(world);
  const reach = MURDER_HOLES.reach;
  const n = cs.hash.query(b.x, b.z, boundRadius(b) + reach, qbuf);
  let rolled = 0;
  for (let k = 0; k < n && rolled < MURDER_HOLES.men; k++) {
    const so = cs.items[qbuf[k]!]!;
    const sq = cs.itemSquad[qbuf[k]!]!;
    if (!so.alive || sq.destroyed || sq.garrison >= 0 || !foe(cs, sq.owner, b.owner)) continue;
    if (!MURDER_HOLES.cavalry && mounted(sq.type)) continue;
    if (wallLift(sq) > 0 || footprintDistance(b, so.pos.x, so.pos.z) > reach) continue;
    rolled++;
    markShotAt(world, sq);
    const t = sq.type;
    const deflect = (ARMOR_RANGED[t.armor] + armorBonus(squadCombatOf(sq).gear, t)) * (1 - MURDER_HOLES.pierce);
    const share = MURDER_HOLES.hit * (1 - Math.min(1, Math.max(0, deflect)));
    if (hitShare(world, cs, so, sq, null, share, 'stone', b.x, b.z, FORCE) === 0) struck(world, cs, so, sq, 'stone');
  }
  return rolled;
}
