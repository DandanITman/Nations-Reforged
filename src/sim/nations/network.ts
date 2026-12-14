// Network of Castles (England, play-test round 10b, data/techs.ts network_of_castles; tuning NETWORK in
// data/nationTechs.ts). Own squads whose edge is within NETWORK.radius of a finished English tower, fort,
// Town Hall or Royal Keep that has an enemy in range (it shoots at one now, or a hostile squad stands
// within its weapon's range) reload NETWORK.reload times as long and get +NETWORK.skill melee skill.
// Who is covered is worked out once every NETWORK.period seconds (after combat, on combat's squad
// centre hash of that tick) into a flag per squad; combat reads it through networkReload and
// networkSkill (ranged.ts, artillery.ts, melee.ts), which are allocation free. Beacon Fires and the
// Royal Keep (sim/signature) make the towers stronger; this makes the men near them stronger.
// Deterministic: no rng at all.

import { BUILDINGS } from '../../data/buildings';
import { TOWER_WEAPONS } from '../../data/forts';
import { NETWORK } from '../../data/nationTechs';
import { RANGED } from '../../data/weapons';
import { peekShooter, siegeStateOf, type SiegeState } from '../combat/siegeState';
import { foe } from '../combat/sides';
import { combatStateOf, type CombatState } from '../combat/state';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** Covered squads: 1 while covered (refreshed every NETWORK.period seconds). Squads are per world. */
const covered = new WeakMap<Squad, number>();

/** Per world: covered flags of this refresh by squad index, and whether any squad holds a flag now. */
interface NetState {
  mark: Uint8Array;
  any: boolean;
}
const states = new WeakMap<World, NetState>();

/** Reload time multiplier of squad `sq`: NETWORK.reload while covered, else 1. Allocation free. */
export function networkReload(sq: Squad): number {
  return covered.get(sq) === 1 ? NETWORK.reload : 1;
}

/** Melee skill squad `sq` gains: NETWORK.skill while covered, else 0. Allocation free. */
export function networkSkill(sq: Squad): number {
  return covered.get(sq) === 1 ? NETWORK.skill : 0;
}

/** True while squad `sq` is covered by a castle of the network. Pure read (UI, tests). */
export const networkCovered = (sq: Squad): boolean => covered.get(sq) === 1;

/** True for the structures of the network: towers, standalone forts, Town Halls and the Royal Keep. */
function inNetwork(b: Building): boolean {
  return b.type === 'tower' || b.type === 'town_hall' || b.type === 'royal_keep' || BUILDINGS[b.type].kind === 'fort';
}

/** Range of the weapon `b` shoots (structureFire.ts structureWeapon, read from the data here). */
function rangeOf(b: Building): number {
  if (b.type === 'tower') return TOWER_WEAPONS[b.fort?.weapon ?? 'arrows'].range;
  return RANGED.tower_bow.range;
}

/** True when `b` has an enemy in range: it shoots at one now, or a hostile squad stands within its range. */
function enemyInRange(world: World, cs: CombatState, ss: SiegeState, b: Building): boolean {
  const sh = peekShooter(b);
  if (sh !== undefined && sh.target !== -1) return true;
  const range = rangeOf(b);
  const n = ss.squadHash.query(b.x, b.z, range + ss.maxSquadR, ss.qbuf);
  for (let k = 0; k < n; k++) {
    const q = ss.squadIdx[ss.qbuf[k]!]!;
    const sq = world.squads[q]!;
    const sc = cs.scs[q]!;
    if (sq.destroyed || sc.alive === 0 || !foe(cs, sq.owner, b.owner)) continue;
    const dx = sc.cx - b.x;
    const dz = sc.cz - b.z;
    if (Math.sqrt(dx * dx + dz * dz) - sc.radius <= range) return true;
  }
  return false;
}

/** Mark the own squads within NETWORK.radius of `b` in `mark` (by squad index). */
function markNear(world: World, cs: CombatState, ss: SiegeState, b: Building, mark: Uint8Array): void {
  const r = NETWORK.radius;
  const n = ss.squadHash.query(b.x, b.z, r + ss.maxSquadR, ss.qbuf);
  for (let k = 0; k < n; k++) {
    const q = ss.squadIdx[ss.qbuf[k]!]!;
    const sq = world.squads[q]!;
    const sc = cs.scs[q]!;
    if (sq.owner !== b.owner || sq.destroyed || sc.alive === 0) continue;
    const dx = sc.cx - b.x;
    const dz = sc.cz - b.z;
    if (Math.sqrt(dx * dx + dz * dz) - sc.radius <= r) mark[q] = 1;
  }
}

/** True when some player has Network of Castles (players are few). */
function anyNetwork(world: World): boolean {
  for (let p = 0; p < world.players.length; p++) if (nationFx(world, p).network) return true;
  return false;
}

/** One sim tick: every NETWORK.period seconds, work out again which squads are covered. */
export function stepNetwork(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const ticks = Math.max(1, Math.round(NETWORK.period / dt));
  if (world.tick % ticks !== 0) return;
  let st = states.get(world);
  const on = anyNetwork(world);
  if (!on && (st === undefined || !st.any)) return;
  if (st === undefined) {
    st = { mark: new Uint8Array(256), any: false };
    states.set(world, st);
  }
  const squads = world.squads;
  if (st.mark.length < squads.length) st.mark = new Uint8Array(Math.max(squads.length, st.mark.length * 2));
  const mark = st.mark;
  mark.fill(0);
  if (on) {
    const cs = combatStateOf(world);
    const ss = siegeStateOf(world);
    // The hash and the squad snapshot are combat's of this tick: squads made since are not in them.
    const known = Math.min(squads.length, cs.scs.length);
    const list = ss.structures;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.state !== 'done' || b.concealed || !inNetwork(b) || !nationFx(world, b.owner).network) continue;
      if (!enemyInRange(world, cs, ss, b)) continue;
      markNear(world, cs, ss, b, mark);
    }
    for (let q = known; q < squads.length; q++) mark[q] = 0;
  }
  let any = false;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (mark[q] === 1) {
      covered.set(sq, 1);
      any = true;
    } else if (covered.get(sq) === 1) covered.set(sq, 0);
  }
  st.any = any;
}
