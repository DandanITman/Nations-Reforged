import { PROJECTS, type LocalProject } from '../../data/districts';
import { getUnitType } from '../../data/units';
import { healSquad } from '../combat/health';
import { missing, pay, refreshPlayer, refund } from '../economy/players';
import { econOf } from '../economy/state';
import { spawnTrained } from '../economy/training';
import { standingNear, treesOf } from '../economy/trees';
import type { Building, Command } from '../types';
import type { World } from '../World';

export function projectsFor(world: World, b: Building): LocalProject[] {
  return PROJECTS[world.players[b.owner]?.nation]?.[b.type] ?? [];
}

export function projectProblem(world: World, b: Building, project: LocalProject): string {
  if (b.state !== 'done' || (b.city >= 0 && world.getCity(b.city)?.owner !== b.owner)) return 'Requires a finished building in your city';
  const ps = world.player(b.owner);
  if ((b.practiceUntil ?? 0) > world.time) return 'Active for ' + Math.ceil(b.practiceUntil! - world.time) + ' s';
  if (project.id === 'sow' && (b.gardenSections ?? 1)>=3) return 'All three sections planted';
  if (project.id === 'distribute' && !b.reserve && !b.practice) return 'No harvest stored';
  if (b.practice === project.id && project.id !== 'paper' && project.id !== 'kiln') return 'Active';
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
  const why = projectProblem(world,b,p);
  if (why) {
    world.events.push({kind:'refused',owner:c.player,reason:why},world.tick);
    return;
  }
  const ps = world.player(c.player);
  pay(ps,p.cost);
  if (p.prestige) ps.prestige = (ps.prestige ?? 0) - p.prestige;
  b.practice = b.practice === p.id || p.id === 'logging' || p.id === 'distribute' ? undefined : p.id;
  b.practiceUntil = p.duration ? world.time + p.duration : undefined;
  switch (p.id) {
    case 'sow': b.gardenSections = Math.min(3,(b.gardenSections ?? 1)+1); b.practice = undefined; break;
    case 'distribute': refund(ps,{food:b.reserve ?? 0}); b.reserve = 0; break;
    case 'extension': case 'garden': refreshPlayer(world,c.player); break;
    case 'jaguar': spawnTrained(world,econOf(world),b,getUnitType('mx_elite')); break;
    case 'festival': refund(ps,{food:150,knowledge:60}); break;
    case 'tribute': refund(ps,{wealth:100}); break;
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
    if (b.practice === 'rice') food *= 1.15;
  }
  if (n === 'inca') {
    if (program(world,b.owner,'mita',b.city)) food *= .75;
    const store = program(world,b.owner,'stock',b.city);
    if (store) {
      const saved = Math.min(300-(store.reserve ?? 0), food * .2);
      store.reserve = (store.reserve ?? 0) + saved;
      food -= saved;
    }
  }
  return food;
}

export function woodCount(world: World, b: Building, limit = 24): number {
  return Math.min(limit, standingNear(world, b.x, b.z, 40));
}

// Tick once per simulation second. Only regrowing trees are advanced, leaving the ordinary
// canopy, occupancy checks and the renderer's tree change log in charge of the actual growth.
export function stepProjects(world: World, dt: number): void {
  if (Math.floor(world.time) === Math.floor(world.time-dt)) return;
  for (const b of world.buildings) {
    if (b.state !== 'done' || b.owner < 0 || !world.players[b.owner]) continue;
    if (b.practiceUntil !== undefined && b.practiceUntil <= world.time) {
      b.practice = undefined;
      b.practiceUntil = undefined;
    }
    const n = world.players[b.owner]!.nation;
    if (b.gardenSections && b.gardenSections < 3 && n === 'haudenosaunee' && !world.players[b.owner]!.isHuman && world.player(b.owner).resources.timber >= (b.gardenSections === 1 ? 60 : 110) && b.workers.length >= 2*b.gardenSections) {
      applyProject(world,{kind:'districtProject',player:b.owner,building:b.id,project:'sow'});
    }
    if (n === 'haudenosaunee' && b.type === 'woodcutter' && (b.practice === 'regrow' || program(world,b.owner,'renew'))) {
      const ts = treesOf(world);
      for (const i of ts.pending) {
        const t = world.map.trees[i]!;
        if ((t.x-b.x)**2 + (t.z-b.z)**2 <= 1600) ts.due[i] = Math.max(world.time,ts.due[i]! - 4);
      }
    }
    if (!b.practice || !projectsFor(world,b).some(p=>p.id===b.practice)) continue;
    const ps = world.player(b.owner);
    switch (b.practice) {
      case 'fur': ps.resources.wealth += woodCount(world,b) / 60; break;
      case 'paths': ps.resources.wealth += world.buildings.filter(m=>m.owner===b.owner && m.type==='market' && m.state==='done').length * 40/60; break;
      case 'herbs':
        if (woodCount(world,b,4) >= 4) for (const sq of world.squads) {
          if (sq.owner===b.owner && !sq.destroyed && !sq.engaged && sq.hurt>0 && Math.hypot(sq.anchor.x-b.x,sq.anchor.z-b.z)<35) healSquad(sq,2);
        }
        break;
      case 'kiln':
        if (ps.resources.stone >= .25) { ps.resources.stone -= .25; ps.resources.wealth += .6; }
        break;
      case 'paper':
        if (ps.resources.timber >= 1/3) { ps.resources.timber -= 1/3; ps.resources.knowledge += .5; }
        break;
    }
  }
}
