// Signature buildings (play-test round 10b, nation identity): each nation has one, from the Medieval age
// (age 3), at most one per player. Each gives a passive bonus while it stands finished and one big active
// power on a cooldown, cast from its card (the signaturePower command, sim/signature). England is the
// castle nation, Rome the infantry nation, Japan the fast nation and Egypt the nation of plenty and
// chariots. The building types themselves are in data/buildings.ts (BuildingDef.nation names the owner).

import { fromKits, type ExpansionId } from './nations';
import type { BuildingTypeId } from './buildings';
import type { NationId } from './nations';
import type { Cost } from './resources';

export type SignatureId = 'royal_keep' | 'castra' | 'relay_station' | 'royal_stables';
export type SignaturePowerId = 'beaconFires' | 'legionMuster' | 'swiftRelay' | 'nileInundation';

export interface SignaturePowerDef {
  id: SignaturePowerId;
  name: string;
  help: string;
  /** Seconds from a cast until the next one. */
  cooldown: number;
  /** Seconds the power lasts (0: it acts at once). */
  duration: number;
  /** Paid at the cast. */
  cost: Cost;
}

export interface SignatureDef {
  id: SignatureId & BuildingTypeId;
  nation: NationId;
  name: string;
  /** What it gives while it stands (the card and the build menu tooltip). */
  passive: string;
  power: SignaturePowerDef;
}

/** Grand Council. Only the squads it calls for free count toward the guard limit. */
export const COUNCIL = { interval: 90, limit: 2, trees: 4, fire: { shots: 4, period: 6 } } as const;

// Expansion signatures reuse the four tested building and power mechanics.
const horizonSignatures: Record<ExpansionId, [string, string]> = {
  inca: ['Highland Garrison', 'Mountain Levy'],
  mexica: ['Jaguar Hall', 'Warrior Procession'],
  mongols: ['Yam Station', 'Fresh Remounts'],
  haudenosaunee: ['Grand Council', 'Gather the Clans'],
  khmer: ['Royal Elephant Stables', 'Royal Harvest'],
  byzantines: ['Imperial Citadel', 'Golden Beacons'],
  kievan_rus: ['Detinets', 'River Beacons'],
  chinese: ['Imperial Courier Post', 'Dispatch Riders'],
  persians: ['Royal Caravanserai', 'Spring Festival'],
};

const stablesBonus = 'Chariots train 40 percent faster and cost 15 percent less. Every gather cap +5 percent.';
const beaconHelp = 'For 30 seconds, armed towers and forts shoot 50% faster and set their arrows alight.';

export const SIGNATURES: Record<NationId, SignatureDef> = fromKits<SignatureDef>({
  england: {
    id: 'royal_keep',
    nation: 'england',
    name: 'Royal Keep',
    passive: 'Shoots heavy arrow volleys and shelters 30 citizens. Towers, gates, walls and forts of its city have 25 percent more integrity and are repaired twice as fast.',
    power: {
      id: 'beaconFires',
      name: 'Beacon Fires',
      help: beaconHelp,
      cooldown: 180,
      duration: 30,
      cost: {},
    },
  },
  rome: {
    id: 'castra',
    nation: 'rome',
    name: 'Castra Praetoria',
    passive: 'Trains foot soldiers 30 percent faster. Roman infantry get +0.03 melee skill, and shrug off 5 percent of hits in own territory.',
    power: {
      id: 'legionMuster',
      name: 'Legion Muster',
      help: 'Two veteran legion squads (rank 2) march out of the gate under the eagle.',
      cooldown: 240,
      duration: 0,
      cost: { food: 200, wealth: 200 },
    },
  },
  japan: {
    id: 'relay_station',
    nation: 'japan',
    name: 'Hayauma Relay Station',
    passive: 'Japanese soldiers move 10 percent faster in own territory and on trade roads; citizens and scouts 10 percent faster everywhere.',
    power: {
      id: 'swiftRelay',
      name: 'Swift Relay',
      help: 'Every Japanese army force marches for 25 s with no fatigue after, and scouts reveal a wide ring round each army.',
      cooldown: 180,
      duration: 25,
      cost: {},
    },
  },
  egypt: {
    id: 'royal_stables',
    nation: 'egypt',
    name: 'Pi-Ramesses Royal Stables',
    passive: 'Trains cavalry. ' + stablesBonus,
    power: {
      id: 'nileInundation',
      name: 'Nile Inundation',
      help: 'For 60 s farms near water make double food (and the food cap doubles), and every Egyptian city gets a gift of goods by its level.',
      cooldown: 300,
      duration: 60,
      cost: {},
    },
  },
}, (base, nation) => {
  const [name, power] = horizonSignatures[nation];
  const help: Record<SignaturePowerId, string> = {
    beaconFires: beaconHelp,
    legionMuster: 'Two veteran squads of your current shock infantry march out at rank 2.',
    swiftRelay: 'All armies march faster for 25 seconds without fatigue. Scouts reveal the area around each army.',
    nileInundation: 'Receive goods for each city level. All farms double their output for 60 seconds.',
  };
  const passive = nation === 'haudenosaunee'
    ? `Fires defensive arrows. With ${COUNCIL.trees} mature trees nearby, calls one free Forest Wardens squad every ${COUNCIL.interval} s, up to ${COUNCIL.limit}. Infantry train 30% faster here.`
    : base.id === 'castra'
      ? 'Foot soldiers train here 30% faster. Your infantry gain 0.03 melee skill and resist 5% of hits in your territory.'
      : base.id === 'relay_station'
        ? 'Soldiers move 10% faster on home soil and trade roads. Citizens and scouts get this bonus everywhere.'
        : nation === 'khmer' ? 'Trains Elephant Guard and cavalry. ' + stablesBonus : base.passive;
  return { ...base, nation, name, passive, power: { ...base.power, name: power, help: help[base.power.id] } };
});

/** Building type ids of the signature buildings. */
export const SIGNATURE_TYPES: readonly SignatureId[] = ['royal_keep', 'castra', 'relay_station', 'royal_stables'];

/** The signature of a building type, or undefined. */
export function signatureOfType(type: BuildingTypeId): SignatureDef | undefined {
  switch (type) {
    case 'royal_keep':
      return SIGNATURES.england;
    case 'castra':
      return SIGNATURES.rome;
    case 'relay_station':
      return SIGNATURES.japan;
    case 'royal_stables':
      return SIGNATURES.egypt;
    default:
      return undefined;
  }
}

/** Every signature power, by id. */
export const SIGNATURE_POWERS: Record<SignaturePowerId, SignaturePowerDef> = {
  beaconFires: SIGNATURES.england.power,
  legionMuster: SIGNATURES.rome.power,
  swiftRelay: SIGNATURES.japan.power,
  nileInundation: SIGNATURES.egypt.power,
};

/** The numbers of the passives and powers. */
export const SIGNATURE = {
  keep: {
    /** Citizens the Royal Keep shelters when the bell rings. */
    shelter: 30,
    /** Integrity multiplier of own towers, gates, walls and forts of the keep's city. */
    integrity: 1.25,
    /** Repair speed multiplier of the same. */
    repair: 2,
    /** Beacon Fires: towers and forts shoot this many times as fast. */
    beaconRate: 1.5,
    /** Beacons light in a chain outward from the keep, this many seconds per 100 m (render and events). */
    chainPer100m: 0.6,
  },
  castra: {
    /** Train time multiplier of foot soldiers trained at the Castra. */
    train: 0.7,
    /** Melee skill points of Roman infantry everywhere. */
    skill: 0.03,
    /** Share of kills and wounds Roman infantry shrug off in own territory. */
    homeSpare: 0.05,
    /** Legion Muster: squads, and the veteran rank they come out with. */
    squads: 2,
    rank: 2,
  },
  relay: {
    /** Speed multiplier of Japanese soldiers in own territory or on an own trade road; of citizens and scouts everywhere. */
    speed: 1.1,
    /** A squad counts as on a trade road within this distance of the road line (m). */
    roadReach: 6,
    /** Seconds between speed checks. */
    every: 0.5,
    /** Swift Relay: Forced March speed multiplier (as a general's Forced March). */
    marchSpeed: 1.2,
    /** Scouts reveal this radius round each army (m), refreshed every `revealEvery` s. */
    revealRadius: 110,
    revealEvery: 2,
  },
  stables: {
    /** Chariot train time and cost multipliers. */
    chariotTrain: 0.6,
    chariotCost: 0.85,
    /** Gather cap multiplier. */
    caps: 1.05,
    /** Nile Inundation: food multiplier of farms within `waterReach` of water, and the food cap multiplier. */
    farmFood: 2,
    foodCap: 2,
    waterReach: 30,
    /** The gift each city gets at the cast, per city level. */
    giftPerLevel: { food: 100, timber: 50, stone: 30, wealth: 50 } as Cost,
  },
} as const;
