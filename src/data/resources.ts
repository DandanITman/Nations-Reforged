// Resources (GDD section 6.1). Stone pays for stone walls and castles; Oil appears in the Industrial age.

export type Resource = 'food' | 'timber' | 'stone' | 'metal' | 'wealth' | 'knowledge' | 'oil';

export const RESOURCES: readonly Resource[] = ['food', 'timber', 'stone', 'metal', 'wealth', 'knowledge', 'oil'];

export const RESOURCE_NAMES: Record<Resource, string> = {
  food: 'Food',
  timber: 'Timber',
  stone: 'Stone',
  metal: 'Metal',
  wealth: 'Wealth',
  knowledge: 'Knowledge',
  oil: 'Oil',
};

/** A price or a stock: any subset of resources. */
export type Cost = Partial<Record<Resource, number>>;

/** Resources every player starts a skirmish with (GDD 13.2: a faster start). */
export const START_RESOURCES: Record<Resource, number> = {
  food: 300,
  timber: 300,
  stone: 150,
  metal: 100,
  wealth: 100,
  knowledge: 0,
  oil: 0,
};

/**
 * Gather caps (GDD 6.5): the most of each resource a player can collect per minute. The cap rises with
 * the total level of the player's cities, and Commerce research boosts it further.
 */
export const CAP_BASE = 240;
export const CAP_PER_CITY_LEVEL = 80;
export const CAP_COMMERCE_BOOST = 0.25;

/**
 * Resources gathered per worker per second at each work site, before caps. Doubled (with the caps)
 * after the 2026-10-24 play-test, because matches ran too long.
 */
export const GATHER_RATE: Record<Resource, number> = {
  food: 0.84,
  timber: 0.8,
  stone: 0.64,
  metal: 0.64,
  wealth: 0.6,
  knowledge: 0.5,
  oil: 0.7,
};
