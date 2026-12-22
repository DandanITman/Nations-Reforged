// What the hero's war cry button shows (play-test round 4, sim/heroes): the selected own hero and his war
// cry (name, help, cooldown, why greyed). Plain data, no DOM. Play-test round 10: the button is part of
// the general's group (SkillBar.ts); the old hero bar is gone.

import { heroAbilityOf, HERO } from '../data/heroes';
import { heroAbilityProblem, heroCooldown, isHero } from '../sim/heroes';
import type { Squad } from '../sim/types';
import type { World } from '../sim/World';
import { formatDuration } from './econText';

/** The first selected own living hero, or null. */
export function selectedHero(world: World, selected: Iterable<number>, player: number): Squad | null {
  let first: Squad | null = null;
  for (const id of selected) {
    const sq = world.getSquad(id);
    if (sq && sq.owner === player && isHero(sq) && !sq.destroyed && (first === null || sq.id < first.id)) first = sq;
  }
  return first;
}

export interface HeroView {
  name: string;
  /** The button's tooltip: what the cry does, how long, how far, the cooldown, the aura. */
  help: string;
  cooldown: number;
  /** Seconds until ready (0 ready). */
  left: number;
  /** Why the button is greyed ('' when it can be cast). */
  reason: string;
}

/** The war cry button of a hero, or null when the hero has none. */
export function heroView(world: World, hero: Squad): HeroView | null {
  const def = heroAbilityOf(hero.type.id);
  if (def === undefined) return null;
  const cd = heroCooldown(world, hero.id);
  let reason = '';
  if (cd > 0) reason = `Ready in ${formatDuration(cd)}`;
  else if (hero.garrison >= 0) reason = 'The hero is in shelter';
  else reason = heroAbilityProblem(world, hero) ?? '';
  const help =
    `${def.name}: ${def.help}` +
    (def.duration > 0 ? ` Lasts ${formatDuration(def.duration)}.` : '') +
    (def.radius > 0 ? ` Within ${def.radius} m.` : '') +
    ` Cooldown ${formatDuration(def.cooldown)}.` +
    (def.counter !== undefined ? `\nWhat stops it: ${def.counter}` : '') +
    `\nAura: own squads within ${HERO.auraRadius} m shrug off ${Math.round(HERO.auraSpare * 100)} percent of hits.`;
  return { name: def.name, help, cooldown: def.cooldown, left: Math.max(0, cd), reason };
}
