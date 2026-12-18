// Research effects (data/techs.ts): what each researched tech changes, as plain multipliers and
// bonuses the rest of the sim reads (Library tracks and upgrades, Temple techs, gather upgrade lines).

import { NAFT } from '../../data/egypt';
import { RANGED } from '../../data/weapons';
import { CAP_COMMERCE_BOOST } from '../../data/resources';
import { BASE_CITY_LIMIT } from '../../data/techs';
import { MILITARY_POP, COMMERCE_WEALTH } from '../../data/library';
import type { BuildingTypeId } from '../../data/buildings';
import { techBorderBonus } from '../cities/borders';
import { gearFor, neutralGear, type Gear } from '../combat/gear';
import type { PlayerState } from '../types';
import type { TechFx } from './state';
import {
  ACCURACY_BOOST,
  AGE_DISCOUNT,
  CIVIC_POP,
  COMMERCE_CARAVAN,
  DRILL_SKILL,
  DRILLED_TRAIN,
  GATHER_LINE,
  LOGISTICS_PENALTY,
  RESEARCH_SPEEDUP,
  SCHOLAR_BONUS,
  SUPPLY_RANGE,
  SUPPLY_RANGE_LOGISTICS,
  TECH_SKILL,
  UPGRADE_FX as U,
} from './tuning';

export function computeFx(ps: PlayerState): TechFx {
  const t = ps.techs;
  const has = (id: string): number => (t.includes(id) ? 1 : 0);
  const civic1 = has('civic_1');
  const civic2 = has('civic_2');
  const civic3 = has('civic_3');
  const civic4 = has('civic_4');
  const commerce = has('commerce_1') + has('commerce_2') + has('commerce_3') + has('commerce_4');
  const mil1 = has('military_1');
  const mil2 = has('military_2');
  const mil3 = has('military_3');
  const mil4 = has('military_4');
  const line = (site: 'woodcutter' | 'mine' | 'farm'): number => 1 + GATHER_LINE[site] * (has(`${site}_1`) + has(`${site}_2`) + has(`${site}_3`));
  return {
    cityLimit: BASE_CITY_LIMIT + civic1 + civic2 + civic3 + 2 * civic4,
    militaryPop: MILITARY_POP * (mil1 + mil2 + mil3 + mil4),
    commercePerMinute: COMMERCE_WEALTH * (commerce - has('commerce_1')),
    popPerCity: CIVIC_POP * (civic1 + civic3) + 5 * (civic2 + civic4) + U.sanitation * has('sanitation'),
    // Play-test round 13: TechDef.borderBonus (Administration and Nation State +10 m, Theocracy +15 m).
    radiusBonus: techBorderBonus(t),
    capMul: 1 + CAP_COMMERCE_BOOST * commerce,
    caravanMul: 1 + COMMERCE_CARAVAN * (has('commerce_1') + has('commerce_3')) + U.guilds * has('guilds'),
    researchMul: 1 - RESEARCH_SPEEDUP * (has('science_1') + has('science_3')),
    ageCostMul: 1 - AGE_DISCOUNT * (has('science_3') + has('science_4')),
    scholarMul: 1 + SCHOLAR_BONUS * (has('science_2') + has('science_4')),
    trainMul: (mil2 === 1 ? DRILLED_TRAIN : 1) * (1 - U.conscription * has('conscription')),
    supplyRange: mil3 === 1 ? SUPPLY_RANGE_LOGISTICS : SUPPLY_RANGE,
    noSupply: mil3 === 1 ? LOGISTICS_PENALTY : 1,
    // Play-test round 10b: the skill of Standing Army and Combined Arms moved to the Forge's Iron and Steel Weapons.
    skill: DRILL_SKILL * mil1 + TECH_SKILL * mil1 + U.forgeSkill * (has('iron_weapons') + has('steel_weapons')),
    accuracy: 1 + ACCURACY_BOOST * mil4 + U.ballistics * has('ballistics'),
    gear: gearOf(has, ps),
    cavalryRun: 1 + U.horseshoes * has('horseshoes'),
    gatherMul: 1 + U.wheelbarrow * has('wheelbarrow'),
    mineMul: 1 + U.shaftMining * has('shaft_mining'),
    buildMul: 1 + U.architecture * has('architecture'),
    woodLineMul: line('woodcutter'),
    mineLineMul: line('mine'),
    farmLineMul: line('farm'),
    wallMul: 1 + U.masonry * has('masonry'),
    keepMul: 1 + U.hoardings * has('hoardings'),
    cavalryTrain: 1 - U.husbandry * has('husbandry'),
    cityHeal: 1 + U.herbalMedicine * has('herbal_medicine'),
    priestSpeed: 1 + U.fervor * has('fervor'),
    priestHeal: 1 + U.illumination * has('illumination'),
    priestReach: U.benediction * has('benediction'),
    priestTrain: 1 - U.theocracy * has('theocracy'),
    relicMul: 1 + U.reliquary * has('reliquary'),
  };
}

/** The Forge tiers researched as combat gear (sim/combat/gear.ts; shared record per tech set). */
function gearOf(has: (id: string) => number, ps: PlayerState): Gear {
  const v = neutralGear();
  v.meleeKill = 1 + U.forgeKill * (has('bronze_edges') + has('iron_weapons') + has('steel_weapons'));
  v.footArmor = U.footArmor * (has('padded_coats') + has('mail') + has('plate'));
  v.horseArmor = U.barding * has('barding');
  if (has('couched_lances') === 1) v.lanceKill = U.couchedLance;
  v.gunBrace = U.plugBayonet * has('plug_bayonets');
  v.bowRange = U.fletching * has('fletching');
  v.bowPierce = U.bodkin * has('bodkin_points');
  v.gunReload = 1 - U.gunReload * (has('paper_cartridges') + has('flintlocks'));
  v.gunAccuracy = 1 + U.flintlockAim * has('flintlocks');
  // Egypt's Naft Fire (round 10b, builder japan-egypt): fire pots reach NAFT.range.
  v.potRange = (NAFT.range - RANGED.firepot.range) * has('naft_fire');
  // City workshops supply the army while operating. Persian imports are permanent.
  v.meleeKill += (ps.legacy?.eastBlades ?? 0) + (ps.legacy?.peSteel ? .06 : 0);
  v.footArmor += ps.legacy?.eastMail ?? 0;
  if (ps.legacy?.peRiders) v.horseArmor += .04;
  if (ps.legacy?.peLearning) v.bowPierce += .08;
  return gearFor(v);
}

/** Gather multiplier of the upgrade line at a building type: woodcutter camps, mines (stone, metal and gold) and farms; 1 elsewhere. */
export function lineMulOf(fx: TechFx, type: BuildingTypeId): number {
  return type === 'woodcutter' ? fx.woodLineMul : type === 'mine' ? fx.mineLineMul : type === 'farm' ? fx.farmLineMul : 1;
}
