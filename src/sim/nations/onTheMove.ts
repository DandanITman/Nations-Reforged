// Shooting on the move (play-test round 10b; builder japan-egypt): Japan's Yabusame (data/japan.ts) and
// Egypt's Furusiyya (data/egypt.ts) lift the no kiting rule (combat/ranged.ts) for one horse archer type
// each. Their squads shoot while they ride away from what they shoot at, at a fixed accuracy in place of
// the gait's. Yabusame riders shoot at a trot only: a squad with its target in range keeps to a trot
// (combat/scan.ts speedScale), and its galloping men do not loose while riding away. Furusiyya riders
// shoot at any pace. Reads are allocation free (per shot and per squad each tick).

import { FURUSIYYA } from '../../data/egypt';
import { FEINT, STAMPEDE, WALLS } from '../../data/horizonWar';
import { YABUSAME } from '../../data/japan';
import { RANGED } from '../../data/weapons';
import { feigning, wallsUp } from '../abilities/hooks';
import { mudPace } from '../capture/bellState';
import { gearWeapon } from '../combat/gear';
import { squadCombatOf } from '../combat/state';
import type { Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';
import { shy } from './warState';

/**
 * Accuracy multiplier of the squad's shots on the move (in place of the gait's), or 0 when it may not
 * shoot on the move (the no kiting rule holds).
 */
export function moveShot(world: World, sq: Squad): number {
  const id = sq.type.id;
  if (id === YABUSAME.unit) return nationFx(world, sq.owner).yabusame ? YABUSAME.aim : 0;
  if (id === FURUSIYYA.unit) return nationFx(world, sq.owner).furusiyya ? FURUSIYYA.aim : 0;
  // Mongol horse archers shoot backwards in a Feigned Retreat (round 17).
  if (feigning(sq)) return FEINT.aim;
  return 0;
}

/** True when the squad shoots on the move at a trot only (Yabusame): no shots at a gallop. */
export const trotOnly = (sq: Squad): boolean => sq.type.id === YABUSAME.unit;

/**
 * Pace multiplier of a Yabusame squad on the move: YABUSAME.trot while it has a living target within its
 * range (plus YABUSAME.reach), so its men count as walking and shoot. Round 17: men behind Walking Walls
 * and horses shy of a Stampede are slower too. 1 for every other squad.
 */
export function trotPace(world: World, sq: Squad): number {
  const mud = mudPace(world, sq);
  if (mud < 1) return mud;
  if (wallsUp(sq)) return WALLS.pace;
  if (sq.type.mount !== 'none' && shy(sq, world.time)) return STAMPEDE.shyPace;
  if (sq.type.id !== YABUSAME.unit || sq.target === -1 || sq.path.length === 0 || sq.retreating || sq.charging) return 1;
  if (!nationFx(world, sq.owner).yabusame || sq.stance === 'holdFire') return 1;
  const t = world.getSquad(sq.target);
  if (t === undefined || t.destroyed) return 1;
  const sc = squadCombatOf(sq);
  if (sc.fleeRun) return 1;
  const tc = squadCombatOf(t);
  const range = gearWeapon(sc.gear, RANGED[sq.type.ranged!]).range;
  const dx = tc.cx - sq.anchor.x;
  const dz = tc.cz - sq.anchor.z;
  const reach = range + YABUSAME.reach + tc.radius;
  return dx * dx + dz * dz <= reach * reach ? YABUSAME.trot : 1;
}
