// Rome's Pila (play-test round 10b, docs/IDEAS_round10.md section 2 Rome item 2): a legion closing on
// enemy foot throws one pilum a man in the 8 to 15 m window, the pila hit by the ranged table, a pilum
// stuck in a shield strips it for 30 s, the cooldown and the tech gate, the throw clip, and a replay.

import { describe, expect, it } from 'vitest';
import { PILA, PILUM } from '../../src/data/abilities';
import { UNIT_TYPES } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { clipFor } from '../../src/render/units/anim/CombatLayer';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { VISUALS } from '../../src/render/units/visuals';
import { worldHash } from '../../src/save/hash';
import { slotOf } from '../../src/sim/abilities';
import { shieldOf, shieldStripUntil, stripShield } from '../../src/sim/abilities/hooks';
import { shieldBlockOn } from '../../src/sim/combat/tables';
import type { Squad } from '../../src/sim/types';
import type { CommandRecord, World } from '../../src/sim/World';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';

const use = (world: World, sq: Squad, mode: 'use' | 'auto' | 'manual' = 'use'): void =>
  world.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability: 'pila', mode });

/** A legion (player 0, Rome's units) 45 m from a block of Menfat spearmen (large shields, no armour). */
function setup(world: World, tech: boolean): { leg: Squad; foe: Squad } {
  if (tech) world.player(0).techs.push('pila');
  const leg = world.spawnSquad(0, 'ro_legionary', { x: 120, z: 95 }, 0);
  const foe = world.spawnSquad(1, 'eg_menfat_spear', { x: 120, z: 140 }, Math.PI);
  return { leg, foe };
}

/** Front gap (m) from the legion's nearest man to the nearest enemy man. */
function gap(leg: Squad, foe: Squad): number {
  let best = Infinity;
  for (const a of leg.soldiers) {
    if (!a.alive) continue;
    for (const b of foe.soldiers) if (b.alive) best = Math.min(best, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
  }
  return best;
}

interface Fight {
  log: Logged[];
  shots: number;
  shooters: Set<number>;
  /** Front gap when the first pilum left the hand, and the throwers' actions then. */
  gapAtThrow: number;
  firing: number;
  alive: number;
  hits: number;
  strips: number;
}

/** The legion attacks; returns what its pila did (watched up to the melee). */
function fight(seed: number, tech: boolean, cast: boolean): Fight {
  const world = flatWorld(seed);
  const { leg, foe } = setup(world, tech);
  if (cast) use(world, leg);
  world.issue({ kind: 'attack', squadIds: [leg.id], target: foe.id });
  const log: Logged[] = [];
  let gapAtThrow = Number.NaN;
  let firing = 0;
  let alive = 0;
  run(
    world,
    20,
    (l) => {
      if (Number.isNaN(gapAtThrow) && ofKind(l, 'shot').some((e) => e.squad === leg.id)) {
        gapAtThrow = gap(leg, foe);
        firing = leg.soldiers.filter((s) => s.alive && s.action === 'fire').length;
        alive = leg.soldiers.filter((s) => s.alive).length;
      }
      return leg.engaged && world.time > 8;
    },
    log,
  );
  const shots = ofKind(log, 'shot').filter((e) => e.squad === leg.id);
  const pila = new Set(shots.map((e) => e.projectile));
  const hits = ofKind(log, 'impact').filter((e) => pila.has(e.projectile) && (e.result === 'kill' || e.result === 'wound')).length;
  const strips = foe.soldiers.filter((s) => shieldStripUntil(foe, s) > world.time).length;
  return { log, shots: shots.length, shooters: new Set(shots.map((e) => e.shooter)), gapAtThrow, firing, alive, hits, strips };
}

describe('Pila: data', () => {
  it('is a Rome ability of the legion, unlocked by the Forge tech, auto-cast on', () => {
    expect(PILA.minRange).toBe(8);
    expect(PILA.maxRange).toBe(15);
    expect(PILA.strip).toBe(30);
    // The pilum has the javelin's numbers but is its own object (projectiles tell it from a Velite's).
    expect(PILUM).not.toBe(RANGED.javelin);
    expect(PILUM.accuracy).toBe(RANGED.javelin.accuracy);
    const world = flatWorld(1);
    const { leg } = setup(world, true);
    run(world, 0.1);
    expect(slotOf(leg, 'pila')!.auto).toBe(true);
  });
});

describe('Pila: with the tech', () => {
  it('throws one pilum per able man in the 8 to 15 m window, then is spent', () => {
    const f = fight(3, true, true);
    expect(f.shots).toBeGreaterThan(0);
    // One pilum a man: every thrower once, every living man threw.
    expect(f.shooters.size).toBe(f.shots);
    expect(f.shots).toBe(f.alive);
    // The window: the first pilum left the hand 8 to 15 m from the enemy (plus the release time's closing).
    expect(f.gapAtThrow).toBeGreaterThanOrEqual(PILA.minRange - 3);
    expect(f.gapAtThrow).toBeLessThanOrEqual(PILA.maxRange);
    // The throwers play the throw clip (sim action 'fire').
    expect(f.firing).toBeGreaterThan(0);
    const shots = ofKind(f.log, 'shot');
    expect(shots.every((e) => e.weapon === 'javelin')).toBe(true);
  });

  it('kills, wounds and strips shields over a few fights', () => {
    let hits = 0;
    let strips = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const f = fight(seed, true, true);
      expect(f.shots).toBe(f.alive);
      hits += f.hits;
      strips += f.strips;
    }
    expect(hits).toBeGreaterThan(0);
    expect(strips).toBeGreaterThan(0);
  });

  it('auto-casts by itself when the legion closes', () => {
    const f = fight(4, true, false);
    expect(f.shots).toBe(f.alive);
  });

  it('refuses a second cast while it cools down', () => {
    const world = flatWorld(5);
    const { leg, foe } = setup(world, true);
    use(world, leg, 'manual');
    use(world, leg);
    world.issue({ kind: 'attack', squadIds: [leg.id], target: foe.id });
    run(world, 12);
    const slot = slotOf(leg, 'pila')!;
    expect(slot.on).toBe(false);
    expect(slot.readyAt - world.time).toBeGreaterThan(0);
    use(world, leg);
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused').some((e) => e.reason.startsWith('Ready in'))).toBe(true);
  });
});

describe('Pila: the throw clip', () => {
  it('plays the right-arm overhand throw for sword and spear men, the Velites keep their own', () => {
    const setOf = (id: string) => {
      const type = UNIT_TYPES.find((t) => t.id === id)!;
      const def = VISUALS[type.visual];
      return combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    };
    const world = flatWorld(1);
    const { leg } = setup(world, true);
    const so = { ...leg.soldiers[0]!, action: 'fire' as const, actionStart: 0, actionDur: PILA.clip };
    for (const id of ['ro_legionary', 'ro_hastatus', 'ro_praetorian']) {
      const set = setOf(id);
      expect(set.hurl).not.toBeNull();
      expect(clipFor(set, so, false)).toBe(set.hurl);
    }
    const veles = setOf('ro_veles');
    expect(veles.hurl).toBeNull();
    expect(clipFor(veles, so, false)).toBe(veles.fire);
  });
});

describe('Pila: without the tech', () => {
  it('is refused, and the same fight has no throws', () => {
    const world = flatWorld(3);
    const { leg } = setup(world, false);
    use(world, leg);
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused').some((e) => e.reason === 'Needs Pila')).toBe(true);
    expect(slotOf(leg, 'pila')!.on).toBe(false);
    const f = fight(3, false, true);
    expect(f.shots).toBe(0);
  });
});

describe('Pila: a stripped shield', () => {
  it('counts as none for 30 s: no block against missiles or blows', () => {
    const world = flatWorld(2);
    const { foe } = setup(world, false);
    run(world, 0.1);
    const so = foe.soldiers[0]!;
    // An arrow from straight in front of him.
    const fx = so.pos.x + Math.sin(so.facing) * 20;
    const fz = so.pos.z + Math.cos(so.facing) * 20;
    const bow = RANGED.longbow;
    const before = shieldBlockOn('arrow', bow, fx, fz, so, foe, world.time);
    expect(before).toBeGreaterThan(0);
    stripShield(foe, so, world.time + PILA.strip);
    expect(shieldOf(foe, so, world.time)).toBe('none');
    expect(shieldBlockOn('arrow', bow, fx, fz, so, foe, world.time)).toBe(0);
    // His neighbours keep theirs; after 30 s his comes back.
    expect(shieldOf(foe, foe.soldiers[1]!, world.time)).toBe('large');
    expect(shieldOf(foe, so, world.time + PILA.strip + 0.01)).toBe('large');
    expect(shieldBlockOn('arrow', bow, fx, fz, so, foe, world.time + PILA.strip + 0.01)).toBeCloseTo(before, 9);
  });
});

describe('Pila: replay', () => {
  it('replays the recorded commands to the same world', () => {
    const a = flatWorld(9);
    const { leg, foe } = setup(a, true);
    a.recorder = [];
    for (let t = 0; t < 500; t++) {
      if (t === 2) use(a, leg, 'manual');
      if (t === 4) use(a, leg);
      if (t === 5) a.issue({ kind: 'attack', squadIds: [leg.id], target: foe.id });
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.some((r) => r.cmd.kind === 'ability')).toBe(true);
    const b = flatWorld(9);
    setup(b, true);
    let i = 0;
    for (let t = 0; t < 500; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
    expect(slotOf(b.getSquad(leg.id)!, 'pila')!.readyAt).toBe(slotOf(leg, 'pila')!.readyAt);
  });
});
