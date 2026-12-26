// Rome (play-test round 8, docs/feedback8-notes.md roman-sim): the fourth nation. Its strength is the
// testudo (sim/combat/testudo.ts, data/rome.ts): Roman heavy foot lock shields in a fight and shrug off
// arrows, while bullets still go through. Its weakness is the horse: one cavalry type, weaker than
// any other nation's. Also: the roster in every slot and an AI Rome that plays a whole match.

import { describe, expect, it } from 'vitest';
import { GENERAL_AURA, GENERAL_TOUGHNESS } from '../../src/data/armies';
import { MAP_SIDE } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RESOURCES } from '../../src/data/resources';
import { formsTestudo, TESTUDO, TESTUDO_COVER, romanFoot, testudoFiles } from '../../src/data/rome';
import { layoutInto } from '../../src/sim/units/formation';
import { EXTRA_UNITS, ROSTER, unitForAge } from '../../src/data/roster';
import { UNIT_TYPES, getUnitType, type UnitTypeDef } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { setupSkirmish } from '../../src/game/skirmish';
import { aiOf } from '../../src/sim/ai';
import { hitChanceLabel } from '../../src/sim/combat';
import { killSoldier } from '../../src/sim/combat/damage';
import { testudoNeedsGeneral } from '../../src/sim/combat/testudo';
import { combatStateOf } from '../../src/sim/combat/state';
import { emboldened } from '../../src/sim/generals';
import { testudoBlock, shieldBlock } from '../../src/sim/combat/tables';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { Army, Squad } from '../../src/sim/types';
import { motionOf } from '../../src/sim/units/motion';
import { SIM_DT, World } from '../../src/sim/World';
import { formationLabel } from '../../src/ui/squadStatus';
import { addBuilding } from './fortsHelpers';
import { flatMap } from './helpers';
import { aliveOf, ofKind, run } from './combatHelpers';

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];

/** Shooters are player 0 (Japan); the targets are player 1, whose nation the test picks. */
function world2(seed: number, nation1: NationId, size = 240): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'B', nation: nation1, color: 0xd63a2f, isHuman: false },
  ];
  return new World(flatMap(size), { players, seed });
}

const cavalryOf = (nation: NationId): UnitTypeDef[] =>
  UNIT_TYPES.filter((u) => u.nation === nation && u.role === 'military' && (u.line === 'lightCav' || u.line === 'heavyCav'));

/**
 * Put `squads` in an army led by their nation's general, spawned `side` m to the side of the first one
 * (the testudo forms only near a general; tests build the army by hand, as generals.test.ts).
 */
function led(world: World, squads: Squad[], side = 12): { general: Squad; army: Army } {
  const s0 = squads[0]!;
  const type = UNIT_TYPES.find((u) => u.nation === s0.type.nation && u.special === 'general')!;
  const general = world.spawnSquad(s0.owner, type.id, { x: s0.anchor.x + side, z: s0.anchor.z }, s0.facing);
  const army: Army = {
    id: world.newArmyId(),
    owner: s0.owner,
    name: '1st Legion',
    squads: [general.id, ...squads.map((q) => q.id)],
    general: general.id,
    doctrine: 'bold',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(army);
  for (const q of squads) q.army = army.id;
  general.army = army.id;
  return { general, army };
}

const ARMOR_RANK = { none: 0, light: 1, medium: 2, heavy: 3 };

/** Men of `sq` killed or wounded in the log. */
const lossesOf = (log: ReturnType<typeof run>, sq: Squad): number =>
  ofKind(log, 'death').filter((e) => e.squad === sq.id).length + ofKind(log, 'wound').filter((e) => e.squad === sq.id).length;

describe('Roman roster', () => {
  it('fills the spear, shock, archer, gunpowder, siege and artillery slots in the same ages as the others', () => {
    for (const line of ['spear', 'shock', 'archers', 'siege'] as const) {
      for (let age = 1; age <= 4; age++) {
        const other = unitForAge('england', line, age) !== null;
        expect(unitForAge('rome', line, age) !== null, `${line} ${age}`).toBe(other);
      }
    }
    expect(unitForAge('rome', 'gunpowder', 4)).toBe('ro_handgunner');
    expect(unitForAge('rome', 'artillery', 4)).toBe('ro_culverin');
    expect(unitForAge('rome', 'gunpowder', 3)).toBeNull();
    // Every Roman unit has a model id starting with ro_ (the Molossian hounds reuse the mastiff), and
    // every roster and extra id is a defined unit.
    for (const u of UNIT_TYPES.filter((t) => t.nation === 'rome')) {
      if (u.id !== 'ro_molossian') expect(u.visual.startsWith('ro_'), u.id).toBe(true);
      expect(u.id.startsWith('ro_')).toBe(true);
    }
    for (const row of Object.values(ROSTER.rome)) for (const id of row) if (id !== null) expect(getUnitType(id).nation).toBe('rome');
    for (const e of EXTRA_UNITS.filter((x) => x.id.startsWith('ro_'))) expect(getUnitType(e.id).nation).toBe('rome');
    // Civil units, a general and engineers like every nation.
    for (const role of ['citizen', 'scout', 'supply', 'merchant', 'caravan', 'scholar', 'priest'] as const) {
      expect(UNIT_TYPES.filter((u) => u.nation === 'rome' && u.role === role)).toHaveLength(1);
    }
    expect(UNIT_TYPES.filter((u) => u.nation === 'rome' && u.special === 'general')).toHaveLength(1);
    expect(UNIT_TYPES.filter((u) => u.nation === 'rome' && u.special === 'engineer')).toHaveLength(1);
  });

  it('every Roman foot unit carries a large shield unless it is a pure missile unit; heavy foot form the testudo', () => {
    for (const u of UNIT_TYPES.filter((t) => romanFoot(t))) {
      if (u.ranged === null) expect(u.shield, u.id).toBe('large');
    }
    const testudo = UNIT_TYPES.filter(formsTestudo).map((u) => u.id).sort();
    expect(testudo).toEqual(
      ['ro_hastatus', 'ro_legionary', 'ro_menavlatos', 'ro_palatinus', 'ro_praetorian', 'ro_princeps', 'ro_skoutatos', 'ro_triarius', 'ro_varangian'].sort(),
    );
    // No other nation forms it.
    for (const u of UNIT_TYPES) if (u.nation !== 'rome') expect(formsTestudo(u), u.id).toBe(false);
  });

  it('costs and train times stay in line with the other nations', () => {
    for (const line of ['spear', 'shock', 'archers', 'gunpowder', 'lightCav', 'siege', 'artillery'] as const) {
      const ro = UNIT_TYPES.filter((u) => u.nation === 'rome' && u.line === line && u.role === 'military' && u.special === null && !EXTRA_UNITS.some((e) => e.id === u.id));
      const en = UNIT_TYPES.find((u) => u.nation === 'england' && u.line === line && u.role === 'military' && u.special === null && !EXTRA_UNITS.some((e) => e.id === u.id))!;
      for (const u of ro) {
        expect(u.cost, u.id).toEqual(en.cost);
        expect(u.trainTime, u.id).toBe(en.trainTime);
      }
    }
  });
});

describe("the weakness: one cavalry type, weaker than every other nation's", () => {
  it('Rome has exactly one cavalry type, Equites, and no heavy cavalry, horse archers or chariots', () => {
    expect(cavalryOf('rome').map((u) => u.id)).toEqual(['ro_eques']);
    expect(ROSTER.rome.heavyCav!.every((id) => id === null)).toBe(true);
    expect(ROSTER.rome.lightCav!.filter((id) => id !== null)).toEqual(['ro_eques']);
    // No other Roman fighting unit rides, but the general and the hero (one man each).
    const riders = UNIT_TYPES.filter((u) => u.nation === 'rome' && u.role === 'military' && u.mount !== 'none');
    for (const u of riders) expect(u.id === 'ro_eques' || u.special === 'general' || u.special === 'hero', u.id).toBe(true);
    expect(UNIT_TYPES.some((u) => u.nation === 'rome' && u.mount === 'chariot')).toBe(false);
    const eq = getUnitType('ro_eques');
    expect(eq.ranged).toBeNull();
    // The light cavalry line keeps Equites through the Gunpowder age (no upgrade).
    for (let age = 2; age <= 5; age++) expect(unitForAge('rome', 'lightCav', age)).toBe('ro_eques');
    expect(unitForAge('rome', 'lightCav', 1)).toBeNull();
    expect(unitForAge('rome', 'heavyCav', 5)).toBeNull();
  });

  it('Equites are weaker than the weakest cavalry of each other nation', () => {
    const eq = getUnitType('ro_eques');
    const strength = (u: UnitTypeDef): number => u.squadSize * u.skill * u.mass;
    const costOf = (u: UnitTypeDef): number => Object.values(u.cost).reduce((a, b) => a + (b ?? 0), 0);
    for (const nation of NATIONS.filter((n) => n !== 'rome')) {
      const cav = cavalryOf(nation);
      expect(cav.length).toBeGreaterThan(1);
      expect(eq.skill, nation).toBeLessThan(Math.min(...cav.map((u) => u.skill)));
      expect(eq.mass, nation).toBeLessThan(Math.min(...cav.map((u) => u.mass)));
      expect(eq.runSpeed, nation).toBeLessThanOrEqual(Math.min(...cav.filter((u) => u.line === 'lightCav').map((u) => u.runSpeed)));
      expect(ARMOR_RANK[eq.armor], nation).toBeLessThanOrEqual(Math.min(...cav.filter((u) => u.mount === 'horse').map((u) => ARMOR_RANK[u.armor])));
      expect(strength(eq), nation).toBeLessThan(Math.min(...cav.map(strength)));
      // Fewer riders for a light cavalry price: dearer per man than any of their riders.
      expect(costOf(eq) / eq.squadSize, nation).toBeGreaterThan(Math.max(...cav.filter((u) => u.mount === 'horse' && u.line === 'lightCav').map((u) => costOf(u) / u.squadSize)));
    }
  });

  it('Equites lose a fight against Saxon Riders of the same age', () => {
    let roman = 0;
    let saxon = 0;
    for (const seed of [301, 302, 303]) {
      const world = world2(seed, 'rome');
      const sx = world.spawnSquad(0, 'en_saxon_rider', { x: 120, z: 70 }, 0);
      const eq = world.spawnSquad(1, 'ro_eques', { x: 120, z: 170 }, Math.PI);
      world.issue({ kind: 'attack', squadIds: [sx.id], target: eq.id });
      world.issue({ kind: 'attack', squadIds: [eq.id], target: sx.id });
      run(world, 120);
      roman += aliveOf(world, eq.id) / eq.type.squadSize;
      saxon += aliveOf(world, sx.id) / sx.type.squadSize;
    }
    expect(saxon).toBeGreaterThan(roman);
  });
});

describe('the strength: the testudo', () => {
  it('blocks arrows far more than a shield wall, from the front and the flank, some from the rear; bullets and round shot still go through', () => {
    const bow = RANGED.composite;
    // Round 10b (B6): front 0.95 and flank 0.75 (were 0.99 and 0.85).
    expect(testudoBlock('arrow', bow, 'front')).toBeGreaterThan(0.9);
    expect(testudoBlock('arrow', bow, 'front')).toBeGreaterThan(shieldBlock('arrow', bow, 'large', 'front', true));
    expect(testudoBlock('arrow', bow, 'flank')).toBeGreaterThan(shieldBlock('arrow', bow, 'large', 'flank', true) + 0.3);
    expect(testudoBlock('arrow', bow, 'back')).toBeGreaterThan(0.2);
    expect(testudoBlock('arrow', bow, 'back')).toBeLessThan(0.5);
    expect(testudoBlock('sling', RANGED.sling, 'front')).toBeGreaterThan(0.9);
    expect(testudoBlock('bolt', RANGED.great_crossbow, 'front')).toBeGreaterThan(shieldBlock('bolt', RANGED.great_crossbow, 'large', 'front', true) * 1.5);
    expect(testudoBlock('bullet', RANGED.musket, 'front')).toBeLessThan(0.2);
    expect(testudoBlock('roundshot', RANGED.cannon, 'front')).toBe(0);
    expect(TESTUDO.file).toBeLessThan(1.1);
    expect(TESTUDO.rank).toBeLessThan(1.3);
  });

  it('forms when shot at, closes the ranks and reads Low on the hit chance; marches formed under fire, drops when ordered to run out of it, and loose order keeps it open', () => {
    const world = world2(311, 'rome');
    const leg = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 100 }, Math.PI);
    led(world, [leg]);
    world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'holdFire' });
    run(world, 2);
    expect(leg.testudo).toBe(false);
    const gapOf = (): number => Math.abs(motionOf(leg).ox[1]! - motionOf(leg).ox[0]!);
    expect(gapOf()).toBeCloseTo(1.1, 3);
    const archers = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 66 }, 0);
    world.issue({ kind: 'attack', squadIds: [archers.id], target: leg.id });
    run(world, 12);
    expect(leg.testudo).toBe(true);
    expect(formationLabel(leg)).toBe('testudo');
    expect(gapOf()).toBeCloseTo(TESTUDO.file, 3);
    // Men stand closer than in tight order.
    const front = leg.soldiers.filter((s) => s.alive && s.slot < leg.files).sort((a, b) => a.slot - b.slot);
    expect(Math.hypot(front[1]!.pos.x - front[0]!.pos.x, front[1]!.pos.z - front[0]!.pos.z)).toBeLessThan(1.0);
    archers.stance = 'holdFire';
    expect(hitChanceLabel(world, archers, leg)).toBe('Low');
    // The legion march (round 9): under fire, a plain move keeps the block, at the slow pace. Once no
    // missile has come for TESTUDO.fireHold seconds the men run and the block opens.
    world.issue({ kind: 'move', squadIds: [leg.id], target: { x: 200, z: 100 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(leg.testudo).toBe(true);
    run(world, TESTUDO.fireHold + 1);
    expect(leg.order.kind).toBe('move');
    expect(leg.testudo).toBe(false);
    // Halted again under fire it closes; set to loose it does not.
    world.issue({ kind: 'stop', squadIds: [leg.id] });
    archers.stance = 'aggressive';
    world.issue({ kind: 'attack', squadIds: [archers.id], target: leg.id });
    run(world, 10);
    expect(leg.testudo).toBe(true);
    world.issue({ kind: 'setFormation', squadIds: [leg.id], formation: 'loose' });
    run(world, 0.2);
    expect(leg.testudo).toBe(false);
  });

  it('drops for a charge and forms again in the melee; a formed block moves at the slow pace', () => {
    const world = world2(312, 'rome');
    const leg = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 150 }, Math.PI);
    const { general } = led(world, [leg]);
    const foe = world.spawnSquad(0, 'jp_tachi_warrior', { x: 120, z: 112 }, 0);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'standGround' });
    run(world, 3);
    // Standing its ground (ordered to hold): formed.
    expect(leg.testudo).toBe(true);
    // An attack move advances formed at the testudo pace.
    world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'aggressive' });
    // The general comes along (he follows his men from behind), so the block stays led.
    world.issue({ kind: 'attackMove', squadIds: [leg.id, general.id], target: { x: 120, z: 60 }, facing: null, frontage: null });
    let charged = false;
    let fastFormed = 0;
    let engagedFormed = false;
    for (let t = 0; t < 40 * 20; t++) {
      const z0 = leg.anchor.z;
      world.step();
      const v = Math.abs(leg.anchor.z - z0) / SIM_DT;
      if (leg.charging) {
        charged = true;
        expect(leg.testudo).toBe(false);
      }
      if (leg.testudo && !leg.engaged && v > leg.type.runSpeed * TESTUDO.pace * 1.15) fastFormed++;
      if (leg.engaged && leg.testudo) engagedFormed = true;
    }
    expect(charged).toBe(true);
    expect(engagedFormed).toBe(true);
    expect(fastFormed).toBeLessThan(5);
  });

  it('a Roman shock squad in testudo loses fewer men to an equal archer squad than an English one', () => {
    let roman = 0;
    let english = 0;
    for (const seed of [321, 322, 323, 324]) {
      for (const [nation, type] of [['rome', 'ro_palatinus'], ['england', 'en_man_at_arms']] as const) {
        const world = world2(seed, nation);
        const archers = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 60 }, 0);
        const target = world.spawnSquad(1, type, { x: 120, z: 90 }, Math.PI);
        // Both led by a general, so only the testudo differs.
        led(world, [target]);
        world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
        world.issue({ kind: 'attack', squadIds: [archers.id], target: target.id });
        const log = run(world, 150);
        expect(ofKind(log, 'shot').filter((s) => s.squad === archers.id).length).toBeGreaterThan(150);
        if (nation === 'rome') roman += lossesOf(log, target);
        else english += lossesOf(log, target);
      }
    }
    // Same line, age, shield and squad size; the English men-at-arms even wear heavier armour.
    expect(english).toBeGreaterThan(6);
    // Round 10b (B6): the thinner testudo (and no Roman guard on top of it) is still ahead, no longer by half.
    expect(roman).toBeLessThan(english);
  });

  it('musket volleys still hurt a testudo', () => {
    let losses = 0;
    let arrows = 0;
    for (const seed of [331, 332, 333]) {
      const world = world2(seed, 'rome');
      const guns = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 80 }, 0);
      const leg = world.spawnSquad(1, 'ro_palatinus', { x: 120, z: 104 }, Math.PI);
      led(world, [leg]);
      world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'standGround' });
      run(world, 1);
      expect(leg.testudo).toBe(true);
      world.issue({ kind: 'attack', squadIds: [guns.id], target: leg.id });
      const log = run(world, 50);
      expect(leg.testudo).toBe(true);
      losses += lossesOf(log, leg);
      // The same minute of arrows from as many bowmen.
      const w2 = world2(seed, 'rome');
      const bows = w2.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 80 }, 0);
      const leg2 = w2.spawnSquad(1, 'ro_palatinus', { x: 120, z: 104 }, Math.PI);
      led(w2, [leg2]);
      w2.issue({ kind: 'setStance', squadIds: [leg2.id], stance: 'standGround' });
      run(w2, 1);
      w2.issue({ kind: 'attack', squadIds: [bows.id], target: leg2.id });
      arrows += lossesOf(run(w2, 50), leg2);
    }
    // Two rank volleys a seed drop a few men each time; the bows barely scratch the block.
    expect(losses / 3).toBeGreaterThanOrEqual(2.5);
    expect(losses).toBeGreaterThan(arrows * 2);
  });

  it('cavalry that charges the front of a testudo is braced like spears', () => {
    let braced = 0;
    let riders = 0;
    for (const seed of [341, 342]) {
      const world = world2(seed, 'rome');
      const leg = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 150 }, Math.PI);
      led(world, [leg]);
      world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'standGround' });
      const kn = world.spawnSquad(0, 'jp_mounted_samurai', { x: 120, z: 90 }, 0);
      run(world, 1);
      world.issue({ kind: 'attack', squadIds: [kn.id], target: leg.id });
      const log = run(world, 20);
      braced += ofKind(log, 'chargeImpact').filter((e) => e.squad === kn.id && e.braced).length;
      riders += kn.type.squadSize - aliveOf(world, kn.id);
    }
    expect(braced).toBe(2);
    expect(riders).toBeGreaterThan(0);
  });

  it('forms only near a general: not without one, yes with one in range, and it breaks when he dies', () => {
    // No general: shot at and standing its ground, but no testudo; the UI says why.
    const world = world2(361, 'rome');
    const alone = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 100 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [alone.id], stance: 'standGround' });
    const archers = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 66 }, 0);
    world.issue({ kind: 'attack', squadIds: [archers.id], target: alone.id });
    let formed = 0;
    for (let t = 0; t < 15 * 20; t++) {
      world.step();
      if (alone.testudo) formed++;
    }
    expect(formed).toBe(0);
    expect(testudoNeedsGeneral(alone)).toBe(true);
    expect(motionOf(alone).ox.length > 1 ? Math.abs(motionOf(alone).ox[1]! - motionOf(alone).ox[0]!) : 1.1).toBeCloseTo(1.1, 3);

    // The same squad with a general 12 m away (inside GENERAL_AURA.radius): it forms.
    const w2 = world2(361, 'rome');
    const leg = w2.spawnSquad(1, 'ro_legionary', { x: 120, z: 100 }, Math.PI);
    const { general } = led(w2, [leg]);
    w2.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'standGround' });
    run(w2, 1);
    expect(emboldened(leg, w2.tick, w2.time)).toBe(true);
    expect(leg.testudo).toBe(true);
    expect(testudoNeedsGeneral(leg)).toBe(false);

    // A general too far away (outside the aura radius) does not count.
    const w3 = world2(361, 'rome');
    const far = w3.spawnSquad(1, 'ro_legionary', { x: 120, z: 100 }, Math.PI);
    led(w3, [far], 60);
    w3.issue({ kind: 'setStance', squadIds: [far.id], stance: 'standGround' });
    run(w3, 2);
    expect(far.testudo).toBe(false);
    expect(testudoNeedsGeneral(far)).toBe(true);

    // The general dies: the block opens at once (no linger), and stays open.
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) killSoldier(w2, combatStateOf(w2), general.soldiers[0]!, general, null, 'melee', 99, 99, 0.3);
    run(w2, 0.2);
    expect(leg.testudo).toBe(false);
    expect(testudoNeedsGeneral(leg)).toBe(true);
    run(w2, 5);
    expect(leg.testudo).toBe(false);
  });

  it('a player army in a field fight: the general follows close and every heavy block is in testudo at contact', () => {
    for (const seed of [371, 372]) {
      const world = world2(seed, 'rome');
      // A Roman army as a player makes it: four heavy blocks 15 m apart, archers, the Legatus, one army.
      const blocks = ['ro_legionary', 'ro_palatinus', 'ro_skoutatos', 'ro_princeps'].map((id, k) => world.spawnSquad(1, id, { x: 97.5 + k * 15, z: 160 }, Math.PI));
      const bows = world.spawnSquad(1, 'ro_toxotes', { x: 120, z: 175 }, Math.PI);
      const legate = world.spawnSquad(1, 'ro_legate', { x: 120, z: 185 }, Math.PI);
      world.issue({ kind: 'createArmy', player: 1, squadIds: [legate.id, ...blocks.map((b) => b.id), bows.id] });
      run(world, 0.2);
      expect(world.getArmy(blocks[0]!.army)?.general).toBe(legate.id);
      // A Japanese line holds the field ahead.
      for (let k = 0; k < 4; k++) {
        const foe = world.spawnSquad(0, k % 2 === 0 ? 'jp_yari_ashigaru' : 'jp_tachi_warrior', { x: 97.5 + k * 15, z: 90 }, 0);
        world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'standGround' });
      }
      // The player selects the whole army and attack moves (the general is taken out and follows).
      world.issue({ kind: 'attackMove', squadIds: [legate.id, ...blocks.map((b) => b.id), bows.id], target: { x: 120, z: 60 }, facing: null, frontage: null });
      const contact = blocks.map(() => -1);
      const formedAfter = blocks.map(() => false);
      let farthest = 0;
      let legateFought = false;
      for (let t = 0; t < 70 * 20; t++) {
        world.step();
        if (legate.engaged) legateFought = true;
        for (let k = 0; k < blocks.length; k++) {
          const b = blocks[k]!;
          if (contact[k] === -1 && b.engaged) contact[k] = world.time;
          if (contact[k] !== -1 && world.time - contact[k]! <= 2 && b.testudo) formedAfter[k] = true;
          if (contact[k] !== -1 && world.time - contact[k]! <= 2 && !legate.destroyed)
            farthest = Math.max(farthest, Math.hypot(b.anchor.x - legate.anchor.x, b.anchor.z - legate.anchor.z));
        }
      }
      expect(contact.every((c) => c > 0), `seed ${seed}`).toBe(true);
      expect(formedAfter, `seed ${seed}`).toEqual([true, true, true, true]);
      // Close behind them (inside the aura, about TESTUDO_COVER.reach), and never in the melee.
      // Round 18: 29.9 m to the block on the wing (was 27.3), as the group marches off at once and meets the enemy
      // 3.5 s sooner. Over 24 fights all 96 blocks still form it in time.
      expect(farthest).toBeLessThan(TESTUDO_COVER.reach + 6);
      expect(farthest).toBeLessThan(GENERAL_AURA.radius);
      expect(legateFought).toBe(false);
    }
    expect(TESTUDO_COVER.behind).toBeLessThan(20);
  });

  it('is the same every run (no randomness of its own)', () => {
    const play = (): string => {
      const world = world2(351, 'rome');
      const leg = world.spawnSquad(1, 'ro_skoutatos', { x: 120, z: 100 }, Math.PI);
      led(world, [leg]);
      const archers = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 66 }, 0);
      world.issue({ kind: 'attack', squadIds: [archers.id], target: leg.id });
      const states: string[] = [];
      for (let t = 0; t < 60 * 20; t++) {
        world.step();
        if (t % 20 === 0) states.push(`${leg.testudo ? 1 : 0}${aliveOf(world, leg.id)}:${leg.anchor.x.toFixed(4)},${leg.anchor.z.toFixed(4)}`);
      }
      return states.join('|');
    };
    expect(play()).toBe(play());
  });
});

describe('Roman engines and engineers (roman-art requests)', () => {
  it('the onager throws its stone from its own 3.41 m arm, not the ishihajiki 10.42 m; Fabri carry the scutum on the back', () => {
    const launchY = (typeId: string, owner: 0 | 1): number => {
      const world = world2(381, 'rome');
      const gun = world.spawnSquad(owner, typeId, { x: 120, z: owner === 1 ? 160 : 80 }, owner === 1 ? Math.PI : 0);
      // Stone throwers only shoot structures: a barracks of the other side 60 m ahead.
      const target = addBuilding(world, 'barracks', 1 - owner, -1, 120, owner === 1 ? 100 : 140);
      world.issue({ kind: 'attackBuilding', squadIds: [gun.id], target: target.id });
      const shot = ofKind(run(world, 90), 'shot').find((e) => e.squad === gun.id);
      expect(shot, typeId).toBeDefined();
      return shot!.y - world.groundY(shot!.x, shot!.z);
    };
    expect(getUnitType('ro_onager').launchHeight).toBeCloseTo(3.41, 2);
    expect(launchY('ro_onager', 1)).toBeCloseTo(3.41, 1);
    // The Japanese ishihajiki (same GunId) keeps GUN_MUZZLE.
    expect(launchY('jp_ishihajiki', 0)).toBeCloseTo(10.42, 1);
    const fabri = getUnitType('ro_fabri');
    expect(fabri.hasShield).toBe(false);
    expect(fabri.shield).toBe('large');
  });
});

describe('AI Rome', () => {
  it('plays a 900 s match against England without errors, trains its legions and few riders', () => {
    const slots: NationId[] = ['rome', 'england'];
    const players: PlayerInfo[] = slots.map((nation, i) => ({ id: i, name: `P${i}`, nation, color: 0x2f6fdb + i * 0x101010, isHuman: false, difficulty: 'normal' }));
    players.push({ id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
    const map = generateMap(41, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
    const world = new World(map, { players, seed: 41 });
    setupSkirmish(world);
    setupObjectives(world);
    const trained = new Map<string, number>();
    let seq = world.events.lastSeq;
    let formed = 0;
    for (let i = 0; i < 900 / SIM_DT; i++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind === 'unitTrained') {
          const sq = world.getSquad(e.squad);
          if (sq !== undefined && sq.owner === 0) trained.set(sq.type.id, (trained.get(sq.type.id) ?? 0) + 1);
        }
      });
      if (i % 100 === 0) {
        for (const p of world.players) {
          const ps = world.player(p.id);
          for (const r of RESOURCES) expect(Number.isFinite(ps.resources[r]) && ps.resources[r] >= -1e-6).toBe(true);
        }
        for (const sq of world.squads) {
          expect(Number.isFinite(sq.anchor.x) && Number.isFinite(sq.anchor.z)).toBe(true);
          if (sq.testudo) {
            formed++;
            expect(formsTestudo(sq.type)).toBe(true);
          }
        }
      }
    }
    const ai = aiOf(world, 0)!;
    expect(ai.military.personality.style).toBe('legion');
    expect(ai.military.budget.issued).toBeGreaterThan(0);
    let foot = 0;
    let cav = 0;
    for (const [id, n] of trained) {
      const t = getUnitType(id);
      expect(t.nation).toBe('rome');
      if (formsTestudo(t)) foot += n;
      if (t.line === 'lightCav' || t.line === 'heavyCav') cav += n;
    }
    expect(foot).toBeGreaterThan(0);
    expect(cav).toBeLessThan(Math.max(1, foot));
    // The general stays with the legions (generals/cover.ts and the legion AI): blocks stood formed.
    expect(formed).toBeGreaterThan(0);
  }, 600_000);
});

describe('the testudo block (round 9, the legion march)', () => {
  it('closes into a near square: as deep as wide, never wider than the squad stands, at least 3 files', () => {
    expect(testudoFiles(6, 12)).toBe(4);
    expect(testudoFiles(8, 16)).toBe(4);
    expect(testudoFiles(10, 10)).toBe(4);
    expect(testudoFiles(2, 12)).toBe(2);
    expect(testudoFiles(6, 4)).toBe(3);
    const type = getUnitType('ro_legionary');
    const ox = new Float32Array(12);
    const oz = new Float32Array(12);
    layoutInto(type, 12, 6, 'tight', ox, oz, true);
    // 4 files of 3 ranks: slot 4 opens the second rank.
    expect(oz[3]! === 0).toBe(true);
    expect(oz[4]!).toBeLessThan(0);
    expect(new Set(Array.from(oz)).size).toBe(3);
  });
});
