// Rare resources for input and the HUD (docs/TECH.md section 31, GDD 6.3): which rare site a click hits
// (sites the viewer has explored), who works a site (several merchants of any players may share one) and who
// the viewer may see working it, the merchants of a selection, and the trade cursor over a site. Plain
// functions over sim data, no DOM.

import { RARE_RADIUS } from '../data/rares';
import { hostile } from '../sim/cities/sides';
import { civilPhase } from '../sim/economy';
import type { RareSite } from '../sim/map/types';
import type { Command, Squad } from '../sim/types';
import type { World } from '../sim/World';

/** A click picks a rare site within its radius grown by this (m). */
export const RARE_PICK_PAD = 2;

/** Worker owner when the viewer cannot tell who works the site (not in sight now). */
export const RARE_UNSEEN = -2;

const NO_SITES: readonly RareSite[] = [];

/** The map's rare sites (none on a map made before them). */
export function raresOf(world: World): readonly RareSite[] {
  return (world.map.rares as readonly RareSite[] | undefined) ?? NO_SITES;
}

/** Rare site `id` (its map.rares index), or undefined. */
export function rareSite(world: World, id: number): RareSite | undefined {
  if (!(id >= 0)) return undefined;
  return raresOf(world)[id];
}

/** True when `viewer` has explored the site's spot (a negative viewer sees everything). */
export function rareExplored(world: World, viewer: number, s: RareSite): boolean {
  return viewer < 0 || world.vision.explored(viewer, s.x, s.z);
}

/**
 * The rare site nearest (x, z) within RARE_RADIUS + `pad`, among those `viewer` has explored (a site in
 * unexplored ground is not there for the cursor), or null.
 */
export function rareAt(world: World, viewer: number, x: number, z: number, pad = RARE_PICK_PAD): RareSite | null {
  const sites = raresOf(world);
  const r = RARE_RADIUS + Math.max(0, pad);
  let best: RareSite | null = null;
  let bestD2 = r * r;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i]!;
    const dx = s.x - x;
    const dz = s.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 > bestD2 || !rareExplored(world, viewer, s)) continue;
    bestD2 = d2;
    best = s;
  }
  return best;
}

/** True when the squad holds a rare job on `site`. */
function worksSite(sq: Squad, site: number): boolean {
  const job = sq.job;
  return !sq.destroyed && job !== null && job.kind === 'rare' && job.site === site;
}

/**
 * True when a merchant with a rare job stands at its site and earns (the sim's work phase). One that is
 * walking there, waiting for a path or fighting is not at work, even while it stands still.
 */
export function rareAtWork(world: World, sq: Squad): boolean {
  return civilPhase(world, sq) === 'working';
}

/**
 * A squad whose job is rare site `site`, or null. Several merchants may share a site (MERCHANTS_PER_RARE):
 * the first one standing at work wins over those still walking.
 */
export function rareWorker(world: World, site: number): Squad | null {
  let walking: Squad | null = null;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (!worksSite(sq, site)) continue;
    if (rareAtWork(world, sq)) return sq;
    if (walking === null) walking = sq;
  }
  return walking;
}

/**
 * Every squad whose job is rare site `site` (walking there or at work), those at work first, into `out`
 * (cleared first; at most MERCHANTS_PER_RARE). Returns `out`.
 */
export function rareWorkersAt(world: World, site: number, out: Squad[]): Squad[] {
  out.length = 0;
  const squads = world.squads;
  let atWork = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (!worksSite(sq, site)) continue;
    if (rareAtWork(world, sq)) {
      out.splice(atWork, 0, sq);
      atWork++;
    } else {
      out.push(sq);
    }
  }
  return out;
}

/**
 * Per site in one pass over the squads: counts[i] is how many merchants hold rare site i (walking there or
 * at work, any player), own[i] how many of them are `player`'s. Both are reused (their length becomes the
 * site count).
 */
export function fillRareCounts(world: World, counts: number[], player: number, own: number[]): void {
  const n = raresOf(world).length;
  counts.length = n;
  counts.fill(0);
  own.length = n;
  own.fill(0);
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    const job = sq.job;
    if (sq.destroyed || job === null || job.kind !== 'rare') continue;
    const site = job.site;
    if (!(site >= 0 && site < n)) continue;
    counts[site] = counts[site]! + 1;
    if (sq.owner === player) own[site] = own[site]! + 1;
  }
}

/**
 * Every site's worker in one pass over the squads: out[i] is the id of the squad working rare site i, or -1
 * (the one at work wins over one still walking). `out` is reused (its length becomes the site count).
 */
export function fillRareWorkers(world: World, out: number[]): number[] {
  const n = raresOf(world).length;
  out.length = n;
  out.fill(-1);
  if (n === 0) return out;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    const job = sq.job;
    if (sq.destroyed || job === null || job.kind !== 'rare') continue;
    const site = job.site;
    if (!(site >= 0 && site < n)) continue;
    const cur = out[site]!;
    if (cur < 0) {
      out[site] = sq.id;
    } else if (rareAtWork(world, sq)) {
      const other = world.getSquad(cur);
      if (other === undefined || !rareAtWork(world, other)) out[site] = sq.id;
    }
  }
  return out;
}

/**
 * Who `viewer` sees working the site (fog of war, TECH 24.5): the worker's owner, -1 for nobody, or
 * RARE_UNSEEN when the site is out of sight and no own or allied squad works it. An enemy merchant shows
 * while it is in sight, or while it stands at work on a site in sight; one still on its way (or stuck)
 * out of sight does not. A negative viewer sees everything.
 */
export function seenWorkerOwner(world: World, s: RareSite, worker: Squad | null, viewer: number): number {
  if (viewer < 0) return worker ? worker.owner : -1;
  if (worker && !hostile(world, viewer, worker.owner)) return worker.owner;
  const siteSeen = world.vision.visible(viewer, s.x, s.z);
  if (worker && (world.vision.squadVisible(viewer, worker) || (siteSeen && rareAtWork(world, worker)))) return worker.owner;
  return siteSeen ? -1 : RARE_UNSEEN;
}

/** True for a merchant squad (the unit that works rare resources). */
export const isMerchant = (sq: Squad): boolean => sq.type.role === 'merchant';

/** True when any of `squads` is a merchant. */
export function anyMerchant(squads: readonly Squad[]): boolean {
  for (let i = 0; i < squads.length; i++) if (isMerchant(squads[i]!)) return true;
  return false;
}

/** True when `squads` holds merchants and nothing else (a right click on a site is then a trade order). */
export function onlyMerchants(squads: readonly Squad[]): boolean {
  if (squads.length === 0) return false;
  for (let i = 0; i < squads.length; i++) if (!isMerchant(squads[i]!)) return false;
  return true;
}

/**
 * Split a selection for a right click on a rare site: merchant ids go to `ids`, the other squads to `rest`
 * (they move to the point as usual). Both are cleared first.
 */
export function splitMerchants(squads: readonly Squad[], ids: number[], rest: Squad[]): void {
  ids.length = 0;
  rest.length = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (isMerchant(sq)) ids.push(sq.id);
    else rest.push(sq);
  }
}

/** The order that sends `player`'s merchants `ids` to work rare site `site`. */
export function workRareCommand(player: number, ids: readonly number[], site: number): Command {
  return { kind: 'workRare', player, squadIds: [...ids], site };
}

/** Canvas cursor over a rare site while merchants are selected: a coin by the arrow (pointer as fallback). */
export const TRADE_CURSOR = (() => {
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26' viewBox='0 0 26 26'>" +
    "<path d='M2 2v15l4-4 3 7 3-1.3-3-6.7h5.6z' fill='#fff' stroke='#111' stroke-width='1.3' stroke-linejoin='round'/>" +
    "<circle cx='18.5' cy='18.5' r='6' fill='#f0c75e' stroke='#3a2a08' stroke-width='1.4'/>" +
    "<circle cx='18.5' cy='18.5' r='2.6' fill='none' stroke='#3a2a08' stroke-width='1.2'/>" +
    '</svg>';
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 2 2, pointer`;
})();
