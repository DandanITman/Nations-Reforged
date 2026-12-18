import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { legacyService, serviceName, type LegacyChoice } from '../../data/legacy';
import { footX, footZ } from '../cities/geometry';
import { checkPlacement } from '../cities/placement';
import { urbanCost } from '../cities/urban';
import { squareSite } from '../cities/squareBuild';
import { placeBuilding } from '../economy/construction';
import { econOf } from '../economy/state';
import type { Building } from '../types';
import type { World } from '../World';
import { has } from './easternRules';

export function annexChoices(w: World, b: Building): LegacyChoice[] {
  const n = w.players[b.owner]?.nation;
  if (!n || b.city < 0) return [];
  const out: LegacyChoice[] = [];
  function offer(type: BuildingTypeId, description: string) {
    const def = BUILDINGS[type];
    const icon = legacyService(n!, type)!;
    const active = w.buildings.some(x => x.owner === b.owner && x.state !== 'razed' && x.type === type &&
      (x.annexOf === b.id || def.perCity === 1 && x.city === b.city));
    out.push({id: 'attach_' + type, site: type, name: serviceName(n!, type)!, icon, description:
      description + ' City crews build it nearby in 22 seconds.', cost: urbanCost(w,b.owner,type), age: def.minAge, active});
  }
  const hall = b.type === 'town_hall', house = b.type === 'house';
  if (n === 'khmer' && b.type === 'temple') {
    offer('barracks','Train royal guards, archers and infantry.');
    offer('market','Open a route for caravans.');
    offer('forge','Improve weapons and armour.');
    offer('stable','Train elephant and cavalry units.');
    offer('university','Educate scholars and generate knowledge.');
    offer('house','Room for eight extra pilgrims on top of normal housing.');
  } else if (n === 'haudenosaunee' && house) {
    if (has(b,'ha_craft')) offer('market','Bring traders to this craft wing.');
    if (has(b,'ha_elders')) offer('university','Train scholars with the elders.');
  } else if (n === 'inca' && b.type === 'temple') offer('university','Train scholars at the Sun School.');
  else if (n === 'mexica') {
    if (hall) offer('market','Open trade routes and redeem prestige for tribute.');
    if (b.type === 'barracks' && has(b,'mx_eagle')) offer('stable','Train mobile outriders.');
  } else if (n === 'kievan_rus') {
    if (b.type === 'gate' || hall) offer('market','Welcome foreign traders. Ringing the bell closes the fair.');
    if (hall) offer('forge','Settle a guild and research equipment.');
  } else if (n === 'byzantines') {
    if (house) offer('market','Connect these shops to trade routes.');
    if (hall) offer('forge','Choose an industry and research equipment.');
  } else if (n === 'chinese') {
    if (house) offer('temple','House six more people and train priests.');
    if (hall) offer('forge','Equip the army and manufacture arms.');
  }
  return out;
}

/** Four axial courts face the sanctuary. Further courts turn in along the sides
 * of earlier courts. Leave one walkable gallery between the facing pads. */
function templeSite(w: World, temple: Building, type: BuildingTypeId) {
  const def = BUILDINGS[type];
  const courts = w.buildings.filter(b => b.annexOf === temple.id && b.owner === temple.owner && b.state !== 'razed');
  for (const host of [temple,...courts]) {
    const turns = host === temple ? [1,-1,2,0] : [1,-1,2];
    for (const gap of [2.65,3.6,4.5]) for (const turn of turns) {
      const dir = host.rot + turn*Math.PI/2;
      const edge = (turn % 2 ? host.w : host.d) / 2;
      const reach = edge + gap + def.d/2;
      const x = footX(host.x,dir,0,reach), z = footZ(host.z,dir,0,reach);
      if (Math.hypot(x-temple.x,z-temple.z) > 24 || w.territory.cityAt(x,z) !== temple.city) continue;
      if (!w.map.nav.isWalkable(footX(host.x,dir,0,edge+gap/2),footZ(host.z,dir,0,edge+gap/2))) continue;
      const rot = dir + Math.PI;
      if (checkPlacement(w,temple.owner,type,x,z,rot,undefined,temple.city).ok) return {x,z,rot};
    }
  }
  return 'No room for a connected courtyard. Clear ground beside the temple or its courtyards.';
}

export function annexSite(w: World, b: Building, type: BuildingTypeId) {
  if (w.players[b.owner]?.nation === 'kievan_rus' && b.type === 'town_hall') return squareSite(w,b.owner,b.city,type);
  if (w.players[b.owner]?.nation === 'khmer' && b.type === 'temple') return templeSite(w,b,type);
  // Try the cardinal axes first, then diagonals, then infill as space runs out.
  const rot = b.rot;
  const city = w.getCity(b.city);
  const start = b.type === 'gate' && city ? Math.atan2(b.z-city.z,b.x-city.x) : -rot;
  for (const r of [14,18,23,29,36,44,52,62]) {
    const count = r < 25 ? 16 : 32;
    for (let j = 0; j < count; j++) {
      const angle = start + (j % 4) * Math.PI / 2 + Math.floor(j/4) * 2 * Math.PI / count;
      const x = b.x + r*Math.cos(angle), z = b.z + r*Math.sin(angle);
      if (w.territory.cityAt(x,z) !== b.city) continue;
      if (checkPlacement(w,b.owner,type,x,z,rot,undefined,b.city).ok) return {x,z,rot};
    }
  }
  return 'No room for this building nearby. Check city limits and clear some land.';
}
export function startAnnex(w: World, b: Building, c: LegacyChoice, at: {x:number;z:number;rot:number}) {
  const child = placeBuilding(w,b.owner,c.site!,at.x,at.z,at.rot,b.city,false);
  child.annexOf = b.id;
  child.municipal ??= 'annex';
  econOf(w).sitePaid.set(child.id,{...c.cost});
  w.events.push({kind:'buildingPlaced', building:child.id, owner:b.owner}, w.tick);
}
