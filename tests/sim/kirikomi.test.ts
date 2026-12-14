// Japan's Kirikomi (play-test round 16, builder samurai): "swordsmen charge in and fight because they're
// not shielded, like a samurai battle". The button is on Japan's sword line from the first age, free; a
// cast needs an enemy in reach, breaks the squad to loose order and sends it in faster than a charge; the
// men take free foes (duels), lose their shields, and end tired in tight order again. The scenario
// measures the balance target: a Japan sword squad with it beats equal-cost shielded swordsmen more often
// than without, and loses clearly when it casts it into braced spears. Numbers in docs/feedback16-notes.md.

import { describe, expect, it } from 'vitest';
import { abilitiesOf } from '../../src/data/abilities';
import { KIRIKOMI } from '../../src/data/japan';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { VISUALS } from '../../src/render/units/visuals';
import { worldHash } from '../../src/save/hash';
import { abilitiesOfSquad, slotOf } from '../../src/sim/abilities';
import { chargeBoost, kirikomiOn, shieldOf } from '../../src/sim/abilities/hooks';
import type { Squad } from '../../src/sim/types';
import type { CommandRecord, World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

type Mode = 'use' | 'auto' | 'manual';

const use = (world: World, sq: Squad, ability: 'kirikomi' | 'charge' | 'setSpears' | 'pila', mode: Mode = 'use'): void =>
  world.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability, mode });

const attack = (world: World, sq: Squad, t: Squad): void => world.issue({ kind: 'attack', squadIds: [sq.id], target: t.id });

const gapOf = (a: Squad, b: Squad): number => Math.hypot(a.anchor.x - b.anchor.x, a.anchor.z - b.anchor.z);

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

/** Mean distance (m) from each living man of `sq` to his nearest living squad mate. */
function spread(sq: Squad): number {
  const men = sq.soldiers.filter((s) => s.alive);
  let sum = 0;
  for (const a of men) {
    let best = Infinity;
    for (const b of men) if (b !== a) best = Math.min(best, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    sum += best;
  }
  return men.length > 1 ? sum / men.length : 0;
}

/**
 * Player 0's Japanese squad `jp` attacks `foe` (player 1, the AI, its own abilities switched to manual),
 * 40 m apart; `foeAttacks`: the foe attacks too (swordsmen), else it stands (spears). With `cast` the
 * player presses Kirikomi once the enemy is within 33 m. 1 when Japan wins, 0 when it loses, 0.5 for a
 * draw (by men left) after 240 s.
 */
function battle(seed: number, jp: string, foeType: string, cast: boolean, foeAttacks: boolean): number {
  const world = flatWorld(seed);
  const a = world.spawnSquad(0, jp, { x: 120, z: 95 }, 0);
  const b = world.spawnSquad(1, foeType, { x: 120, z: 135 }, Math.PI);
  run(world, 0.1);
  for (const id of ['charge', 'setSpears', 'pila'] as const) use(world, b, id, 'manual');
  attack(world, a, b);
  if (foeAttacks) attack(world, b, a);
  let casted = !cast;
  for (let s = 0; s < 2400 && !a.destroyed && !b.destroyed; s++) {
    if (!casted && gapOf(a, b) < 33) {
      use(world, a, 'kirikomi');
      casted = true;
    }
    run(world, 0.1);
  }
  if (b.destroyed !== a.destroyed) return b.destroyed ? 1 : 0;
  const al = alive(a) / a.soldiers.length;
  const bl = alive(b) / b.soldiers.length;
  return al > bl ? 1 : al < bl ? 0 : 0.5;
}

const rate = (seeds: number, jp: string, foe: string, cast: boolean, foeAttacks: boolean): number => {
  let w = 0;
  for (let s = 1; s <= seeds; s++) w += battle(s, jp, foe, cast, foeAttacks);
  return w / seeds;
};

describe('Kirikomi: data', () => {
  it('is on Japan\'s sword line from the first age, free, and nowhere else', () => {
    const has = (id: string): boolean => abilitiesOf(getUnitType(id)!).some((d) => d.id === 'kirikomi');
    for (const id of ['jp_bronze_sword', 'jp_tachi_warrior', 'jp_sohei', 'jp_samurai']) expect(has(id), id).toBe(true);
    // Not the Shinobi (their own button), not Japan's spears, not another nation's swordsmen.
    for (const id of ['jp_iga_shinobi', 'jp_yari_ashigaru', 'en_man_at_arms', 'ro_legionary', 'eg_khopesh']) expect(has(id), id).toBe(false);
    const def = abilitiesOf(getUnitType('jp_bronze_sword')!).find((d) => d.id === 'kirikomi')!;
    expect(def.unlock).toBe('always');
    expect(def.kind).toBe('active');
    expect(def.duration).toBe(20);
    expect(getUnitType('jp_bronze_sword')!.age).toBe(1);
    // Plain short words: no em or en dash in the tooltip.
    expect(def.help).not.toMatch(/[â€“â€”]/);
    // Every Japanese sword line unit that exists has it.
    for (const t of UNIT_TYPES.filter((u) => u.nation === 'japan' && u.line === 'shock' && u.id !== 'jp_iga_shinobi')) expect(has(t.id), t.id).toBe(true);
  });

  it('auto-casts for the AI only', () => {
    const world = flatWorld(1);
    const mine = world.spawnSquad(0, 'jp_samurai', { x: 80, z: 80 }, 0);
    const ai = world.spawnSquad(1, 'jp_samurai', { x: 160, z: 160 }, 0);
    const slot = (sq: Squad) => abilitiesOfSquad(world, sq).slots.find((s) => s.def.id === 'kirikomi')!;
    expect(slot(mine).auto).toBe(false);
    expect(slot(ai).auto).toBe(true);
  });
});

describe('Kirikomi: the cast', () => {
  it('is refused with no enemy in reach', () => {
    const world = flatWorld(2);
    const sq = world.spawnSquad(0, 'jp_samurai', { x: 120, z: 60 }, 0);
    world.spawnSquad(1, 'en_man_at_arms', { x: 120, z: 60 + KIRIKOMI.reach + 15 }, Math.PI);
    use(world, sq, 'kirikomi');
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused').some((e) => e.reason === 'No enemy in reach')).toBe(true);
    expect(slotOf(sq, 'kirikomi')!.on).toBe(false);
  });

  it('breaks ranks and runs in faster: loose order, an attack, men about 2 m apart, the faster burst', () => {
    const world = flatWorld(3);
    const sq = world.spawnSquad(0, 'jp_bronze_sword', { x: 120, z: 100 }, 0);
    const foe = world.spawnSquad(1, 'en_briton_warband', { x: 120, z: 130 }, Math.PI);
    run(world, 0.1);
    use(world, foe, 'charge', 'manual');
    expect(sq.formation).toBe('tight');
    const tight = spread(sq);
    use(world, sq, 'kirikomi');
    run(world, 0.1);
    expect(kirikomiOn(sq)).toBe(true);
    expect(sq.formation).toBe('loose');
    expect(sq.order.kind === 'attack' && sq.order.target === foe.id).toBe(true);
    // Faster than Charge! (1 m/s).
    expect(chargeBoost(sq)).toBe(KIRIKOMI.speed);
    expect(KIRIKOMI.speed).toBeGreaterThan(1);
    // No shield while it runs (Bronze Swordsmen carry a small one).
    expect(shieldOf(sq, sq.soldiers[0]!, world.time)).toBe('none');
    // Running in, spread out: about 2 m between men (tight order about 1 m).
    let loose = 0;
    run(world, 12, () => {
      if (sq.charging && !sq.engaged) loose = spread(sq);
      return sq.engaged;
    });
    expect(loose).toBeGreaterThan(1.8);
    expect(loose).toBeGreaterThan(tight + 0.6);
  });

  it('fights duels: men cutting in spread over more foes than a plain attack', () => {
    const share = (cast: boolean): number => {
      let distinct = 0;
      let fighting = 0;
      for (let seed = 1; seed <= 4; seed++) {
        const world = flatWorld(seed);
        const sq = world.spawnSquad(0, 'jp_samurai', { x: 120, z: 100 }, 0);
        const foe = world.spawnSquad(1, 'en_man_at_arms', { x: 120, z: 130 }, Math.PI);
        run(world, 0.1);
        use(world, foe, 'charge', 'manual');
        if (cast) use(world, sq, 'kirikomi');
        attack(world, sq, foe);
        run(world, 30, () => sq.engaged && sq.soldiers.filter((s) => s.alive && s.foe !== -1).length >= 6);
        // Compare pairings after the second rank joins, before the enemy line collapses.
        run(world, 1);
        const foes = sq.soldiers.filter((s) => s.alive && s.foe !== -1).map((s) => s.foe);
        distinct += new Set(foes).size;
        fighting += foes.length;
      }
      return fighting > 0 ? distinct / fighting : 0;
    };
    const plain = share(false);
    const duels = share(true);
    // Men cutting in should engage more distinct foes than a plain attack.
    expect(duels).toBeGreaterThan(plain + 0.1);
  });

  it('ends after 20 s: tight order again, every man tired, then the cooldown', () => {
    const world = flatWorld(4);
    const sq = world.spawnSquad(0, 'jp_tachi_warrior', { x: 120, z: 100 }, 0);
    world.spawnSquad(1, 'en_briton_warband', { x: 120, z: 130 }, Math.PI);
    run(world, 0.1);
    use(world, sq, 'kirikomi');
    run(world, 0.1);
    const slot = slotOf(sq, 'kirikomi')!;
    expect(slot.on).toBe(true);
    let before = 0;
    run(world, 25, () => {
      if (slot.on) {
        const men = sq.soldiers.filter((s) => s.alive);
        before = men.reduce((n, s) => n + s.fatigue, 0) / men.length;
      }
      return !slot.on;
    });
    expect(slot.on).toBe(false);
    expect(world.time - slot.since).toBeCloseTo(20, 0);
    expect(sq.formation).toBe('tight');
    const men = sq.soldiers.filter((s) => s.alive);
    const after = men.reduce((n, s) => n + s.fatigue, 0) / men.length;
    expect(after).toBeGreaterThan(before + KIRIKOMI.fatigue * 0.8);
    use(world, sq, 'kirikomi');
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused').some((e) => e.reason.startsWith('Ready in'))).toBe(true);
  });

  it('the AI cuts into foot swordsmen, never into braced spears', () => {
    const cuts = (foeType: string): boolean => {
      const world = flatWorld(5);
      // Player 1 is the AI: auto-cast on.
      const sq = world.spawnSquad(1, 'jp_samurai', { x: 120, z: 140 }, Math.PI);
      const foe = world.spawnSquad(0, foeType, { x: 120, z: 90 }, 0);
      run(world, 0.1);
      use(world, sq, 'charge', 'manual');
      attack(world, sq, foe);
      let on = false;
      run(world, 15, () => {
        on = on || slotOf(sq, 'kirikomi')?.on === true;
        return on || sq.engaged;
      });
      return on;
    };
    expect(cuts('en_man_at_arms')).toBe(true);
    expect(cuts('en_billman')).toBe(false);
  });
});

describe('Kirikomi: the raised blade', () => {
  it('sword sets run in with the blade raised, other sets keep their charge carry', () => {
    const setOf = (id: string) => {
      const def = VISUALS[getUnitType(id)!.visual];
      return combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    };
    const sam = setOf('jp_samurai');
    expect(sam.raised).not.toBe(sam.charge);
    expect(sam.raised.hold).toBe(true);
    const sohei = setOf('jp_sohei');
    expect(sohei.raised).toBe(sohei.charge);
  });
});

describe('Kirikomi: balance (scenario)', () => {
  for (const ability of ['kirikomi', 'charge'] as const) {
    it(`${ability} cuts through exposed infantry in the first seconds of contact`, () => {
      let total = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const world = flatWorld(seed);
        const swords = world.spawnSquad(0, 'jp_samurai', { x: 120, z: 90 }, 0);
        const line = world.spawnSquad(1, 'en_longbowman', { x: 120, z: 117 }, Math.PI);
        world.issue({ kind: 'setStance', squadIds: [line.id], stance: 'holdFire' });
        attack(world, swords, line);
        use(world, swords, ability);
        const rush = run(world, 12, (log) => log.some(({ e }) => e.kind === 'chargeImpact'));
        expect(ofKind(rush, 'chargeImpact')).toHaveLength(1);
        let quick = false;
        const fight = run(world, 3, () => {
          if (swords.soldiers.some((s) => s.action === 'swing' && s.actionDur === KIRIKOMI.swingDur)) quick = true;
          return false;
        });
        expect(quick).toBe(true);
        const deaths = ofKind([...rush, ...fight], 'death').filter((e) => e.squad === line.id);
        expect(deaths.every((e) => e.kirikomi)).toBe(true);
        total += deaths.length;
      }
      expect(total / 6).toBeGreaterThanOrEqual(5);
    });
  }

  it('beats equal-cost shielded swordsmen more often with it, and loses clearly into braced spears', { timeout: 240_000 }, () => {
    // Equal cost (80 food, 40 metal), same age, the foe with a shield: Bronze Swordsmen against Briton
    // Warband and Khopesh Warriors (Ancient), Samurai against Mamluk Foot Guard (Gunpowder).
    const pairs = [
      ['jp_bronze_sword', 'en_briton_warband'],
      ['jp_bronze_sword', 'eg_khopesh'],
      ['jp_samurai', 'eg_mamluk_foot'],
    ] as const;
    const N = 24;
    let base = 0;
    let cut = 0;
    for (const [jp, foe] of pairs) {
      base += rate(N, jp, foe, false, true) / pairs.length;
      cut += rate(N, jp, foe, true, true) / pairs.length;
    }
    // Measured over 100 seeds (round 16): about 50 percent without, 63 with.
    expect(cut).toBeGreaterThan(base + 0.05);
    expect(cut).toBeGreaterThan(0.5);
    // Tachi Warriors attacking a standing block of Fyrd spearmen (who brace at the charge): about even in
    // good order, a clear loss cutting in.
    expect(rate(16, 'jp_tachi_warrior', 'en_fyrd_spear', false, false)).toBeGreaterThan(0.35);
    expect(rate(16, 'jp_tachi_warrior', 'en_fyrd_spear', true, false)).toBeLessThan(0.15);
  });
});

describe('Kirikomi: replay', () => {
  it('replays the recorded commands to the same world', () => {
    const setup = (w: World): { sq: Squad; foe: Squad } => ({
      sq: w.spawnSquad(0, 'jp_samurai', { x: 120, z: 100 }, 0),
      foe: w.spawnSquad(1, 'eg_mamluk_foot', { x: 120, z: 130 }, Math.PI),
    });
    const a = flatWorld(9);
    const { sq, foe } = setup(a);
    a.recorder = [];
    for (let t = 0; t < 600; t++) {
      if (t === 3) use(a, sq, 'kirikomi');
      if (t === 4) attack(a, foe, sq);
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.some((r) => r.cmd.kind === 'ability')).toBe(true);
    const b = flatWorld(9);
    setup(b);
    let i = 0;
    for (let t = 0; t < 600; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
    expect(slotOf(b.getSquad(sq.id)!, 'kirikomi')!.readyAt).toBe(slotOf(sq, 'kirikomi')!.readyAt);
  });
});

