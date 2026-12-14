// The effect hook of one squad ability (play-test round 10b): what the ability does when it is used, each
// tick while it runs, and when its auto-cast fires. The framework (./index.ts) does the common parts:
// ownership, the unlock, the cooldown, retreats, sheltered squads, the `on`, `since`, `until` and
// `readyAt` fields, and ending an active ability when its `until` passes. An effect sets `slot.live`
// while its effect applies (the combat hooks in ./hooks.ts read that).

import type { Squad } from '../types';
import type { World } from '../World';
import type { AbilitySlot } from './state';

export interface AbilityEffect {
  /** Why the squad cannot use it now ('' when it can), past the common checks. Pure. */
  problem?(world: World, sq: Squad, slot: AbilitySlot): string;
  /** Cast (active) or switched on (toggle). `slot.on` and `slot.since` are set; the cooldown is paid. */
  start(world: World, sq: Squad, slot: AbilitySlot): void;
  /** Switched off, run out or cut short: undo what start did. `slot.on` is still true when called. */
  stop?(world: World, sq: Squad, slot: AbilitySlot): void;
  /** Every tick while `slot.on`, or while it keeps field works (`slot.works`). */
  step?(world: World, sq: Squad, slot: AbilitySlot, dt: number): void;
  /**
   * Auto-cast rule, asked about twice a second while auto-cast is on: an active ability is cast when it
   * returns true (and it is ready); a toggle is switched to what it returns. Pure.
   */
  auto?(world: World, sq: Squad, slot: AbilitySlot): boolean;
  /** The squad is gone (its last man died): clean up what the effect left in the world. */
  gone?(world: World, sq: Squad, slot: AbilitySlot): void;
}
