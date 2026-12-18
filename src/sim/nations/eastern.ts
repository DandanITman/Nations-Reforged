import type { LegacyChoice } from '../../data/legacy';
import type { World } from '../World';
import type { Building } from '../types';
import { applyResearch } from '../economy/research';
import { econOf } from '../economy/state';
import { amount, has, ready, stock } from './easternRules';
import { applyManufacture, manufactureChoices, manufactureInfo, manufactureProblem, stepManufacture } from './easternManufacture';
import { applyTrade, stepGuests, stepInn, tradeChoices, tradeInfo, tradeProblem } from './easternTrade';
import { applyTown, releaseBands, stepTown, townChoices, townInfo, townProblem } from './easternTowns';
import { applyWagon, breed, stepWagons, wagonChoices, wagonInfo, wagonProblem } from './easternWagons';
export { easternPopulation, easternTradeMul, easternTrainMul, easternEnqueued } from './easternRules';
export { easternDelivery } from './easternTrade';

export function easternChoices(w: World, b: Building): LegacyChoice[] {
  switch (w.players[b.owner]?.nation) {
    case 'mongols': return wagonChoices(w,b);
    case 'chinese': return manufactureChoices(w,b);
    case 'persians': return tradeChoices(w,b);
    case 'byzantines':
    case 'kievan_rus': return townChoices(w,b);
    default: return [];
  }
}
export function easternProblem(w: World, b: Building, c: LegacyChoice): string {
  if (c.active) return 'Already active';
  if (!ready(w,b)) return 'Requires a completed building under your control';
  switch (w.players[b.owner]?.nation) {
    case 'mongols': return wagonProblem(w,b,c.id);
    case 'chinese': return manufactureProblem(w,b,c.id);
    case 'persians': return tradeProblem(w,b,c.id);
    case 'byzantines':
    case 'kievan_rus': return townProblem(w,b,c.id);
    default: return '';
  }
}
export function applyEastern(w: World, b: Building, c: LegacyChoice): void {
  switch (w.players[b.owner]?.nation) {
    case 'mongols': return applyWagon(w,b,c.id);
    case 'chinese': return applyManufacture(w,b,c.id);
    case 'persians': return applyTrade(w,b,c.id);
    case 'byzantines':
    case 'kievan_rus': return applyTown(w,b,c.id);
  }
}
export function easternInfo(w: World, b: Building): string {
  switch (w.players[b.owner]?.nation) {
    case 'mongols': return wagonInfo(w,b);
    case 'chinese': return manufactureInfo(w,b);
    case 'persians': return tradeInfo(w,b);
    case 'byzantines':
    case 'kievan_rus': return townInfo(w,b);
    default: return '';
  }
}

/** Several towns can specialise, but identical equipment never stacks.
 * Reapply stock gear to living squads when supply starts or ends. */
function updateGear(w: World, owner: number, blades: number, mail: number) {
  const p = w.player(owner);
  if (amount(p,'eastBlades') === blades && amount(p,'eastMail') === mail) return;
  stock(p).eastBlades = blades;
  stock(p).eastMail = mail;
  applyResearch(w,econOf(w),owner);
}
export function stepEastern(w: World, dt: number): void {
  stepWagons(w,dt);
  if (Math.floor(w.time) === Math.floor(w.time-dt)) return;
  releaseBands(w);
  stepGuests(w);
  const blades: number[] = [], mail: number[] = [];
  for (const b of w.buildings) {
    if (!ready(w,b)) continue;
    const p = b.owner;
    switch (w.players[p]?.nation) {
      case 'byzantines':
      case 'kievan_rus':
        stepTown(w,b);
        if (has(b,'by_industry_weapons')) blades[p] = .06;
        if (has(b,'kr_guild_smith')) blades[p] = .05;
        if (has(b,'by_industry_armour') || has(b,'kr_guild_armorer')) mail[p] = .04;
        break;
      case 'chinese':
        stepManufacture(w,b);
        if (amount(b,'cnWeapons') > w.time) blades[p] = .05;
        break;
      case 'mongols': if (b.type === 'stable' || b.type === 'farm') breed(w,b); break;
      case 'persians': if (b.type === 'market') stepInn(w,b); break;
    }
  }
  for (const p of w.playerStates) updateGear(w,p.id,blades[p.id] ?? 0,mail[p.id] ?? 0);
}
