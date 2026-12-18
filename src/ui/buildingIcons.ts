import { legacyService } from '../data/legacy';
import { legacyPainting } from './legacyIcons';
import { functionMark } from './functionMark';
// Flat icons for building types (build menu, building panel). 16 by 16 view box, drawn in currentColor
// with a darker detail tone, so CSS sets the colour (greyed buttons go muted on their own).
// Play-test icons (2026-10-29): the painted PNGs (src/assets/icons/buildings, wonders) replace them where a
// file exists; BUILDING_SVGS keeps the flat SVGs as the fallback.

import type { BuildingTypeId } from '../data/buildings';
import { nationKit, type NationId } from '../data/nations';
import { iconOr } from './iconFiles';

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

/** Detail strokes: the button background shows through, so they read on any panel colour. */
const CUT = 'rgba(12,15,20,0.85)';

export const BUILDING_SVGS: Record<BuildingTypeId, string> = {
  town_hall: svg(
    '<path d="M7.6 1v4" stroke="currentColor" stroke-width="1"/>' +
      '<path d="M8 1.1h4.2l-1.1 1.2 1.1 1.2H8z" fill="currentColor"/>' +
      '<path d="M1.5 8.2 8 4.6l6.5 3.6z" fill="currentColor"/>' +
      `<path d="M2.6 8.2h10.8V15H2.6z" fill="currentColor"/><path d="M6.6 15v-3.6h2.8V15" fill="${CUT}"/>` +
      `<path d="M4 9.8h1.4v1.3H4zM10.6 9.8H12v1.3h-1.4z" fill="${CUT}"/>`,
  ),
  farm: svg(
    '<path d="M1.2 12.6 4.4 6.4h7.2l3.2 6.2z" fill="currentColor"/>' +
      `<path d="M3.8 12.6 5.9 6.4M6.6 12.6l.8-6.2M9.4 12.6l-.8-6.2M12.2 12.6 10.1 6.4" stroke="${CUT}" stroke-width="0.8"/>` +
      '<path d="M8 6.2V2.4M8 3.8c-1.4 0-2-1-2-1.8 1 0 2 .6 2 1.8zM8 3.4c1.3 0 1.9-.9 1.9-1.6-1 0-1.9.5-1.9 1.6z" stroke="currentColor" stroke-width="0.9" fill="currentColor"/>',
  ),
  woodcutter: svg(
    '<ellipse cx="5" cy="11.6" rx="3.6" ry="2.6" fill="currentColor"/>' +
      `<ellipse cx="5" cy="11.6" rx="1.6" ry="1.1" fill="none" stroke="${CUT}" stroke-width="0.8"/>` +
      '<path d="M8.6 9.4 13.6 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M11.2 3.4c.6-1.6 2.6-2.6 4-2.2-.2 1.6-1.4 3.4-3 3.8z" fill="currentColor"/>',
  ),
  mine: svg(
    '<path d="M2.4 14.4 11.8 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M5.6 3.2c3.4-1.8 6.6-1.4 9 1.2-1.4-.4-2.6-.4-3.6 0 .8.9 1.2 2 1.2 3.4-1.2-2.4-3.4-4-6.6-4.6z" fill="currentColor"/>' +
      '<path d="M8.2 15l2-3.2h3.2l1.8 3.2z" fill="currentColor" opacity="0.7"/>',
  ),
  market: svg(
    '<path d="M1.4 6.2 2.8 2h10.4l1.4 4.2z" fill="currentColor"/>' +
      `<path d="M4.6 2 4 6.2M8 2v4.2M11.4 2l.6 4.2" stroke="${CUT}" stroke-width="0.9"/>` +
      '<path d="M2.6 6.2h1.2V15H2.6zM12.2 6.2h1.2V15h-1.2z" fill="currentColor"/>' +
      '<path d="M4.6 10.4h6.8V15H4.6z" fill="currentColor" opacity="0.75"/>',
  ),
  library: svg(
    '<path d="M1.6 5.4 8 1.6l6.4 3.8z" fill="currentColor"/>' +
      '<path d="M2.4 6.4h11.2v1.2H2.4zM1.6 13.6h12.8V15H1.6z" fill="currentColor"/>' +
      '<path d="M3.4 8.2h1.6v4.8H3.4zM7.2 8.2h1.6v4.8H7.2zM11 8.2h1.6v4.8H11z" fill="currentColor"/>',
  ),
  university: svg(
    '<path d="M3.6 7.4a4.4 4.4 0 0 1 8.8 0z" fill="currentColor"/>' +
      '<path d="M8 1.2v1.9" stroke="currentColor" stroke-width="1"/>' +
      '<path d="M2 8.2h12v1.2H2zM1.4 13.8h13.2V15H1.4z" fill="currentColor"/>' +
      '<path d="M3 10h1.4v3.4H3zM6 10h1.4v3.4H6zM8.6 10H10v3.4H8.6zM11.6 10H13v3.4h-1.4z" fill="currentColor"/>',
  ),
  barracks: svg(
    '<path d="M8 1.4 13.6 3.4v4.2c0 3.4-2.4 5.8-5.6 7-3.2-1.2-5.6-3.6-5.6-7V3.4z" fill="currentColor"/>' +
      `<path d="M5 11.4 11 4.4M5 4.4l6 7" stroke="${CUT}" stroke-width="1.3" stroke-linecap="round"/>`,
  ),
  stable: svg(
    '<path d="M3.6 2.6c-1.6 2.4-1.8 5.6-.6 8.2 1 2.2 3 3.6 5 3.6s4-1.4 5-3.6c1.2-2.6 1-5.8-.6-8.2l-2 .8c1.2 2 1.4 4.4.6 6.4-.6 1.4-1.8 2.4-3 2.4s-2.4-1-3-2.4c-.8-2-.6-4.4.6-6.4z" fill="currentColor"/>' +
      `<circle cx="3.4" cy="7" r="0.6" fill="${CUT}"/><circle cx="12.6" cy="7" r="0.6" fill="${CUT}"/>` +
      `<circle cx="4.2" cy="10.4" r="0.6" fill="${CUT}"/><circle cx="11.8" cy="10.4" r="0.6" fill="${CUT}"/>`,
  ),
  siege_works: svg(
    '<circle cx="4.6" cy="12" r="2.6" fill="currentColor"/><circle cx="11.6" cy="12" r="2.6" fill="currentColor"/>' +
      `<circle cx="4.6" cy="12" r="0.8" fill="${CUT}"/><circle cx="11.6" cy="12" r="0.8" fill="${CUT}"/>` +
      '<path d="M3 9.6h10.4v1.2H3z" fill="currentColor"/>' +
      '<path d="M6.6 9.6 12.4 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<circle cx="12.8" cy="2.2" r="1.5" fill="currentColor"/>',
  ),
  temple: svg(
    '<path d="M1 3.2c2.4.8 4.6 1 7 1s4.6-.2 7-1l-.6 1.8c-2 .5-4.2.7-6.4.7s-4.4-.2-6.4-.7z" fill="currentColor"/>' +
      '<path d="M2.6 7h10.8v1.2H2.6z" fill="currentColor"/>' +
      '<path d="M3.8 5.2h1.6V15H3.8zM10.6 5.2h1.6V15h-1.6z" fill="currentColor"/>',
  ),
  // Milestone 4: wall pieces and standalone forts.
  wall: svg(
    '<path d="M1 5h2.2v1.6h1.7V5h2.2v1.6h1.8V5h2.2v1.6h1.7V5H15v10H1z" fill="currentColor"/>' +
      `<path d="M1 9.6h14M1 12.4h14M4.2 6.6v3M11.8 6.6v3M2.6 9.6v2.8M8 9.6v2.8M13.4 9.6v2.8M5.3 12.4V15M10.7 12.4V15" stroke="${CUT}" stroke-width="0.7"/>`,
  ),
  gate: svg(
    '<path d="M1 3h1.6v1.4h1.2V3h1.6v2.6h5.2V3h1.6v1.4h1.2V3H15v12H1z" fill="currentColor"/>' +
      `<path d="M4.9 15V9.8a3.1 3.1 0 0 1 6.2 0V15z" fill="${CUT}"/>` +
      '<path d="M6.5 15V8.2M8 15V6.9M9.5 15V8.2M5 10.8h6M5 13h6" stroke="currentColor" stroke-width="0.6"/>',
  ),
  tower: svg(
    '<path d="M3.6 1.5h2v1.6H7V1.5h2v1.6h1.4V1.5h2v3.6l-1 1V15H4.6V6.1l-1-1z" fill="currentColor"/>' +
      `<path d="M4.6 6.1h6.8" stroke="${CUT}" stroke-width="0.6"/><path d="M7.4 7.8h1.2v3H7.4z" fill="${CUT}"/>` +
      `<path d="M6.6 15v-1.8a1.4 1.4 0 0 1 2.8 0V15z" fill="${CUT}"/>`,
  ),
  watch_fort: svg(
    '<path d="M8 .8c1.7 1.3 2.1 2.6 1.1 4H6.9C5.9 3.4 6.3 2.1 8 .8z" fill="currentColor"/>' +
      '<path d="M4.8 5.2h6.4v1.6h-.9V15H5.7V6.8h-.9z" fill="currentColor"/>' +
      `<path d="M5.7 9.6h4.6M5.7 12.4h4.6" stroke="${CUT}" stroke-width="0.7"/><path d="M7.3 7.6h1.4v1.2H7.3z" fill="${CUT}"/>`,
  ),
  border_fort: svg(
    '<path d="M7.6 .9v3.8" stroke="currentColor" stroke-width="0.9"/>' +
      '<path d="M8 .9h3.4l-.9 1.1.9 1.1H8z" fill="currentColor"/>' +
      '<path d="M5 4.6h1.4v1.2h1.1V4.6h1.1v1.2h1.1V4.6H11V9H5z" fill="currentColor"/>' +
      '<path d="M1 8h1.6v1.2h1.2V8h1.6v1.2h5.2V8h1.6v1.2h1.2V8H15v7H1z" fill="currentColor"/>' +
      `<path d="M6.6 15v-2.4a1.4 1.4 0 0 1 2.8 0V15z" fill="${CUT}"/>`,
  ),
  supply_fort: svg(
    '<path d="M1.4 8 8 3.2 14.6 8z" fill="currentColor"/><path d="M2.6 8h10.8v7H2.6z" fill="currentColor"/>' +
      `<path d="M7.2 9.1h1.6v4.8H7.2zM5.6 10.7h4.8v1.6H5.6z" fill="${CUT}"/>`,
  ),
  siege_fort: svg(
    '<path d="M3.6 8.4 8 1.8l4.4 6.6z" fill="currentColor"/>' +
      `<path d="M8 1.8v6.6" stroke="${CUT}" stroke-width="0.6"/>` +
      `<path d="${[1, 3.5, 6, 8.5, 11, 13.5].map((x) => `M${x} 15V10.4l.9-1.6.9 1.6V15z`).join('')}" fill="currentColor"/>` +
      '<path d="M.6 12.4h14.8" stroke="currentColor" stroke-width="0.8"/>',
  ),
  river_fort: svg(
    '<path d="M3 3h1.6v1.4h1.2V3h1.6v1.4h1.2V3h1.6v1.4h1.2V3H13v8H3z" fill="currentColor"/>' +
      `<path d="M6.8 11V8.6a1.2 1.2 0 0 1 2.4 0V11z" fill="${CUT}"/>` +
      '<path d="M1 13.1c1.2-.8 2.3-.8 3.5 0s2.3.8 3.5 0 2.3-.8 3.5 0 2.3.8 3.5 0" stroke="currentColor" stroke-width="1.1" fill="none"/>' +
      '<path d="M1 15.2c1.2-.8 2.3-.8 3.5 0s2.3.8 3.5 0 2.3-.8 3.5 0 2.3.8 3.5 0" stroke="currentColor" stroke-width="0.9" fill="none" opacity="0.7"/>',
  ),
  // Milestone 7 placeholders: the objectives UI draws the real icons.
  wonder: svg('<path d="M8 1l6 13H2z" fill="currentColor"/>'),
  signal_tower: svg('<path d="M6 6h4v9H6z" fill="currentColor"/><path d="M8 1c2 2 2 3 0 5-2-2-2-3 0-5z" fill="currentColor"/>'),
  landmark: svg('<path d="M2 15h12l-2-6H4z" fill="currentColor"/><circle cx="8" cy="5" r="3" fill="currentColor"/>'),
  dam: svg('<path d="M1 6h14v4H1z" fill="currentColor"/><path d="M1 12c2-1 4 1 7 0s5 1 7 0v2H1z" fill="currentColor"/>'),
  // Play-test round 3: a ditch, the trench seen end on with its spoil banks.
  drawbridge: svg(
    '<path fill="currentColor" d="M1 3h2v8H1zm12 0h2v8h-2zM3 9h10v2H3zm0-1V6l5-3 5 3v2L8 5z"/>' +
      '<path fill="none" stroke="#66bfed" d="M.5 13q2-2 4 0t4 0t4 0t3 0"/>',
  ),
  ditch: svg('<path d="M.5 8.5 3 6.5h2.4l1.4 6h2.4l1.4-6H13l2.5 2V15H.5z" fill="currentColor"/>' + `<path d="M6.8 12.5h2.4" stroke="${CUT}" stroke-width="0.8"/>`),
  // Play-test round 5: a siege camp, a tent with its door and a pennant.
  siege_camp: svg(
    '<path d="M1 14.5 8 4l7 10.5z" fill="currentColor"/>' +
      `<path d="M6.4 14.5 8 9.6l1.6 4.9z" fill="${CUT}"/>` +
      '<path d="M8 4V1" stroke="currentColor" stroke-width="1"/><path d="M8.4 1h3.4l-1.2 1.1 1.2 1.1H8.4z" fill="currentColor"/>',
  ),
  // Play-test round 6: a small cottage with a chimney, its door and a window.
  house: svg(
    '<path d="M10.6 2.4h1.8v3.4l-1.8-1.3z" fill="currentColor"/>' +
      '<path d="M.8 8.6 8 3l7.2 5.6z" fill="currentColor"/><path d="M2.6 8.6h10.8V15H2.6z" fill="currentColor"/>' +
      `<path d="M4.4 15v-3.8h2.4V15z" fill="${CUT}"/><path d="M9 10.4h2.4v2.2H9z" fill="${CUT}"/>`,
  ),
  // Play-test round 10b: the Forge, an anvil on its block with a hammer raised over it.
  forge: svg(
    '<path d="M1.2 8h9.6c0 1.2-.9 2-2.2 2.2L8 12h1.6v1.4H3.8V12h1.6L4.8 10.2C2.6 10 1.4 9.3 1.2 8z" fill="currentColor"/>' +
      '<path d="M10.4 8h3.6l-1.4 1.2h-2.4z" fill="currentColor"/>' +
      '<path d="M3.6 14.2h8.8V15H3.6z" fill="currentColor"/>' +
      '<path d="M9.6 1.4l2.6 1.6-1 1.6-2.6-1.6z" fill="currentColor"/><path d="M10.6 4.2 7.4 6.6" stroke="currentColor" stroke-width="1.1"/>' +
      `<path d="M4 9.6h4.8" stroke="${CUT}" stroke-width="0.6"/>`,
  ),
  // Play-test round 10b: signature buildings (data/signatures.ts). A square keep with corner turrets and a beacon.
  royal_keep: svg(
    '<path d="M7 .8c.6.9 1.6 1.2 1.2 2.4H6.6C6.4 2.2 7.2 1.8 7 .8z" fill="currentColor"/>' +
      '<path d="M2 4.2h2v1h1.2v-1h1.6v1h2.4v-1h1.6v1H12v-1h2V15H2z" fill="currentColor"/>' +
      `<path d="M6.4 15v-3.6a1.6 1.6 0 0 1 3.2 0V15z" fill="${CUT}"/><path d="M4.4 7.4h1.2v2H4.4zM10.4 7.4h1.2v2h-1.2z" fill="${CUT}"/>`,
  ),
  // A walled camp with a gate and the eagle on its pole.
  castra: svg(
    '<path d="M8 1.2 9.8 2.4 8 3 6.2 2.4z" fill="currentColor"/><path d="M8 3v5" stroke="currentColor" stroke-width="0.9"/>' +
      '<path d="M1 8h2v-1h1v1h8v-1h1v1h2v7H1z" fill="currentColor"/>' +
      `<path d="M6.2 15v-3.4h3.6V15z" fill="${CUT}"/><path d="M2.4 10.4h2M11.6 10.4h2" stroke="${CUT}" stroke-width="0.8"/>`,
  ),
  // A post station: a roofed hall, a lookout with its signal fire, and a horse's head.
  relay_station: svg(
    '<path d="M12.6 .9c.5.7 1.2 1 .9 1.9h-1.8c-.1-.8.6-1.1.9-1.9z" fill="currentColor"/><path d="M11.8 3.2h1.8V15h-1.8z" fill="currentColor"/>' +
      '<path d="M.6 8.2 5.6 5l5 3.2z" fill="currentColor"/><path d="M1.6 8.2h8V15h-8z" fill="currentColor"/>' +
      `<path d="M3 15v-3.4c.2-1.4 1.4-2 2.4-1.6l1.4.8-.6.8-.8-.3V15z" fill="${CUT}"/>`,
  ),
  // A pylon gate between beehive granaries.
  royal_stables: svg(
    '<path d="M5.2 4h5.6l.8 11H4.4z" fill="currentColor"/>' +
      '<path d="M.6 15c0-3 .8-5 2-5s2 2 2 5zM11.4 15c0-3 .8-5 2-5s2 2 2 5z" fill="currentColor"/>' +
      `<path d="M6.8 15v-4.2h2.4V15z" fill="${CUT}"/><path d="M5.6 6h4.8" stroke="${CUT}" stroke-width="0.7"/>`,
  ),
};

/** Each building type's icon: its painted file (buildings/<type>.png) when there is one, else its flat SVG. */
export const BUILDING_ICONS: Record<BuildingTypeId, string> = Object.fromEntries(
  Object.entries(BUILDING_SVGS).map(([type, svg]) => [type, iconOr('buildings', type, svg) + functionMark(type as BuildingTypeId)]),
) as Record<BuildingTypeId, string>;

/** A wonder's icon: its painted file (wonders/<id>.png), else the generic wonder icon. */
export function wonderIcon(id: string | null): string {
  return id === null ? BUILDING_ICONS.wonder : iconOr('wonders', id, BUILDING_ICONS.wonder);
}

/**
 * The icon of a building of `type` for its owner's `nation`: the nation's own painting when there is one
 * (buildings/town_hall_rome.png), else the type's. A wonder shows its own by `variant` (its wonder id).
 */
export function buildingIcon(type: BuildingTypeId, nation: NationId | null, variant: string | null = null): string {
  if (type === 'wonder') return wonderIcon(variant);
  if (nation === null) return BUILDING_ICONS[type];
  const service = legacyService(nation, type);
  if (service) return legacyPainting(service,BUILDING_ICONS[type]) + functionMark(type);
  const painted = iconOr('buildings', `${type}_${nationKit(nation)}`, '' );
  return painted ? painted + functionMark(type) : BUILDING_ICONS[type];
}
