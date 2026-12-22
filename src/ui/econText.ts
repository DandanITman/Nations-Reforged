// Text and rule helpers for the economy UI (docs/TECH.md section 22): amounts, rates, costs, shortfalls,
// times with research bonuses, and the reasons a button is greyed out. Plain functions, no DOM.

import { AGES, ageDef } from '../data/ages';
import { libraryLimit } from '../data/library';
import type { NationId } from '../data/nations';
import { RESOURCES, RESOURCE_NAMES, type Cost, type Resource } from '../data/resources';
import { TECHS, type TechDef, type TechTrack } from '../data/techs';
import type { PlayerState } from '../sim/types';
import type { World } from '../sim/World';

/** Highest age (Information). */
export const MAX_AGE = AGES.length;
/** First age with Oil (Industrial, GDD 6.1). */
export const OIL_AGE = 6;

/** Whole amount for the top bar: 1234 -> "1234", 12345 -> "12.3k", 1234567 -> "1.23M". */
export function formatAmount(n: number): string {
  const v = Math.max(0, Math.floor(n));
  if (v < 10000) return String(v);
  if (v < 1e6) return `${(Math.floor(v / 100) / 10).toFixed(1)}k`;
  return `${(Math.floor(v / 1e4) / 100).toFixed(2)}M`;
}

/** Rate per minute, small under each resource: "+24/m", "0/m". */
export function formatRate(perMin: number): string {
  const v = Math.round(perMin);
  return v > 0 ? `+${v}/m` : `${v}/m`;
}

/** Seconds as "40 s", or "1:05" from a minute up. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/** Positive entries of a cost in resource order. */
export function costEntries(cost: Cost): [Resource, number][] {
  const out: [Resource, number][] = [];
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    if (n > 0) out.push([r, Math.round(n)]);
  }
  return out;
}

/** "150 Timber, 50 Wealth", or "Free". */
export function costText(cost: Cost): string {
  const parts = costEntries(cost).map(([r, n]) => `${n} ${RESOURCE_NAMES[r]}`);
  return parts.length > 0 ? parts.join(', ') : 'Free';
}

/** "+100 Food, +100 Timber" (age bonuses), or '' when empty. */
export function bonusText(cost: Cost): string {
  return costEntries(cost)
    .map(([r, n]) => `+${n} ${RESOURCE_NAMES[r]}`)
    .join(', ');
}

/** True when `stock` covers every part of `cost`. */
export function canAfford(cost: Cost, stock: Readonly<Record<Resource, number>>): boolean {
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    if (n > 0 && stock[r] < n) return false;
  }
  return true;
}

/** "Need 40 more Timber" for the first resource short (resource order), or '' when affordable. */
export function shortfallText(cost: Cost, stock: Readonly<Record<Resource, number>>): string {
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    if (n > 0 && stock[r] < n) return `Need ${Math.ceil(n - stock[r])} more ${RESOURCE_NAMES[r]}`;
  }
  return '';
}

/** A cost scaled by k, each part rounded. */
export function scaleCost(cost: Cost, k: number): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const n = cost[r];
    if (n !== undefined && n > 0) out[r] = Math.round(n * k);
  }
  return out;
}

/** "Classical Age". */
export const ageName = (age: number): string => ageDef(age).name;

/** Share done (0 to 1) of the next age `player` is researching at a Town Hall, or 0. */
export function ageAdvance(world: World, player: number): number {
  for (const b of world.buildings) {
    if (b.research?.id === 'age' && b.owner === player) return Math.min(1, b.research.progress / Math.max(0.01, b.research.time));
  }
  return 0;
}

/** "Needs the Classical Age". */
export const needsAgeText = (age: number): string => `Needs the ${ageName(age)}`;

export function hasTech(ps: PlayerState, id: string): boolean {
  return ps.techs.includes(id);
}

/** Train time after Standing Army (Military 2: 15 percent less) and Conscription (10 percent less). */
export function trainTimeFor(ps: PlayerState, base: number): number {
  return base * (hasTech(ps, 'military_2') ? 0.85 : 1) * (hasTech(ps, 'conscription') ? 0.9 : 1);
}

/** Research time after Writing and Printing (Science 1 and 3: 15 percent off each). */
export function researchTimeFor(ps: PlayerState, base: number): number {
  const n = Number(hasTech(ps, 'science_1')) + Number(hasTech(ps, 'science_3'));
  return base * (1 - 0.15 * n);
}

/** Price of the age after the player's current one (Science 3 and 4: 10 percent off each). */
export function ageUpCost(ps: PlayerState): Cost {
  const n = Number(hasTech(ps, 'science_3')) + Number(hasTech(ps, 'science_4'));
  return scaleCost(ageDef(ps.age + 1).cost, 1 - 0.1 * n);
}

/** Price of a line upgrade to a unit that costs `cost`: 3 x half its cost (TECH 22.2). */
export function upgradeCost(cost: Cost): Cost {
  return scaleCost(cost, 1.5);
}

/**
 * The next level of a library track the player has not researched (nor `queued`, when given), or null
 * when the track is done.
 */
export function nextTech(ps: PlayerState, track: TechTrack, nation: NationId, queued?: (id: string) => boolean): TechDef | null {
  let best: TechDef | null = null;
  for (const t of TECHS) {
    if (t.track !== track || t.level > libraryLimit(nation) || hasTech(ps, t.id) || queued?.(t.id) === true) continue;
    if (!best || t.level < best.level) best = t;
  }
  return best;
}

/**
 * Why a tech cannot be researched now ('' when it can). `busy`: this library is researching;
 * `elsewhere`: another own library is researching the same tech.
 */
export function techBlockReason(ps: PlayerState, tech: TechDef, busy: boolean, elsewhere = false): string {
  if (busy) return 'Library is busy';
  if (elsewhere) return 'Being researched at another Library';
  if (ps.age < tech.minAge) return needsAgeText(tech.minAge);
  if (tech.requires !== null) {
    const prev = TECHS.find((t) => t.id === tech.requires);
    if (prev && !hasTech(ps, prev.id)) return `Needs ${prev.name} first`;
  }
  return shortfallText(tech.cost, ps.resources);
}

/** Why the next age cannot be researched now ('' when it can). `busy`: this Town Hall is on it; `elsewhere`: another Town Hall is. */
export function ageUpBlockReason(ps: PlayerState, busy: boolean, elsewhere = false): string {
  if (ps.age >= MAX_AGE) return 'Highest age reached';
  if (busy) return 'Town Hall is busy';
  if (elsewhere) return 'Another Town Hall is researching it';
  return shortfallText(ageUpCost(ps), ps.resources);
}

/** Population warning for a unit that takes `pop` ('' when it fits or takes none). The queue still takes it and waits. */
export function popWarning(ps: PlayerState, pop: number): string {
  return pop > 0 && ps.pop + pop > ps.popCap ? 'Population cap reached: training waits. Build houses' : '';
}

/** Library track names in panel order. */
export const TRACKS: readonly TechTrack[] = ['military', 'civic', 'commerce', 'science'];

export const TRACK_NAMES: Record<TechTrack, string> = {
  military: 'Military',
  civic: 'Civic',
  commerce: 'Commerce',
  science: 'Science',
};
