// Rare resource texts for the HUD (docs/TECH.md section 31, GDD 6.3): the kind colours of the card and the
// minimap marks, the site card's lines (bonus, wealth, whose land, who works it, what one more merchant would
// earn) and why Send a merchant is greyed. Plain functions over sim data, no DOM.

import { MERCHANTS_PER_RARE, RARE_ENEMY_LAND_SHARE, RARES, rareMerchantWealth, type RareKind } from '../../data/rares';
import { RARE_UNSEEN } from '../../input/rarePick';
import { allied } from '../../sim/cities/sides';
import { rareBonusOf, SITE_FULL } from '../../sim/economy';
import type { RareSite } from '../../sim/map/types';
import type { Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { playerName } from '../cityText';
import { iconOr } from '../iconFiles';

/** Mark and card colour per kind (0xRRGGBB): horse chestnut, spice orange, silk rose, gem blue, wine purple, salt white. */
export const RARE_COLORS: Readonly<Record<RareKind, number>> = {
  horses: 0xb07a46,
  spices: 0xe8823a,
  silk: 0xe58fc4,
  gems: 0x4fc3e8,
  wine: 0x9b4fd1,
  salt: 0xeef0ea,
};

/** Small diamond glyph of a rare site (the card head), in currentColor. */
export const RARE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2 14.8 8 8 14.8 1.2 8z" fill="currentColor" stroke="rgba(8,10,14,0.9)" stroke-width="1.4" stroke-linejoin="round"/></svg>';

/** The kind's painted icon (rares/<kind>, icon round), else the shared RARE_ICON diamond. */
export function rareIcon(kind: RareKind): string {
  return iconOr('rares', kind, RARE_ICON);
}

/** The card's Send a merchant icon: the painted command icon, else RARE_ICON. */
export const SEND_MERCHANT_ICON = iconOr('commands', 'sendMerchant', RARE_ICON);

/** How to send a merchant, under the card's button. */
export const SEND_HINT = 'Or select merchants and right click the site.';

/** The enemy land share in words ("half"). */
const ENEMY_SHARE_TEXT = RARE_ENEMY_LAND_SHARE === 0.5 ? 'half' : `${Math.round(RARE_ENEMY_LAND_SHARE * 100)} percent`;

/** The card's rule line: who may work a site and how it pays (GDD 6.3). */
export const RARE_RULE = `Merchants of any player share a site and split what it gives. ${MERCHANTS_PER_RARE} merchants per site. On enemy land a merchant earns ${ENEMY_SHARE_TEXT}.`;

/** The kind's name ("Spices"). */
export const rareName = (kind: RareKind): string => RARES[kind].name;

/** What holding the kind gives ("+5 percent food gathering."). */
export const rareBonusText = (kind: RareKind): string => RARES[kind].help;

/** A wealth rate with at most one decimal ("72", "31.5"). */
const rate = (v: number): string => (Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(1));

/**
 * Wealth one of `n` merchants at work on a site earns (the site card, the merchant's train button): "72 Wealth
 * per minute" alone, "45 Wealth per minute" for each of two; `enemyLand` halves it.
 */
export function rareWealthText(n = 1, enemyLand = false): string {
  return `${rate(rareMerchantWealth(Math.max(1, n), enemyLand))} Wealth per minute`;
}

/**
 * What one more merchant of the viewer would earn on a site `seen` merchants work (as the viewer sees them):
 * the lone rate, the split with them, or that the site is full. `enemyLand` is the viewer's side of it.
 */
export function rareJoinText(seen: number, enemyLand: boolean): string {
  const land = enemyLand ? ` (${ENEMY_SHARE_TEXT}: enemy land)` : '';
  if (seen >= MERCHANTS_PER_RARE) return `Full: ${MERCHANTS_PER_RARE} merchants share it.`;
  if (seen <= 0) return `${rareWealthText(1, enemyLand)} for its merchant${land} (within the wealth cap).`;
  return `One more merchant: ${rareWealthText(seen + 1, enemyLand)} for it${land}, ${seen + 1} share the site.`;
}

/** How many merchants the viewer sees on a site: "2 of 4", "Full (4 of 4)". */
export function rareRoomText(seen: number): string {
  const n = Math.max(0, Math.min(seen, MERCHANTS_PER_RARE));
  return n >= MERCHANTS_PER_RARE ? `Full (${n} of ${MERCHANTS_PER_RARE})` : `${n} of ${MERCHANTS_PER_RARE}`;
}

/** Whose land the site lies in: "Your land", "Red's land" (an ally's marked), "No one's land". */
export function rareLandText(world: World, s: RareSite, viewer: number): string {
  const owner = world.territory.ownerAt(s.x, s.z);
  if (owner < 0) return "No one's land";
  if (owner === viewer) return 'Your land';
  const name = `${playerName(world, owner)}'s land`;
  return viewer >= 0 && allied(world, owner, viewer) ? `${name} (ally)` : name;
}

/**
 * Who works the site, as `viewer` may see it (`owner` from seenWorkerOwner): "Your merchant", "Red",
 * "Blue (ally)", "Nobody", or "Not in sight". `moving` adds "(on the way)".
 */
export function rareWorkerText(world: World, owner: number, viewer: number, moving: boolean): string {
  if (owner === RARE_UNSEEN) return 'Not in sight';
  if (owner < 0) return 'Nobody';
  const way = moving ? ' (on the way)' : '';
  if (owner === viewer) return `Your merchant${way}`;
  const name = playerName(world, owner);
  return viewer >= 0 && allied(world, owner, viewer) ? `${name} (ally)${way}` : `${name}${way}`;
}

/**
 * Who works a shared site, as `viewer` may see it: `owners` holds the owner of each merchant seen there
 * (from seenWorkerOwner). None: "Nobody", or "Not in sight" when `unseen`. One: as rareWorkerText. More:
 * "You and Red", "You (2), Gold (ally) and Red" (the viewer first, then by player id).
 */
export function rareCrewText(world: World, owners: readonly number[], viewer: number, moving: boolean, unseen: boolean): string {
  if (owners.length === 0) return unseen ? 'Not in sight' : 'Nobody';
  if (owners.length === 1) return rareWorkerText(world, owners[0]!, viewer, moving);
  const ids = [...new Set(owners)].sort((a, b) => (a === viewer ? -1 : b === viewer ? 1 : a - b));
  const parts = ids.map((p) => {
    const k = owners.filter((o) => o === p).length;
    const name = p === viewer ? 'You' : viewer >= 0 && allied(world, p, viewer) ? `${playerName(world, p)} (ally)` : playerName(world, p);
    return k > 1 ? `${name} (${k})` : name;
  });
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]!}`;
}

/**
 * True when `player` holds `kind`: the sim gives its bonus now (a merchant of the player stands at work on a
 * site of that kind; the sim works the bonuses out once a second).
 */
export function holdsKind(world: World, player: number, kind: RareKind): boolean {
  if (player < 0) return false;
  return rareBonusOf(world, player).kinds.includes(kind);
}

/**
 * Why the card's Send a merchant is greyed for `player` ('' when it can be pressed): the site must have room
 * (`seen`, the merchants the player sees there, own ones too; out of sight the sim says no if it is full),
 * and an idle merchant must be at hand (`merchant`, the nearest one, or null). Any land will do: enemy land
 * pays less, and others' merchants there share it.
 */
export function sendMerchantReason(player: number, seen: number, merchant: Squad | null): string {
  if (player < 0) return 'Not yours to work';
  if (seen >= MERCHANTS_PER_RARE) return SITE_FULL;
  if (merchant === null) return 'No idle merchant. Train one at a Market';
  return '';
}
