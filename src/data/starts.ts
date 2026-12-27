// Thirteen Starts (play-test round 17, docs/GAMEPLAY_IDEAS.md idea 2): what each nation begins a skirmish
// with besides the common hall, citizens and scout. sim/starts.ts gives it, the start card and the nation
// picker show the words. Each gift is worth about 150 resources in the first ten minutes
// (GDD 15 has the table). Plain data.

import type { NationId } from './nations';
import type { Cost } from './resources';

export interface StartGift {
  scouts?: number;
  citizens?: number;
  /** Finished farms on the city's first fields. */
  farms?: number;
  /** A finished palisade ring round the hall. */
  palisade?: true;
  /** One squad of the age's spear line. */
  squad?: true;
  /** Food waiting in a finished Qullqa, which does no other work until it is handed out. */
  store?: number;
  /** Price level of every trade good at the start (data/market.ts); it drifts back to 1 in some minutes. */
  prices?: number;
  prestige?: number;
  /** The Great Tent begins on its wagon (sim/nations/migration.ts). */
  wagon?: true;
  /** A thick wood by the hall. */
  wood?: true;
  /** An old work elephant (sim/nations/workElephant.ts). */
  elephant?: true;
  /** A finished apartment whose first shop is free. */
  shop?: true;
  /** A finished Trapper's Lodge with its trapline set. */
  lodge?: true;
  embassy?: true;
  /** Added to (or taken from) the starting stock. */
  stock?: Cost;
}

export interface StartDef {
  name: string;
  /** The start card: what you have and what to do with it. */
  text: string;
  /** The nation picker's line. */
  short: string;
  /** Icon "category/id" of the card. */
  icon: string;
  gift: StartGift;
  /** The gift instead when the ground or the map has no place for the first one. */
  second: Cost;
}

export const STARTS: Record<NationId, StartDef> = {
  japan: {
    name: 'Two Scouts', short: 'Two scouts', icon: 'units/jp_scout',
    text: 'You have two scouts. Send one to each side to reach the ruins first, or select one and press Auto Scout.',
    gift: { scouts: 1 }, second: { food: 100 },
  },
  egypt: {
    name: 'Green Fields', short: 'Two farms, ready to work', icon: 'buildings/farm',
    text: 'Two farms are ready and four citizens go to work there. Send the other two to cut timber.',
    gift: { farms: 2 }, second: { timber: 120 },
  },
  england: {
    name: 'Behind the Palisade', short: 'A palisade round the hall', icon: 'layouts/tight',
    text: 'A palisade stands round your hall. Its gate opens only for your people. Ring the town bell when raiders come.',
    gift: { palisade: true }, second: { timber: 150 },
  },
  rome: {
    name: 'Under Arms', short: 'One squad of Hastati', icon: 'units/ro_hastatus',
    text: 'One squad of Hastati is under arms. Guard your workers, or take something close by.',
    gift: { squad: true }, second: { food: 90, timber: 60 },
  },
  inca: {
    name: 'The Full Qullqa', short: 'A Qullqa with 300 food in it, less food in hand', icon: 'legacy/in_store',
    text: 'Your Qullqa holds 300 food. Press Redistribute there when you need it: llamas bring it to the hall, and the Qullqa opens as a Market.',
    gift: { store: 300, prices: 0.3, stock: { food: -150 } }, second: { food: 300 },
  },
  mexica: {
    name: 'First Honour', short: 'One prestige', icon: 'nations/mexica',
    text: 'You have one prestige. Build a Warrior Lodge: your first warrior society is free.',
    gift: { prestige: 1 }, second: {},
  },
  mongols: {
    name: 'Tent on the Wagon', short: 'You choose where the Great Tent stops', icon: 'skills/strikeCamp',
    text: 'The Great Tent is on its wagon. Right-click where it must stop, or press H to stop it here. After 60 seconds it stops by itself.',
    gift: { wagon: true }, second: {},
  },
  haudenosaunee: {
    name: 'The Near Wood', short: 'A thick wood next to the hall', icon: 'districts/regrow',
    text: 'A thick wood stands next to your hall. Hide foot soldiers in it: they strike hard from the trees.',
    gift: { wood: true }, second: { timber: 150 },
  },
  khmer: {
    name: 'The Old Elephant', short: 'A work elephant in every city', icon: 'units/kh_elite',
    text: 'Your old elephant carries logs, 30 timber a trip. Right-click a farm and it carries grain. Each new city gets its own.',
    gift: { elephant: true, stock: { timber: -50 } }, second: { timber: 200 },
  },
  byzantines: {
    name: 'The First Insula', short: 'An apartment, its first shop is free', icon: 'legacy/by_baker',
    text: 'You own an apartment. Select it and pick its shop now: the first one is free.',
    gift: { shop: true }, second: { timber: 100, wealth: 25 },
  },
  kievan_rus: {
    name: 'The Trapline', short: 'A Trapper’s Lodge that earns wealth', icon: 'districts/fur',
    text: 'Your Trapper’s Lodge earns wealth from the trees round it. Build a second lodge farther off for timber.',
    gift: { lodge: true }, second: { timber: 50, wealth: 75 },
  },
  chinese: {
    name: 'Many Hands', short: 'Nine citizens, less food', icon: 'units/cn_citizen',
    text: 'You have nine citizens and less food. Build farms first.',
    gift: { citizens: 3, stock: { food: -100 } }, second: {},
  },
  persians: {
    name: 'A Friend in the City', short: 'An embassy in the nearest Free City', icon: 'legacy/pe_embassy',
    text: 'The nearest Free City has your embassy. Build a Caravanserai and send a caravan there.',
    gift: { embassy: true, stock: { wealth: 50 } }, second: { wealth: 50 },
  },
};
