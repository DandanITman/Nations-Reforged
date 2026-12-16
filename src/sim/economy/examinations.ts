// Imperial examinations select one local prefect. This office is separate from the
// player's governor, which continues to distribute idle workers among jobs.
import type { Building, Command } from '../types';
import type { World } from '../World';
import { missing, notEnough, pay } from './players';

export const EXAM_COST = { knowledge: 45 };
export const EXAM_INTERVAL = 120;
export const OFFICES = {
  agriculture: { name: 'Agronomist', effect: 'Local farms gather 20% more food.', icon: 'farm' },
  works: { name: 'Engineer', effect: 'Citizens build 25% faster in this city.', icon: 'wall' },
  treasury: { name: 'Treasurer', effect: 'Each 2 knowledge earned by local scholars also brings 1 wealth.', icon: 'market' },
} as const;
export type Office = keyof typeof OFFICES;
type Order = Extract<Command, { kind: 'examination' }>;

function staffed(world: World, hall: Building): boolean {
  return hall.workers.some(id => {
    const scholar = world.getSquad(id);
    return scholar && scholar.owner === hall.owner && !scholar.destroyed && scholar.type.role === 'scholar' &&
      scholar.job?.kind === 'gather' && scholar.job.building === hall.id;
  });
}

/** The post survives a siege but grants no benefit until the hall is staffed again. */
export function activeOffice(world: World, b: Building): Office | undefined {
  const city = world.getCity(b.city);
  if (!city?.prefect || city.ruined || city.owner !== b.owner) return;
  const hall = world.getBuilding(city.prefect.hall);
  if (hall?.state === 'done' && hall.owner === city.owner && hall.city === city.id && staffed(world, hall)) {
    return city.prefect.office;
  }
}

export function examProblem(world: World, player: number, hall: Building, office: Office): string {
  if (world.players[player]?.nation !== 'chinese' || hall.type !== 'university' || hall.owner !== player || hall.state !== 'done') {
    return 'Requires a finished Chinese Examination Hall';
  }
  const city = world.getCity(hall.city);
  if (!city || city.ruined || city.owner !== player) return 'Requires an active city';
  if (!Object.hasOwn(OFFICES, office)) return 'Choose an office';
  if (!staffed(world, hall)) return 'Assign a scholar to this hall';
  if (city.prefect) {
    if (city.prefect.office === office && city.prefect.hall === hall.id) return 'Already appointed';
    const wait = Math.ceil(city.prefect.changeAt - world.time);
    if (wait > 0) return `Next examination in ${wait}s`;
  }
  const short = missing(world.player(player), EXAM_COST);
  return short ? notEnough(short) : '';
}

export function holdExamination(world: World, order: Order): string {
  const hall = world.getBuilding(order.building);
  if (!hall) return 'No Examination Hall';
  const why = examProblem(world, order.player, hall, order.office);
  if (why) return why;
  pay(world.player(order.player), EXAM_COST);
  world.getCity(hall.city)!.prefect = { office: order.office, hall: hall.id, changeAt: world.time + EXAM_INTERVAL };
  return '';
}
