// Shared fixtures for combat tests.

import { combatStateOf } from '../../src/sim/combat/state';
import type { SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

export interface Logged {
  e: SimEvent;
  /** Sim time when the event was read (end of its tick). */
  time: number;
}

export function flatWorld(seed: number, size = 240): World {
  return new World(flatMap(size), { players: PLAYERS, seed });
}

/**
 * Step the world up to `seconds`, logging every event. Stops early when `until` returns true
 * (checked after each tick). Returns the log.
 */
export function run(world: World, seconds: number, until?: (log: Logged[]) => boolean, log: Logged[] = []): Logged[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push({ e, time: world.time }));
    if (until?.(log)) break;
  }
  return log;
}

export const ofKind = <K extends SimEvent['kind']>(log: Logged[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((l) => l.e.kind === kind).map((l) => l.e as Extract<SimEvent, { kind: K }>);

export const firstTime = (log: Logged[], kind: SimEvent['kind']): number => log.find((l) => l.e.kind === kind)?.time ?? -1;

export const aliveOf = (world: World, squadId: number): number => {
  const sq = world.getSquad(squadId);
  return sq === undefined ? 0 : sq.soldiers.filter((s) => s.alive).length;
};

// ---- Melee fight pacing (combatGangUp, combatSwarm) ----

export interface FightStats {
  /** Seconds from the first swing to the end (one side destroyed), or -1 when it did not end. */
  length: number;
  /** Seconds from the first swing to the first kill. */
  firstKill: number;
  /** Mean share of living soldiers that are idle per sampled second while both sides fight. */
  idle: number;
  /** Seconds the losing side needed to lose half its men, from the first swing. */
  half: number;
}

/**
 * A soldier is idle when he has no foe, nobody strikes at him, and he did not move 0.5 m or more
 * toward the nearest enemy soldier over the last second.
 */
function idleShare(world: World, squads: Squad[], last: Map<number, { x: number; z: number }>): number {
  const cs = combatStateOf(world);
  let idle = 0;
  let alive = 0;
  for (const sq of squads) {
    if (sq.destroyed) continue;
    for (const so of sq.soldiers) {
      if (!so.alive) continue;
      alive++;
      const was = last.get(so.id);
      last.set(so.id, { x: so.pos.x, z: so.pos.z });
      if (so.foe !== -1 || cs.foeCount[so.id]! > 0) continue;
      // Nearest enemy soldier.
      let best = Infinity;
      let ex = 0;
      let ez = 0;
      for (const e of squads) {
        if (e.owner === sq.owner || e.destroyed) continue;
        for (const o of e.soldiers) {
          if (!o.alive) continue;
          const d = Math.hypot(o.pos.x - so.pos.x, o.pos.z - so.pos.z);
          if (d < best) {
            best = d;
            ex = o.pos.x;
            ez = o.pos.z;
          }
        }
      }
      if (was === undefined || best === Infinity) {
        idle++;
        continue;
      }
      const before = Math.hypot(ex - was.x, ez - was.z);
      if (before - best < 0.5) idle++;
    }
  }
  return alive > 0 ? idle / alive : 0;
}

/** `as` squads of player 0 attack one squad of `b` (player 1), 30 m apart. */
export function fight(seed: number, as: string[], b: string): FightStats {
  const world = flatWorld(seed);
  const att = as.map((t, i) => world.spawnSquad(0, t, { x: 100 + i * 22 - (as.length - 1) * 11, z: 80 }, 0));
  const def = world.spawnSquad(1, b, { x: 100, z: 110 }, Math.PI);
  world.issue({ kind: 'attack', squadIds: att.map((s) => s.id), target: def.id });
  const all = [...att, def];
  const losers = (): Squad[] => (def.destroyed ? [def] : att.every((s) => s.destroyed) ? att : []);
  const log = run(world, 15);
  const last = new Map<number, { x: number; z: number }>();
  let samples = 0;
  let idleSum = 0;
  let half = -1;
  const startDef = def.soldiers.length;
  const startAtt = att.reduce((n, s) => n + s.soldiers.length, 0);
  for (let s = 0; s < 400 && losers().length === 0; s++) {
    run(world, 1, undefined, log);
    const swing = firstTime(log, 'swing');
    if (swing > 0 && world.time - swing > 2) {
      idleSum += idleShare(world, all, last);
      samples++;
    } else {
      idleShare(world, all, last);
    }
    const defAlive = def.soldiers.filter((x) => x.alive).length;
    const attAlive = att.reduce((n, q) => n + q.soldiers.filter((x) => x.alive).length, 0);
    if (half < 0 && (defAlive <= startDef / 2 || attAlive <= startAtt / 2)) half = world.time - swing;
  }
  const swing = firstTime(log, 'swing');
  const kill = log.find((l) => l.e.kind === 'death')?.time ?? -1;
  const end = firstTime(log, 'squadDestroyed');
  return {
    length: end > 0 ? end - swing : -1,
    firstKill: kill > 0 ? kill - swing : -1,
    idle: samples > 0 ? idleSum / samples : 0,
    half,
  };
}
