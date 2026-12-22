// Heroes and elite squads (play-test round 4, data/heroes.ts, sim/heroes): the data rows, one hero
// alive or queued per player and the wait after he falls, the aura and the war cry's shrug-off chance
// (the best chance applies, never a sum, and nothing stacks on a general's aura), the war cry's
// cooldown and the heroAbility command, hidden Iga Shinobi, and the AI training and using its hero.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { GENERAL_AURA } from '../../src/data/armies';
import { ELITE_OF, ELITE_SPARE, HERO, HERO_ABILITIES, HERO_OF, heroAbilityOf, STEALTH } from '../../src/data/heroes';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { isExpansion, type NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { EXTRA_UNITS, extrasFor, unitForAge } from '../../src/data/roster';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiMilitary } from '../../src/sim/ai/military';
import type { Mil } from '../../src/sim/ai/military/ctx';
import { useHeroes } from '../../src/sim/ai/military/heroes';
import type { ArmyView } from '../../src/sim/ai/military/strategist';
import { killSoldier, spared, takenShare } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { inAura } from '../../src/sim/generals';
import { castHeroAbility, heroCooldown, heroSpare, heroWait, hiddenFrom, inHeroAura } from '../../src/sim/heroes';
import { generateMap } from '../../src/sim/map/generate';
import type { Army, Building, Command, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

const spear = 'jp_yari_ashigaru';
const enSpear = 'en_billman';

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

/** A skirmish world with both starts set up and a finished building of `type` at player `p`'s capital. */
function econWorld(p: number, type: 'stable' | 'barracks', seed = 1): { world: World; b: Building } {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const city = world.getCity(world.player(p).capital)!;
  const b = placeBuilding(world, p, type, city.x - 30, city.z + 30, 0, city.id, false);
  finishBuilding(world, econOf(world), b);
  rich(world, p);
  return { world, b };
}

describe('hero and elite data', () => {
  it('one hero per nation: a single unique rider with special hero, a war cry, trained one at a time', () => {
    for (const nation of Object.keys(HERO_OF) as NationId[]) {
      const heroes = UNIT_TYPES.filter((u) => u.nation === nation && u.special === 'hero');
      expect(heroes.map((u) => u.id)).toEqual([HERO_OF[nation]]);
      const h = heroes[0]!;
      expect(h.squadSize).toBe(1);
      expect(h.unique).toBe(true);
      expect(h.mount).toBe('horse');
      expect(h.role).toBe('military');
      expect(h.skill).toBeGreaterThan(getUnitType('jp_taisho').skill);
      expect(h.armor).toBe('heavy');
      const def = heroAbilityOf(h.id)!;
      expect(def.nation).toBe(nation);
      // Round 17: the expansion heroes' own cries have numbers of their own (heroCries.test.ts).
      if (!isExpansion(nation)) {
        expect(def.cooldown).toBe(90);
        expect(def.duration).toBe(15);
      }
      const extra = EXTRA_UNITS.find((e) => e.id === h.id)!;
      const building = nation === 'inca' || nation === 'haudenosaunee' ? 'town_hall' : 'stable';
      expect(extra).toMatchObject({ building, minAge: HERO.age, limit: 1 });
      expect(extrasFor(nation, building, 3).map((e) => e.id)).toContain(h.id);
      expect(extrasFor(nation, building, 2).map((e) => e.id)).not.toContain(h.id);
    }
    expect(HERO_ABILITIES).toHaveLength(Object.keys(HERO_OF).length);
  });

  it('one elite squad per nation: unique, a full squad available through its line or as a separate recruit', () => {
    for (const nation of Object.keys(HERO_OF) as NationId[]) {
      const t = getUnitType(ELITE_OF[nation]);
      expect(t.nation).toBe(nation);
      expect(t.unique).toBe(true);
      expect(t.special).toBeNull();
      expect(t.role).toBe('military');
      expect(t.squadSize).toBeGreaterThan(1);
      const extra = EXTRA_UNITS.find(e => e.id === t.id);
      if (nation === 'inca' || nation === 'haudenosaunee') {
        expect(extra).toBeUndefined();
        expect(unitForAge(nation, t.line, 3)).toBe(t.id);
      } else expect(extra).toBeDefined();
    }
    expect(STEALTH.units.has('jp_iga_shinobi')).toBe(true);
    expect(ELITE_SPARE.en_templar).toBeGreaterThan(0);
    // Shinobi are the fastest foot of Japan.
    const foot = UNIT_TYPES.filter((u) => u.nation === 'japan' && u.mount === 'none' && u.role === 'military' && u.id !== 'jp_iga_shinobi');
    for (const u of foot) expect(getUnitType('jp_iga_shinobi').runSpeed, u.id).toBeGreaterThan(u.runSpeed);
  });

  it('a hero is named by his own name, without a number', () => {
    const world = flatWorld(2);
    expect(world.spawnSquad(1, 'en_lionheart', { x: 100, z: 100 }, 0).name).toBe('Richard the Lionheart');
  });
});

describe('one hero alive at a time', () => {
  it('trains one, refuses a second while he lives, and after he falls waits HERO.respawn before training him again', () => {
    const { world, b } = econWorld(1, 'stable');
    const ps = world.player(1);
    ps.age = 2;
    expect(trainProblem(world, b, 'en_lionheart')).toBe('Needs the Medieval Age');
    expect(trainProblem(world, b, 'jp_yoshitsune')).toBe('Not your nation');
    ps.age = 3;
    expect(trainProblem(world, b, 'en_lionheart')).toBe('');
    world.issue({ kind: 'train', player: 1, building: b.id, typeId: 'en_lionheart', count: 2 });
    const log = run(world, 0.05);
    expect(b.queue.map((q) => q.typeId)).toEqual(['en_lionheart']);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Only one Richard the Lionheart at a time']);
    run(world, getUnitType('en_lionheart').trainTime + 2, undefined, log);
    const heroes = world.squads.filter((s) => s.owner === 1 && s.type.special === 'hero');
    expect(heroes).toHaveLength(1);
    expect(trainProblem(world, b, 'en_lionheart')).toBe('Only one Richard the Lionheart at a time');

    const h = heroes[0]!;
    // A removal (attrition): a hero's own spare (round 13: a share of each hit) does not apply.
    killSoldier(world, combatStateOf(world), h.soldiers[0]!, h, null, 'attrition', h.anchor.x + 1, h.anchor.z, 0.3);
    const fell = run(world, 0.1);
    expect(ofKind(fell, 'heroFell')).toEqual([expect.objectContaining({ squad: h.id, owner: 1, typeId: 'en_lionheart' })]);
    expect(heroWait(world, 1, 'en_lionheart')).toBeGreaterThan(HERO.respawn - 1);
    expect(trainProblem(world, b, 'en_lionheart')).toMatch(/^Ready again in \d+ s$/);
    // The other player's hero is not held back.
    expect(heroWait(world, 0, 'jp_yoshitsune')).toBe(0);
    run(world, HERO.respawn);
    expect(trainProblem(world, b, 'en_lionheart')).toBe('');
    // No second report.
    expect(ofKind(fell, 'heroFell')).toHaveLength(1);
  });

  it('trains the elite squads at their building in their ages', () => {
    const { world, b } = econWorld(0, 'barracks');
    const ps = world.player(0);
    ps.age = 2;
    expect(trainProblem(world, b, 'jp_iga_shinobi')).toBe('Needs the Medieval Age');
    ps.age = 3;
    expect(trainProblem(world, b, 'jp_iga_shinobi')).toBe('');
    ps.age = 6;
    expect(trainProblem(world, b, 'jp_iga_shinobi')).toBe('No longer available');
  });
});

describe('hero aura', () => {
  it('own squads within the radius shrug off HERO.auraSpare of hits; far ones and enemies do not; the hero shrugs off more', () => {
    const world = flatWorld(3);
    const h = world.spawnSquad(0, 'jp_yoshitsune', { x: 100, z: 100 }, 0);
    const near = world.spawnSquad(0, spear, { x: 100 + HERO.auraRadius - 5, z: 100 }, 0);
    const far = world.spawnSquad(0, spear, { x: 100, z: 100 + HERO.auraRadius + 15 }, 0);
    const foe = world.spawnSquad(1, enSpear, { x: 90, z: 100 }, Math.PI);
    run(world, 0.1);
    expect(inHeroAura(near, world.tick)).toBe(true);
    expect(inHeroAura(far, world.tick)).toBe(false);
    expect(inHeroAura(foe, world.tick)).toBe(false);
    expect(heroSpare(near, world.tick, world.time)).toBe(HERO.auraSpare);
    expect(heroSpare(far, world.tick, world.time)).toBe(0);
    expect(heroSpare(foe, world.tick, world.time)).toBe(0);
    expect(heroSpare(h, world.tick, world.time)).toBe(HERO.selfSpare);
    // Round 13 (HP pool): the spare comes off every hit's damage (takenShare), no roll.
    expect(takenShare(world, h)).toBeCloseTo(1 - HERO.selfSpare);
    expect(takenShare(world, near)).toBeCloseTo(1 - HERO.auraSpare);
    expect(takenShare(world, far)).toBe(1);
    expect(spared(world, h)).toBe(false);
  });

  it('a hero leads nobody: no general aura from him, and a general beside him adds skill but no shrug-off', () => {
    const world = flatWorld(4);
    const h = world.spawnSquad(0, 'jp_yoshitsune', { x: 100, z: 100 }, 0);
    const g = world.spawnSquad(0, 'jp_taisho', { x: 95, z: 100 }, 0);
    const sq = world.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    const army: Army = {
      id: world.newArmyId(),
      owner: 0,
      name: '1st Army',
      squads: [g.id, sq.id, h.id],
      general: g.id,
      doctrine: 'bold',
      order: { kind: 'none' },
      label: '',
      path: [],
      reinforce: false,
      autoSkills: { rally: false, inspire: false, forcedMarch: false },
      strength0: 0,
    };
    world.addArmy(army);
    for (const s of [g, sq, h]) s.army = army.id;
    run(world, 0.1);
    // The general stays the army's general; the hero never takes the role.
    expect(army.general).toBe(g.id);
    expect(inAura(sq, world.tick)).toBe(true);
    expect(GENERAL_AURA.skill).toBeGreaterThan(0);
    expect(heroSpare(sq, world.tick, world.time)).toBe(HERO.auraSpare);
    // Without the general, no general aura: the hero's is only the shrug-off.
    const lone = flatWorld(5);
    lone.spawnSquad(0, 'jp_yoshitsune', { x: 100, z: 100 }, 0);
    const s2 = lone.spawnSquad(0, spear, { x: 110, z: 100 }, 0);
    run(lone, 0.1);
    expect(inAura(s2, lone.tick)).toBe(false);
    expect(inHeroAura(s2, lone.tick)).toBe(true);
  });
});

describe('war cry', () => {
  it('speeds and toughens own squads nearby, then cools down; the command is refused while it does', () => {
    const world = flatWorld(6);
    const h = world.spawnSquad(1, 'en_lionheart', { x: 100, z: 100 }, 0);
    const near = world.spawnSquad(1, enSpear, { x: 115, z: 100 }, 0);
    const marching = world.spawnSquad(1, enSpear, { x: 85, z: 100 }, 0);
    marching.speedMult = 1.2;
    const far = world.spawnSquad(1, enSpear, { x: 100, z: 180 }, 0);
    run(world, 0.1);
    const def = heroAbilityOf('en_lionheart')!;
    expect(heroCooldown(world, h.id)).toBe(0);
    // Only the owner may cry.
    world.issue({ kind: 'heroAbility', player: 0, squad: h.id });
    expect(ofKind(run(world, 0.05), 'refused')[0]?.reason).toBe('Not your hero');
    world.issue({ kind: 'heroAbility', player: 1, squad: h.id });
    const log = run(world, 0.05);
    expect(ofKind(log, 'heroAbility')).toEqual([expect.objectContaining({ squad: h.id, owner: 1 })]);
    expect(near.speedMult).toBe(def.speed);
    expect(h.speedMult).toBe(def.speed);
    // Never on top of Forced March.
    expect(marching.speedMult).toBe(1.2);
    expect(far.speedMult).toBe(1);
    // The best chance applies: the cry's, not the cry plus the aura.
    expect(heroSpare(near, world.tick, world.time)).toBe(def.spare);
    expect(heroSpare(far, world.tick, world.time)).toBe(0);
    const left = heroCooldown(world, h.id);
    expect(left).toBeGreaterThan(def.cooldown - 0.2);
    expect(left).toBeLessThanOrEqual(def.cooldown);
    world.issue({ kind: 'heroAbility', player: 1, squad: h.id });
    const again = run(world, 0.05);
    expect(ofKind(again, 'heroAbility')).toHaveLength(0);
    expect(ofKind(again, 'refused')[0]?.reason).toMatch(/^Ready in \d+ s$/);
    // It runs out: normal speed, the aura's chance again.
    run(world, def.duration);
    expect(near.speedMult).toBe(1);
    expect(heroSpare(near, world.tick, world.time)).toBe(HERO.auraSpare);
    run(world, def.cooldown - def.duration);
    expect(heroCooldown(world, h.id)).toBe(0);
    expect(castHeroAbility(world, h)).toBe(true);
  });

  it("Saladin's cry tires the enemies around him", () => {
    const world = flatWorld(7);
    const h = world.spawnSquad(0, 'eg_saladin', { x: 100, z: 100 }, 0);
    const foe = world.spawnSquad(1, enSpear, { x: 115, z: 100 }, 0);
    const far = world.spawnSquad(1, enSpear, { x: 100, z: 190 }, 0);
    run(world, 0.1);
    expect(castHeroAbility(world, h)).toBe(true);
    const def = heroAbilityOf('eg_saladin')!;
    for (const so of foe.soldiers) expect(so.fatigue).toBeGreaterThanOrEqual(def.foeFatigue - 0.01);
    for (const so of far.soldiers) expect(so.fatigue).toBeLessThan(0.05);
  });
});

describe('hidden squads', () => {
  it('Iga Shinobi are hidden from enemies until one comes close, and enemy squads do not auto target them', () => {
    const world = flatWorld(8);
    const ninja = world.spawnSquad(0, 'jp_iga_shinobi', { x: 100, z: 100 }, 0);
    const plain = world.spawnSquad(0, spear, { x: 100, z: 60 }, 0);
    const watcher = world.spawnSquad(1, 'en_longbowman', { x: 140, z: 100 }, Math.PI);
    run(world, 1);
    expect(hiddenFrom(ninja, 1)).toBe(true);
    expect(hiddenFrom(ninja, 0)).toBe(false);
    expect(hiddenFrom(plain, 1)).toBe(false);
    expect(world.vision.squadVisible(1, ninja)).toBe(false);
    expect(world.vision.squadVisible(0, ninja)).toBe(true);
    // The longbowmen have the ninjas in range but never pick them while they stay hidden.
    expect(watcher.target).not.toBe(ninja.id);
    // An enemy walks up close: they show.
    world.spawnSquad(1, enSpear, { x: 100 + STEALTH.spot - 6, z: 100 }, Math.PI);
    run(world, 0.5);
    expect(hiddenFrom(ninja, 1)).toBe(false);
  });
});

// ---- AI ----

/** A fake military context for useHeroes: the AI's own squads and a command list. */
function fakeMil(world: World, me: number, issued: Command[]): Mil {
  const military = (): Squad[] => world.squads.filter((s) => s.owner === me && s.type.role === 'military');
  return {
    world,
    me,
    forces: {
      get military() {
        return military();
      },
    },
    issue: (cmd: Command) => {
      issued.push(cmd);
      world.issue(cmd);
      return true;
    },
  } as unknown as Mil;
}

describe('AI hero', () => {
  it('cries when the hero or squads near him fight, and only when the cry is ready', () => {
    const world = flatWorld(9);
    const h = world.spawnSquad(1, 'en_lionheart', { x: 100, z: 100 }, 0);
    const a = world.spawnSquad(1, enSpear, { x: 110, z: 100 }, 0);
    const b = world.spawnSquad(1, enSpear, { x: 90, z: 100 }, 0);
    run(world, 0.1);
    const issued: Command[] = [];
    const m = fakeMil(world, 1, issued);
    useHeroes(m);
    expect(issued).toHaveLength(0);
    // One squad in a fight is not enough; two are.
    a.engaged = true;
    useHeroes(m);
    expect(issued).toHaveLength(0);
    b.engaged = true;
    useHeroes(m);
    expect(issued).toEqual([{ kind: 'heroAbility', player: 1, squad: h.id }]);
    const log = run(world, 0.05);
    expect(ofKind(log, 'heroAbility')).toHaveLength(1);
    // Cooling down: nothing more.
    h.engaged = true;
    useHeroes(m);
    expect(issued).toHaveLength(1);
  });

  it('wants its hero once in the Medieval age, and a couple of its elite squads', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'Human', nation: 'japan', color: 0x2f6fdb, isHuman: true },
      { id: 1, name: 'AI', nation: 'egypt', color: 0xd63a2f, isHuman: false },
    ];
    const map = generateMap(19, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
    const world = new World(map, { players, seed: 19, rules: { ...DEFAULT_RULES, startAge: 3 } });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    rich(world, 1);
    const def = DIFFICULTY.hard;
    const mil = new AiMilitary(world, 1, PERSONALITY.egypt, def, new Rng(hash32(19)), newBlackboard());
    const view: ArmyView = { waveActive: true, waveTarget: -1, homeSoldiers: 0, homeStrength: 0, waveSize: () => 70 };
    world.step();
    mil.forces.update();
    mil.seen.update();
    mil.strat.update(view);
    const count = (id: string): number => mil.board.wantUnits.filter((u) => u === id).length;
    expect(mil.board.phase).toBe('attack');
    expect(count('eg_saladin')).toBe(1);
    expect(count('eg_kushite_archer')).toBe(2);
    // With the hero alive, no second one.
    world.spawnSquad(1, 'eg_saladin', { x: 100, z: 100 }, 0);
    mil.forces.update();
    mil.strat.update(view);
    expect(count('eg_saladin')).toBe(0);
  });
});
