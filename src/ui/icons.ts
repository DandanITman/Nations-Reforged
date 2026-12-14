// Inline SVG icons for the top bar and panels (16 by 16 view box).
// Icon wiring (2026-10-29): most constants wrap their painted file (iconOr) or MONO file (monoOr, tinted by CSS)
// from src/assets/icons, so every importer shows the PNG; the SVG stays as the fallback.

import type { Resource } from '../data/resources';
import { iconOr, monoOr } from './iconFiles';

export type ResourceId = Resource;

export interface ResourceDef {
  id: ResourceId;
  name: string;
  icon: string;
}

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

const FOOD = svg(
  '<path d="M8 15V5" stroke="#e4c15a" stroke-width="1.4" stroke-linecap="round" fill="none"/>' +
    '<g fill="#e4c15a">' +
    '<ellipse cx="8" cy="3" rx="1.3" ry="2.2"/>' +
    '<ellipse cx="5.7" cy="6.2" rx="1.2" ry="2" transform="rotate(-35 5.7 6.2)"/>' +
    '<ellipse cx="10.3" cy="6.2" rx="1.2" ry="2" transform="rotate(35 10.3 6.2)"/>' +
    '<ellipse cx="5.7" cy="9.6" rx="1.2" ry="2" transform="rotate(-35 5.7 9.6)"/>' +
    '<ellipse cx="10.3" cy="9.6" rx="1.2" ry="2" transform="rotate(35 10.3 9.6)"/>' +
    '</g>',
);

const TIMBER = svg(
  '<rect x="1.5" y="4.8" width="10.5" height="6.4" rx="1" fill="#9a6a3c"/>' +
    '<path d="M3.5 7h5.5M4.5 9.2h4.5" stroke="#6f4a28" stroke-width="0.8" stroke-linecap="round"/>' +
    '<ellipse cx="12" cy="8" rx="2.5" ry="3.2" fill="#dcb47e" stroke="#7a5230" stroke-width="0.6"/>' +
    '<ellipse cx="12" cy="8" rx="1.1" ry="1.5" fill="none" stroke="#9a6a3c" stroke-width="0.7"/>',
);

const STONE = svg(
  '<g fill="#aeb4bb" stroke="#69707a" stroke-width="0.8" stroke-linejoin="round">' +
    '<rect x="1.5" y="9" width="6.2" height="4.6" rx="0.7"/>' +
    '<rect x="8.3" y="9" width="6.2" height="4.6" rx="0.7"/>' +
    '<rect x="4.9" y="3.8" width="6.2" height="4.6" rx="0.7"/>' +
    '</g>',
);

const METAL = svg(
  '<path d="M1.8 12.4 4.4 6h7.2l2.6 6.4z" fill="#9fb0c4" stroke="#56677b" stroke-width="0.8" stroke-linejoin="round"/>' +
    '<path d="M4.4 6 5.6 8.6h4.8L11.6 6" fill="none" stroke="#e1e8f0" stroke-width="0.8" stroke-linejoin="round"/>',
);

const WEALTH = svg(
  '<circle cx="8" cy="8" r="6.2" fill="#f0c540" stroke="#a37c18" stroke-width="1"/>' +
    '<circle cx="8" cy="8" r="3.7" fill="none" stroke="#a37c18" stroke-width="0.8"/>',
);

const KNOWLEDGE = svg(
  '<path d="M8 4.6C6.4 3.5 4.2 3.1 1.8 3.4v9.1c2.4-.3 4.6.1 6.2 1.2 1.6-1.1 3.8-1.5 6.2-1.2V3.4C11.8 3.1 9.6 3.5 8 4.6z" ' +
    'fill="#80b3e6" stroke="#3d6c9c" stroke-width="0.8" stroke-linejoin="round"/>' +
    '<path d="M8 4.6v9.1" stroke="#3d6c9c" stroke-width="0.8"/>',
);

const OIL = svg(
  '<path d="M8 1.6C6 4.6 3.8 7.4 3.8 10a4.2 4.2 0 0 0 8.4 0C12.2 7.4 10 4.6 8 1.6z" fill="#3a3f47" stroke="#11141a" stroke-width="0.9" stroke-linejoin="round"/>' +
    '<path d="M6 10.4a2 2 0 0 0 1.6 2" fill="none" stroke="#9aa6b4" stroke-width="0.9" stroke-linecap="round"/>',
);

/** Clock face for the game timer. */
export const CLOCK_ICON = iconOr('hud', 'clock', svg(
  '<circle cx="8" cy="8" r="6.2" fill="none" stroke="#c9d1d9" stroke-width="1.3"/>' +
    '<path d="M8 4.6V8l2.4 1.6" fill="none" stroke="#c9d1d9" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
));

/** Resources in top bar order (GDD section 6.1). */
export const RESOURCES: readonly ResourceDef[] = [
  { id: 'food', name: 'Food', icon: iconOr('resources', 'food', FOOD) },
  { id: 'timber', name: 'Timber', icon: iconOr('resources', 'timber', TIMBER) },
  { id: 'stone', name: 'Stone', icon: iconOr('resources', 'stone', STONE) },
  { id: 'metal', name: 'Metal', icon: iconOr('resources', 'metal', METAL) },
  { id: 'wealth', name: 'Wealth', icon: iconOr('resources', 'wealth', WEALTH) },
  { id: 'knowledge', name: 'Knowledge', icon: iconOr('resources', 'knowledge', KNOWLEDGE) },
  { id: 'oil', name: 'Oil', icon: iconOr('resources', 'oil', OIL) },
];

/** Icon of a resource by id. */
export function resourceIcon(id: ResourceId): string {
  for (const r of RESOURCES) if (r.id === id) return r.icon;
  return '';
}

/** Population: two figures. */
export const POP_ICON = iconOr('hud', 'pop', svg(
  '<g fill="#c9d1d9">' +
    '<circle cx="5.6" cy="4.4" r="2.1"/>' +
    '<path d="M2 14v-4.4c0-1.9 1.4-2.7 3.6-2.7s3.6.8 3.6 2.7V14z"/>' +
    '<circle cx="11.2" cy="5.4" r="1.8" opacity="0.75"/>' +
    '<path d="M10 14V10c0-.9-.2-1.6-.6-2.1.5-.2 1.1-.3 1.8-.3 1.9 0 3 .7 3 2.4V14z" opacity="0.75"/>' +
    '</g>',
));

/** Economy Governor: three sliders. */
export const GOVERNOR_ICON = iconOr('hud', 'governor', svg(
  '<g stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none">' +
    '<path d="M2.5 4h11M2.5 8h11M2.5 12h11" opacity="0.55"/>' +
    '</g>' +
    '<g fill="currentColor"><circle cx="5" cy="4" r="1.9"/><circle cx="10.5" cy="8" r="1.9"/><circle cx="7" cy="12" r="1.9"/></g>',
));

/** Repeat training: a loop arrow. */
export const LOOP_ICON = svg(
  '<path d="M12.6 6.2A5 5 0 1 0 13 9.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M13.6 2.4v4.4H9.2z" fill="currentColor"/>',
);

/** Cancel: a small cross. */
export const CANCEL_ICON = svg(
  '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>',
);

/** Hourglass for times. */
export const TIME_ICON = iconOr('hud', 'time', svg(
  '<path d="M4 1.8h8M4 14.2h8M5 1.8c0 3.4 3 4.2 3 6.2s-3 2.8-3 6.2M11 1.8c0 3.4-3 4.2-3 6.2s3 2.8 3 6.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
));

/** Workers: a hammer. */
export const WORKER_ICON = monoOr('states', 'workers', svg(
  '<path d="M9.2 6.8 3 13" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>' +
    '<path d="M6.6 3.6l3-2.1 4.9 4.9-2.1 3z" fill="currentColor"/>',
));

// ---- Squad card icons (12 px, drawn in currentColor) ----

/** Soldiers alive: a standing figure. */
export const MEN_ICON = monoOr('states', 'men', svg(
  '<circle cx="8" cy="3.6" r="2.3" fill="currentColor"/>' +
    '<path d="M4 15v-5.2C4 7.7 5.6 6.9 8 6.9s4 .8 4 2.9V15z" fill="currentColor"/>',
));

/** Wounded soldiers: a bandage cross. */
export const WOUND_ICON = monoOr('states', 'wound', svg('<path d="M6.2 1.8h3.6v4.4h4.4v3.6H9.8v4.4H6.2V9.8H1.8V6.2h4.4z" fill="currentColor"/>'));

/** Healing in an own city: a plus inside a ring. */
export const HEAL_ICON = monoOr('states', 'heal', svg(
  '<circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M7 4.6h2v2.4h2.4v2H9v2.4H7V9H4.6V7H7z" fill="currentColor"/>',
));

/** Kills: two crossed swords. */
export const KILLS_ICON = monoOr('states', 'kills', svg(
  '<g stroke="currentColor" stroke-linecap="round" fill="none">' +
    '<path d="M2.5 2.5l9 9M13.5 2.5l-9 9" stroke-width="1.6"/>' +
    '<path d="M9.6 12.9l3.3-3.3M3.1 9.6l3.3 3.3" stroke-width="1.5"/>' +
    '<path d="M12.2 12.2l1.6 1.6M3.8 12.2l-1.6 1.6" stroke-width="1.8"/>' +
    '</g>',
));

/** Rank chevrons: `rank` (1 to 3) stacked chevrons, pointing up, in a 10 by 16 box. */
export function chevronsIcon(rank: number): string {
  let body = '';
  for (let i = 0; i < rank; i++) {
    const y = 13.6 - i * 4.4;
    body += `<path d="M1.4 ${y}L5 ${y - 3}l3.6 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  }
  return `<svg viewBox="0 0 10 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}

/** A squad's veteran rank (1 to 3): the MONO rank file (states/rank_2.png), else the chevrons. */
export function rankIcon(rank: number): string {
  return monoOr('states', `rank_${rank}`, chevronsIcon(rank));
}

/** Spikes in a pit: traps (milestone 4). */
export const TRAP_ICON = svg(
  '<path d="M1 12.2h14V15H1z" fill="currentColor" opacity="0.6"/>' +
    '<path d="M2.2 12.6 3.6 4l1.4 8.6zM6.1 12.6 7.6 2.2 9.1 12.6zM10.2 12.6 11.7 5l1.5 7.6z" fill="currentColor"/>',
);

/** Crossed hammer and trowel over a brick: rebuild razed foundations (milestone 4). */
export const REBUILD_ICON = svg(
  '<path d="M1.5 11.4h8v3.6h-8z" fill="currentColor" opacity="0.65"/>' +
    '<path d="M4.4 9.6 12.8 1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
    '<path d="M10.6 1.2h3.6l1 1.6-1.4 1.4-1.8-.4z" fill="currentColor"/>' +
    '<path d="M9.4 7.2 14.6 12.4l-1.4 1.4-5.2-5.2z" fill="currentColor"/>',
);

/**
 * Small badge forms of the trap and razed marks (states/trapState.png, states/rebuildState.png). TRAP_ICON and
 * REBUILD_ICON stay plain SVG: they are the fallbacks of the big trap and rebuild tiles.
 */
export const TRAP_STATE_ICON = monoOr('states', 'trapState', TRAP_ICON);
export const REBUILD_STATE_ICON = monoOr('states', 'rebuildState', REBUILD_ICON);

/** Flag on a pole over a ring: the capture state (milestone 4). */
export const CAPTURE_ICON = monoOr('states', 'capture', svg(
  '<path d="M4.6 1.6v10.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
    '<path d="M5.2 2h7.6l-1.8 2.4 1.8 2.4H5.2z" fill="currentColor"/>' +
    '<ellipse cx="8" cy="13" rx="6.2" ry="2" fill="none" stroke="currentColor" stroke-width="1"/>',
));

// ---- Milestone 5: armies, generals, field works, the town bell, alerts ----

/** A bell: the town bell and the alert mutes. */
export const BELL_ICON = iconOr('hud', 'alertBell', svg(
  '<path d="M8 1.8c-2.6 0-4.3 2-4.3 4.6v3.2L2.2 12h11.6l-1.5-2.4V6.4C12.3 3.8 10.6 1.8 8 1.8z" fill="currentColor"/>' +
    '<path d="M6.4 13.2a1.7 1.7 0 0 0 3.2 0z" fill="currentColor"/>',
));

/** A five-point star: a general. */
export const GENERAL_ICON = monoOr('states', 'generalBadge', svg(
  '<path d="M8 1.4l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.2l-4 2.2 1-4.4-3.4-3 4.5-.5z" fill="currentColor"/>',
));

/** A crown: a hero (play-test round 4). */
export const HERO_ICON = monoOr('states', 'heroBadge', svg('<path d="M1.6 12.6V4.4l3.4 3.8L8 2.2l3 6 3.4-3.8v8.2z" fill="currentColor"/><path d="M1.6 14.2h12.8" stroke="currentColor" stroke-width="1.4"/>'));

/** A swallow-tail flag: an army. */
export const ARMY_ICON = monoOr('markers', 'army', svg(
  '<path d="M3.4 15V1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/>' +
    '<path d="M4.2 1.8h9.6l-2.6 3 2.6 3H4.2z" fill="currentColor"/>',
));

/** A shovel: Dig In. */
export const DIG_ICON = iconOr('orders', 'digIn', svg(
  '<path d="M10.4 5.6 3.2 12.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M9.2 2.6l4.2 4.2-2.2 2.2c-1.4.2-3.2-1.6-3-3z" fill="currentColor"/>' +
    '<path d="M1.6 12.6l1.8 1.8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
));

/** A sword over a forward arrow: Attack Move (TECH 32). */
export const ATTACK_MOVE_ICON = iconOr('commands', 'attackMove', svg(
  '<path d="M13.6 1.4 7 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M5.6 6.6l2.8 2.8M5.6 9.4 4.2 10.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M1.6 13.5H11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
    '<path d="M10.6 11.2 14.4 13.5 10.6 15.8z" fill="currentColor"/>',
));

/** A wrench over a spike: Disarm a trap. */
export const DISARM_ICON = iconOr('commands', 'disarm', svg(
  '<path d="M2.4 13.6 4 6.2l1.6 7.4z" fill="currentColor" opacity="0.55"/>' +
    '<path d="M13.2 2.8a3 3 0 0 0-4 3.4L5.6 9.8l1.6 1.6 3.6-3.6a3 3 0 0 0 3.4-4l-1.8 1.8-1.4-.4-.4-1.4z" fill="currentColor"/>',
));

/** A spyglass: Auto Scout. */
export const AUTO_SCOUT_ICON = iconOr('orders', 'autoScout', svg(
  '<path d="M1.8 12.6 8.4 6l1.6 1.6-6.6 6.6z" fill="currentColor" opacity="0.7"/>' +
    '<path d="M8 4.6 11.4 8 14.6 4.8 11.2 1.4z" fill="currentColor"/>' +
    '<path d="M1.2 14.8l1.4-1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
));

/** A back arrow toward a tower: Retreat to the nearest own city (TECH 32). */
export const RETREAT_ICON = iconOr('orders', 'retreat', svg(
  '<path d="M14.4 8H5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M6.6 3.6 1.6 8l5 4.4z" fill="currentColor"/>' +
    '<path d="M11 2.2h3.4v3.2H11z" fill="currentColor" opacity="0.6"/>',
));

/** A banner with an arrow: Send All. */
export const SEND_ICON = iconOr('commands', 'sendAll', svg(
  '<path d="M1.6 8h9.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M9.4 3.6 14.4 8l-5 4.4z" fill="currentColor"/>',
));

/** A plus in a circle: Make Army. */
export const PLUS_ICON = iconOr('commands', 'makeArmy', svg(
  '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M8 4.8v6.4M4.8 8h6.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
));
