// Icons of the map objectives (16 by 16 view box, filled, even-odd holes). The same path data draws the
// objective card's header icon (inline SVG) and the minimap marks (Path2D), so both read alike.
// Icon round: the DOM icons are the painted files once they exist (objectives/<kind>, victory/countdown for
// the wonder, landmarks/landmark_<age> for the landmark's stage, relics/<id>), with the SVG as the fallback.
// The minimap keeps the paths: there the mark's fill is the holder's colour, which a painted tile cannot show.

import type { ObjectiveKind } from '../../data/objectives';
import type { Objective } from '../../sim/types';
import type { World } from '../../sim/World';
import { iconOr } from '../iconFiles';
import { ageOf, heldByPlayer, relicAtSite } from './objectiveText';

/** Objective kinds plus the countdown wonder, which the minimap marks too. */
export type ObjectiveGlyph = ObjectiveKind | 'wonder';

export const OBJECTIVE_PATHS: Record<ObjectiveGlyph, string> = {
  // A town hall with a roof, a window and a door.
  cityState: 'M8 1.5 14.5 6.5H13V14.5H3V6.5H1.5Z M7 7.4H9V9.4H7Z M6.6 14.5V11.6A1.4 1.4 0 0 1 9.4 11.6V14.5Z',
  // A wall with three merlons and a gate.
  neutralFort: 'M1.5 14.5V4.5H4V6.5H6V4.5H10V6.5H12V4.5H14.5V14.5Z M6.5 14.5V11.2A1.5 1.5 0 0 1 9.5 11.2V14.5Z',
  // A tower with a beacon fire on top.
  signalTower: 'M5.6 15 6.6 7.6H9.4L10.4 15Z M4.6 5.8H11.4V7.6H4.6Z M8 0.8C9.9 2.4 10.2 3.9 8 5.3 5.8 3.9 6.1 2.4 8 0.8Z',
  // Two standing stones under a lintel.
  landmark: 'M2.5 15V6.4H5.3V15Z M10.7 15V6.4H13.5V15Z M1.5 3.6H14.5V6.4H1.5Z',
  // Broken columns on a base.
  ruins: 'M1.5 15V13.6H14.5V15Z M2.6 13.6V7.2L5 6.2V13.6Z M6.8 13.6V3.6L9.2 2.6V13.6Z M11 13.6V8.8L13.4 9.8V13.6Z',
  // Three gold bars and a sparkle.
  goldMine:
    'M1.3 14.5 2.6 10.6H6.6L7.9 14.5Z M8.1 14.5 9.4 10.6H13.4L14.7 14.5Z M4.7 10 6 6.1H10L11.3 10Z ' +
    'M12.6 1.2 13.3 2.9 15 3.6 13.3 4.3 12.6 6 11.9 4.3 10.2 3.6 11.9 2.9Z',
  // A wall across water.
  dam:
    'M1 3.5H15V9H1Z M1 11.2C2.2 10.4 3.3 10.4 4.5 11.2S6.8 12 8 11.2 10.3 10.4 11.5 11.2 13.8 12 15 11.2V13' +
    'C13.8 13.8 12.7 13.8 11.5 13S9.2 12.2 8 13 5.7 13.8 4.5 13 2.2 12.2 1 13Z',
  // A tent with a pennant.
  mercenaryCamp: 'M8 4.2 14.8 14.5H1.2Z M8 8.6 10.4 14.5H5.6Z M7.4 0.8H8.6V4.2H7.4Z M8.6 0.8H12.4L11.3 1.9 12.4 3H8.6Z',
  // Two tents and a dagger.
  thievesCamp: 'M4.2 7.4 8 14.5H0.8Z M11.8 7.4 15.2 14.5H8.6Z M7.4 0.6H8.6V3.4H10V4.6H8.7L8 8.4 7.3 4.6H6V3.4H7.4Z',
  // Stacked crates, the top one marked with a cross.
  supplyDepot:
    'M1.5 14.5V8.6H7.6V14.5Z M8.4 14.5V8.6H14.5V14.5Z M4.9 7.8V2.2H11.1V7.8Z ' +
    'M7.4 3.2H8.6V4.4H9.8V5.6H8.6V6.8H7.4V5.6H6.2V4.4H7.4Z',
  // An old tree.
  sacredGrove: 'M8 0.8 12.6 7H10.2L13.6 11.6H9V15.2H7V11.6H2.4L5.8 7H3.4Z',
  // A gem on a pedestal.
  relicSite: 'M8 1.2 11.6 5.4 8 10.2 4.4 5.4Z M6.6 10.8H9.4V12.6H11.6V14.8H4.4V12.6H6.6Z',
  // A star: a Great Wonder whose countdown runs.
  wonder: 'M8 0.8 10.1 5.6 15.2 6 11.3 9.4 12.5 14.5 8 11.8 3.5 14.5 4.7 9.4 0.8 6 5.9 5.6Z',
};

/** Inline SVG of an objective icon in the current text colour. */
export function objectiveIconSvg(glyph: ObjectiveGlyph): string {
  return (
    '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    `<path d="${OBJECTIVE_PATHS[glyph]}" fill="currentColor" fill-rule="evenodd"/></svg>`
  );
}

/** The objective icon for the DOM: the painted file (the countdown mark for the wonder), else the SVG. */
export function objectiveIcon(glyph: ObjectiveGlyph): string {
  const svg = objectiveIconSvg(glyph);
  if (glyph === 'wonder') return iconOr('victory', 'countdown', svg);
  // Thieves share the raiders' picture.
  return glyph === 'thievesCamp' ? iconOr('notes', 'raiders', svg) : iconOr('objectives', glyph, svg);
}

/** Landmark stages with a painted file (landmarks/landmark_1 .. 5). */
export const LANDMARK_STAGES = 5;

/** The landmark's stage for its holder's age (1 to LANDMARK_STAGES): the neutral side and nobody show stage 1. */
export function landmarkStage(world: World, o: Objective): number {
  const age = heldByPlayer(world, o.owner) ? ageOf(world, o.owner) : 1;
  return Math.max(1, Math.min(LANDMARK_STAGES, age));
}

/** A relic's painted icon (relics/<id>), else `fallback`. */
export function relicIcon(type: string, fallback = ''): string {
  return iconOr('relics', type, fallback);
}

/**
 * The objective card's head icon: the landmark at its holder's stage, the relic lying at a relic site, else the
 * kind's icon.
 */
export function objectiveCardIcon(world: World, o: Objective): string {
  const kind = objectiveIcon(o.kind);
  if (o.kind === 'landmark') return iconOr('landmarks', `landmark_${landmarkStage(world, o)}`, kind);
  if (o.kind === 'relicSite') {
    const r = relicAtSite(world, o);
    return r ? relicIcon(r.type, kind) : kind;
  }
  return kind;
}

/** Icon of a top-centre banner: the countdown mark, the relic victory, the gold mine for a gold rush; '' for none. */
export function bannerIcon(kind: string): string {
  if (kind === 'wonder') return iconOr('victory', 'countdown', '');
  if (kind === 'relic') return iconOr('victory', 'relic', '');
  if (kind === 'goldRush') return iconOr('objectives', 'goldMine', '');
  return '';
}
