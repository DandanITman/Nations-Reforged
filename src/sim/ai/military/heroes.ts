// The AI's hero (play-test round 4, sim/heroes). The first four heroes cry as soon as the cry is ready while
// the hero, or at least HERO_CRY_SQUADS of its own squads within the cry's radius, are in a fight. The nine
// expansion heroes (round 17, sim/heroes/cries.ts) each wait for the moment their own cry is for. Training
// the hero is the Strategist's (wantUnits). Like every AI action it is a command (heroAbility), so a
// replayed save does the same.

import { heroAbilityOf, type HeroAbilityDef } from '../../../data/heroes';
import { isExpansion, type ExpansionId } from '../../../data/nations';
import { hpPerMan } from '../../../data/counters';
import { slotOf } from '../../abilities/state';
import { hostile } from '../../cities/sides';
import { heroAbilityProblem, isHero } from '../../heroes';
import { deserters, drillYard, hurtSquads, lost, roofs, spentRiders } from '../../heroes/cries';
import type { Squad } from '../../types';
import { aliveCount } from '../../units/formation';
import type { Mil } from './ctx';

/** Own squads in a fight near the hero that call for the cry when he is not fighting himself. */
const HERO_CRY_SQUADS = 2;

/** One think: cast each own hero's war cry when it is ready and the fight is on. */
export function useHeroes(m: Mil): void {
  const military = m.forces.military;
  for (let i = 0; i < military.length; i++) {
    const h = military[i]!;
    if (!isHero(h) || heroAbilityProblem(m.world, h) !== null) continue;
    const def = heroAbilityOf(h.type.id)!;
    const n = def.nation;
    if (!(isExpansion(n) ? MOMENT[n](m, h, def) : inFight(m, h, def))) continue;
    if (!m.issue({ kind: 'heroAbility', player: m.me, squad: h.id })) continue;
    // The truce is there to walk out of a lost fight.
    if (n === 'haudenosaunee') m.issue({ kind: 'retreat', player: m.me, squadIds: scene(m, h, def).own.map((s) => s.id) });
  }
}

/** The hero fights, or enough own squads within the cry's radius do. */
const inFight = (m: Mil, h: Squad, def: HeroAbilityDef): boolean =>
  h.engaged || h.charging || scene(m, h, def).own.filter((s) => s !== h && s.engaged).length >= HERO_CRY_SQUADS;

/** Own squads, and the enemy squads the AI sees, within the cry's radius, and their men. */
function scene(m: Mil, h: Squad, def: HeroAbilityDef) {
  const { world, me } = m;
  const near = world.squads.filter((s) => !s.destroyed && s.garrison < 0 && s.type.role === 'military' && Math.hypot(s.anchor.x - h.anchor.x, s.anchor.z - h.anchor.z) <= def.radius);
  const own = near.filter((s) => s.owner === me && !s.retreating);
  const foes = near.filter((s) => hostile(world, me, s.owner) && world.vision.squadVisible(me, s));
  return { own, foes, men: menOf(own), foeMen: menOf(foes), full: own.reduce((n, s) => n + s.type.squadSize, 0) };
}
const menOf = (list: readonly Squad[]): number => list.reduce((n, s) => n + aliveCount(s), 0);

/** The moment each expansion hero waits for. */
const MOMENT: Readonly<Record<ExpansionId, (m: Mil, h: Squad, def: HeroAbilityDef) => boolean>> = {
  // Two squads of foot in the fight with him.
  inca: (m, h, def) => scene(m, h, def).own.filter((s) => s.type.mount === 'none' && s.engaged).length >= 2,
  // A fight he is winning, with two squads about to fall, or the last one.
  mexica(m, h, def) {
    const s = scene(m, h, def);
    const weak = s.foes.filter((e) => aliveCount(e) <= e.type.squadSize * 0.4).length;
    return inFight(m, h, def) && s.men >= s.foeMen * 0.8 && weak >= Math.min(2, s.foes.length) && weak > 0;
  },
  // Two squads of riders that would wait 12 s or more, with the enemy still there.
  mongols: (m, h, def) =>
    spentRiders(m.world, h, def).filter((s) => slotOf(s, 'feignedRetreat')!.readyAt - m.world.time >= 12).length >= 2 && scene(m, h, def).foes.length > 0,
  // A lost fight: half her men are down and the enemy has many more.
  haudenosaunee(m, h, def) {
    const s = scene(m, h, def);
    return inFight(m, h, def) && s.men > 1 && s.men <= s.full * 0.6 && s.foeMen >= s.men * 1.4;
  },
  // A fight in which the squads near him have lost a quarter of their health.
  khmer(m, h, def) {
    const s = scene(m, h, def);
    const hurt = hurtSquads(m.world, h, def).reduce((n, q) => n + lost(q), 0);
    return s.foes.length > 0 && hurt >= 0.25 * s.own.reduce((n, q) => n + q.type.squadSize * hpPerMan(q.type), 0);
  },
  // Two squads in a real fight, which they mean to win.
  byzantines(m, h, def) {
    const s = scene(m, h, def);
    return s.own.filter((q) => q.engaged).length >= 2 && s.foeMen >= s.men * 0.6 && s.foeMen <= s.men * 2.5;
  },
  // Two roofs in sight at least.
  kievan_rus: (m, h, def) => roofs(m.world, h, def).filter((b) => m.world.vision.visible(m.me, b.x, b.z)).length >= 2,
  // A squad with a good part of its training to go.
  chinese(m, h) {
    const item = drillYard(m.world, h)?.queue[0];
    return item !== undefined && item.time - item.progress >= Math.min(12, item.time * 0.6);
  },
  // Any squad that is worth having: two men or more.
  persians(m, h, def) {
    const s = deserters(m.world, h, def);
    return s !== null && aliveCount(s) >= 2 && m.world.vision.squadVisible(m.me, s);
  },
};
