// Rare resources (GDD 6.3, docs/TECH.md section 31): like Rise of Nations, a merchant is placed on a
// rare resource and earns wealth there; holding a kind also gives its small bonus. Up to MERCHANTS_PER_RARE
// merchants of any players share a site (the site's output grows a little with each and is split evenly),
// and a merchant on enemy land earns RARE_ENEMY_LAND_SHARE of its split.

export type RareKind = 'horses' | 'spices' | 'silk' | 'gems' | 'wine' | 'salt';

export type RareBonus = 'cavalryTrain' | 'foodGather' | 'tradeIncome' | 'wealthCap' | 'skill' | 'allCaps';

export interface RareDef {
  kind: RareKind;
  name: string;
  bonus: RareBonus;
  /** Size of the bonus: a fraction (0.1 = 10 percent), or melee skill points. */
  value: number;
  help: string;
}

export const RARES: Record<RareKind, RareDef> = {
  horses: { kind: 'horses', name: 'Wild Horses', bonus: 'cavalryTrain', value: 0.1, help: 'Cavalry trains 10 percent faster.' },
  spices: { kind: 'spices', name: 'Spices', bonus: 'foodGather', value: 0.05, help: '+5 percent food gathering.' },
  silk: { kind: 'silk', name: 'Silk', bonus: 'tradeIncome', value: 0.1, help: '+10 percent trade income.' },
  gems: { kind: 'gems', name: 'Gems', bonus: 'wealthCap', value: 0.1, help: '+10 percent wealth cap.' },
  wine: { kind: 'wine', name: 'Wine', bonus: 'skill', value: 0.02, help: '+0.02 melee skill for every squad.' },
  salt: { kind: 'salt', name: 'Salt', bonus: 'allCaps', value: 0.05, help: '+5 percent on every gather cap.' },
};

export const RARE_KINDS: readonly RareKind[] = ['horses', 'spices', 'silk', 'gems', 'wine', 'salt'];

/** Wealth per minute a lone merchant earns on a rare resource (counts toward the wealth cap). */
export const RARE_WEALTH = 72;

/** Merchants a rare resource holds (of any players, friends and foes together). */
export const MERCHANTS_PER_RARE = 4;

/** Each merchant at work after the first adds this share of RARE_WEALTH to the site's output. */
export const RARE_SHARE_GROWTH = 0.25;

/** A merchant on enemy land (or the neutral side's) earns this share of its split. */
export const RARE_ENEMY_LAND_SHARE = 0.5;

/** Wealth per minute a site gives with `n` merchants at work: RARE_WEALTH x (1 + RARE_SHARE_GROWTH x (n - 1)). */
export function rareSiteWealth(n: number): number {
  return n <= 0 ? 0 : RARE_WEALTH * (1 + RARE_SHARE_GROWTH * (n - 1));
}

/**
 * Wealth per minute one of `n` merchants at work on a site earns: an even split of the site's output
 * (72, then 45, 36 and 31.5 each), halved on enemy land.
 */
export function rareMerchantWealth(n: number, enemyLand: boolean): number {
  if (n <= 0) return 0;
  return (rareSiteWealth(n) / n) * (enemyLand ? RARE_ENEMY_LAND_SHARE : 1);
}

/** Radius of a rare site (m): the merchant works at its edge; nothing may be built on it. */
export const RARE_RADIUS = 5;
