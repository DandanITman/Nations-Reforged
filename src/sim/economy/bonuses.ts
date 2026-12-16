// Relic, wonder and landmark bonuses (docs/TECH.md sections 26.2 to 26.4, GDD 5.9 and 12.2): what a
// player's housed relics, standing finished wonders and held Observatory landmark give, worked out once
// a second into PlayerEcon.bonus. Gathering, research, trade, age costs, healing and priest training
// read it where they happen; melee skill goes onto the per-player boosted unit types; the integrity bonuses
// (Tower of London, Iron Crown) scale each structure's integrity and maximum; sight is the vision
// module's to apply (sightMul).

import { LANDMARK } from '../../data/objectives';
import { RELICS, type RelicDef } from '../../data/relics';
import { BUILDINGS } from '../../data/buildings';
import { getWonder } from '../../data/wonders';
import { keepIntegrityMul } from '../signature/state';
import { theodosianMul } from '../nations/theodosian';
import type { Building } from '../types';
import type { World } from '../World';
import { boostAll } from './players';
import { econOf, freshBonus, type EconState, type PlayerBonus } from './state';
import { BONUS_PHASE, BONUS_TICKS, KEEP_CUT_MAX, LANDMARK_RESEARCH } from './tuning';

const relicById = new Map<string, RelicDef>(RELICS.map((r) => [r.id, r]));

/** Sight multiplier of a player's units and buildings (the Lighthouse of Alexandria); 1 without one. */
export function sightMul(world: World, player: number): number {
  return econOf(world).players[player]?.bonus.sight ?? 1;
}

const NONE: Readonly<PlayerBonus> = freshBonus();

/** A player's current relic, wonder and landmark bonuses (read-only; neutral values when none). */
export function bonusOf(world: World, player: number): Readonly<PlayerBonus> {
  return econOf(world).players[player]?.bonus ?? NONE;
}

/** True when `t` is the standing, finished temple holding a relic for its owner. */
const housedIn = (t: Building | undefined, owner: number): boolean => t !== undefined && t.state === 'done' && t.owner === owner;

const KEYS = Object.keys(NONE) as (keyof PlayerBonus)[];

/** Copy every field of `from` into `to`; true when any changed. */
function assign(to: PlayerBonus, from: PlayerBonus): boolean {
  let changed = false;
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i]!;
    if (to[k] !== from[k]) {
      to[k] = from[k];
      changed = true;
    }
  }
  return changed;
}

/** Scratch of one refresh: the bonuses being summed per player and the Iron Crown cut per player. */
interface Scratch {
  next: PlayerBonus[];
  keepCut: Float64Array;
}
const scratches = new WeakMap<EconState, Scratch>();

function scratchOf(st: EconState): Scratch {
  const n = st.players.length;
  let s = scratches.get(st);
  if (s === undefined || s.next.length !== n) {
    s = { next: st.players.map(() => freshBonus()), keepCut: new Float64Array(n) };
    scratches.set(st, s);
  }
  for (let p = 0; p < n; p++) assign(s.next[p]!, NONE);
  s.keepCut.fill(0);
  return s;
}

/** Work out every player's bonuses now. Skill changes go onto their squads at once. */
export function refreshBonuses(world: World, st: EconState = econOf(world)): void {
  const n = st.players.length;
  const { next, keepCut } = scratchOf(st);

  // Wonders first: Karnak raises what relics give.
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'wonder' || b.state !== 'done' || b.variant === null) continue;
    const def = getWonder(b.variant);
    const bn = next[b.owner];
    if (def === undefined || bn === undefined) continue;
    switch (def.bonus) {
      case 'skill':
        bn.skill += def.value;
        break;
      case 'research':
        bn.research += def.value;
        break;
      case 'trade':
        bn.trade += def.value;
        break;
      case 'vision':
        bn.sight += def.value;
        break;
      case 'priests':
        bn.priestTrain = Math.min(bn.priestTrain, 1 / (1 + def.value));
        bn.priestHeal = Math.max(bn.priestHeal, 2);
        bn.relic = Math.max(bn.relic, 1 + def.value);
        break;
      case 'ageCost':
        bn.ageCost *= 1 - def.value;
        break;
      case 'cityDefense':
        bn.walls *= 1 + def.value;
        break;
      case 'great':
        break;
    }
  }

  // Reliquary (Temple tech) raises what relics give, on top of Karnak.
  for (let p = 0; p < n; p++) next[p]!.relic *= st.players[p]!.fx.relicMul;

  // Housed relics.
  const relics = world.relics;
  let cut = false;
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i]!;
    if (r.temple < 0 || r.owner < 0) continue;
    const bn = next[r.owner];
    const def = relicById.get(r.type);
    if (bn === undefined || def === undefined || !housedIn(world.getBuilding(r.temple), r.owner)) continue;
    const v = def.value * bn.relic;
    switch (def.bonus) {
      case 'gather':
        bn.gather += v;
        break;
      case 'skill':
        bn.skill += v;
        break;
      case 'research':
        bn.research += v;
        break;
      case 'heal':
        bn.homeHeal = Math.max(bn.homeHeal, v);
        break;
      case 'trade':
        bn.trade += v;
        break;
      case 'defense':
        keepCut[r.owner] = Math.min(KEEP_CUT_MAX, keepCut[r.owner]! + v);
        cut = true;
        break;
    }
  }
  if (cut) for (let p = 0; p < n; p++) if (keepCut[p]! > 0) next[p]!.keep = 1 / (1 - keepCut[p]!);

  // The Observatory: the landmark's holder in the Enlightenment age researches faster.
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i]!;
    if (o.kind !== 'landmark' || o.owner < 0) continue;
    const bn = next[o.owner];
    const age = world.playerStates[o.owner]?.age ?? 0;
    if (bn === undefined || LANDMARK[Math.min(LANDMARK.length - 1, age)]?.bonus !== 'research') continue;
    const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
    if (b !== undefined && b.state === 'razed') continue;
    bn.research += LANDMARK_RESEARCH;
  }

  for (let p = 0; p < n; p++) {
    const pe = st.players[p]!;
    const before = pe.bonus.skill;
    if (!assign(pe.bonus, next[p]!)) continue;
    if (pe.bonus.skill !== before) {
      // Boosted unit types carry the skill: build them again and give every squad its type now.
      pe.types.clear();
      boostAll(world, p);
    }
  }
  applyIntegrity(world, st);
}

/**
 * Integrity multiplier a structure should carry for its owner's bonuses. Play-test round 10b: England's
 * Royal Keep makes the towers, gates, walls and forts of its city tougher (sim/signature).
 * Rome's Theodosian Walls make its masonry walls, gates and towers tougher (sim/nations/theodosian.ts).
 */
function integrityMul(world: World, st: EconState, b: Building): number {
  const pe = st.players[b.owner];
  if (pe === undefined) return 1;
  const bn = pe.bonus;
  const fx = pe.fx;
  switch (b.type) {
    case 'town_hall':
      return bn.walls * bn.keep * fx.wallMul * fx.keepMul;
    case 'tower':
      return bn.walls * bn.keep * fx.wallMul * fx.keepMul * keepIntegrityMul(world, b) * theodosianMul(world, b);
    case 'wall':
    case 'gate':
      return bn.walls * fx.wallMul * keepIntegrityMul(world, b) * theodosianMul(world, b);
    default:
      return keepIntegrityMul(world, b);
  }
}

/**
 * Scale each wall piece and Town Hall's integrity and maximum to its owner's bonuses. A maximum that
 * someone else changed since (a wall upgrade) is taken as the new unboosted base.
 */
function applyIntegrity(world: World, st: EconState): void {
  const recs = st.integrity;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const t = b.type;
    const district = BUILDINGS[t].kind === 'normal' && world.players[b.owner]?.nation === 'byzantines';
    if (!district && !recs.has(b.id) && t !== 'town_hall' && t !== 'tower' && t !== 'wall' && t !== 'gate' && BUILDINGS[t].kind !== 'fort') continue;
    let rec = recs.get(b.id);
    if (rec !== undefined && rec.max !== b.maxIntegrity) rec = undefined;
    const cur = rec?.mul ?? 1;
    const want = integrityMul(world, st, b) * (district ? 1.15 : 1);
    if (want === cur) continue;
    const k = want / cur;
    b.maxIntegrity *= k;
    b.integrity = Math.min(b.maxIntegrity, b.integrity * k);
    if (want === 1) recs.delete(b.id);
    else recs.set(b.id, { mul: want, max: b.maxIntegrity });
  }
  // Forget buildings that left the world.
  if (recs.size > 0 && world.tick % (BONUS_TICKS * 30) === BONUS_PHASE) {
    for (const id of recs.keys()) if (world.getBuilding(id) === undefined) recs.delete(id);
  }
}

/** Once a second (on BONUS_PHASE): work the bonuses out again. */
export function stepBonuses(world: World, st: EconState): void {
  if (world.tick % BONUS_TICKS !== BONUS_PHASE) return;
  refreshBonuses(world, st);
}
