// Apply the same queue rules to a live order and to the HUD's paused preview. Only buildings
// and the player's balance change in a preview. Bonuses and unlocks still come from the match.
import type { Command } from '../types';
import type { World } from '../World';
import { lineResearchId } from './lines';
import { missing, notEnough, refund } from './players';
import { cancelResearch, lineUpgradeSite, queueResearch, researchOffer, researchProblem } from './research';
import { econOf } from './state';
import { assignRoute, freeCityRoute, idleCaravan, marketOf, reservedCaravan } from './trade';
import { enqueue, trainProblem, unitCost, unitType } from './training';
import { TRAIN_QUEUE_MAX } from './tuning';
import { workOf } from './work';

export type ProductionQueues = Pick<World, 'buildings' | 'getBuilding' | 'player'> & {
  /** Paused orders reserve idle caravans without moving the live units. */
  dispatches?: Map<number, number>;
};

/** An idle unit awaiting dispatch while paused, or a paid order in a Market queue. */
export function pendingCaravan(queues: ProductionQueues, player: number, city: number) {
  if (queues.dispatches && [...queues.dispatches.values()].includes(city)) return 'sending';
  return reservedCaravan(queues.buildings, player, city);
}

const productionKinds = ['train', 'cancelTrain', 'setRepeat', 'research', 'cancelResearch', 'upgradeLine'] as const;
type ProductionOrder = Extract<Command, { kind: typeof productionKinds[number] }>;

export function isProductionOrder(c: Command): c is ProductionOrder {
  return productionKinds.some(kind => kind === c.kind);
}

/** Returns a refusal for the live event log. A Shift batch can succeed in part. */
export function applyProduction(world: World, c: ProductionOrder, queues: ProductionQueues = world): string {
  if (c.kind === 'upgradeLine' && typeof c.line !== 'string') return '';
  // The AI and older saves can omit the site of a line upgrade.
  const b = c.kind === 'upgradeLine' && c.building === undefined
    ? lineUpgradeSite(world, c.player, c.line, queues.buildings)
    : queues.getBuilding(c.building!);
  if (typeof b === 'string') return b;
  if (!b || b.owner !== c.player || b.state === 'razed') return '';
  const ps = queues.player(c.player);
  const st = queues === world ? econOf(world) : null;
  switch (c.kind) {
    case 'train': {
      const why = trainProblem(world, b, c.typeId, queues.buildings);
      if (why) return why;
      const type = unitType(c.typeId)!;
      if (c.tradeTo !== undefined) {
        const route = freeCityRoute(world, c.player, c.tradeTo);
        const from = route && world.getCity(route.from);
        if (type.role !== 'caravan' || c.count !== 1 || !route || !from || marketOf(world, from)?.id !== b.id)
          return 'No open route from this market';
        if (route.caravan >= 0 || pendingCaravan(queues, c.player, c.tradeTo)) return 'Caravan already assigned';
        const idle = idleCaravan(world, c.player, queues.dispatches);
        if (idle) {
          if (st) assignRoute(world, st, idle, route);
          else queues.dispatches?.set(idle.id, route.to);
          return '';
        }
      }
      const count = Number.isFinite(c.count) ? Math.max(1, Math.min(TRAIN_QUEUE_MAX, Math.floor(c.count))) : 1;
      for (let i = 0; i < count; i++) {
        if (b.queue.length >= TRAIN_QUEUE_MAX) return 'Queue is full';
        // Limited extras and scholars count earlier items in this same batch.
        const again = i > 0 ? trainProblem(world, b, c.typeId, queues.buildings) : '';
        if (again) return again;
        const short = missing(ps, unitCost(world, c.player, type, b));
        if (short !== null) return notEnough(short);
        enqueue(world, st, b, type, ps);
        if (c.tradeTo !== undefined) b.queue[b.queue.length - 1]!.tradeTo = c.tradeTo;
      }
      break;
    }
    case 'cancelTrain': {
      const item = b.queue[c.index];
      if (!item) break;
      b.queue.splice(c.index, 1);
      refund(ps, item.paid);
      if (st && c.index === 0) workOf(st, b).popWait = false;
      break;
    }
    case 'setRepeat': {
      const why = c.typeId === null ? '' : trainProblem(world, b, c.typeId, queues.buildings);
      if (why) return why;
      b.repeat = c.typeId;
      break;
    }
    case 'research':
    case 'upgradeLine': {
      const id = c.kind === 'research' ? c.tech : lineResearchId(c.line);
      const why = researchProblem(world, b, id, queues.buildings);
      if (why) return why;
      const offer = researchOffer(world, c.player, id);
      if (!offer) break;
      const short = missing(ps, offer.cost);
      if (short !== null) return notEnough(short);
      queueResearch(world, b, id, offer, ps);
      break;
    }
    case 'cancelResearch':
      cancelResearch(world, b, c.index ?? 0, ps);
      break;
  }
  return '';
}
