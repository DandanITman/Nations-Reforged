// Which sound an economy event makes, and how it is heard (docs/TECH.md section 22). Pure TypeScript.
// Notices for the human player (age, research, refused orders, market trades) play like UI sounds;
// things that happen somewhere (a placed or finished building, a trained unit, a caravan's takings) are placed
// there and fade out with distance, silent past the reach (spatial.ts hearRange, play-test round 4).
// Rivals' notices make no sound.

import type { BuildingTypeId } from '../data/buildings';
import type { WorkKind } from '../render/effects/workSites';
import type { SimEvent } from '../sim/types';
import type { SoundId } from './sounds';

/**
 * 'ui': centred, full level wherever the camera is. 'near': placed at its source like a battle
 * sound, but never quieter than `floor` times its level. 'world': placed like a battle sound.
 */
export type CueMode = 'ui' | 'near' | 'world';

export interface EconomyCue {
  readonly sound: SoundId;
  readonly mode: CueMode;
  readonly weight: number;
  readonly floor: number;
}

const cue = (sound: SoundId, mode: CueMode, weight = 1, floor = 0): EconomyCue => ({ sound, mode, weight, floor });

const BUILDING_DONE = cue('chime', 'world');
/** Sample-only (play-test round 8): silent until a 'buildPlace' file is listed in public/sfx/manifest.json. */
const BUILDING_PLACED = cue('buildPlace', 'world');
const TRADE_OWN = cue('coins', 'world');
const TRADE_OTHER = cue('coins', 'world', 0.8);
const TRAINED = cue('trainHorn', 'world');
const AGE_UP = cue('fanfare', 'ui');
const RESEARCH_DONE = cue('pageTurn', 'ui');
const REFUSED = cue('refused', 'ui');
const MARKET_TRADED = cue('coins', 'ui', 0.8);

/** Trained civil units (citizens and the like) call more softly than soldiers. */
export const CIVIL_TRAINED_WEIGHT = 0.6;

/** The cue for event `e` heard by player `human`, or null when it makes no sound. Never allocates. */
export function economyCue(e: SimEvent, human: number): EconomyCue | null {
  switch (e.kind) {
    case 'buildingPlaced':
      return e.owner === human ? BUILDING_PLACED : null;
    case 'buildingDone':
      return e.owner === human ? BUILDING_DONE : null;
    case 'tradeArrived':
      return e.owner === human ? TRADE_OWN : TRADE_OTHER;
    case 'unitTrained':
      return e.owner === human ? TRAINED : null;
    case 'ageUp':
      return e.owner === human ? AGE_UP : null;
    case 'researchDone':
      // Reaching a new age plays the fanfare on its 'ageUp' instead.
      return e.owner === human && e.tech !== 'age' ? RESEARCH_DONE : null;
    case 'lineUpgraded':
      // Play-test round 12: a line upgrade is research and sounds like it.
      return e.owner === human ? RESEARCH_DONE : null;
    case 'refused':
      return e.owner === human ? REFUSED : null;
    case 'marketTraded':
      return e.owner === human ? MARKET_TRADED : null;
    default:
      return null;
  }
}

/**
 * The sound of one work stroke of `kind` at a building of `type` (play-test round 15): a farmer's hoe
 * in his field is 'plow' and a miner's pick at the mine is 'pick' (both recorded files); spades at
 * earthworks stay 'dig', and the Forge's smith, told as a pick blow, keeps the anvil 'clink'.
 */
export function workSound(kind: WorkKind, type: BuildingTypeId): SoundId {
  switch (kind) {
    case 'hoe':
      return type === 'farm' ? 'plow' : 'dig';
    case 'pick':
      return type === 'mine' ? 'pick' : 'clink';
    case 'chop':
      return 'chop';
    case 'hammer':
      return 'hammer';
  }
}
