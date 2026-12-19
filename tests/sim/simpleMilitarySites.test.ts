import { describe, expect, it } from 'vitest';
import { LAST_AGE } from '../../src/data/ages';
import { localService } from '../../src/data/legacy';
import { DEFAULT_RULES } from '../../src/data/maps';
import { NATIONS, type NationId } from '../../src/data/nations';
import { BARRACKS_HINT } from '../../src/data/militarySites';
import { FORGE_TECHS, siteTechs } from '../../src/data/techs';
import { campSiteProblem } from '../../src/sim/camps';
import { checkPlacement, nationBuildingProblem, SQUARE_OUTSIDE } from '../../src/sim/cities/placement';
import { applyEconomyCommand } from '../../src/sim/economy/commands';
import { researchOffer, researchProblem } from '../../src/sim/economy/research';
import { castSkill } from '../../src/sim/generals';
import { World } from '../../src/sim/World';
import { skillViews } from '../../src/ui/armyText';
import { BUILD_ORDER, buildBlockReason, buildLabel, buildOrderFor } from '../../src/ui/BuildMenu';
import { buildingRole } from '../../src/ui/buildingRoleText';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

const removed = ['stable', 'siege_works', 'siege_camp'] as const;
const gear = ['horseshoes', 'barding', 'couched_lances', 'paper_cartridges', 'flintlocks', 'plug_bayonets'];
function setup(nation: NationId) {
  const players = [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!];
  const w = new World(flat(), { players, seed: 31, rules: { ...DEFAULT_RULES, lastAge: LAST_AGE } });
  const city = addCity(w, 0, 190, 190);
  rich(w, 0);
  w.player(0).age = 5;
  return { w, city };
}

describe.each(['inca', 'haudenosaunee'] as const)('%s military sites', nation => {
  it('hides the separate recruitment sites and refuses construction without spending resources', () => {
    const { w } = setup(nation);
    const ps = w.player(0), stock = { ...ps.resources };
    expect(buildOrderFor(nation)).toEqual(BUILD_ORDER.filter(type => !localService(nation, type) && type !== 'stable' && type !== 'siege_works'));
    expect(buildOrderFor(nation, SQUARE_OUTSIDE)).toEqual(nation === 'inca' ? ['farm', 'barracks'] : ['house', 'farm', 'barracks']);
    expect(buildLabel('siege_fort', nation)).toBe('Forward Fort');
    expect(buildingRole('barracks', nation)).toMatch(/siege/i);
    for (const building of removed) {
      expect(nationBuildingProblem(w, 0, building)).toBe(BARRACKS_HINT);
      expect(buildBlockReason(w, 0, ps, building)).toBe(BARRACKS_HINT);
      expect(checkPlacement(w, 0, building, 217, 190, 0).ok).toBe(false);
      applyEconomyCommand(w, { kind: 'build', player: 0, building, x: 217, z: 190, rot: 0, squadIds: [] });
      expect(w.buildings.some(b => b.type === building)).toBe(false);
    }
    expect(ps.resources).toEqual(stock);
    expect(checkPlacement(w, 0, 'barracks', 217, 190, 0).ok).toBe(true);
    expect(checkPlacement(w, 0, 'forge', 217, 190, 0).ok).toBe(true);
  });
  it('hides and rejects the Siege Camp skill even with a general, enough cash and a clear site', () => {
    const { w } = setup(nation);
    const g = w.spawnSquad(0, nation === 'inca' ? 'in_legate' : 'ha_legate', { x: 75, z: 75 }, 0);
    w.step();
    expect(campSiteProblem(w, 0, 75, 75)).toBe(BARRACKS_HINT);
    expect(skillViews(w, g).find(v => v.skill === 'siegeCamp')!.shown).toBe(false);
    expect(castSkill(w, g, 'siegeCamp')).toBe(false);
    expect(w.buildings.some(b => b.type === 'siege_camp')).toBe(false);
  });
  it('retains useful gear and blocks cavalry and gun-only research at both UI and command level', () => {
    const { w, city } = setup(nation);
    const smith = addBuilding(w, 'forge', 0, city.id, 217, 190);
    const ps = w.player(0);
    const offered = siteTechs('forge', nation, false).map(t => t.id);
    expect(offered).toEqual(FORGE_TECHS.filter(t => !gear.includes(t.id)).map(t => t.id));
    expect(offered).toEqual(expect.arrayContaining(['bronze_edges', 'fletching', 'ballistics', 'plate']));
    const stock = { ...ps.resources };
    for (const tech of gear) {
      expect(researchOffer(w, 0, tech)).toBeNull();
      expect(researchProblem(w, smith, tech)).toContain('no troops');
      applyEconomyCommand(w, { kind: 'research', player: 0, building: smith.id, tech });
    }
    expect(ps.resources).toEqual(stock);
    expect(smith.research).toBeNull();
    for (const tech of ['fletching', 'ballistics']) {
      expect(researchProblem(w, smith, tech)).toBe('');
      applyEconomyCommand(w, { kind: 'research', player: 0, building: smith.id, tech });
    }
    expect(smith.research?.id).toBe('fletching');
    expect(smith.researchQueue[0]?.id).toBe('ballistics');
    const captured = addBuilding(w, 'stable', 0, city.id, 190, 220);
    expect(siteTechs('stable', nation, false)).toHaveLength(0);
    expect(researchProblem(w, captured, 'husbandry')).toContain('no troops');
  });
  it('keeps every age attainable from the town hall alone', () => {
    const { w, city } = setup(nation);
    const hall = w.getBuilding(city.townHall)!;
    for (let age = 1; age < LAST_AGE; age++) {
      w.player(0).age = age;
      expect(researchProblem(w, hall, 'age')).toBe('');
      expect(researchOffer(w, 0, 'age')).not.toBeNull();
    }
  });
});

it('leaves regular military buildings and shared tiers available everywhere else', () => {
  for (const nation of Object.keys(NATIONS) as NationId[]) {
    if (nation === 'inca' || nation === 'haudenosaunee') continue;
    expect(buildOrderFor(nation)).toEqual(BUILD_ORDER.filter(type => !localService(nation, type)));
    expect(siteTechs('forge', nation, false)).toEqual(FORGE_TECHS);
    expect(siteTechs('stable', nation, false).map(t => t.id)).toContain('husbandry');
  }
});
