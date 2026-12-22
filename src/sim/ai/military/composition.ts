// Army composition (docs/TECH.md section 25.5): a recipe per age (spears against cavalry, shock,
// ranged, cavalry, siege from the Classical age, guns from the Gunpowder age), shaped by the nation's
// style and the lines it loves (data/ai.ts) and by the enemy units the AI has seen (more spears against
// cavalry, more ranged against slow infantry, more riders against ranged). wantLines lists the lines furthest below their share
// first; lines the player cannot train yet are left out.

import { PLAN_LINE } from '../../../data/ai';
import { getUnitType, type UnitLine } from '../../../data/units';
import { isSimpleRoster, trainingLines } from '../../../data/roster';
import type { Mil } from './ctx';
import { ALL_LINES, canBreach, wealthTight } from './forces';

type Recipe = Partial<Record<UnitLine, number>>;

/** Share of soldiers per line by age (index = age; ages past the table use its last row). */
const RECIPE: readonly Recipe[] = [
  {},
  { spear: 0.35, shock: 0.35, archers: 0.3, lightCav: 0.15 },
  { spear: 0.25, shock: 0.27, archers: 0.25, lightCav: 0.15, heavyCav: 0.1, siege: 0.06 },
  { spear: 0.2, shock: 0.25, archers: 0.2, lightCav: 0.1, heavyCav: 0.15, siege: 0.1 },
  { spear: 0.14, shock: 0.15, archers: 0.08, gunpowder: 0.22, lightCav: 0.1, heavyCav: 0.13, siege: 0.08, artillery: 0.08 },
  { spear: 0.1, shock: 0.15, archers: 0.05, gunpowder: 0.27, lightCav: 0.1, heavyCav: 0.13, siege: 0.08, artillery: 0.1 },
];

/** Personality factors (GDD 5, TECH 25.3). */
const STYLE: Record<'raider' | 'builder' | 'trader' | 'legion', Recipe> = {
  raider: { heavyCav: 1.15, spear: 0.85 },
  builder: { archers: 1.25, lightCav: 1.2, heavyCav: 1.25 },
  trader: { archers: 1.4, siege: 1.4, spear: 1.1 },
  legion: { shock: 1.4, spear: 1.2, siege: 1.4, archers: 0.8, lightCav: 0.35 },
};

/** Enemy soldiers seen before the mix shifts toward countering them. */
const SEEN_MIN = 8;
/** Lines that cost wealth weigh this much less while wealth is saved for the next age. */
const WEALTH_SAVE = 0.35;
/** Most siege squads (alive and queued) wanted at once. */
const SIEGE_MAX = 4;

/** The compact rosters retain bows and infantry throughout the later ages. */
const SIMPLE_RECIPE: Recipe = { spear: 0.28, shock: 0.32, archers: 0.30, siege: 0.10 };

const weight = new Float64Array(ALL_LINES.length);
const score = new Float64Array(ALL_LINES.length);
const order: number[] = [];

/** Desired share of each line now (into `weight`, normalised); returns false when no line is open. */
function desired(m: Mil, targetWalled: boolean, targetCapital: boolean): boolean {
  const world = m.world;
  const ps = world.player(m.me);
  const available = isSimpleRoster(m.nation) ? trainingLines(m.nation, 'barracks') : null;
  const recipe = available ? SIMPLE_RECIPE : RECIPE[Math.min(RECIPE.length - 1, Math.max(1, ps.age))]!;
  const style = STYLE[m.personality.style];
  const seen = m.seen.lines;
  const total = seen.spear + seen.shock + seen.archers + seen.gunpowder + seen.lightCav + seen.heavyCav;
  const cav = total >= SEEN_MIN ? (seen.lightCav + seen.heavyCav) / total : 0;
  const slow = total >= SEEN_MIN ? (seen.spear + seen.shock) / total : 0;
  const ranged = total >= SEEN_MIN ? (seen.archers + seen.gunpowder) / total : 0;
  // A gun line is vulnerable between volleys. Send riders when the enemy has
  // left it exposed, but avoid feeding riders into a screen of pikes.
  const exposed = total >= SEEN_MIN ? Math.max(0, seen.gunpowder - seen.spear) / total : 0;
  const riders = 1 + ranged + 1.5 * exposed;
  const tight = wealthTight(m, 0);
  let sum = 0;
  for (let i = 0; i < ALL_LINES.length; i++) {
    const line = ALL_LINES[i]!;
    weight[i] = 0;
    const id = ps.lineUnit[line];
    if (line === 'support' || id === undefined || (available && !available.includes(line))) continue;
    let w = recipe[line] ?? 0;
    if (w <= 0) {
      // A line the recipe has no row for yet (Briton chariots in the Ancient age) still gets a little.
      w = line === 'lightCav' || line === 'archers' ? 0.08 : 0;
    }
    w *= (style[line] ?? 1) * (m.personality.lines[line] ?? 1);
    switch (line) {
      case 'spear':
        w *= 1 + 2 * cav;
        break;
      case 'archers':
      case 'gunpowder':
        w *= 1 + slow;
        break;
      case 'artillery':
        w *= 1 + 0.5 * slow;
        break;
      case 'lightCav':
        // Raiders ride: Japan's raid share lifts the light cavalry.
        w *= (1 + 3 * Math.max(0, m.personality.raidShare - 0.1)) * riders;
        break;
      case 'heavyCav':
        w *= riders;
        break;
      case 'shock':
        w *= 1 + 0.5 * ranged;
        break;
      case 'siege': {
        if (m.forces.siegeAll >= SIEGE_MAX) w = 0;
        else if (targetWalled || targetCapital) {
          // Siege that cannot breach a capital's hall (ladders, bolt throwers) is worth less against one.
          w *= targetCapital && !canBreach(getUnitType(id)) ? 0.6 : 1.6;
        } else w *= 0.5;
        break;
      }
      default:
        break;
    }
    // Riders and guns cost wealth: fewer of them while the next age waits for it.
    // Not the lines the nation's plan is made of (Mongol riders).
    if (tight && (getUnitType(id).cost.wealth ?? 0) > 0 && (m.personality.lines[line] ?? 1) < PLAN_LINE) w *= WEALTH_SAVE;
    weight[i] = w;
    sum += w;
  }
  if (sum <= 0) return false;
  for (let i = 0; i < weight.length; i++) weight[i] = weight[i]! / sum;
  return true;
}

/** Write board.wantLines: open lines, the one furthest below its share first. */
export function wantLines(m: Mil, targetWalled: boolean, targetCapital: boolean): void {
  const out = m.board.wantLines;
  out.length = 0;
  if (!desired(m, targetWalled, targetCapital)) return;
  const have = m.forces.lines;
  let total = 0;
  for (let i = 0; i < ALL_LINES.length; i++) if (weight[i]! > 0) total += have[ALL_LINES[i]!];
  order.length = 0;
  for (let i = 0; i < ALL_LINES.length; i++) {
    if (weight[i]! <= 0) continue;
    score[i] = weight[i]! - (total > 0 ? have[ALL_LINES[i]!] / total : 0);
    // Insertion sort, most wanted first; ties keep recipe order.
    let k = order.length;
    order.push(i);
    while (k > 0 && score[order[k - 1]!]! < score[i]!) {
      order[k] = order[k - 1]!;
      k--;
    }
    order[k] = i;
  }
  for (let k = 0; k < order.length; k++) out.push(ALL_LINES[order[k]!]!);
}
