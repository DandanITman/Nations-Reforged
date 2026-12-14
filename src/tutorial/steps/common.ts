// Highlight flows several tutorial steps share (docs/TECH.md section 29): point at the Town Hall until it
// is selected and then at its panel button; walk the build menu from the citizens to the button to the
// spot on the map.

import type { BuildingTypeId } from '../../data/buildings';
import type { Spot } from '../places';
import { hallOf, roleCentre, selectedOwn } from '../query';
import { pointMap, pointUi, type Highlight, type StepCtx, type StepDef } from '../step';

/** A finished lesson: the card's last words. */
export interface TutorialScript {
  steps: readonly StepDef[];
  /** The finish card's text. */
  finish: string;
}

const at: Spot = { x: 0, z: 0 };

/** Ring sizes (m). */
export const RING_HALL = 14;
export const RING_SQUADS = 22;
export const RING_SPOT = 10;

/** The capital's Town Hall on the map until it is selected, then `selector` (with `text`) in its panel. */
export function hallFlow(c: StepCtx, out: Highlight, selector: string, text = ''): void {
  const hall = hallOf(c);
  if (hall === undefined) return;
  if (c.selection.building === hall.id) pointUi(out, selector, text);
  else pointMap(out, hall.x, hall.z, RING_HALL);
}

/**
 * Build `type`: the citizens on the map, then the Build button, then the menu button `label`, then the spot
 * (x, z) on the map while placing (around the Town Hall when the spot is not known).
 */
export function buildFlow(c: StepCtx, out: Highlight, type: BuildingTypeId, label: string, x: number, z: number): void {
  const ui = c.selection.ui;
  if (ui.placing === type) {
    if (Number.isFinite(x)) pointMap(out, x, z, RING_SPOT);
    else {
      const hall = hallOf(c);
      if (hall !== undefined) pointMap(out, hall.x, hall.z, 34);
    }
    return;
  }
  if (ui.buildMenu) {
    pointUi(out, '.rw-bbtn', label);
    return;
  }
  if (selectedOwn(c, 'citizen')) {
    pointUi(out, '.rw-build-btn');
    return;
  }
  if (roleCentre(c, 'citizen', at)) pointMap(out, at.x, at.z, RING_SQUADS);
}

/** The human's fighting squads on the map. */
export function troopsRing(c: StepCtx, out: Highlight): void {
  if (roleCentre(c, 'military', at)) pointMap(out, at.x, at.z, RING_SQUADS);
}
