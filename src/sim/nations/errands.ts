// Who brings in the income the eastern nations' buildings earn: a customer at the shop front, a porter who
// carries goods to the hall, a trapper home with his furs. The money itself comes in every second as
// before (easternTowns.ts, projects.ts). This says who is on the way, when he arrives and what the +N shown there is
// worth: that second's rate over his whole round. The clock is the match time and the building's id, so
// nothing is saved and render (render/buildings/Errands.ts) walks the same round.
import type { Resource } from '../../data/resources';
import { forward } from '../../core/math';
import type { Building } from '../types';
import type { World } from '../World';
import { has, home } from './easternRules';
import { woodCount } from './projects';

/** Customers come to its front and go home again, a porter goes to the hall, a trapper walks round the trees near it.
 * A guest of the caravanserai comes to see a Persian attraction, a neighbour comes to sit in the garden, and the gardener
 * tends it: nothing is paid for these three (the inn charges its caravans, easternTrade.ts). */
export type ErrandKind = 'customer' | 'porter' | 'trapper' | 'guest' | 'neighbour' | 'gardener';
export interface Errand {
  kind: ErrandKind;
  /** Seconds between two arrivals. */
  every: number;
  res: Resource;
  /** What it earns in a minute now. */
  rate: (w: World, b: Building) => number;
}

const flat = (n: number) => () => n;
const furs = (limit: number) => (w: World, b: Building) => woodCount(w,b,limit);
const open = (w: World, b: Building) => !w.getCity(b.city)?.bell;
const at = (kind: ErrandKind, every: number, res: Resource, rate: Errand['rate']): Errand => ({kind,every,res,rate});

/** By the addition that earns it (Building.additions). */
const BY_ADDITION: Record<string,Errand> = {
  by_baker: at('customer',30,'food',flat(20)),
  by_tailor: at('customer',30,'wealth',flat(10)),
  by_jeweler: at('customer',30,'wealth',(w,b) => w.player(b.owner).resources.metal >= 1 ? 18 : 0),
  by_books: at('customer',30,'knowledge',flat(15)),
  by_cellar_treasury: at('porter',60,'wealth',flat(12)),
  by_industry_supply: at('porter',40,'timber',flat(18)),
  kr_guild_furrier: at('trapper',60,'wealth',furs(36)),
  kr_hetman_trader: at('porter',60,'wealth',flat(12)),
};
const TRAPLINE = at('trapper',60,'wealth',furs(24));
const FAIR = at('customer',20,'wealth',(w,b) => open(w,b) ? has(b,'kr_fair_district') ? 36 : 24 : 0);

/** Persian buildings whose attraction the inn's guests walk to. */
const SIGHTS = ['pe_garden','pe_mint','pe_stable'];
const GUEST = at('guest',45,'wealth',flat(1));
const PERSIAN = [at('gardener',0,'food',flat(1)),at('neighbour',40,'food',flat(1))];

/** The finished inn of a building's own city: without one an attraction draws nobody. */
export const innOf = (w: World, b: Building): Building | undefined =>
  w.buildings.find(i => i.type === 'market' && i.city === b.city && i.owner === b.owner && i.state === 'done');

/** The errands of a finished building of the Byzantines, the Rus or the Persians, into `out`. */
export function errandsOf(w: World, b: Building, out: Errand[]): Errand[] {
  out.length = 0;
  const nation = w.players[b.owner]?.nation;
  if (nation === 'persians') {
    const garden = b.type === 'temple' && (b.practice === 'garden' || has(b,'pe_garden'));
    if (garden) out.push(PERSIAN[0]!);
    if (garden && b.practice === 'garden') out.push(PERSIAN[1]!);
    if (SIGHTS.some(id => has(b,id))) out.push(GUEST);
    return out;
  }
  if (nation !== 'byzantines' && nation !== 'kievan_rus') return out;
  if (nation === 'kievan_rus' && b.type === 'market') out.push(FAIR);
  if (nation === 'kievan_rus' && b.practice === 'fur') out.push(TRAPLINE);
  if (b.additions) for (const id of b.additions) {
    const e = BY_ADDITION[id];
    if (e) out.push(e);
  }
  return out;
}

/** A building's own clock: somebody arrives whenever it is a whole number of rounds. */
export const errandTime = (b: Building, now: number): number => now + b.id*7;

/** Just outside the middle of a building's front. */
export function frontOf(b: Building): {x: number; z: number} {
  const f = forward(b.rot);
  return {x:b.x+f.x*(b.d/2-.4),z:b.z+f.z*(b.d/2-.4)};
}

const list: Errand[] = [];
/** Once a second for each finished building of the Byzantines and the Rus: show what the one who arrives now brought in. */
export function stepErrands(w: World, b: Building): void {
  for (const e of errandsOf(w,b,list)) {
    if (errandTime(b,Math.floor(w.time)) % e.every !== 0) continue;
    const amount = e.rate(w,b)*e.every/60;
    const to = e.kind === 'porter' ? home(w,b) : b;
    if (amount >= 1 && to) w.events.push({kind:'delivered',owner:b.owner,res:e.res,amount,...frontOf(to)},w.tick);
  }
}
