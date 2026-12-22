// Traps and active defenses (docs/TECH.md section 23.3, GDD 8.8): step traps on own ground, gate and
// tower traps on their host. A trap arms, then fires when enemy soldiers come into its area: each one
// is hit with chance killChance + woundChance, and a hit takes (killChance + woundChance / 2) / that of a
// man's HP off his squad's pool (play-test round 13: what the old kill or wound came to; siege and gun
// crews, generals and heroes only half a man, as the old wound). Then it cools down; at 0 charges it is
// spent until re-armed. Hidden from enemies
// until it fires on them or one of their scouts comes close.

import { ageDef } from '../../data/ages';
import { getTrap, TRAP_ARM_TIME, TRAP_LIMIT, TRAP_REVEAL_RADIUS, type TrapDef } from '../../data/traps';
import { pointInRect } from '../cities/geometry';
import { hitShare, struck } from '../combat/damage';
import { combatStateOf } from '../combat/state';
import { missing, notEnough, pay, refuse } from '../economy/players';
import type { Building, Command, Trap } from '../types';
import type { World } from '../World';
import { atPeace } from '../peace';
import { nationOf } from './common';
import { hostileMasks, squadBounds } from './scan';
import { GROUND, pointKind } from './terrain';
import { HOST_TRAPS, REVEAL_TICKS, TOWER_FOOT, TRAP_FORCE, TRAP_SCAN_TICKS, TRAP_SPACING } from './tuning';

/** City a trap counts toward: its host's city, or the city whose ground it stands on (-1 none). */
function trapCity(world: World, host: Building | undefined, x: number, z: number): number {
  if (host !== undefined && host.city >= 0) return host.city;
  return world.territory.cityAt(host?.x ?? x, host?.z ?? z);
}

/** Where a trap hits: a step trap where it lies, a gate trap at the gate, a tower trap at the wall foot outside. */
function triggerPoint(def: TrapDef, host: Building | undefined, x: number, z: number): { x: number; z: number } {
  if (host === undefined || def.trigger === 'step') return { x, z };
  if (def.trigger === 'gate') return { x: host.x, z: host.z };
  const reach = host.d * 0.5 + TOWER_FOOT;
  return { x: host.x + Math.sin(host.rot) * reach, z: host.z + Math.cos(host.rot) * reach };
}

/** Why `player` cannot place trap `id` at (x, z) or on `host` (short UI text), or null when it can. */
export function trapProblemImpl(world: World, player: number, id: string, x: number, z: number, host: number): string | null {
  const def = getTrap(id);
  if (def === undefined) return 'Unknown trap';
  const ps = world.playerStates[player];
  if (ps === undefined) return 'Unknown player';
  if (def.nation !== null && def.nation !== nationOf(world, player)) return 'Not for your nation';
  if (def.age > ps.age) return `Needs the ${ageDef(def.age).name}`;
  let hb: Building | undefined;
  if (def.trigger === 'step') {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 'Outside the map';
    if (world.territory.ownerAt(x, z) !== player) return 'Must be in your territory';
    for (const b of world.buildings) {
      if (pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 0.5)) return 'Not on a building';
    }
    if (pointKind(world.map, x, z) !== GROUND || !world.map.nav.isWalkable(x, z)) return 'Needs open ground';
    for (const t of world.traps) {
      if (t.host < 0 && Math.hypot(t.x - x, t.z - z) < TRAP_SPACING) return 'Too close to another trap';
    }
  } else {
    const what = def.trigger === 'gate' ? 'gate' : 'tower';
    hb = world.getBuilding(host);
    if (hb === undefined || hb.type !== what || hb.owner !== player || hb.state === 'razed') return `Must go on your ${what}`;
    if (hb.state !== 'done') return `The ${what} is not finished`;
    let n = 0;
    for (const t of world.traps) {
      if (t.host !== host) continue;
      if (t.type === id) return 'Already has this trap';
      n++;
    }
    if (n >= HOST_TRAPS) return 'No room for more traps here';
  }
  const cityId = trapCity(world, hb, x, z);
  const city = world.getCity(cityId);
  if (city === undefined || city.owner !== player) return 'Must be in your territory';
  const limit = TRAP_LIMIT[Math.max(1, Math.min(5, city.level))] ?? 0;
  let count = 0;
  for (const t of world.traps) {
    if (t.owner === player && trapCity(world, t.host >= 0 ? world.getBuilding(t.host) : undefined, t.x, t.z) === cityId) count++;
  }
  if (count >= limit) return 'Trap limit reached';
  const r = missing(ps, def.cost);
  return r === null ? null : notEnough(r);
}

/** Place a trap (the command): pays, and the trap starts arming. */
export function placeTrap(world: World, cmd: Extract<Command, { kind: 'placeTrap' }>): void {
  const p = cmd.player;
  const why = trapProblemImpl(world, p, cmd.trap, cmd.x, cmd.z, cmd.host);
  if (why !== null) {
    refuse(world, p, why);
    return;
  }
  const def = getTrap(cmd.trap)!;
  pay(world.player(p), def.cost);
  const host = def.trigger === 'step' ? undefined : world.getBuilding(cmd.host);
  const at = triggerPoint(def, host, cmd.x, cmd.z);
  world.addTrap({
    id: world.newTrapId(),
    type: def.id,
    owner: p,
    x: at.x,
    z: at.z,
    host: host?.id ?? -1,
    state: 'arming',
    charges: def.charges,
    timer: TRAP_ARM_TIME,
    seenBy: 1 << p,
  });
}

/** Re-arm a spent trap (the command): pays rearmCost and it arms again with full charges. */
export function rearmTrap(world: World, cmd: Extract<Command, { kind: 'rearmTrap' }>): void {
  const p = cmd.player;
  const t = world.getTrap(cmd.trap);
  const def = t === undefined ? undefined : getTrap(t.type);
  if (t === undefined || def === undefined || t.owner !== p) {
    refuse(world, p, 'Not your trap');
    return;
  }
  if (t.state !== 'spent') {
    refuse(world, p, t.state === 'arming' ? 'Trap is arming' : 'Trap is still armed');
    return;
  }
  const ps = world.player(p);
  const r = missing(ps, def.rearmCost);
  if (r !== null) {
    refuse(world, p, notEnough(r));
    return;
  }
  pay(ps, def.rearmCost);
  t.state = 'arming';
  t.timer = TRAP_ARM_TIME;
  t.charges = def.charges;
}

/** The re-arm button of a trap: its price and what blocks it, or null when it is not the player's. */
export function rearmOfferImpl(world: World, player: number, trap: number): { cost: TrapDef['rearmCost']; problem: string | null } | null {
  const t = world.getTrap(trap);
  const def = t === undefined ? undefined : getTrap(t.type);
  if (t === undefined || def === undefined || t.owner !== player) return null;
  if (t.state !== 'spent') return { cost: def.rearmCost, problem: t.state === 'arming' ? 'Trap is arming' : 'Trap is still armed' };
  const r = missing(world.player(player), def.rearmCost);
  return { cost: def.rearmCost, problem: r === null ? null : notEnough(r) };
}

/** Remove every trap hosted on a building (razed, removed or taken). */
export function dropTraps(world: World, host: number): void {
  const traps = world.traps;
  for (let i = traps.length - 1; i >= 0; i--) {
    const t = traps[i]!;
    if (t.host === host) world.removeTrap(t.id);
  }
}

/** A player sees a trap: its bit and a `trapRevealed` event. */
function reveal(world: World, t: Trap, by: number): void {
  if (by < 0 || by > 30 || (t.seenBy & (1 << by)) !== 0) return;
  t.seenBy |= 1 << by;
  world.events.push({ kind: 'trapRevealed', trap: t.id, owner: t.owner, by }, world.tick);
}

/**
 * Radius of a trap's area around its point (m). A gate trap's radius counts from the gate's faces:
 * enemies at a gate stand outside its closed cells, which on a deep gatehouse lie farther from the
 * centre than a small trap radius reaches.
 */
function areaRadius(world: World, t: Trap, def: TrapDef): number {
  if (def.trigger !== 'gate') return def.radius;
  const host = world.getBuilding(t.host);
  return def.radius + (host !== undefined ? host.d * 0.5 : 0);
}

/** Fire a trap at the enemy soldiers in its area (if any). */
function scanTrap(world: World, t: Trap, def: TrapDef, mask: number): void {
  const st = squadBounds(world);
  const squads = world.squads;
  const r = areaRadius(world, t, def);
  const r2 = r * r;
  const hits = st.hitSoldiers;
  hits.length = 0;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.owner < 0 || (mask & (1 << sq.owner)) === 0) continue;
    const br = st.br[q]!;
    if (br < 0) continue;
    const dx = st.bx[q]! - t.x;
    const dz = st.bz[q]! - t.z;
    const reach = r + br;
    if (dx * dx + dz * dz > reach * reach) continue;
    const soldiers = sq.soldiers;
    for (let j = 0; j < soldiers.length; j++) {
      const so = soldiers[j]!;
      if (!so.alive) continue;
      const ex = so.pos.x - t.x;
      const ez = so.pos.z - t.z;
      if (ex * ex + ez * ez <= r2) hits.push(q, j);
    }
  }
  if (hits.length === 0) return;
  const cs = combatStateOf(world);
  const rng = world.rng;
  const squadsHit = st.hitSquads;
  squadsHit.length = 0;
  // One roll per man to be hit; a hit takes the old kill or wound's worth of a man's HP.
  const hitP = def.killChance + def.woundChance;
  const hitShare1 = hitP > 0 ? (def.killChance + 0.5 * def.woundChance) / hitP : 0;
  for (let k = 0; k < hits.length; k += 2) {
    const sq = squads[hits[k]!]!;
    const so = sq.soldiers[hits[k + 1]!]!;
    if (squadsHit.length === 0 || squadsHit[squadsHit.length - 1] !== hits[k]!) squadsHit.push(hits[k]!);
    if (!so.alive) continue;
    if (!rng.chance(hitP)) continue;
    // Siege and gun crews and generals are never killed outright (GDD 8.8): half a man, as a wound.
    // A retreating squad takes less (the pool's takenShare).
    const share = sq.type.gun !== null || sq.type.special === 'general' || sq.type.special === 'hero' ? 0.5 : hitShare1;
    if (hitShare(world, cs, so, sq, null, share, 'trap', t.x, t.z, TRAP_FORCE) === 0) struck(world, cs, so, sq, 'trap');
  }
  world.events.push({ kind: 'trapFired', trap: t.id, owner: t.owner, trapType: t.type, x: t.x, z: t.z }, world.tick);
  for (let k = 0; k < squadsHit.length; k++) {
    const sq = squads[squadsHit[k]!]!;
    reveal(world, t, sq.owner);
  }
  t.charges--;
  if (t.charges <= 0) {
    t.charges = 0;
    t.state = 'spent';
    t.timer = 0;
  } else {
    t.timer = def.cooldown;
  }
}

/** Scouts that come close find hidden traps (TECH 23.3). */
function scoutsLook(world: World, masks: Int32Array): void {
  const traps = world.traps;
  const squads = world.squads;
  const r2 = TRAP_REVEAL_RADIUS * TRAP_REVEAL_RADIUS;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.type.role !== 'scout' || sq.owner < 0 || sq.owner > 30) continue;
    const bit = 1 << sq.owner;
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i]!;
      if ((t.seenBy & bit) !== 0 || ((masks[t.owner] ?? 0) & bit) === 0) continue;
      for (let j = 0; j < sq.soldiers.length; j++) {
        const so = sq.soldiers[j]!;
        if (!so.alive) continue;
        const dx = so.pos.x - t.x;
        const dz = so.pos.z - t.z;
        if (dx * dx + dz * dz <= r2) {
          reveal(world, t, sq.owner);
          break;
        }
      }
    }
  }
}

/** One tick of traps: arming, cooldowns, firing and scouts finding them. */
export function stepTraps(world: World, dt: number): void {
  const traps = world.traps;
  if (traps.length === 0) return;
  const masks = hostileMasks(world);
  const tick = world.tick;
  for (let i = 0; i < traps.length; i++) {
    const t = traps[i]!;
    if (t.state === 'spent') continue;
    if (t.state === 'arming') {
      t.timer -= dt;
      if (t.timer <= 1e-9) {
        t.state = 'armed';
        t.timer = 0;
      }
      continue;
    }
    if (t.timer > 0) {
      t.timer = Math.max(0, t.timer - dt);
      continue;
    }
    if ((t.id + tick) % TRAP_SCAN_TICKS !== 0 || atPeace(world)) continue;
    const def = getTrap(t.type);
    if (def === undefined) continue;
    scanTrap(world, t, def, masks[t.owner] ?? 0);
  }
  if (tick % REVEAL_TICKS === 0) scoutsLook(world, masks);
}
