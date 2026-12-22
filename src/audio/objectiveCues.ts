// Which sounds map objective, event and optional-victory events make (docs/TECH.md section 26.6), and
// the countdown clock that ticks through the last minute of a relic or wonder countdown. Pure
// TypeScript; cues are built once, so looking one up never allocates.

import type { SimEvent, VictoryCountdown } from '../sim/types';
import { cue, type SoundCue } from './armyCues';

// Routine finds are heard where they happen (play-test round 4: no floor, silent past the reach); a
// relic housed (it starts a countdown), raiders at the human and the dam still carry anywhere.
const RUINS_OWN = cue('discover', 'world');
const RUINS_SEEN = cue('discover', 'world', 0.8);
const RELIC_OWN = cue('relicChime', 'world');
const RELIC_SEEN = cue('relicChime', 'world', 0.85);
const RELIC_HOUSED_OWN = cue('relicChime', 'near', 1.15, 0.55);
const RELIC_DROPPED = cue('thud', 'world', 0.8);
const COINS_OWN = cue('coins', 'world', 1.1);
const COINS_SEEN = cue('coins', 'world');
const RUSH_START = cue('coinShower', 'world');
const RUSH_SEEN = cue('coinShower', 'world', 0.8);
const ANNOUNCE_OWN = cue('announce', 'ui');
const ANNOUNCE_OTHER = cue('announce', 'ui', 0.55);
const RAIDERS_AT_US = cue('warHorn', 'near', 1, 0.65);
const RAIDERS_SEEN = cue('warHorn', 'world', 0.8);
const DAM = cue('damBreak', 'near', 1, 0.4);
const WONDER_OWN = cue('wonderFanfare', 'ui');
const WONDER_OTHER = cue('wonderFanfare', 'ui', 0.7);
const QUEST_WON = cue('discover', 'ui', 0.9);
const COUNTDOWN_ON = cue('announce', 'ui', 0.8);

/**
 * The cue of objective event `e` for player `human`, or null when it makes no sound. Events the human
 * cannot see are filtered out before this (FogFilter); here only whose they are matters.
 */
export function objectiveCue(e: SimEvent, human: number): SoundCue | null {
  switch (e.kind) {
    case 'thievesFound':
      return e.owner === human ? RUINS_OWN : null;
    case 'thievesBeaten':
      return e.owner === human ? QUEST_WON : null;
    case 'thievesPrize':
      return e.owner === human ? COINS_OWN : COINS_SEEN;
    case 'ruinExplored':
      return e.owner === human ? RUINS_OWN : RUINS_SEEN;
    case 'relicTaken':
      return e.owner === human ? RELIC_OWN : RELIC_SEEN;
    case 'relicHoused':
      return e.owner === human ? RELIC_HOUSED_OWN : RELIC_SEEN;
    case 'relicDropped':
      return RELIC_DROPPED;
    case 'bribed':
    case 'mercenariesHired':
      return e.owner === human ? COINS_OWN : COINS_SEEN;
    case 'goldRush':
      return e.owner === human ? COINS_OWN : COINS_SEEN;
    case 'eventAnnounced':
      return e.target === human ? ANNOUNCE_OWN : ANNOUNCE_OTHER;
    case 'eventStarted':
      if (e.eventKind === 'raiders') return e.target === human ? RAIDERS_AT_US : RAIDERS_SEEN;
      return e.target === human ? RUSH_START : RUSH_SEEN;
    case 'damBroken':
      return DAM;
    case 'wonderDone':
      return e.owner === human ? WONDER_OWN : WONDER_OTHER;
    case 'questDone':
      return e.won && e.owner === human ? QUEST_WON : null;
    case 'countdown':
      return e.on ? COUNTDOWN_ON : null;
    default:
      return null;
  }
}

/** The countdown clock ticks through the last this many seconds, and beats harder through the last few. */
export const COUNTDOWN_TICKS_FROM = 60;
export const COUNTDOWN_BEATS_FROM = 10;
/** Countdowns told apart per kind and player (players up to this many). */
const SLOTS_PER_KIND = 16;

/** What a countdown clock does this frame: nothing, a tick or a beat. */
export type CountdownSound = 'none' | 'tick' | 'beat';

/**
 * Ticks once per whole second of sim time through the last minute of each relic or wonder countdown
 * everyone sees. Driven by sim time, so it keeps step with the banner through pause and game speed.
 */
export class CountdownWatch {
  /** Whole seconds left at the last look, per countdown slot (-1 when not running). */
  private readonly left = new Int32Array(SLOTS_PER_KIND * 2).fill(-1);
  private readonly seen = new Uint8Array(SLOTS_PER_KIND * 2);

  /**
   * Look at `countdowns` at sim time `now`. Returns what to play: one tick (or a beat in the last ten
   * seconds) when a running countdown crossed a whole second since the last look; the strongest wins.
   */
  update(countdowns: readonly VictoryCountdown[], now: number): CountdownSound {
    this.seen.fill(0);
    let out: CountdownSound = 'none';
    for (let i = 0; i < countdowns.length; i++) {
      const c = countdowns[i]!;
      const slot = (c.kind === 'relic' ? 0 : SLOTS_PER_KIND) + (c.player & (SLOTS_PER_KIND - 1));
      this.seen[slot] = 1;
      const rest = c.endsAt - now;
      if (!(rest > 0) || rest > COUNTDOWN_TICKS_FROM) {
        this.left[slot] = -1;
        continue;
      }
      const whole = Math.ceil(rest);
      const before = this.left[slot]!;
      this.left[slot] = whole;
      // The first look only starts the clock; a restarted countdown (more time left) never ticks back.
      if (before < 0 || whole >= before) continue;
      if (whole <= COUNTDOWN_BEATS_FROM) out = 'beat';
      else if (out === 'none') out = 'tick';
    }
    for (let s = 0; s < this.left.length; s++) if (this.seen[s] === 0) this.left[s] = -1;
    return out;
  }
}
