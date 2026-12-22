// The war cries of the nine expansion heroes (play-test round 17, data/heroes.ts CRY and HERO_ABILITIES): one
// of its own per nation. Each entry has `problem` (why it would do nothing now, so no cast is wasted) and
// `cast`, which does it and returns the places it reached (render draws something there). Cries that last
// leave a mark on the squads they reach (buffs.ts); index.ts stepHeroes calls `step` each tick while they
// last and `end` when they run out. State is beside the world, not saved: saves replay the commands.

import type { Vec2 } from '../../core/math';
import { CRY, type HeroAbilityDef } from '../../data/heroes';
import { hpPerMan } from '../../data/counters';
import type { ExpansionId } from '../../data/nations';
import { slotOf } from '../abilities/state';
import { hostile } from '../cities/sides';
import { footprintDistance } from '../combat/structureHits';
import { squadCombatOf } from '../combat/state';
import { addFire } from '../combat/torches';
import { reinforce } from '../economy/cityHeal';
import { econOf } from '../economy/state';
import { unitType } from '../economy/training';
import { changeOwner } from '../objectives/util';
import { isPiece } from '../structures';
import type { Building, Squad } from '../types';
import { aliveCount } from '../units/formation';
import type { World } from '../World';
import { heroBuffOf, hiddenFrom } from './buffs';

/** A lasting cry under way. */
export interface Running {
  hero: number;
  owner: number;
  def: HeroAbilityDef;
  until: number;
  /** Where he called it, and the squads it reached. */
  x: number;
  z: number;
  squads: Squad[];
}

interface OwnCry {
  problem?(world: World, h: Squad, def: HeroAbilityDef): string | null;
  cast(world: World, h: Squad, def: HeroAbilityDef): readonly Squad[] | readonly Building[];
  step?(world: World, run: Running): void;
  end?(world: World, run: Running): void;
}

/** Living squads in the open within `r` of the hero (himself too) that `kind` accepts. */
function near(world: World, h: Squad, r: number, kind: (s: Squad) => boolean): Squad[] {
  return world.squads.filter((s) => !s.destroyed && s.garrison < 0 && gap(s, h.anchor) <= r && kind(s));
}
const gap = (s: Squad, p: Vec2): number => Math.hypot(s.anchor.x - p.x, s.anchor.z - p.z);
/** Not a loose elephant of the Khmer Last Bell: it is nobody's soldier. */
const soldiers = (s: Squad): boolean => s.type.role === 'military' && !s.riderless;
const onFoot = (s: Squad): boolean => soldiers(s) && s.type.mount === 'none' && s.gun === null && s.type.gun === null;

/** Own squads nearby that stand with Theodora: soldiers who are not running already. */
export const criers = (world: World, h: Squad, def: HeroAbilityDef): Squad[] => near(world, h, def.radius, (s) => s.owner === h.owner && soldiers(s) && !s.retreating);

/** Riders nearby who wait for their next Feigned Retreat. */
export const spentRiders = (world: World, h: Squad, def: HeroAbilityDef): Squad[] =>
  near(world, h, def.radius, (s) => s.owner === h.owner && (slotOf(s, 'feignedRetreat')?.readyAt ?? 0) > world.time);

/** Own squads nearby with health to get back (Jayavarman): not engines. */
export const hurtSquads = (world: World, h: Squad, def: HeroAbilityDef): Squad[] =>
  criers(world, h, def).filter((s) => s.gun === null && s.type.gun === null && lost(s) > 0);
/** Health (HP) the squad has lost. */
export const lost = (s: Squad): number => (s.type.squadSize - aliveCount(s)) * hpPerMan(s.type) + Math.max(0, s.hurt);

/** The enemy squad that would join Cyrus: beaten down to CRY.men men; the most men first, then the nearest. */
export function deserters(world: World, h: Squad, def: HeroAbilityDef): Squad | null {
  let best: Squad | null = null;
  let score = -Infinity;
  for (const s of near(world, h, def.radius, (e) => soldiers(e) && e.type.special === null && e.gun === null && e.type.gun === null)) {
    const n = aliveCount(s);
    if (!hostile(world, h.owner, s.owner) || world.players[s.owner]?.neutral === true || hiddenFrom(s, h.owner)) continue;
    if (n > CRY.men || n > s.type.squadSize * CRY.left) continue;
    const v = n * 100 - gap(s, h.anchor);
    if (v > score) {
      score = v;
      best = s;
    }
  }
  return best;
}

/** The enemy buildings Olga's birds would fly to: the nearest that burn, not walls, not ditches. */
export function roofs(world: World, h: Squad, def: HeroAbilityDef): Building[] {
  const { x, z } = h.anchor;
  return world.buildings
    .filter((b) => b.state !== 'razed' && !b.concealed && !isPiece(b) && b.type !== 'ditch' && hostile(world, h.owner, b.owner))
    .map((b) => ({ b, d: footprintDistance(b, x, z) }))
    .filter((o) => o.d <= def.radius)
    .sort((p, q) => p.d - q.d || p.b.id - q.b.id)
    .slice(0, CRY.birds)
    .map((o) => o.b);
}
/** Seconds a bird flies from (x, z) to building `b`. */
export const birdFlight = (x: number, z: number, b: Vec2): number => CRY.rise + Math.hypot(b.x - x, b.z - z) / CRY.birdSpeed;

/** The nearest own Barracks with a squad still in training, or null. */
export function drillYard(world: World, h: Squad): Building | null {
  let best: Building | null = null;
  let bd = Infinity;
  for (const b of world.buildings) {
    const q = b.queue[0];
    if (b.owner !== h.owner || b.type !== 'barracks' || b.state !== 'done' || q === undefined || q.time - q.progress < CRY.train) continue;
    const d = gap(h, b);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

/** Birds in the air: the building each flies to and when it lands. */
const flights = new WeakMap<World, { b: Building; owner: number; at: number }[]>();

/** Each tick: birds that land set their roof on fire. */
export function stepBirds(world: World): void {
  const list = flights.get(world);
  if (list === undefined || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    if (world.time < f.at) continue;
    list.splice(i, 1);
    if (hostile(world, f.owner, f.b.owner)) addFire(world, f.b, CRY.fire, f.owner);
  }
}

/** Enemy squads that stood near Itzcoatl on the last tick, per cry under way. */
const prey = new WeakMap<Running, Squad[]>();

export const CRIES: Readonly<Record<ExpansionId, OwnCry>> = {
  // Pachacuti: his foot fight as if from a hill (nations/warEdges.ts, effects/rollingStones.ts).
  inca: {
    problem: (world, h, def) => (near(world, h, def.radius, (s) => s.owner === h.owner && onFoot(s)).length === 0 ? 'None of your foot is near' : null),
    cast(world, h, def) {
      const mine = near(world, h, def.radius, (s) => s.owner === h.owner && onFoot(s));
      for (const s of mine) heroBuffOf(s).highUntil = world.time + def.duration;
      return mine;
    },
  },
  // Itzcoatl: an enemy squad that stood near him a tick ago and is gone now has fallen: one prestige.
  mexica: {
    problem: (world, h, def) => (near(world, h, def.radius, (s) => soldiers(s) && hostile(world, h.owner, s.owner)).length === 0 ? 'No enemy squad is near' : null),
    cast: () => [],
    step(world, run) {
      const h = world.getSquad(run.hero);
      for (const s of prey.get(run) ?? []) {
        if (!s.destroyed) continue;
        const ps = world.player(run.owner);
        ps.prestige = (ps.prestige ?? 0) + 1;
        world.events.push({ kind: 'cryPaid', owner: run.owner, squad: run.hero, x: s.anchor.x, z: s.anchor.z }, world.tick);
      }
      prey.set(run, h === undefined || h.destroyed ? [] : near(world, h, run.def.radius, (s) => soldiers(s) && hostile(world, run.owner, s.owner)));
    },
  },
  // Börte: fresh horses.
  mongols: {
    problem: (world, h, def) => (spentRiders(world, h, def).length === 0 ? 'No rider near needs fresh horses' : null),
    cast(world, h, def) {
      const riders = spentRiders(world, h, def);
      for (const s of riders) {
        slotOf(s, 'feignedRetreat')!.readyAt = world.time;
        for (const so of s.soldiers) so.fatigue = 0;
      }
      return riders;
    },
  },
  // Jigonhsasee: a truce. The hooks are in combat (melee, ranged, artillery, charge, siege, pin) and abilities.
  haudenosaunee: {
    problem: (world, h, def) => (near(world, h, def.radius, (s) => soldiers(s) && hostile(world, h.owner, s.owner)).length === 0 ? 'No enemy squad is near' : null),
    cast(world, h, def) {
      const all = near(world, h, def.radius, () => true);
      for (const s of all) heroBuffOf(s).truceUntil = world.time + def.duration;
      return all.filter(soldiers);
    },
  },
  // Jayavarman: the wounded stand up again.
  khmer: {
    problem: (world, h, def) => (hurtSquads(world, h, def).length === 0 ? 'No squad near is hurt' : null),
    cast(world, h, def) {
      const mine = hurtSquads(world, h, def);
      for (const s of mine) {
        const hp = hpPerMan(s.type);
        const had = aliveCount(s);
        const now = Math.min(s.type.squadSize * hp, had * hp - Math.max(0, s.hurt) + s.type.squadSize * hp * CRY.heal);
        const men = Math.max(had, Math.ceil(now / hp - 1e-9));
        for (let i = had; i < men; i++) reinforce(world, econOf(world), s, null);
        s.hurt = Math.max(0, men * hp - now);
      }
      return mine;
    },
  },
  // Theodora: they stand and take half damage (heroSpare), as long as they stay in the circle.
  byzantines: {
    cast(world, h, def) {
      const mine = criers(world, h, def);
      for (const s of mine) {
        const b = heroBuffOf(s);
        b.crySpare = def.spare;
        b.cryUntil = world.time + def.duration;
        b.stands = true;
      }
      return mine;
    },
    step(_world, run) {
      for (const s of run.squads) if (gap(s, run) > run.def.radius + CRY.slack) letGo(s);
    },
    end(_world, run) {
      for (const s of run.squads) letGo(s);
    },
  },
  // Olga: birds with burning threads.
  kievan_rus: {
    problem: (world, h, def) => (roofs(world, h, def).length === 0 ? `No enemy building within ${def.radius} m` : null),
    cast(world, h, def) {
      const list = roofs(world, h, def);
      const air = flights.get(world) ?? [];
      flights.set(world, air);
      for (const b of list) air.push({ b, owner: h.owner, at: world.time + birdFlight(h.anchor.x, h.anchor.z, b) });
      return list;
    },
  },
  // Wu Zetian: economy/training.ts sends the squad out on its next step.
  chinese: {
    problem(world, h) {
      const b = drillYard(world, h);
      if (b === null) return 'No squad is in training at a Barracks';
      const ps = world.player(h.owner);
      const pop = unitType(b.queue[0]!.typeId)?.pop ?? 0;
      return pop > 0 && ps.pop + pop > ps.popCap ? 'Population cap reached' : null;
    },
    cast(world, h) {
      const b = drillYard(world, h)!;
      b.queue[0]!.progress = b.queue[0]!.time;
      return [b];
    },
  },
  // Cyrus: a beaten enemy squad changes sides.
  persians: {
    problem: (world, h, def) => (deserters(world, h, def) === null ? `No beaten enemy squad within ${def.radius} m` : null),
    cast(world, h, def) {
      const s = deserters(world, h, def)!;
      changeOwner(world, [s], h.owner);
      squadCombatOf(s).attackedBy = -1;
      return [s];
    },
  },
};

function letGo(s: Squad): void {
  const b = heroBuffOf(s);
  if (!b.stands) return;
  b.stands = false;
  b.cryUntil = -Infinity;
}
