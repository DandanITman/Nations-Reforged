import { describe, expect, it } from 'vitest';
import { LAST_AGE } from '../../src/data/ages';
import { BUILDINGS } from '../../src/data/buildings';
import { KENNELS } from '../../src/data/guards';
import { ELITE_OF, HERO_OF, heroAbilityOf } from '../../src/data/heroes';
import { EXPANSION_IDS, HORIZON, type NationId } from '../../src/data/nations';
import { SIGNATURES } from '../../src/data/signatures';
import { applySignatureCommand, powerProblem } from '../../src/sim/signature';
import { nationBuildingProblem } from '../../src/sim/cities/placement';
import { EXTRA_UNITS, isSimpleRoster, ROSTER, unitForAge } from '../../src/data/roster';
import { getUnitType, type UnitLine } from '../../src/data/units';
import { wondersFor } from '../../src/data/wonders';
import { setupSkirmish } from '../../src/game/skirmish';
import {
  MAX_AIS, NAME_MAX, NATION_ORDER, buildOptions, defaultLobby, lobbyProblems, setAiCount, setNation, setStartAge,
} from '../../src/menu/lobby';
import { extrasOf } from '../../src/sim/ai/military/forces';
import { RANK_KILLS } from '../../src/sim/combat/constants';
import { creditKill } from '../../src/sim/combat/damage';
import { applyDeleteCommand } from '../../src/sim/demolish';
import { refreshBonuses } from '../../src/sim/economy/bonuses';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { trainProblem } from '../../src/sim/economy/training';
import { castHeroAbility } from '../../src/sim/heroes';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS, addBuilding, addCity, flat } from './fortsHelpers';

const nations = [
  'inca', 'mexica', 'mongols', 'haudenosaunee', 'khmer', 'byzantines', 'kievan_rus', 'chinese', 'persians',
] as const;

describe('Empires Beyond the Horizon', () => {
  it('offers all nine nations once in skirmish setup', () => {
    expect(new Set(EXPANSION_IDS)).toEqual(new Set(nations));
    for (const n of nations) expect(NATION_ORDER.filter(id => id === n)).toHaveLength(1);
  });

  it.each(nations)('%s can fill every AI slot with distinct, valid names', n => {
    const lobby = defaultLobby(453);
    setAiCount(lobby, MAX_AIS);
    for (let i = 0; i <= MAX_AIS; i++) setNation(lobby, i, n);
    expect(lobbyProblems(lobby)).toEqual([]);
    const { players = [] } = buildOptions(lobby);
    expect(players).toHaveLength(MAX_AIS + 1);
    expect(new Set(players.map(p => p.name)).size).toBe(players.length);
    for (const [i, p] of players.entries()) {
      expect(p.nation).toBe(n);
      expect(p.name).toBe(lobby.players[i]!.name);
      expect(p.name.length).toBeLessThanOrEqual(NAME_MAX);
    }
  });

  it.each(nations)('%s resolves military lines, support units, guards and wonders under its own nation', n => {
    expect(ROSTER[n]).toHaveProperty('spear');
    expect(ROSTER[n]).toHaveProperty('shock');
    for (let age = 1; age <= LAST_AGE; age++) {
      for (const line of Object.keys(ROSTER[n]) as UnitLine[]) {
        const id = unitForAge(n, line, age);
        if (line === 'spear' || line === 'shock') expect(id).not.toBeNull();
        if (id === null) continue;
        const unit = getUnitType(id);
        expect(unit).toMatchObject({ nation: n, line });
        expect(unit.age).toBeLessThanOrEqual(age);
      }
    }
    for (const role of ['citizen', 'merchant', 'caravan', 'scholar', 'supply', 'priest', 'scout'] as const) {
      expect(getUnitType(civilTypeId(n, role))).toMatchObject({ nation: n, role });
    }
    for (const [key, id] of Object.entries(extrasOf(n))) {
      if (isSimpleRoster(n) && ['ram','engineer','elite'].includes(key)) expect(id).toBe('');
      else expect(getUnitType(id).nation).toBe(n);
    }
    expect(getUnitType(KENNELS[n].unit).nation).toBe(n);
    expect(wondersFor(n, LAST_AGE).map(w => w.name)).toEqual(HORIZON[n].wonders);
  });

  it.each(nations)('%s starts for both sides and can train its hero and elite', n => {
    const lobby = defaultLobby(453);
    setNation(lobby, 0, n);
    setNation(lobby, 1, n);
    setStartAge(lobby, 3);
    const { players = [], seed, rules } = buildOptions(lobby);
    expect(players).toHaveLength(2);
    const world = new World(flat(480), { players, seed, rules });
    setupSkirmish(world);
    for (const p of players) {
      const capital = world.getCity(world.player(p.id).capital)!;
      expect(HORIZON[n].cities).toContain(capital.name);
      const army = world.squads.filter(s => s.owner === p.id);
      expect(army.every(s => s.type.nation === n)).toBe(true);
      expect(army.map(s => s.type.role)).toEqual(expect.arrayContaining(['citizen', 'scout']));
    }

    const sig = SIGNATURES[n];
    expect(sig.nation).toBe(n);
    expect(nationBuildingProblem(world, 0, sig.id)).toBe('');
    const base = addBuilding(world, sig.id, 0, world.player(0).capital, 175, 310);
    const hero = HERO_OF[n], elite = ELITE_OF[n];
    expect(extrasOf(n)).toMatchObject({ hero, elite: isSimpleRoster(n) ? '' : elite });
    expect(getUnitType(hero)).toMatchObject({ nation: n, name: HORIZON[n].hero, special: 'hero' });
    expect(getUnitType(elite)).toMatchObject({ nation: n, name: HORIZON[n].elite, unique: true });
    for (const [i, id] of [hero, elite].entries()) {
      const site = isSimpleRoster(n) && id === elite ? 'barracks' : EXTRA_UNITS.find(e => e.id === id)!.building;
      const b = addBuilding(world, site, 0, world.player(0).capital, 140 + i * 20, 360);
      expect(trainProblem(world, b, id)).toBe('');
    }
    expect(heroAbilityOf(hero)).toMatchObject({ nation: n, hero, name: HORIZON[n].cry });
    const squad = world.spawnSquad(0, hero, { x: 130, z: 345 }, 0);
    // Round 17: a cry that would reach nobody is refused and stays ready. Only Theodora's holds the hero alone.
    expect(castHeroAbility(world, squad)).toBe(n === 'byzantines');
    expect(castHeroAbility(world, squad)).toBe(false);
    // Fund the ability at its listed cost, including the two veteran squads on muster.
    Object.assign(world.player(0).resources, sig.power.cost);
    expect(powerProblem(world, 0, base)).toBeNull();
    applySignatureCommand(world, { kind: 'signaturePower', player: 0, building: base.id });
    expect(powerProblem(world, 0, base)).toMatch(/Ready in/);
  });
});

function bonusWorld(nation: NationId): World {
  return new World(flat(), { seed: 17, players: [{ ...FORT_PLAYERS[0]!, nation }] });
}

describe('Horizon nation bonuses', () => {
  it('awards Mexica wealth once per promotion, including the last rank', () => {
    const world = bonusWorld('mexica');
    const p = world.player(0);
    const squad = world.spawnSquad(0, ELITE_OF.mexica, { x: 100, z: 100 }, 0);
    const initial = p.resources.wealth, gathered = p.stats.gathered.wealth;
    for (let kills = 1; kills <= RANK_KILLS.at(-1)! + 1; kills++) {
      creditKill(world, squad);
      const earned = RANK_KILLS.filter(threshold => threshold <= kills).length * 10;
      expect(p.resources.wealth).toBe(initial + earned);
      expect(p.stats.gathered.wealth).toBe(gathered + earned);
    }
  });

  it.each(['mongols', 'rome'] as const)('%s receives the correct timber refund for a finished house', n => {
    const world = bonusWorld(n);
    const city = addCity(world, 0, 100, 100);
    const house = addBuilding(world, 'house', 0, city.id, 121, 100);
    const before = world.player(0).resources.timber;
    const cmd = { kind: 'deleteBuilding', player: 0, building: house.id } as const;
    applyDeleteCommand(world, cmd);
    applyDeleteCommand(world, cmd);
    expect(world.player(0).resources.timber).toBe(before + (n === 'mongols' ? BUILDINGS.house.cost.timber! : 0));
  });

  it('strengthens Byzantine buildings once, preserving damage and excluding forts', () => {
    const world = bonusWorld('byzantines');
    const city = addCity(world, 0, 100, 100);
    const market = addBuilding(world, 'market', 0, city.id, 120, 100);
    const fort = addBuilding(world, 'watch_fort', 0, city.id, 100, 120);
    market.integrity *= 0.5;
    refreshBonuses(world);
    refreshBonuses(world);
    expect(market.maxIntegrity).toBeCloseTo(BUILDINGS.market.integrity * 1.15);
    expect(market.integrity).toBeCloseTo(market.maxIntegrity * 0.5);
    expect(fort.maxIntegrity).toBe(BUILDINGS.watch_fort.integrity);
  });
});
