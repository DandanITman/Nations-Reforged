// The Forge (play-test round 10b, docs/IDEAS_round10.md section 6): the building and its shared gear
// tiers (data/techs.ts FORGE_TECHS), what moved there and to the Stable, the effects in the hit tables
// (sim/combat/gear.ts), a headless duel that shows the tiers matter, and the AI building a Forge and
// researching at it.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { AGES } from '../../src/data/ages';
import { BUILDINGS } from '../../src/data/buildings';
import { FORGE_NAMES, FORGE_TRACKS, forgeAffects } from '../../src/data/forge';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { EXPANSION_IDS } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { NEUTRAL_COLOR } from '../../src/data/players';
import { FORGE_TECHS, getTech, siteTechs, STABLE_TECHS, TECHS } from '../../src/data/techs';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { MELEE, RANGED } from '../../src/data/weapons';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { CHARGE_KILL_LANCE } from '../../src/sim/combat/constants';
import { armorBonus, braceOf, gearFor, gearWeapon, neutralGear, NO_GEAR, rangedOf } from '../../src/sim/combat/gear';
import { squadCombatOf } from '../../src/sim/combat/state';
import { rollMelee } from '../../src/sim/combat/tables';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { computeFx } from '../../src/sim/economy/fx';
import { spawnFor } from '../../src/sim/economy/players';
import { applyResearch, researchProblem } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { UPGRADE_FX } from '../../src/sim/economy/tuning';
import { generateMap } from '../../src/sim/map/generate';
import type { Building, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatWorld, run } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

const SHARED = Object.values(FORGE_TRACKS).flat();

function econWorld(seed = 1): World {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'Westmarch', x: 120, z: 360 }, { id: 1, name: 'Eastreach', x: 360, z: 120 });
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

/** A finished building of player 0 at (x, z) in its capital. */
function built(world: World, type: Building['type'], dx: number, dz: number): Building {
  const city = world.getCity(world.player(0).capital)!;
  const b = placeBuilding(world, 0, type, city.x + dx, city.z + dz, 0, city.id, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

describe('Forge data', () => {
  it('is a 9 x 8 Classical age research site, one per city, named per nation', () => {
    const f = BUILDINGS.forge;
    expect(f).toMatchObject({ w: 9, d: 8, minAge: 2, research: true, perCity: 1, buildTime: 50, kind: 'normal', solid: true });
    expect(f.cost).toEqual({ timber: 150, stone: 50 });
    expect(f.integrity).toBe(BUILDINGS.library.integrity);
    expect(FORGE_NAMES).toEqual({
      japan: 'Kaji-ba', egypt: 'Armoury', england: 'Smithy', rome: 'Fabrica',
      ...Object.fromEntries(EXPANSION_IDS.map(nation => [nation, 'Smithy'])),
    });
  });

  it('holds the shared tiers with their prices, each tier after the one before', () => {
    expect(FORGE_TECHS.map((t) => t.id).sort()).toEqual([...SHARED].sort());
    const price: Record<number, Record<string, number>> = {
      2: { food: 100, metal: 75 },
      3: { food: 200, metal: 150, wealth: 50 },
      4: { food: 350, metal: 250, wealth: 100, knowledge: 50 },
      5: { food: 500, metal: 350, wealth: 200, knowledge: 150 },
    };
    for (const t of FORGE_TECHS) {
      expect(t.at).toBe('forge');
      expect(t.nation).toBeUndefined();
      expect(t.minAge).toBeGreaterThanOrEqual(2);
      expect(t.minAge).toBeLessThanOrEqual(5);
      expect(t.cost).toEqual(price[t.minAge]);
      if (t.requires !== null) {
        const req = getTech(t.requires)!;
        expect(req.at).toBe('forge');
        expect(req.minAge).toBeLessThanOrEqual(t.minAge);
      }
    }
    for (const track of ['melee', 'armour', 'cavalry'] as const) {
      const ids = FORGE_TRACKS[track]!;
      ids.forEach((id, i) => expect(getTech(id)!.requires).toBe(i === 0 ? null : ids[i - 1]));
    }
  });

  it('moves Ballistics to the Forge, Husbandry to the Stable, and the melee skill off the Library', () => {
    expect(getTech('ballistics')!.at).toBe('forge');
    expect(getTech('ballistics')!.minAge).toBe(3);
    expect(getTech('husbandry')!.at).toBe('stable');
    expect(STABLE_TECHS.map((t) => t.id)).toEqual(['husbandry']);
    expect(BUILDINGS.stable.research).toBe(true);
    expect(getTech('military_2')!.effect).not.toContain('skill');
    expect(getTech('military_4')!.effect).not.toContain('skill');
    // Drill keeps its skill; Standing Army and Combined Arms keep only their other parts.
    const ps = { techs: ['military_1', 'military_2', 'military_4'] } as never;
    const fx = computeFx(ps);
    const drill = computeFx({ techs: ['military_1'] } as never);
    expect(fx.skill).toBeCloseTo(drill.skill, 9);
    const forged = computeFx({ techs: ['military_1', 'iron_weapons', 'steel_weapons'] } as never);
    expect(forged.skill).toBeCloseTo(drill.skill + 2 * UPGRADE_FX.forgeSkill, 9);
  });

  it('nation techs: no shared tech names a nation, and siteTechs splits the rows', () => {
    expect(TECHS.some((t) => t.at === 'forge' && t.nation !== undefined && !['japan', 'egypt', 'england', 'rome'].includes(t.nation))).toBe(false);
    expect(siteTechs('forge', 'japan', false).map((t) => t.id)).toEqual(FORGE_TECHS.map((t) => t.id));
    for (const t of siteTechs('forge', 'rome', true)) expect(t.nation).toBe('rome');
  });

  it('says which squads a tier touches', () => {
    const t = (id: string) => getUnitType(id);
    const knight = UNIT_TYPES.find((u) => u.role === 'military' && u.gun === null && u.mount === 'horse' && u.melee === 'lance')!;
    const foot = UNIT_TYPES.find((u) => u.role === 'military' && u.mount === 'none' && u.ranged === null && u.gun === null)!;
    expect(forgeAffects('padded_coats', foot)).toBe(true);
    expect(forgeAffects('padded_coats', knight)).toBe(false);
    expect(forgeAffects('barding', knight)).toBe(true);
    expect(forgeAffects('couched_lances', knight)).toBe(true);
    expect(forgeAffects('fletching', t('en_longbowman'))).toBe(true);
    expect(forgeAffects('fletching', foot)).toBe(false);
    expect(forgeAffects('flintlocks', t('en_musketeer'))).toBe(true);
    expect(forgeAffects('bronze_edges', t('jp_citizen'))).toBe(false);
  });
});

describe('Forge effects', () => {
  it('works the tiers into one shared gear record per tech set', () => {
    const all = computeFx({ techs: [...SHARED] } as never);
    const g = all.gear;
    expect(g.meleeKill).toBeCloseTo(1 + 3 * UPGRADE_FX.forgeKill, 9);
    expect(g.footArmor).toBeCloseTo(3 * UPGRADE_FX.footArmor, 9);
    expect(g.horseArmor).toBeCloseTo(UPGRADE_FX.barding, 9);
    expect(g.lanceKill).toBe(UPGRADE_FX.couchedLance);
    expect(g.gunBrace).toBe(UPGRADE_FX.plugBayonet);
    expect(g.bowRange).toBe(UPGRADE_FX.fletching);
    expect(g.bowPierce).toBeCloseTo(UPGRADE_FX.bodkin, 9);
    expect(g.gunReload).toBeCloseTo(1 - 2 * UPGRADE_FX.gunReload, 9);
    expect(g.gunAccuracy).toBeCloseTo(1 + UPGRADE_FX.flintlockAim, 9);
    expect(all.cavalryRun).toBeCloseTo(1 + UPGRADE_FX.horseshoes, 9);
    expect(computeFx({ techs: [...SHARED] } as never).gear).toBe(g);
    expect(computeFx({ techs: [] } as never).gear).toBe(NO_GEAR);
    expect(NO_GEAR.lanceKill).toBe(CHARGE_KILL_LANCE);
  });

  it('changes the weapons: bows reach and pierce more, guns reload faster and aim better, engines stay', () => {
    const g = computeFx({ techs: [...SHARED] } as never).gear;
    const bow = gearWeapon(g, RANGED.longbow);
    expect(bow.range).toBe(RANGED.longbow.range + 2);
    expect(bow.pierce).toBeCloseTo(RANGED.longbow.pierce + 0.1, 9);
    expect(gearWeapon(g, RANGED.longbow)).toBe(bow);
    const gun = gearWeapon(g, RANGED.musket);
    expect(gun.reloadMin).toBeCloseTo(RANGED.musket.reloadMin * 0.7, 9);
    expect(gun.accuracy).toBeGreaterThan(RANGED.musket.accuracy);
    expect(gun.accuracy).toBeCloseTo(Math.min(0.95, RANGED.musket.accuracy * 1.05), 9);
    expect(gearWeapon(g, RANGED.trebuchet)).toBe(RANGED.trebuchet);
    expect(gearWeapon(g, RANGED.javelin)).toBe(RANGED.javelin);
    expect(gearWeapon(NO_GEAR, RANGED.longbow)).toBe(RANGED.longbow);
  });

  it('a finished tier reaches squads already in the field (gear, skill, cavalry speed, brace)', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    const cav = UNIT_TYPES.find((u) => u.nation === 'japan' && u.role === 'military' && u.gun === null && u.mount === 'horse')!;
    const rider = spawnFor(world, 0, cav.id, th.x + 30, th.z, 0);
    const bows = spawnFor(world, 0, 'jp_yumi_archer', th.x + 40, th.z, 0);
    const guns = spawnFor(world, 0, 'jp_teppo_ashigaru', th.x + 50, th.z, 0);
    expect(squadCombatOf(rider).gear).toBe(NO_GEAR);
    const skill = rider.type.skill;
    expect(braceOf(guns)).toBe(MELEE[guns.type.melee].brace);
    ps.techs.push('horseshoes', 'barding', 'bronze_edges', 'iron_weapons', 'fletching', 'plug_bayonets');
    applyResearch(world, econOf(world), 0);
    const g = squadCombatOf(rider).gear;
    expect(g).not.toBe(NO_GEAR);
    expect(squadCombatOf(bows).gear).toBe(g);
    expect(rider.type.runSpeed).toBeCloseTo(cav.runSpeed * (1 + UPGRADE_FX.horseshoes), 9);
    expect(rider.type.skill).toBeCloseTo(Math.min(1, skill + UPGRADE_FX.forgeSkill), 9);
    expect(armorBonus(g, rider.type)).toBeCloseTo(UPGRADE_FX.barding, 9);
    expect(armorBonus(g, bows.type)).toBe(0);
    expect(rangedOf(bows)!.range).toBe(RANGED[bows.type.ranged!].range + UPGRADE_FX.fletching);
    expect(braceOf(guns)).toBe(UPGRADE_FX.plugBayonet);
    // A squad trained later gets it too.
    const late = spawnFor(world, 0, 'jp_yari_ashigaru', th.x + 60, th.z, 0);
    expect(squadCombatOf(late).gear).toBe(g);
  });

  it('the melee table does more damage with better edges and less through better armour', () => {
    // Play-test round 13: blows take HP off the squad pool, so count the damage dealt.
    const count = (killMul: number, armorAdd: number): number => {
      const rng = new Rng(42);
      let dmg = 0;
      for (let i = 0; i < 40000; i++) {
        dmg += rollMelee(rng, { land: 0.9, skillB: 0.5, canParry: false, shieldFront: false, shield: 'none', armor: 'light', weapon: MELEE.sword, killMul, armorAdd }).damage;
      }
      return dmg;
    };
    const plain = count(1, 0);
    expect(count(1.15, 0)).toBeGreaterThan(plain * 1.08);
    expect(count(1, 0.12)).toBeLessThan(plain * 0.95);
  });
});

/**
 * A mirror melee fight: three squads of `type` a side, 60 m apart, each ordered at the other. Player 0's
 * squads carry `gear`. Returns the men each side has left after `seconds`.
 */
function mirror(seed: number, type: string, gear: ReturnType<typeof gearFor>, seconds = 150): [number, number] {
  const world = flatWorld(seed, 400);
  const a = [0, 1, 2].map((k) => world.spawnSquad(0, type, { x: 170 + k * 30, z: 170 }, 0));
  const b = [0, 1, 2].map((k) => world.spawnSquad(1, type, { x: 170 + k * 30, z: 230 }, Math.PI));
  for (const sq of a) squadCombatOf(sq).gear = gear;
  // A mirror: neither side gets opening cuts from Charge or Kirikomi.
  for (const ability of ['charge', 'kirikomi'] as const) {
    world.issue({ kind: 'ability', player: 1, squadIds: b.map((sq) => sq.id), ability, mode: 'manual' });
  }
  a.forEach((sq, k) => world.issue({ kind: 'attack', squadIds: [sq.id], target: b[k]!.id }));
  b.forEach((sq, k) => world.issue({ kind: 'attack', squadIds: [sq.id], target: a[k]!.id }));
  run(world, seconds);
  const left = (list: typeof a): number => list.reduce((n, sq) => n + sq.soldiers.filter((s) => s.alive).length, 0);
  return [left(a), left(b)];
}

describe('Forge duel (headless)', () => {
  it('equal squads: the side with the melee and armour tiers comes out well ahead', () => {
    const v = neutralGear();
    v.meleeKill = 1 + 3 * UPGRADE_FX.forgeKill;
    v.footArmor = 3 * UPGRADE_FX.footArmor;
    const gear = gearFor(v);
    let aLeft = 0;
    let bLeft = 0;
    let wins = 0;
    // Round 16 (battleline): 12 seeds, not 6. A 3 v 3 mirror swings on a few blows, and six seeds read the
    // tiers' edge by luck (round 16 places in melee changed which six went which way).
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    for (const seed of seeds) {
      const [a, b] = mirror(seed, 'jp_samurai', gear);
      aLeft += a;
      bLeft += b;
      if (a > b) wins++;
    }
    expect(aLeft).toBeGreaterThan(bLeft * 1.3);
    expect(wins).toBeGreaterThanOrEqual(4);
    // Without gear the mirror is even-handed (a sanity check of the setup).
    let even = 0;
    for (const seed of seeds) {
      const [a, b] = mirror(seed, 'jp_samurai', NO_GEAR);
      if (a > b) even++;
    }
    expect(even).toBeLessThanOrEqual(wins - 1);
  });
});

describe('Forge research', () => {
  it('researches the tiers at a Forge only, and Husbandry at a Stable', () => {
    const world = econWorld();
    const ps = world.player(0);
    ps.age = 3;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 5000;
    const lib = built(world, 'library', 0, 40);
    const forge = built(world, 'forge', 40, 0);
    const stable = built(world, 'stable', -40, 0);
    expect(researchProblem(world, lib, 'ballistics')).toBe('Researched at a Forge');
    expect(researchProblem(world, forge, 'ballistics')).toBe('Needs Fletching first');
    expect(researchProblem(world, forge, 'bronze_edges')).toBe('');
    expect(researchProblem(world, forge, 'steel_weapons')).toBe(`Needs the ${AGES[3]!.name}`);
    expect(researchProblem(world, stable, 'husbandry')).toBe('');
    expect(researchProblem(world, lib, 'husbandry')).toBe('Researched at a Stable');
    world.issue({ kind: 'research', player: 0, building: forge.id, tech: 'bronze_edges' });
    world.issue({ kind: 'research', player: 0, building: forge.id, tech: 'iron_weapons' });
    const log: SimEvent[] = [];
    let seq = world.events.lastSeq;
    for (let i = 0; i < (getTech('bronze_edges')!.time + getTech('iron_weapons')!.time + 2) * 20; i++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        log.push(e);
      });
    }
    expect(ps.techs).toEqual(expect.arrayContaining(['bronze_edges', 'iron_weapons']));
    expect(log.filter((e) => e.kind === 'researchDone').map((e) => (e as { tech: string }).tech)).toEqual(['bronze_edges', 'iron_weapons']);
    expect(econOf(world).players[0]!.fx.gear.meleeKill).toBeCloseTo(1 + 2 * UPGRADE_FX.forgeKill, 9);
  });
});

describe('AI and the Forge', () => {
  it('a rich Classical age AI builds a Forge and researches a tier there', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'england', color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
      { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
      { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const seed = 7;
    const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
    const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small', startAge: 2 } });
    world.recorder = [];
    setupSkirmish(world);
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth', 'knowledge'] as const) ps.resources[r] = 3000;
    const board = newBlackboard();
    board.phase = 'build';
    const def = DIFFICULTY.normal;
    const eco = new AiEconomy(world, 0, PERSONALITY.england, def, new Rng(hash32(seed ^ 0x9e3779b1)), board);
    let timer = 0;
    const forgeTech = (): boolean => ps.techs.some((t) => getTech(t)?.at === 'forge') || world.buildings.some((b) => b.owner === 0 && b.type === 'forge' && b.research !== null);
    for (let i = 0; i < Math.round(600 / SIM_DT) && !forgeTech(); i++) {
      world.step();
      timer -= SIM_DT;
      if (timer <= 0) {
        timer += def.think;
        eco.think(def.think);
      }
    }
    expect(world.buildings.filter((b) => b.owner === 0 && b.type === 'forge').length).toBe(1);
    expect(forgeTech()).toBe(true);
  });
});
