import { PLANT_FOREST, PROJECTS, type LocalProject } from '../../data/districts';
import { getUnitType } from '../../data/units';
import { missing, pay, refreshPlayer, refund } from '../economy/players';
import { econOf } from '../economy/state';
import { spawnTrained } from '../economy/training';
import { plantTrees, standingNear } from '../economy/trees';
import type { Building, Command, PlayerState } from '../types';
import type { World } from '../World';
import { amount, stock } from './easternRules';
import { redistribute, tend } from './western';
import { FOREST_GROWTH, forestPlan } from './woodland';
import { cityElephant, raiseElephant } from './workElephant';

export function projectsFor(world: World, b: Building): LocalProject[] {
  // A treeless start must be able to establish its first lodge.
  if (b.type === 'town_hall' && world.players[b.owner]?.nation === 'haudenosaunee') return [PLANT_FOREST];
  return PROJECTS[world.players[b.owner]?.nation]?.[b.type] ?? [];
}

export function projectProblem(world: World, b: Building, project: LocalProject, ps: PlayerState = world.player(b.owner)): string {
  if (b.state !== 'done' || (b.city >= 0 && world.getCity(b.city)?.owner !== b.owner)) return 'Requires a finished building in your city';
  if (b.project) return 'Upgrade in progress';
  if (project.id==='festival' && !b.additions?.includes('mx_stage2')) return 'Build the second tier of the Great Pyramid';
  if (project.id === 'logging' && !b.practice) return 'Already cutting timber';
  if (project.id === PLANT_FOREST.id && (b.plantReadyAt ?? 0) > world.time) return 'Forest growing';
  if ((b.practiceUntil ?? 0) > world.time) return 'Active for ' + Math.ceil(b.practiceUntil! - world.time) + ' s';
  if (project.id === 'sow' && (b.gardenSections ?? 1)>=3) return 'All three sections planted';
  if (project.id === 'distribute' && !b.reserve && !b.practice) return 'No harvest stored';
  if (b.practice === project.id) return 'Active';
  // Nothing to buy before the city's free one has come.
  if (project.id === 'kh_elephant' && (cityElephant(world, b.owner, b.city) || world.getCity(b.city)?.elephantFor !== b.owner)) return 'This city has its work elephant';
  if ((ps.prestige ?? 0) < (project.prestige ?? 0)) return 'Earn prestige through squad promotions';
  if (project.id === 'jaguar' && ps.pop + getUnitType('mx_elite').pop > ps.popCap) return 'Build more houses';
  const short = missing(ps,project.cost);
  return short ? 'Need more ' + short : '';
}

export function applyProject(world: World, c: Extract<Command,{kind:'districtProject'}>): void {
  const b = world.getBuilding(c.building);
  if (!b || b.owner !== c.player) return;
  const p = projectsFor(world,b).find(action => action.id === c.project);
  if (!p) return;
  const refuse = (reason: string) => { world.events.push({kind:'refused',owner:c.player,reason},world.tick); };
  const why = projectProblem(world,b,p);
  if (why) return refuse(why);
  const ps = world.player(c.player);
  if (p.id === PLANT_FOREST.id) {
    const trees = forestPlan(world, c.player, c.target);
    if (typeof trees === 'string') return refuse(trees);
    pay(ps, p.cost);
    plantTrees(world, trees, FOREST_GROWTH);
    b.plantReadyAt = world.time + FOREST_GROWTH;
    return;
  }
  pay(ps,p.cost);
  if (p.prestige) ps.prestige = (ps.prestige ?? 0) - p.prestige;
  if (p.buildTime) {
    b.project = { id: p.id, progress: 0, time: p.buildTime };
    return;
  }
  b.practice = b.practice === p.id || p.id === 'logging' || p.id === 'distribute' ? undefined : p.id;
  b.practiceUntil = p.duration ? world.time + p.duration : undefined;
  switch (p.id) {
    case 'distribute': redistribute(world,b); break;
    case 'garden': refreshPlayer(world,c.player); break;
    case 'jaguar': spawnTrained(world,econOf(world),b,getUnitType('mx_elite')); break;
    case 'festival': refund(ps,{food:150,knowledge:60}); break;
    case 'tribute': refund(ps,{wealth:100}); break;
  }
}

/** Called in the existing finished-building loop so upgrades progress at simulation speed. */
export function stepProject(world: World, b: Building, dt: number): void {
  const project = b.project!;
  project.progress += dt;
  if (project.progress + 1e-7 < project.time) return;
  delete b.project;
  if (project.id === 'kh_elephant') {
    const city = world.getCity(b.city);
    if (city?.owner === b.owner) raiseElephant(world, city);
  } else if (project.id === 'sow') {
    b.gardenSections = Math.min(3, (b.gardenSections ?? 1) + 1);
  } else {
    b.practice = project.id;
    if (project.id === 'extension') refreshPlayer(world, b.owner);
  }
}

/** Active programs live on the host. Losing, demolishing or disabling it stops the bonus. */
export function program(world: World, owner: number, id: string, city?: number): Building | undefined {
  return world.buildings.find(b => b.owner === owner && b.practice === id && b.state === 'done' &&
    (city === undefined || b.city === city) && (b.practiceUntil === undefined || b.practiceUntil > world.time));
}

export function harvest(world: World, b: Building, food: number): number {
  const n = world.players[b.owner]?.nation;
  if (n === 'haudenosaunee' && program(world,b.owner,'plenty')) return food * 1.3;
  if (n === 'khmer') {
    const temple = program(world,b.owner,'estate',b.city);
    if (temple && Math.hypot(temple.x-b.x,temple.z-b.z)<=55) food *= 1.25;
    const granary = world.buildings.find(x => x.owner===b.owner && x.city===b.city && x.state==='done' && x.additions?.includes('kh_grain'));
    if (granary) food *= 1.15;
    if (b.practice === 'rice') food *= 1.15;
    // What the granaries gave: their carriers show it (western.ts).
    if (granary) stock(granary).rice = amount(granary,'rice') + food - food/1.15;
  }
  if (n === 'inca') {
    if (program(world,b.owner,'mita',b.city)) food *= .75;
    const store = program(world,b.owner,'stock',b.city);
    if (store) {
      const extra = world.buildings.filter(x => x.owner===b.owner && x.city===b.city && x.state==='done' && x.additions?.includes('in_expand')).length;
      const saved = Math.max(0,Math.min(300+100*extra-(store.reserve ?? 0), food * .2));
      store.reserve = (store.reserve ?? 0) + saved;
      food -= saved;
    }
  }
  return food;
}

export function woodCount(world: World, b: Building, limit = 24): number {
  return Math.min(limit, standingNear(world, b.x, b.z, 40));
}

// Once per simulation second for decisions, income and healing.
export function stepProjects(world: World, dt: number): void {
  if (Math.floor(world.time) === Math.floor(world.time-dt)) return;
  for (const b of world.buildings) {
    if (b.state !== 'done' || b.owner < 0 || !world.players[b.owner]) continue;
    if (b.practiceUntil !== undefined && b.practiceUntil <= world.time) {
      b.practice = undefined;
      b.practiceUntil = undefined;
    }
    const n = world.players[b.owner]!.nation;
    if (!b.project && b.gardenSections && b.gardenSections < 3 && n === 'haudenosaunee' && !world.players[b.owner]!.isHuman && world.player(b.owner).resources.timber >= (b.gardenSections === 1 ? 60 : 110) && b.workers.length >= 2*b.gardenSections) {
      applyProject(world,{kind:'districtProject',player:b.owner,building:b.id,project:'sow'});
    }
    // A Khmer AI replaces a lost work elephant once it has food to spare.
    if (n === 'khmer' && b.type === 'town_hall' && !world.players[b.owner]!.isHuman && !world.players[b.owner]!.neutral && world.player(b.owner).resources.food >= 200) {
      const raise = projectsFor(world, b)[0]!;
      if (!projectProblem(world, b, raise)) applyProject(world, {kind:'districtProject',player:b.owner,building:b.id,project:raise.id});
    }
    if (b.plantReadyAt !== undefined && b.plantReadyAt <= world.time) delete b.plantReadyAt;
    if (!b.practice || !projectsFor(world,b).some(p=>p.id===b.practice)) continue;
    const ps = world.player(b.owner);
    switch (b.practice) {
      case 'fur': ps.resources.wealth += woodCount(world,b) / 60; break;
      case 'paths': ps.resources.wealth += world.buildings.filter(m=>m.owner===b.owner && m.type==='market' && m.state==='done').length * 40/60; break;
      case 'renew':
        for (const lodge of world.buildings) {
          if (lodge.owner === b.owner && lodge.state === 'done' && lodge.type === 'woodcutter' &&
              lodge.workers.length && standingNear(world, lodge.x, lodge.z, 25) >= 8) ps.resources.wealth += 30 / 60;
        }
        break;
      case 'herbs':
        if (woodCount(world,b,4) >= 4) for (const sq of world.squads) {
          if (sq.owner===b.owner && !sq.destroyed && !sq.engaged && sq.hurt>0 && Math.hypot(sq.anchor.x-b.x,sq.anchor.z-b.z)<35) tend(world,sq,2);
        }
        break;
    }
  }
}
