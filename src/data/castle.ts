// Castle upgrades (play-test round 5): changes bought for one built wall piece or standalone fort from
// its card. A wall becomes a gate in place (and a gate a wall again), a tower or a shooting fort takes
// a mounted engine (a bolt thrower from the Classical age, a stone thrower from the Medieval), and
// stone hoardings or iron bands make a piece tougher. Each costs resources and takes a short timer
// (sim/forts/upgrades.ts). Gate traps (hot oil, murder holes) already exist, so they are not repeated.
// Play-test round 10: a Watch Fort can buy arrow slits (it shoots a few tower arrows) and later fire
// arrows (a hit may set the man on fire: sim/combat/burning.ts).

import { fromKits } from './nations';
import type { NationId } from './nations';
import type { Cost } from './resources';

export type PieceUpgradeId = 'toGate' | 'toWall' | 'ballista' | 'stoneThrower' | 'hoardings' | 'ironGate' | 'arrowSlits' | 'fireArrows';
export type MountId = 'ballista' | 'stoneThrower';

export interface MountDef {
  id: MountId;
  /** Ranged weapon it shoots (data/weapons): a bolt that goes through 2 men, or a stone that bursts. */
  weapon: 'great_crossbow' | 'stone_thrower';
  /** Seconds between shots (jittered like other structure fire). Slow: one shot, not a volley. */
  period: number;
  /** Siege engine squads count this many meters nearer when it picks a target. */
  enginePull: number;
  /** It will not shoot at squads whose centre is nearer than this (m): stones would fall on the walls. */
  minRange: number;
  /** What each nation calls it. */
  names: Record<NationId, string>;
}

export const MOUNTS: Record<MountId, MountDef> = {
  ballista: {
    id: 'ballista',
    weapon: 'great_crossbow',
    period: 16,
    enginePull: 40,
    minRange: 0,
    names: fromKits<string>({ japan: 'Oyumi Platform', egypt: 'Scorpion', england: 'Springald', rome: 'Ballista Tower' }),
  },
  stoneThrower: {
    id: 'stoneThrower',
    weapon: 'stone_thrower',
    period: 26,
    enginePull: 40,
    minRange: 14,
    names: fromKits<string>({ japan: 'Stone Thrower Platform', egypt: 'Onager Platform', england: 'Mangonel Platform', rome: 'Onager Battery' }),
  },
};

export interface PieceUpgradeDef {
  id: PieceUpgradeId;
  /** Button name (mounts use their nation's name instead). */
  name: string;
  help: string;
  /** Earliest age (1 Ancient, 2 Classical, 3 Medieval). */
  minAge: number;
  /** Seconds from the order until it is done. */
  time: number;
}

export const PIECE_UPGRADES: Record<PieceUpgradeId, PieceUpgradeDef> = {
  toGate: { id: 'toGate', name: 'Make gate', help: 'Turn this wall into a gate: open to your men, shut to the enemy.', minAge: 1, time: 20 },
  toWall: { id: 'toWall', name: 'Wall up gate', help: 'Turn this gate into a plain wall. Its traps are lost.', minAge: 1, time: 15 },
  ballista: { id: 'ballista', name: 'Bolt thrower', help: 'A bolt thrower on top. Long range; each bolt can go through 2 men. Aims at siege engines first. Slow.', minAge: 2, time: 25 },
  stoneThrower: { id: 'stoneThrower', name: 'Stone thrower', help: 'A stone thrower on top. Lobs a stone that crushes a clump of men and hurts engines. Very slow.', minAge: 3, time: 35 },
  hoardings: { id: 'hoardings', name: 'Stone hoardings', help: 'Stone hoardings along the top: +30% integrity.', minAge: 3, time: 20 },
  ironGate: { id: 'ironGate', name: 'Iron-bound gate', help: 'Iron bands on the gate: +40% integrity, and it burns at half the rate.', minAge: 3, time: 20 },
  arrowSlits: { id: 'arrowSlits', name: 'Arrow Slits', help: 'Archers in the watch tower shoot 2 arrows every 6 s at the nearest enemy in range.', minAge: 1, time: 20 },
  fireArrows: { id: 'fireArrows', name: 'Fire Arrows', help: 'The watch tower shoots flaming arrows: each hit may set the man on fire. Needs Arrow Slits.', minAge: 3, time: 25 },
};

/** Price of a mounted engine. */
export const MOUNT_COST: Record<MountId, Cost> = {
  ballista: { timber: 80, metal: 30 },
  stoneThrower: { timber: 120, stone: 60, metal: 20 },
};

/** Watch Fort arrows (play-test round 10): the price of each step. */
export const WATCH_COST: Record<'arrowSlits' | 'fireArrows', Cost> = {
  arrowSlits: { timber: 60, stone: 30 },
  fireArrows: { timber: 60, metal: 30 },
};
/** A Watch Fort with arrow slits shoots this volley (tower bows; an arrow tower shoots 4 every 6 s). */
export const WATCH_FIRE = { shots: 2, period: 6 };

/**
 * A burning man (play-test round 10, sim/combat/burning.ts). A fire arrow that strikes a man and does
 * not kill him sets him on fire with `ignite`. He burns `duration` seconds: every `tick` seconds he is
 * wounded with chance `wound` (a second wound kills) and sets a living man of his squad within
 * `spreadRange` m alight with chance `spread`. Standing in water puts him out.
 */
export const BURN = { ignite: 0.2, duration: 5, tick: 1, wound: 0.3, spread: 0.08, spreadRange: 1.6 };

/** Wall into gate: this share of the style's gate price (the wall's stone is used again). */
export const TO_GATE_SHARE = 0.6;
/** Gate into wall: this share of the style's wall price for its length. */
export const TO_WALL_SHARE = 0.5;
/** Hoardings: price per meter of wall (towers and gates count as 12 m), and the integrity they add. */
export const HOARD_PER_METER: Cost = { timber: 2, stone: 2 };
export const HOARD_INTEGRITY = 0.3;
/** Iron-bound gate: price, integrity added and the rate fire burns it at. */
export const IRON_COST: Cost = { metal: 50, timber: 10 };
export const IRON_INTEGRITY = 0.4;
export const IRON_BURN = 0.5;

/** Wall into gate: a gate needs this much wall (m) and keeps GATE_GAP to the ring's other gates. */
export const GATE_MIN_LENGTH = 5.5;
export const GATE_GAP = 20;
/** A wall meeting a neighbour wall at more than this bend (radians) is a corner: no gate there. */
export const CORNER_BEND = (20 * Math.PI) / 180;
/** No wall or gate swap while a hostile squad stands within this distance (m). */
export const UPGRADE_ENEMY_NEAR = 40;
