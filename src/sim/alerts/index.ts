// Alerts (docs/TECH.md section 24.6, GDD 11): attack detection, attack spots that glow, and rate-limited
// 'alert' events by kind and region. The sim pushes every alert; muting is the UI's (settings).
//
// - attack: a wound, death or structure hit on something a player owns, caused by an enemy, marks or
//   refreshes a spot in world.attackSpots (spots merge within ATTACK_GLOW.radius and go
//   ATTACK_GLOW.hold seconds after their last hit). A new spot sounds once per cooldown per region.
// - cityLost (cityCaptured, cityDestroyed), objectiveLost, routeMissing (rate-limited per region).
// - a broken Town Hall and its capture countdown (hallBroken, hallCountdown on) alert 'attack' for the owner.
// - idle: military squads idle outside any army for 60 s; lowIncome: the gather rate halved in a minute.
//
// Every 'alert' event also carries `count` (the idle squads for 'idle', 1 for the other kinds).

import { regionAt } from '../cities';
import type { SimEvent } from '../types';
import type { World } from '../World';
import {
  expireSpots,
  noteBlow,
  noteCanister,
  noteImpact,
  noteShot,
  noteStructureShot,
  resolvePending,
  soldierHit,
  structureHit,
} from './attack';
import { alertsOf, pushAlert, type AlertState } from './state';
import { stepIdle, stepIncome } from './watch';

export { isIdle } from './watch';

function handle(world: World, st: AlertState, e: SimEvent): void {
  switch (e.kind) {
    case 'shot':
      noteShot(world, st, e.shooter, e.squad, e.projectile);
      return;
    case 'structureShot':
      noteStructureShot(world, st, e.building, e.projectile, e.tick);
      return;
    case 'swing':
      if (e.result === 'wound' || e.result === 'kill') noteBlow(world, st, e.attacker, e.target, e.tick);
      return;
    case 'impact':
      noteImpact(world, st, e.projectile, e.projectileKind, e.target, e.tick);
      return;
    case 'canister':
      noteCanister(world, st, e.shooter, e.squad, e.tick);
      return;
    case 'wound':
    case 'death':
      soldierHit(world, st, e.soldier, e.squad, e.cause, e.tick);
      return;
    case 'structureHit':
    case 'fieldworkHit':
      structureHit(world, st, e.owner, e.x, e.z, e.tick);
      return;
    case 'hallBroken':
    case 'hallCountdown': {
      // A broken Town Hall and its capture countdown sound the attack alert for the owner (play-test round 2).
      if (e.kind === 'hallCountdown' && !e.on) return;
      const c = world.getCity(e.city);
      pushAlert(world, st, 'attack', e.owner, c !== undefined ? c.region : regionAt(world.map, e.x, e.z), e.x, e.z);
      return;
    }
    case 'cityCaptured':
      cityLost(world, st, e.from, e.city, e.x, e.z);
      return;
    case 'cityDestroyed':
      cityLost(world, st, e.owner, e.city, e.x, e.z);
      return;
    case 'objectiveLost': {
      const o = world.getObjective(e.objective);
      const region = o !== undefined ? o.region : regionAt(world.map, e.x, e.z);
      pushAlert(world, st, 'objectiveLost', e.owner, region, e.x, e.z);
      return;
    }
    case 'routeMissing':
      pushAlert(world, st, 'routeMissing', e.owner, e.region, e.x, e.z);
      return;
    default:
      return;
  }
}

function cityLost(world: World, st: AlertState, owner: number, city: number, x: number, z: number): void {
  const c = world.getCity(city);
  const region = c !== undefined ? c.region : regionAt(world.map, x, z);
  pushAlert(world, st, 'cityLost', owner, region, x, z);
}

/** One sim tick of alerts (after vision). */
export function stepAlerts(world: World, dt: number): void {
  void dt;
  const st = alertsOf(world, handle);
  expireSpots(world);
  st.seq = world.events.forEachSince(st.seq, st.handler);
  resolvePending(world, st);
  stepIdle(world, st);
  stepIncome(world, st);
}

/** Military squads of `player` idle for 60 s or more outside any army, as of the latest check (UI). */
export function idleCount(world: World, player: number): number {
  const st = alertsOf(world, handle);
  return player >= 0 && player < st.n ? st.idleCount[player]! : 0;
}
