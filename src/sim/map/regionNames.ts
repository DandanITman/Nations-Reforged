// Word lists for region names (GDD 12.1): a first word (compass, height, colour or a bird, beast or
// plant) and a land word that fits the ground around the region centre, for example "East Pass",
// "Red Ford", "Kestrel Downs" or "Willow Basin". The Desert (play-test round 14) has words of its own,
// for example "Ibis Oasis", "Ochre Mesa" or "Jackal Sands".

import type { Rng } from '../../core/rng';

/** What the ground around a region centre is like. */
export interface RegionLook {
  ford: boolean;
  water: boolean;
  rough: boolean;
  forest: boolean;
  home: boolean;
  high: boolean;
  low: boolean;
  /** Compass words that fit the position (North, South, East, West). */
  compass: string[];
  /** Desert words (the Desert map). */
  desert?: boolean;
}

const PLAIN_LAND = {
  ford: ['Ford', 'Crossing', 'Wade'],
  water: ['Reach', 'Bend', 'Banks', 'Marsh', 'Shallows', 'Mere', 'Water'],
  rough: ['Pass', 'Crags', 'Gap', 'Edge', 'Scar', 'Tor'],
  forest: ['Wood', 'Weald', 'Grove', 'Thicket', 'Holt', 'Forest'],
  home: ['Fields', 'Meadows', 'Vale', 'Leas'],
  high: ['Downs', 'Heights', 'Hill', 'Ridge', 'Fell', 'Rise'],
  low: ['Basin', 'Hollow', 'Dale', 'Combe', 'Vale'],
  plain: ['Plain', 'Heath', 'Moor', 'Field', 'Common', 'Green', 'Lea', 'Flats'],
};

/** The Desert's land words (the same pools as PLAIN_LAND). */
const DESERT_LAND: typeof PLAIN_LAND = {
  ford: ['Ford', 'Crossing', 'Wade'],
  water: ['Oasis', 'Springs', 'Wells', 'Pool', 'Water', 'Cistern'],
  rough: ['Mesa', 'Crags', 'Bluffs', 'Gap', 'Scarp', 'Butte'],
  forest: ['Palms', 'Grove', 'Thicket', 'Orchard'],
  home: ['Fields', 'Gardens', 'Acres', 'Terraces'],
  high: ['Dunes', 'Heights', 'Ridge', 'Rise', 'Hill', 'Bluff'],
  low: ['Wadi', 'Hollow', 'Basin', 'Pan', 'Sink'],
  plain: ['Sands', 'Flats', 'Waste', 'Erg', 'Barrens', 'Plain', 'Steppe', 'Expanse'],
};

const PLAIN_FIRST = {
  waterLife: ['Heron', 'Otter', 'Reed', 'Willow', 'Crane', 'Alder', 'Kingfisher', 'Sedge'],
  woodLife: ['Oak', 'Ash', 'Yew', 'Fox', 'Raven', 'Owl', 'Wolf', 'Stag', 'Badger', 'Rowan', 'Hazel', 'Birch'],
  openLife: ['Kestrel', 'Hawk', 'Hare', 'Lark', 'Thorn', 'Bramble', 'Heather', 'Elder', 'Sparrow', 'Fern'],
  colour: ['Red', 'Grey', 'Black', 'White', 'Golden', 'Green', 'Amber', 'Iron', 'Silver', 'Copper', 'Flint', 'Chalk'],
  high: ['High', 'Upper'],
  low: ['Low', 'Nether'],
  old: ['Old', 'Far', 'Long', 'Broad', 'Still', 'Bright', 'Kings'],
};

/** The Desert's first words (the same pools as PLAIN_FIRST). */
const DESERT_FIRST: typeof PLAIN_FIRST = {
  waterLife: ['Ibis', 'Heron', 'Reed', 'Lotus', 'Crane', 'Date', 'Papyrus', 'Sedge'],
  woodLife: ['Palm', 'Date', 'Fig', 'Acacia', 'Tamarisk', 'Falcon', 'Jackal', 'Myrrh'],
  openLife: ['Falcon', 'Hawk', 'Jackal', 'Viper', 'Scorpion', 'Camel', 'Hare', 'Lark', 'Thorn', 'Vulture'],
  colour: ['Red', 'Ochre', 'White', 'Golden', 'Amber', 'Copper', 'Salt', 'Bone', 'Black', 'Grey', 'Iron', 'Silver'],
  high: ['High', 'Upper'],
  low: ['Low', 'Nether'],
  old: ['Old', 'Far', 'Long', 'Broad', 'Still', 'Bright', 'Kings'],
};

/** Pairs that read badly together. */
const AWKWARD = new Set([
  'High Heights', 'Upper Heights', 'High Rise', 'Upper Rise', 'High Hill', 'Low Hollow', 'Low Dale', 'Still Water',
  'Still Shallows', 'Green Green',
]);

function pickFrom(rng: Rng, words: readonly string[], skip: ReadonlySet<string>): string | null {
  const open = words.filter((w) => !skip.has(w));
  return open.length === 0 ? null : open[Math.floor(rng.next() * open.length)]!;
}

/** The land words that fit, best first (a ford beats the river bank, and so on). */
function landPools(look: RegionLook): string[][] {
  const LAND = look.desert === true ? DESERT_LAND : PLAIN_LAND;
  const pools: string[][] = [];
  if (look.ford) pools.push(LAND.ford);
  if (look.water) pools.push(LAND.water);
  if (look.rough) pools.push(LAND.rough);
  if (look.forest) pools.push(LAND.forest);
  if (look.home) pools.push(LAND.home);
  if (look.high) pools.push(LAND.high);
  if (look.low) pools.push(LAND.low);
  pools.push(LAND.plain);
  return pools;
}

/** First word pools that fit, in a seeded order of preference. */
function firstPools(rng: Rng, look: RegionLook): string[][] {
  const FIRST = look.desert === true ? DESERT_FIRST : PLAIN_FIRST;
  const life = look.water || look.ford ? FIRST.waterLife : look.forest ? FIRST.woodLife : FIRST.openLife;
  const opts: { w: number; pool: string[] }[] = [
    { w: 0.35, pool: life },
    { w: 0.25, pool: FIRST.colour },
    { w: look.compass.length > 0 ? 0.3 : 0, pool: look.compass },
    { w: look.high ? 0.15 : look.low ? 0.12 : 0, pool: look.high ? FIRST.high : FIRST.low },
    { w: 0.1, pool: FIRST.old },
  ];
  const out: string[][] = [];
  while (opts.some((o) => o.w > 0)) {
    let total = 0;
    for (const o of opts) total += o.w;
    let roll = rng.next() * total;
    let k = 0;
    for (; k < opts.length - 1; k++) {
      roll -= opts[k]!.w;
      if (roll < 0) break;
    }
    while (opts[k]!.w <= 0) k = (k + 1) % opts.length;
    out.push(opts[k]!.pool);
    opts[k]!.w = 0;
  }
  // Everything else as a last resort, so a name can always be made.
  out.push(FIRST.waterLife, FIRST.woodLife, FIRST.openLife, FIRST.colour, FIRST.old);
  return out;
}

/**
 * A fresh name for a region that looks like `look`. No first word is used twice on a map, and land
 * words repeat only when every fitting one is taken. Names are recorded in `used`.
 */
export function regionName(rng: Rng, look: RegionLook, used: { first: Set<string>; land: Set<string>; names: Set<string> }): string {
  let land: string | null = null;
  for (const pool of landPools(look)) {
    land = pickFrom(rng, pool, used.land);
    if (land !== null) break;
  }
  if (land === null) land = landPools(look)[0]![Math.floor(rng.next() * landPools(look)[0]!.length)]!;
  for (const pool of firstPools(rng, look)) {
    const skip = new Set(used.first);
    for (;;) {
      const first = pickFrom(rng, pool, skip);
      if (first === null) break;
      const name = `${first} ${land}`;
      if (!AWKWARD.has(name) && !used.names.has(name) && first !== land) {
        used.first.add(first);
        used.land.add(land);
        used.names.add(name);
        return name;
      }
      skip.add(first);
    }
  }
  // Every word is taken (more regions than words): number the land word.
  let n = 2;
  while (used.names.has(`${land} ${n}`)) n++;
  const name = `${land} ${n}`;
  used.names.add(name);
  return name;
}
