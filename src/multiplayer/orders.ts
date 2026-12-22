import { ABILITIES } from '../data/abilities';
import { BUILDINGS } from '../data/buildings';
import { PIECE_UPGRADES } from '../data/castle';
import { LAYOUTS } from '../data/forts';
import { THIEF_PRIZES } from '../data/objectives';
import { RESOURCES } from '../data/resources';
import { getTrap } from '../data/traps';
import { UNIT_TYPES } from '../data/units';
import { CHARTERS } from '../sim/cities/urban';
import { hostile } from '../sim/cities/sides';
import { OFFICES } from '../sim/economy/examinations';
import type { ArmyOrder, Command } from '../sim/types';
import type { World } from '../sim/World';

// A peer sends untrusted JSON. Check its entire shape before it can enter World.pending.
// Keep this list exhaustive so new game commands require an explicit network policy.
type Check = (value: unknown) => boolean;
type Fields = Record<string, Check>;
const optional = (f: Check): Check => x => x === undefined || f(x);
const nullable = (f: Check): Check => x => x === null || f(x);
const one = (...choices: string[]): Check => x => typeof x === 'string' && choices.includes(x);
const key = (obj: object): Check => x => typeof x === 'string' && Object.hasOwn(obj, x);
const flag: Check = x => typeof x === 'boolean';
const yes = optional(x => x === true);
const id: Check = x => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < 0x7fffffff;
const ref: Check = x => x === -1 || id(x);
const coord: Check = x => typeof x === 'number' && Math.abs(x) <= 2048;
const radius: Check = x => typeof x === 'number' && x > 0 && x <= 1024;
const name: Check = x => typeof x === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(x) && !(x in Object.prototype);
const count: Check = x => typeof x === 'number' && id(x) && x > 0 && x <= 100;
const list = (test: Check, max: number, min = 0): Check =>
  x => Array.isArray(x) && x.length >= min && x.length <= max && x.every(test);
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
function fields(schema: Fields, x: unknown): boolean {
  return object(x) && Object.keys(x).every(k => k === 'kind' || Object.hasOwn(schema, k))
    && Object.entries(schema).every(([k, f]) => f(x[k]));
}
const location = { x: coord, z: coord };
const point: Check = p => fields(location, p);
const points = list(point, 128, 2);
const region = { ...location, r: radius };
const armyOrders: Record<ArmyOrder['kind'], Fields> = {
  none: {}, attackRegion: region, defendRegion: { region: id }, conquer: { city: id },
  chainConquest: { cities: list(id, 100, 1) }, captureObjective: location, siege: { city: id },
  holdArea: region, defendCity: { city: id }, digIn: { ...location, facing: coord },
  frontLine: { points, push: flag }, patrol: { points }, raid: { region: id }, escort: { squad: id },
  retreat: {}, autoScout: {},
};
function matches(schemas: Record<string, Fields>, x: unknown): boolean {
  return object(x) && typeof x.kind === 'string' && Object.hasOwn(schemas, x.kind) && fields(schemas[x.kind]!, x);
}
const order: Check = x => matches(armyOrders, x);
const squads = { squadIds: list(id, 512, 1) };
const p = { player: id };
const city = { ...p, city: id };
const building = { ...p, building: id };
const unit = { ...p, ...squads };
const army = { ...p, army: id };
const move = { ...squads, target: point, facing: nullable(coord), frontage: nullable(coord), queue: yes };
const attack = { ...squads, target: id, queue: yes };
const skill = one('rally','inspire','forcedMarch','siegeCamp','nagashino');
const typeId = one(...UNIT_TYPES.map(t => t.id));
const commands: Record<Command['kind'], Fields> = {
  move, attackMove: move, stop: squads, attack, attackBuilding: attack,
  setFormation: { ...squads, formation: one('tight', 'loose') },
  setStance: { ...squads, stance: one('aggressive','defensive','standGround','holdFire','skirmish') },
  build: { ...p, squadIds: list(id,512), building: key(BUILDINGS), ...location, rot: coord, variant: optional(name), autoCity: optional(id), queue: yes },
  work: { ...building, ...squads, queue: yes }, train: { ...building, typeId, count, tradeTo: optional(ref) },
  cancelTrain: { ...building, index: id }, setRepeat: { ...building, typeId: nullable(typeId) },
  research: { ...building, tech: name }, cancelResearch: { ...building, index: optional(id) },
  autoFarms: city, setRally: { ...building, ...location },
  upgradeLine: { ...p, building: optional(id), line: one('spear','shock','archers','gunpowder','lightCav','heavyCav','siege','artillery','support') },
  setGovernor: { ...p, focus: one('boom','military','balanced','custom','off'),
    weights: nullable(v => object(v) && Object.keys(v).length === RESOURCES.length && RESOURCES.every(r => coord(v[r]))) },
  cancelSite: building, marketTrade: { ...building, resource: one('food','timber','stone','metal'), sell: flag, lots: count },
  fortify: { ...city, layout: key(LAYOUTS) }, upgradeWalls: city,
  improveDistrict: { ...building, charter: optional(key(CHARTERS)), sich: yes, timed: yes },
  borderWall: { ...p, from: id, to: id },
  greatWall: { ...p, route: points, auto: optional(flag), turns: optional(x => typeof x === 'number' && Number.isInteger(x) && Math.abs(x) <= 12) },
  examination: { ...building, office: key(OFFICES) },
  greatWallPolicy: { ...p, policy: one('fund','hold','local','all','rebuild','left','right') },
  placeTrap: { ...p, ...location, trap: v => typeof v === 'string' && !!getTrap(v), host: ref },
  rearmTrap: { ...p, trap: id }, rebuild: city, setDrawbridge: { ...building, raised: flag },
  digDitch: city, floodMoat: city, upgradePiece: { ...building, upgrade: key(PIECE_UPGRADES) },
  createArmy: unit, disbandArmy: army, armyAdd: { ...army, ...squads }, armyRemove: unit, retreat: unit,
  armyOrder: { ...army, order }, attackArea: { ...unit, ...region }, sendAllArmies: { ...p, order },
  armySettings: { ...army, playerWide: yes, doctrine: nullable(one('bold','methodical','raider')), reinforce: nullable(flag),
    autoSkills: nullable(v => object(v) && Object.entries(v).every(([k,val]) => skill(k) && flag(val))) },
  generalSkill: { ...p, squad: id, skill }, heroAbility: { ...p, squad: id }, buyGuards: city,
  digIn: { ...squads, facing: nullable(coord) }, disarmTrap: { ...squads, trap: id },
  ringBell: { ...city, on: flag }, bribe: { ...p, objective: id }, moveCamp: { ...city, seasonal: flag },
  freeCity: { ...p, objective: id, policy: one('embassy','develop','protect','liberate') },
  exploreRuin: { ...squads, objective: id }, pickRelic: { ...squads, relic: id }, houseRelic: { ...squads, building: ref },
  hireMercenaries: { ...p, objective: id }, thieves: { ...p, objective: id, choice: one(...THIEF_PRIZES, 'pay') }, attackFieldwork: { ...squads, fieldwork: id },
  workRare: { ...unit, site: id }, setAutoScout: { ...squads, on: flag }, manWall: { ...squads, building: id },
  tradition: { ...building, choice: name },
  districtProject: { ...building, project: name, target: optional(point) }, signaturePower: building,
  lastBell: city,
  mexicaLevy: { ...building, eligible: x => id(x) && Number(x) >= 2 },
  ability: { ...unit, playerWide: yes, ability: one(...ABILITIES.map(a => a.id)), mode: one('use','on','off','auto','manual') },
  deleteBuilding: building, deleteSquads: unit,
};

export function allowedOrder(world: World, seat: number, raw: unknown): raw is Command {
  if (!world.players[seat]?.isHuman || world.player(seat).defeated || world.outcome || !matches(commands, raw)) return false;
  const c = raw as Command;
  if ('player' in c && c.player !== seat) return false;
  if ('squadIds' in c && c.squadIds.some(n => world.getSquad(n)?.owner !== seat)) return false;
  if ('squad' in c && world.getSquad(c.squad)?.owner !== seat) return false;
  if ('army' in c && world.getArmy(c.army)?.owner !== seat) return false;
  if (c.kind === 'ability' && c.playerWide && c.mode !== 'auto' && c.mode !== 'manual') return false;
  if (c.kind === 'attack') {
    const target = world.getSquad(c.target);
    return !!target && hostile(world,seat,target.owner) && world.vision.squadVisible(seat,target);
  }
  if (c.kind === 'attackBuilding') {
    const target = world.getBuilding(c.target);
    return !!target && hostile(world,seat,target.owner) && world.vision.buildingSeen(seat,target);
  }
  // Economy, city and construction handlers also check ownership, placement and costs when applied.
  return true;
}
