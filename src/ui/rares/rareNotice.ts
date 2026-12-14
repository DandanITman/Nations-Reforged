// The idle merchant card (docs/TECH.md section 31): when the human player has an idle merchant and a rare
// resource in its land has room for it (free, or shared by others' merchants, none of its own there), a
// corner card says so (at most once a minute of game time) and a click jumps to the site nearest an idle
// merchant (a free one first). Plain data, no DOM: RareWatch hands the card to the
// notification stack.

import { isIdleCivil } from '../../input/civilQueries';
import { MERCHANTS_PER_RARE } from '../../data/rares';
import { fillRareCounts, isMerchant, rareExplored, raresOf } from '../../input/rarePick';
import type { RareSite } from '../../sim/map/types';
import type { World } from '../../sim/World';
import { NOTE_LIFE, spec, withIcon, type NoteSpec } from '../noteCore';
import { rareName } from './rareText';

/** Least game time between two idle merchant cards (s). */
export const RARE_NOTICE_PERIOD = 60;
/** Game time between two looks at the merchants and sites (s): the scan is cheap but needs no more. */
export const RARE_CHECK_PERIOD = 2;

/** Lets something happen at most once per `period` of a clock (game time here). */
export class RateLimit {
  readonly period: number;
  private last = -Infinity;

  constructor(period: number) {
    this.period = period;
  }

  /** True when `period` has passed since the last take. */
  ready(now: number): boolean {
    return now - this.last >= this.period;
  }

  /** True (and the clock restarts at `now`) when ready; false otherwise. */
  take(now: number): boolean {
    if (!this.ready(now)) return false;
    this.last = now;
    return true;
  }

  /** Forget the last take. */
  reset(): void {
    this.last = -Infinity;
  }
}

/** An idle merchant with a rare site in the player's land that has room for it. */
export interface RareChance {
  /** The site nearest an idle merchant, a free one first (the card jumps there). */
  site: RareSite;
  /** Idle merchants of the player. */
  merchants: number;
  /** Free sites in the player's land that it has explored. */
  free: number;
  /** Sites there others' merchants share, with room left and none of the player's (0 when left out). */
  shared?: number;
}

/** Scratch for fillRareCounts. */
const ownScratch: number[] = [];

/**
 * The player's idle merchants and the rare sites in its land with room for one (explored, none of its own
 * merchants there, fewer than MERCHANTS_PER_RARE in all), or null when either is missing. `counts` is
 * scratch for fillRareCounts.
 */
export function idleMerchantChance(world: World, player: number, counts: number[] = []): RareChance | null {
  if (player < 0) return null;
  const sites = raresOf(world);
  if (sites.length === 0) return null;
  const own = ownScratch;
  fillRareCounts(world, counts, player, own);
  let free = 0;
  let shared = 0;
  for (let i = 0; i < sites.length; i++) {
    if (!siteOpen(world, player, sites[i]!, counts[i]!, own[i]!)) continue;
    if (counts[i] === 0) free++;
    else shared++;
  }
  if (free + shared === 0) return null;
  let merchants = 0;
  let best: RareSite | null = null;
  let bestFree = false;
  let bestD2 = Infinity;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.owner !== player || !isMerchant(sq) || sq.garrison >= 0 || !isIdleCivil(sq)) continue;
    merchants++;
    for (let j = 0; j < sites.length; j++) {
      const s = sites[j]!;
      if (!siteOpen(world, player, s, counts[j]!, own[j]!)) continue;
      const isFree = counts[j] === 0;
      if (bestFree && !isFree) continue;
      const dx = s.x - sq.anchor.x;
      const dz = s.z - sq.anchor.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2 || (isFree && !bestFree)) {
        bestD2 = d2;
        best = s;
        bestFree = isFree;
      }
    }
  }
  return best !== null ? { site: best, merchants, free, shared } : null;
}

/**
 * A site the player could send a merchant to now (`count` merchants hold it, `own` of them the player's): in
 * its land, explored, none of its merchants there, room left.
 */
function siteOpen(world: World, player: number, s: RareSite, count: number, own: number): boolean {
  return own === 0 && count < MERCHANTS_PER_RARE && world.territory.ownerAt(s.x, s.z) === player && rareExplored(world, player, s);
}

/**
 * The card's words: "Idle merchant: free Spices in your land", "2 idle merchants: 3 free rare resources in your
 * land"; with shared sites among them, "Idle merchant: Spices with room in your land", "2 idle merchants: 3 rare
 * resources with room in your land".
 */
export function rareNoticeText(c: RareChance): string {
  const who = c.merchants === 1 ? 'Idle merchant' : `${c.merchants} idle merchants`;
  const shared = c.shared ?? 0;
  const n = c.free + shared;
  if (shared === 0) return `${who}: ${n === 1 ? `free ${rareName(c.site.kind)}` : `${n} free rare resources`} in your land`;
  return `${who}: ${n === 1 ? `${rareName(c.site.kind)} with room` : `${n} rare resources with room`} in your land`;
}

/** The corner card for a chance: a warning in the idle units alert, jumping to the site, with its rare's icon. */
export function rareNote(c: RareChance): NoteSpec {
  return withIcon(spec('rare', 'rare:idle', 'warn', rareNoticeText(c), c.site.id, c.site.x, c.site.z, NOTE_LIFE), `rares/${c.site.kind}`);
}

/**
 * Watches for the chance and raises the card through `add` (the HUD's notification stack). Call refresh
 * at about 10 Hz; it looks every RARE_CHECK_PERIOD and raises at most one card per RARE_NOTICE_PERIOD.
 */
export class RareWatch {
  private readonly world: World;
  private readonly player: number;
  private readonly add: (spec: NoteSpec) => void;
  private readonly limit = new RateLimit(RARE_NOTICE_PERIOD);
  private readonly counts: number[] = [];
  private nextCheck = -Infinity;

  constructor(world: World, player: number, add: (spec: NoteSpec) => void) {
    this.world = world;
    this.player = player;
    this.add = add;
  }

  /** Look again when it is time; returns true when a card was raised. */
  refresh(): boolean {
    const world = this.world;
    const now = world.time;
    if (now < this.nextCheck) return false;
    this.nextCheck = now + RARE_CHECK_PERIOD;
    if (!this.limit.ready(now) || world.outcome !== null) return false;
    const ps = world.playerStates[this.player];
    if (ps === undefined || ps.defeated) return false;
    const chance = idleMerchantChance(world, this.player, this.counts);
    if (chance === null || !this.limit.take(now)) return false;
    this.add(rareNote(chance));
    return true;
  }
}
