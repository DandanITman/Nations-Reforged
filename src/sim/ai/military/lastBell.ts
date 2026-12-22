// When the AI rings its Last Bell (play-test round 17, sim/capture/lastBell.ts), by the same lastBell command
// a player gives. Bells that bring men or slow the enemy ring as soon as the capital starts to fall; the ones
// that hurt a crowd wait for the crowd; the Great Tent leaves only when nothing else can help.

import type { NationId } from '../../../data/nations';
import { CAPTURE } from '../../../data/forts';
import { lastBellProblem } from '../../capture';
import { hallInfo, type HallInfo, newHallInfo } from '../../capture/hall';
import { bellRuns } from '../../capture/bellState';
import { hostile } from '../../cities/sides';
import { nationOf } from '../../economy/players';
import { soldiersIn } from '../../objectives/util';
import type { Command, Squad } from '../../types';
import type { World } from '../../World';
import type { Mil } from './ctx';

/** Ring at once when the capital falls in this many seconds or less; 30 is as soon as the countdown runs. */
const RING_AT: Readonly<Record<NationId, number>> = {
  japan: 30, egypt: 30, england: 30, mexica: 30, kievan_rus: 30, rome: 22, chinese: 22,
  persians: 30, haudenosaunee: 27, inca: 20, khmer: 20, byzantines: 24, mongols: 7,
};
/** These ring earlier on this many enemy men within CROWD_R of the hall. */
const CROWD: Partial<Record<NationId, number>> = { inca: 20, khmer: 20, byzantines: 20 };
const CROWD_R = 30;

/** Made on first use: these modules import each other in a circle, so nothing here may run while they load. */
let info: HallInfo | null = null;

/** True when `me` should ring now. */
export function bellMoment(world: World, me: number): boolean {
  if (lastBellProblem(world, me) !== null) return false;
  const city = world.getCity(world.player(me).capital)!;
  hallInfo(world, city, (info ??= newHallInfo()));
  // The capture bar fills beside the countdown: whichever is sooner.
  const left = Math.min(info.contested ? CAPTURE.hallCountdown : info.left, (1 - city.capture) * CAPTURE.time);
  const nation = nationOf(world, me);
  if (left <= RING_AT[nation]) return true;
  const crowd = CROWD[nation];
  if (crowd === undefined) return false;
  let men = 0;
  for (const sq of world.squads) if (sq.type.role === 'military' && hostile(world, me, sq.owner)) men += soldiersIn(sq, city.x, city.z, CROWD_R);
  return men >= crowd;
}

/** Squads sent after the Great Tent. */
const CHASERS = 4;
const CHASE_R = 140;

/** The enemy's Great Tent rolls in sight: the nearest squads go after it. */
export function chaseTent(world: World, me: number, issue: (cmd: Command) => void): void {
  for (const r of bellRuns(world)) {
    const cart = r.nation === 'mongols' ? r.men[0]!.sq : undefined;
    if (cart === undefined || cart.destroyed || !hostile(world, me, r.owner) || !world.vision.squadVisible(me, cart)) continue;
    const far = (sq: Squad): number => Math.hypot(sq.anchor.x - cart.anchor.x, sq.anchor.z - cart.anchor.z);
    const men = world.squads.filter((sq) => sq.owner === me && !sq.destroyed && !sq.retreating && sq.garrison < 0 && sq.type.role === 'military' && sq.gun === null && far(sq) < CHASE_R);
    const after = men.filter((sq) => sq.order.kind === 'attack' && sq.order.target === cart.id).length;
    if (after >= CHASERS) continue;
    men.sort((a, b) => far(a) - far(b) || a.id - b.id);
    if (men.length > 0) issue({ kind: 'attack', squadIds: men.slice(0, CHASERS).map((sq) => sq.id), target: cart.id });
  }
}

/** One think. */
export function ringLastBell(m: Mil): void {
  chaseTent(m.world, m.me, (cmd) => m.issue(cmd));
  if (bellMoment(m.world, m.me)) m.issue({ kind: 'lastBell', player: m.me, city: m.world.player(m.me).capital });
}
