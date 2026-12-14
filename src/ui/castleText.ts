// Castle upgrade text for the building panel (play-test round 5, data/castle.ts): the card's key part,
// tooltips, what a piece already has, and each button's icon. Plain data but the unit badge images.
// Play-test round 10: a Watch Fort's arrow slits and fire arrows.

import type { PieceUpgradeId } from '../data/castle';
import { UNIT_TYPES } from '../data/units';
import { upgradeView, type PieceUpgradeOffer } from '../sim/forts';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';
import { unitTypeIconUrl } from './badge';
import { iconOr } from './iconFiles';
import { BUILDING_ICONS } from './buildingIcons';
import { costText } from './econText';
import { chevronsIcon } from './icons';

/** What decides the card's castle section: the piece's type (a wall may become a gate), what it has, what it builds. */
export function castleKey(world: World, b: Building): string {
  const v = upgradeView(world, b);
  return `${b.type}:${v.mount ?? '-'}:${v.hoardings ? 1 : 0}${v.iron ? 1 : 0}${v.slits ? 1 : 0}${v.fireArrows ? 1 : 0}:${v.job ?? '-'}`;
}

/** A button's tooltip: name, what it does, price and time. */
export function castleTitle(o: PieceUpgradeOffer): string {
  return `${o.name}: ${o.help}\n${costText(o.cost)}, ${o.time} s.`;
}

/** What a piece already has ("Springald, hoardings"), or ''. */
export function castleHas(world: World, b: Building): string {
  const v = upgradeView(world, b);
  const parts: string[] = [];
  if (v.mount !== null) parts.push(v.mount);
  if (v.hoardings) parts.push(parts.length > 0 ? 'hoardings' : 'Hoardings');
  if (v.iron) parts.push(parts.length > 0 ? 'iron bands' : 'Iron bands');
  if (v.slits) parts.push(v.fireArrows ? 'Arrow slits with fire arrows' : 'Arrow slits');
  return parts.join(', ');
}

/** The running upgrade's line ("Springald: 12 s") and its done share, or null when none runs. */
export function castleJob(world: World, b: Building): { text: string; share: number } | null {
  const v = upgradeView(world, b);
  if (v.job === null) return null;
  const share = v.total > 0 ? Math.min(1, Math.max(0, 1 - v.left / v.total)) : 1;
  return { text: `${v.jobName}: ${Math.ceil(Math.max(0, v.left))} s`, share };
}

const ENGINE_BADGE: Partial<Record<PieceUpgradeId, string>> = { ballista: 'jp_oyumi', stoneThrower: 'jp_ishihajiki' };

/** A button's icon: an SVG string, or a unit badge image for the mounted engines. */
export function castleIcon(id: PieceUpgradeId, color: number): string | HTMLElement {
  const painted = iconOr('castle', id, '');
  if (painted !== '') return painted;
  const unit = ENGINE_BADGE[id];
  const type = unit !== undefined ? UNIT_TYPES.find((u) => u.id === unit) : undefined;
  if (type !== undefined) {
    const img = document.createElement('img');
    img.className = 'rw-tbtn-icon';
    img.src = unitTypeIconUrl(color, type);
    img.alt = '';
    img.draggable = false;
    return img;
  }
  switch (id) {
    case 'toGate':
      return BUILDING_ICONS.gate;
    case 'toWall':
      return BUILDING_ICONS.wall;
    case 'ironGate':
      return chevronsIcon(2);
    case 'arrowSlits':
      return ARROW_SLITS_ICON;
    case 'fireArrows':
      return FIRE_ARROWS_ICON;
    default:
      return chevronsIcon(1);
  }
}

/** Arrow slits: an arrow flying out of a narrow slit in a stone face. */
const ARROW_SLITS_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="M1.5 2h6v12h-6z" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
  '<path d="M4.5 4.5v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
  '<path d="M5.5 8h8.5M12 6l2.2 2L12 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';

/** Fire arrows: an arrow with a flame at its head. */
const FIRE_ARROWS_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="M1.5 14.5L10 6M1.5 14.5l.6-3M1.5 14.5l3-.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
  '<path d="M12.6 1.5c.4 1.6 2.2 2.4 2 4.6-.2 1.8-1.7 2.9-3.3 2.9-1.8 0-3-1.4-2.9-3 .1-1.3 1-1.8 1.3-2.8.5.8.7 1.4.6 2.1 1.2-.8 2.2-2.1 2.3-3.8z" fill="#f08a2c"/>' +
  '</svg>';
