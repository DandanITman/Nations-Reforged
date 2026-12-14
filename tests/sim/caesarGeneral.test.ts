// Play-test round 10: a hero leads an army like a general (data/units.ts leadsArmies). Julius Caesar (and
// every other nation's hero) becomes the army's general when he joins it: the general-only orders (Siege,
// Conquer City) can be given, his skills cast, his aura reaches the army (the Roman testudo needs it), the
// army brain keeps him back with the general, and his fall is reported once (heroFell, not generalDied).

import { describe, expect, it } from 'vitest';
import { HERO_OF } from '../../src/data/heroes';
import { getUnitType, leadsArmies } from '../../src/data/units';
import { roleOf } from '../../src/sim/armies/ctx';
import { firstGeneral, hasGeneral, joinArmy } from '../../src/sim/armies/members';
import { orderProblem } from '../../src/sim/armies/commands';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { castSkill, emboldened, isGeneral, skillCooldown } from '../../src/sim/generals';
import type { Army, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, run } from './combatHelpers';

/** An army of `squads` (no general set: joinArmy and the generals step pick him). */
function emptyArmy(world: World, owner: number): Army {
  const a: Army = {
    id: world.newArmyId(),
    owner,
    name: '1st Army',
    squads: [],
    general: -1,
    doctrine: 'bold',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(a);
  return a;
}

function caesarArmy(world: World): { army: Army; caesar: Squad; legion: Squad[] } {
  const army = emptyArmy(world, 0);
  const legion = [world.spawnSquad(0, 'ro_legionary', { x: 110, z: 100 }, 0), world.spawnSquad(0, 'ro_hastatus', { x: 90, z: 100 }, 0)];
  for (const s of legion) joinArmy(world, army, s);
  const caesar = world.spawnSquad(0, 'ro_caesar', { x: 100, z: 92 }, 0);
  joinArmy(world, army, caesar);
  return { army, caesar, legion };
}

describe('heroes lead armies', () => {
  it('every hero and every general leads; engineers and the line do not', () => {
    for (const id of Object.values(HERO_OF)) expect(leadsArmies(getUnitType(id)), id).toBe(true);
    for (const id of ['jp_taisho', 'eg_commander', 'en_general', 'ro_legate']) expect(leadsArmies(getUnitType(id)), id).toBe(true);
    for (const id of ['ro_fabri', 'ro_legionary', 'ro_praetorian']) expect(leadsArmies(getUnitType(id)), id).toBe(false);
  });

  it('Caesar joining an army becomes its general, with the general-only orders, a general role and skills', () => {
    const world = flatWorld(2);
    const { army, caesar, legion } = caesarArmy(world);
    expect(army.general).toBe(caesar.id);
    expect(hasGeneral(world, army)).toBe(true);
    expect(firstGeneral(world, army)).toBe(caesar.id);
    expect(isGeneral(caesar)).toBe(true);
    expect(roleOf(caesar)).toBe('general');
    expect(roleOf(legion[0]!)).not.toBe('general');
    // Without him the army needs a general; with him Siege and Conquer City no longer say so.
    const plain = emptyArmy(world, 0);
    joinArmy(world, plain, world.spawnSquad(0, 'ro_hastatus', { x: 60, z: 60 }, 0));
    expect(orderProblem(world, plain, { kind: 'siege', city: 999 })).toBe('Needs a general');
    for (const kind of ['siege', 'conquer'] as const) {
      const why = orderProblem(world, army, { kind, city: 999 });
      expect(why ?? '').not.toContain('general');
    }
    // His skills: Rally casts and starts its cooldown.
    run(world, 0.1);
    expect(skillCooldown(world, caesar.id, 'rally')).toBe(0);
    expect(castSkill(world, caesar, 'rally')).toBe(true);
    expect(skillCooldown(world, caesar.id, 'rally')).toBeGreaterThan(0);
  });

  it("Caesar's aura reaches his legion (the testudo's general near)", () => {
    const world = flatWorld(4);
    const { legion } = caesarArmy(world);
    run(world, 0.2);
    for (const s of legion) expect(emboldened(s, world.tick, world.time)).toBe(true);
  });

  it('a plain general already leading keeps the army; Caesar joins as a member', () => {
    const world = flatWorld(5);
    const army = emptyArmy(world, 0);
    const legate = world.spawnSquad(0, 'ro_legate', { x: 100, z: 100 }, 0);
    joinArmy(world, army, legate);
    const caesar = world.spawnSquad(0, 'ro_caesar', { x: 104, z: 100 }, 0);
    joinArmy(world, army, caesar);
    expect(army.general).toBe(legate.id);
  });

  it('when Caesar falls the army loses its general, reported once as heroFell', () => {
    const world = flatWorld(6);
    const { army, caesar } = caesarArmy(world);
    run(world, 0.2);
    // Round 13: a hero takes only a share of each hit (his own spare); blows until he falls.
    for (let i = 0; i < 10 && caesar.soldiers[0]!.alive; i++) killSoldier(world, combatStateOf(world), caesar.soldiers[0]!, caesar, null, 'melee', 99, 99, 0.3);
    const log = run(world, 0.2);
    expect(army.general).toBe(-1);
    expect(log.some(({ e }) => e.kind === 'heroFell' && e.squad === caesar.id)).toBe(true);
    expect(log.some(({ e }) => e.kind === 'generalDied' && e.squad === caesar.id)).toBe(false);
  });
});
