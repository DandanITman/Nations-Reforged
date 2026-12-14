// Generals (docs/TECH.md section 24.3): the aura, a general's death, Rally, Inspire, Forced March,
// cooldowns, the generalSkill command and Squad.speedMult in movement.

import { describe, expect, it } from 'vitest';
import { GENERAL_SKILLS, GENERAL_TOUGHNESS } from '../../src/data/armies';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { castSkill, emboldened, FORCED_MARCH_FATIGUE, FORCED_MARCH_SPEED, inAura, inspired, skillCooldown } from '../../src/sim/generals';
import type { Army, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

/** An army of `squads` led by `general` (the armies module would make it; tests build it by hand). */
function makeArmy(world: World, owner: number, general: Squad | null, squads: Squad[]): Army {
  const a: Army = {
    id: world.newArmyId(),
    owner,
    name: '1st Army',
    squads: [...(general !== null ? [general.id] : []), ...squads.map((s) => s.id)],
    general: general?.id ?? -1,
    doctrine: 'bold',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(a);
  for (const s of squads) s.army = a.id;
  if (general !== null) general.army = a.id;
  return a;
}

const spear = 'jp_yari_ashigaru';

describe('general aura', () => {
  it('squads of its army in the aura are led; squads outside it are not', () => {
    const world = flatWorld(1);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const near = world.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    const far = world.spawnSquad(0, spear, { x: 100, z: 200 }, 0);
    makeArmy(world, 0, g, [near, far]);
    run(world, 0.1);
    expect(inAura(near, world.tick)).toBe(true);
    expect(inAura(far, world.tick)).toBe(false);
    expect(emboldened(near, world.tick, world.time)).toBe(true);
    expect(emboldened(far, world.tick, world.time)).toBe(false);
  });

  it('a general death leaves its army without a general and its aura', () => {
    const world = flatWorld(3);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const a = world.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    const b = world.spawnSquad(0, spear, { x: 90, z: 100 }, 0);
    const army = makeArmy(world, 0, g, [a, b]);
    run(world, 0.5);
    expect(inAura(a, world.tick)).toBe(true);
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) killSoldier(world, combatStateOf(world), g.soldiers[0]!, g, null, 'melee', 99, 99, 0.3);
    const log = run(world, 0.05);
    expect(ofKind(log, 'generalDied')).toEqual([expect.objectContaining({ army: army.id, owner: 0, squad: g.id })]);
    expect(army.general).toBe(-1);
    run(world, 0.1);
    expect(inAura(a, world.tick)).toBe(false);
    expect(inAura(b, world.tick)).toBe(false);
    // No second report.
    expect(ofKind(run(world, 1), 'generalDied')).toHaveLength(0);
  });

  it('an army without a general takes the first living general among its squads', () => {
    const world = flatWorld(4);
    const g = world.spawnSquad(0, 'eg_commander', { x: 100, z: 100 }, 0);
    const s = world.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    const army = makeArmy(world, 0, null, [g, s]);
    expect(army.general).toBe(-1);
    run(world, 0.05);
    expect(army.general).toBe(g.id);
  });
});

describe('general skills', () => {
  it('Rally takes the fatigue off squads near the general at once, then cools down', () => {
    const world = flatWorld(5);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const sq = world.spawnSquad(0, spear, { x: 110, z: 110 }, 0);
    const far = world.spawnSquad(0, spear, { x: 100, z: 190 }, 0);
    makeArmy(world, 0, g, [sq, far]);
    run(world, 0.1);
    for (const so of [...sq.soldiers, ...far.soldiers]) so.fatigue = 0.9;
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'rally' });
    const log = run(world, 0.05);
    expect(ofKind(log, 'skillUsed')).toEqual([expect.objectContaining({ squad: g.id, owner: 0, skill: 'rally' })]);
    for (const so of sq.soldiers) expect(so.fatigue).toBeLessThan(0.01);
    for (const so of far.soldiers) expect(so.fatigue).toBeGreaterThan(0.85);
    const left = skillCooldown(world, g.id, 'rally');
    expect(left).toBeGreaterThan(GENERAL_SKILLS.rally.cooldown - 0.2);
    expect(left).toBeLessThanOrEqual(GENERAL_SKILLS.rally.cooldown);
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'rally' });
    const again = run(world, 0.05);
    expect(ofKind(again, 'skillUsed')).toHaveLength(0);
    expect(ofKind(again, 'refused')[0]?.reason).toMatch(/^Ready in \d+ s$/);
    run(world, GENERAL_SKILLS.rally.cooldown);
    expect(skillCooldown(world, g.id, 'rally')).toBe(0);
    expect(castSkill(world, g, 'rally')).toBe(true);
  });

  it('Inspire leads squads nearby and holds suppression off for its duration', () => {
    const world = flatWorld(6);
    const g = world.spawnSquad(0, 'en_general', { x: 100, z: 100 }, 0);
    const sq = world.spawnSquad(0, 'en_billman', { x: 110, z: 100 }, 0);
    const out = world.spawnSquad(0, 'en_billman', { x: 100, z: 160 }, 0);
    makeArmy(world, 0, g, [sq, out]);
    run(world, 0.05);
    expect(castSkill(world, g.id, 'inspire')).toBe(true);
    expect(inspired(sq, world.time)).toBe(true);
    expect(inspired(out, world.time)).toBe(false);
    expect(emboldened(sq, world.tick, world.time)).toBe(true);
    sq.suppression = 0.8;
    out.suppression = 0.8;
    run(world, 0.05);
    expect(sq.suppression).toBe(0);
    expect(out.suppression).toBeGreaterThan(0.7);
    run(world, GENERAL_SKILLS.inspire.duration);
    sq.suppression = 0.8;
    run(world, 0.05);
    expect(sq.suppression).toBeGreaterThan(0.7);
    expect(skillCooldown(world, g.id, 'inspire')).toBeGreaterThan(0);
  });

  it('Forced March makes the army 20 percent faster, then tires it', () => {
    const world = flatWorld(7, 400);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 60, z: 40 }, 0);
    const fast = world.spawnSquad(0, spear, { x: 100, z: 40 }, 0);
    const slow = world.spawnSquad(0, spear, { x: 200, z: 40 }, 0);
    makeArmy(world, 0, g, [fast]);
    expect(castSkill(world, g, 'forcedMarch')).toBe(true);
    expect(fast.speedMult).toBe(FORCED_MARCH_SPEED);
    expect(slow.speedMult).toBe(1);
    world.issue({ kind: 'move', squadIds: [fast.id], target: { x: 100, z: 360 }, facing: 0, frontage: null });
    world.issue({ kind: 'move', squadIds: [slow.id], target: { x: 200, z: 360 }, facing: 0, frontage: null });
    run(world, 2);
    const f0 = fast.anchor.z;
    const s0 = slow.anchor.z;
    run(world, 20);
    const ratio = (fast.anchor.z - f0) / (slow.anchor.z - s0);
    expect(ratio).toBeGreaterThan(1.15);
    expect(ratio).toBeLessThan(1.25);
    const tired = fast.soldiers[0]!.fatigue;
    run(world, GENERAL_SKILLS.forcedMarch.duration - 20);
    expect(fast.speedMult).toBe(1);
    expect(fast.soldiers[0]!.fatigue).toBeGreaterThan(tired + FORCED_MARCH_FATIGUE * 0.9);
  });

  it('refuses casts by another player, by a non-general and Forced March outside an army', () => {
    const world = flatWorld(8);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const sq = world.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    world.issue({ kind: 'generalSkill', player: 1, squad: g.id, skill: 'inspire' });
    world.issue({ kind: 'generalSkill', player: 0, squad: sq.id, skill: 'inspire' });
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'forcedMarch' });
    const log = run(world, 0.05);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Not your general', 'Not a general', 'Not leading an army']);
    expect(ofKind(log, 'skillUsed')).toHaveLength(0);
    expect(skillCooldown(world, sq.id, 'rally')).toBe(-1);
    expect(skillCooldown(world, g.id, 'rally')).toBe(0);
    expect(castSkill(world, sq, 'rally')).toBe(false);
  });
});

describe('determinism', () => {
  it('two runs with generals, skills and a fight end in the same state', () => {
    const play = (): string => {
      const world = flatWorld(9);
      const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 90 }, 0);
      const a = world.spawnSquad(0, spear, { x: 100, z: 100 }, 0);
      const e = world.spawnSquad(1, 'en_billman', { x: 100, z: 125 }, Math.PI);
      makeArmy(world, 0, g, [a]);
      world.issue({ kind: 'attack', squadIds: [a.id], target: e.id });
      run(world, 6);
      castSkill(world, g, 'inspire');
      castSkill(world, g, 'rally');
      run(world, 20);
      return JSON.stringify(world.squads.map((s) => [s.id, s.suppression, s.soldiers.map((so) => [so.alive, so.fatigue, so.pos.x, so.pos.z])]));
    };
    expect(play()).toBe(play());
  });
});
