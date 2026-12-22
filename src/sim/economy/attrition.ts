// Supply (docs/TECH.md sections 22.2, 23.2 and 26.2, GDD 7.1, 8.7 and 12.2). Play-test round 10b: no
// attrition deaths. Once a second each military squad in enemy or unowned land checks its supply: own
// or allied territory, an own supply wagon within 30 m (45 m with Military 3), an own finished supply or
// siege fort within STANDALONE.supplyRadius, a map supply depot (anyone's), or an own pitched siege
// camp's radius (play-test round 5). Out of supply for SUPPLY_GRACE seconds, it fights worse
// (Squad.supplyCut, applied by combat/supply.ts; Military 3 halves it) until it is supplied again.
// Wounded soldiers near a wagon, inside a supply fort's radius or at a depot for 20 s lose their
// wound (in own territory too with the Healing Spring Stone, faster). The neutral side is never out
// of supply. Squads are visited spread over the ticks of each second.

import { STANDALONE } from '../../data/forts';
import { OBJECTIVES } from '../../data/objectives';
import { campAt } from '../camps/state';
import { hostile } from '../cities/sides';
import { marianSupply } from '../nations/marian';
import type { Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import { isNeutral } from './players';
import { ensureHeal, type EconState, type PlayerEcon } from './state';
import { HEAL_RANGE, HEAL_TIME, HOME_HEAL_MIN, SUPPLY_GRACE, SUPPLY_TICKS } from './tuning';

import { healSquad, hurtMan } from '../combat/health';
/** Note an own supply wagon's position for this tick. */
export function pushWagon(pe: PlayerEcon, sq: Squad): void {
  const lead = leadOf(sq);
  if (lead === undefined) return;
  const k = pe.wagonCount * 2;
  if (k + 2 > pe.wagons.length) {
    const w = new Float64Array(pe.wagons.length * 2);
    w.set(pe.wagons);
    pe.wagons = w;
  }
  pe.wagons[k] = lead.pos.x;
  pe.wagons[k + 1] = lead.pos.z;
  pe.wagonCount++;
}

/** True when an own supply wagon stands within `r` of (x, z). */
function nearWagon(pe: PlayerEcon, x: number, z: number, r: number): boolean {
  const w = pe.wagons;
  const r2 = r * r;
  for (let i = 0; i < pe.wagonCount; i++) {
    const dx = w[i * 2]! - x;
    const dz = w[i * 2 + 1]! - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/** Note each player's finished supply and siege forts for this tick (see PlayerEcon.forts). */
function collectForts(world: World, st: EconState): void {
  const players = st.players;
  for (let p = 0; p < players.length; p++) players[p]!.fortCount = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done' || (b.type !== 'supply_fort' && b.type !== 'siege_fort' &&
        !b.additions?.includes('by_cellar_supply') && b.service !== 'mo_armorer')) continue;
    const pe = players[b.owner];
    if (pe === undefined) continue;
    const k = pe.fortCount * 3;
    if (k + 3 > pe.forts.length) {
      const f = new Float64Array(pe.forts.length * 2);
      f.set(pe.forts);
      pe.forts = f;
    }
    pe.forts[k] = b.x;
    pe.forts[k + 1] = b.z;
    pe.forts[k + 2] = b.type === 'supply_fort' ? (b.additions?.includes('in_road') ? 2 : 1) : 0;
    pe.fortCount++;
  }
}

/** Note the map's supply depots for this tick (OBJECTIVES.supplyDepot.effectRadius around each). */
function collectDepots(world: World, st: EconState): void {
  st.depotCount = 0;
  const list = world.objectives;
  const r = OBJECTIVES.supplyDepot.effectRadius;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.kind !== 'supplyDepot') continue;
    const k = st.depotCount * 3;
    if (k + 3 > st.depots.length) {
      const d = new Float64Array(st.depots.length * 2);
      d.set(st.depots);
      st.depots = d;
    }
    st.depots[k] = o.x;
    st.depots[k + 1] = o.z;
    st.depots[k + 2] = r;
    st.depotCount++;
  }
}

/** True when a supply depot (any player's to use) is near (x, z). */
function nearDepot(st: EconState, x: number, z: number): boolean {
  const d = st.depots;
  for (let i = 0; i < st.depotCount; i++) {
    const dx = d[i * 3]! - x;
    const dz = d[i * 3 + 1]! - z;
    const r = d[i * 3 + 2]!;
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

/** True when an own supply fort (heal) or any own supplying fort stands within its radius of (x, z). */
function nearFort(pe: PlayerEcon, x: number, z: number, heal: boolean): boolean {
  const f = pe.forts;
  const r2 = STANDALONE.supplyRadius * STANDALONE.supplyRadius;
  for (let i = 0; i < pe.fortCount; i++) {
    if (heal && f[i * 3 + 2] === 0) continue;
    const dx = f[i * 3]! - x;
    const dz = f[i * 3 + 1]! - z;
    if (dx * dx + dz * dz <= r2 * (f[i * 3 + 2] === 2 ? 2.25 : 1)) return true;
  }
  return false;
}

/**
 * True when (x, z) is in supply for a squad of `owner`: own or allied ground, an own wagon within the
 * supply range, an own supply or siege fort, a depot, or an own pitched siege camp (play-test round 5).
 */
export function suppliedAt(world: World, st: EconState, owner: number, x: number, z: number): boolean {
  const o = world.territory.ownerAt(x, z);
  // Own and allied ground supplies; enemy and unowned land do not (round 10b, GDD 7.1).
  if (o !== -1 && !hostile(world, o, owner)) return true;
  const pe = st.players[owner];
  if (pe === undefined) return true;
  if (pe.wagonCount > 0 && nearWagon(pe, x, z, pe.fx.supplyRange)) return true;
  if (pe.fortCount > 0 && nearFort(pe, x, z, false)) return true;
  if (st.depotCount > 0 && nearDepot(st, x, z)) return true;
  return campAt(world, owner, x, z) !== null;
}

/** Out of supply for the grace time: the share of the penalty the squad fights with, else 0. */
function updateSupply(world: World, st: EconState, sq: Squad, pe: PlayerEcon, interval: number): void {
  if (sq.type.role !== 'military' || sq.garrison >= 0 || isNeutral(world, sq.owner) || suppliedAt(world, st, sq.owner, sq.anchor.x, sq.anchor.z)) {
    sq.unsupplied = 0;
    sq.supplyCut = 0;
    return;
  }
  sq.unsupplied += interval;
  // Rome's Marian Reforms (round 10b, sim/nations/marian.ts): the legion carries its rations.
  sq.supplyCut = sq.unsupplied >= SUPPLY_GRACE - 1e-6 ? pe.fx.noSupply * marianSupply(world, sq) : 0;
}

/** This tick's share of supply and healing (each squad once every SUPPLY_TICKS ticks). */
export function stepSupply(world: World, st: EconState, dt: number): void {
  // Forts and depots stand still: note them once a second.
  if (world.tick % SUPPLY_TICKS === 0) {
    collectForts(world, st);
    collectDepots(world, st);
  }
  const squads = world.squads;
  const territory = world.territory;
  const slot = world.tick % SUPPLY_TICKS;
  const interval = SUPPLY_TICKS * dt;
  ensureHeal(st, world.soldierIdLimit);
  const heal = st.heal;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.id % SUPPLY_TICKS !== slot) continue;
    const pe = st.players[sq.owner];
    if (pe === undefined) continue;
    updateSupply(world, st, sq, pe, interval);
    const homeHeal = pe.bonus.homeHeal;
    // Play-test round 13: the squad's HP pool heals through its one hurt man (combat/health.ts).
    const hurt = hurtMan(sq);
    const soldiers = sq.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (so !== hurt) continue;
      const x = so.pos.x;
      const z = so.pos.z;
      // The Healing Spring Stone heals wounds in own territory, faster than a wagon.
      const home = homeHeal > 0 && territory.ownerAt(x, z) === sq.owner;
      const healer =
        home ||
        (pe.wagonCount > 0 && nearWagon(pe, x, z, HEAL_RANGE)) ||
        (pe.fortCount > 0 && nearFort(pe, x, z, true)) ||
        (st.depotCount > 0 && nearDepot(st, x, z));
      if (healer) {
        const need = home ? HEAL_TIME * Math.max(HOME_HEAL_MIN, 1 - homeHeal) : HEAL_TIME;
        const t = heal[so.id]! + interval;
        if (t >= need) {
          // Round 13: one heal time restores the whole hurt (a wagon healed every wounded man at once before).
          healSquad(sq);
          heal[so.id] = 0;
        } else {
          heal[so.id] = t;
        }
      } else {
        heal[so.id] = 0;
      }
    }
  }
}
