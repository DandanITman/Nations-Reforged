// Japan's uniques (play-test round 10b, data/japan.ts; builder japan-egypt): the fast nation.
//   Hayagake: faster Japanese foot (economy/players.ts effectiveType reads hayagakeRun).
//   Bushido: the last stand of shock squads at half strength (combat/melee.ts skill, combat/scan.ts and
//     units/movement.ts pace, melee.ts swings read these; stepJapan gives the shout).
//   Metsubushi: the Shinobi's smoke (ability effects/metsubushi.ts, ./smoke.ts).
//   Yabusame: shooting at a trot (./onTheMove.ts).
//   Umadome Fences: bamboo fences (ability effects/umadome.ts).
//   Nagashino Volley: the general's signal volley (./nagashino.ts, generals/index.ts).
// Reads are allocation free: they run per blow and per soldier step.

import { BUSHIDO, HAYAGAKE } from '../../data/japan';
import type { UnitTypeDef } from '../../data/units';
import { squadCombatOf } from '../combat/state';
import type { Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';
import { stepSmoke } from './smoke';

/** Japanese foot soldiers (not crews, not riders): the ones Hayagake speeds up. */
const foot = (t: UnitTypeDef): boolean => t.nation === 'japan' && t.role === 'military' && t.mount === 'none' && t.gun === null && t.special === null;

/** Hayagake: run and charge speed multiplier of `owner`'s type `t` (1 without it). */
export function hayagakeRun(world: World, owner: number, t: UnitTypeDef): number {
  return foot(t) && nationFx(world, owner).hayagake ? HAYAGAKE.speed : 1;
}

/** Techs that change the boosted unit types when researched (economy/research.ts boosts every squad then). */
// England's Warwolf Siege Train and Rome's Marian Reforms (builder england-rome) change types too.
export const TYPE_TECHS: ReadonlySet<string> = new Set(['hayagake', 'warwolf_train', 'marian_reforms']);

// ---- Bushido ----

/** True when the squad makes Bushido's last stand: an own shock squad at half its men or fewer. */
export function lastStand(world: World, sq: Squad): boolean {
  if (sq.type.line !== 'shock' || sq.type.role !== 'military') return false;
  if (!nationFx(world, sq.owner).bushido) return false;
  const alive = squadCombatOf(sq).alive;
  return alive > 0 && alive <= sq.soldiers.length * BUSHIDO.share;
}

/** Melee skill Bushido adds to a man of `sq` (0 when it makes no last stand). */
export const bushidoSkill = (world: World, sq: Squad): number => (lastStand(world, sq) ? BUSHIDO.skill : 0);

/** The fatigue that slows a man of `sq`: none in a last stand. */
export const bushidoFatigue = (world: World, sq: Squad, fatigue: number): number => (fatigue > 0 && lastStand(world, sq) ? 0 : fatigue);

/** Squads that gave their last stand shout (once each). */
const shouted = new WeakSet<Squad>();

/** Once a second per squad: a squad that just dropped to half shouts (its free men cheer, the sim 'cheer'). */
function stepBushido(world: World): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || (world.tick + sq.id) % 20 !== 0 || shouted.has(sq) || !lastStand(world, sq)) continue;
    shouted.add(sq);
    const men = sq.soldiers;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (!so.alive || so.foe !== -1) continue;
      if (so.action !== 'none' && time < so.actionStart + so.actionDur) continue;
      so.action = 'cheer';
      so.actionStart = time;
      so.actionDur = BUSHIDO.shout;
    }
  }
}

/** One tick of Japan's uniques that act on their own. */
export function stepJapan(world: World): void {
  stepSmoke(world);
  stepBushido(world);
}
