// AI messages (docs/TECH.md section 25.6, GDD 14): short taunts and warnings in the nation's voice
// (data/voices.ts) at moments of the match (its first attack, a broken wave, taking or losing a city, the
// human aging up, a wonder or relic countdown, its defeat), pushed as 'aiMessage' events. At most one every AI_MESSAGE_GAP seconds:
// a moment that cannot be said yet waits a little (the most important one wins), then is dropped.

import { AI_MESSAGE_GAP } from '../../../data/ai';
import { VOICES, type Moment } from '../../../data/voices';
import { allied, hostile } from '../../cities/sides';
import type { SimEvent } from '../../types';
import type { Mil } from './ctx';
import { MESSAGE_KEEP, MESSAGE_KEEP_DEFEAT } from './tuning';

/** Which moment wins when two wait at once. */
const PRIORITY: Record<Moment, number> = {
  defeat: 9,
  cityLost: 8,
  capitalTaken: 8,
  cityTaken: 7,
  wonderTheirs: 6,
  relicTheirs: 6,
  wonderMine: 5,
  relicMine: 5,
  firstAttack: 4,
  waveBroken: 4,
  humanAgeUp: 3,
};

export class Messenger {
  /** Messages sent, and the last few texts (tests, debug). */
  sent = 0;
  readonly said: string[] = [];
  private lastAt = -Infinity;
  private pending: Moment | null = null;
  private pendingName = '';
  private pendingAt = 0;

  constructor(private readonly m: Mil) {}

  /** A moment happened: say it now or soon (the more important moment wins a wait). */
  say(moment: Moment, name = ''): void {
    if (this.pending !== null && PRIORITY[this.pending] > PRIORITY[moment]) return;
    this.pending = moment;
    this.pendingName = name;
    this.pendingAt = this.m.world.time;
  }

  /** Moments from the shared event log (the AI reads them every think). */
  onEvent(e: SimEvent): void {
    const m = this.m;
    const world = m.world;
    const me = m.me;
    switch (e.kind) {
      case 'cityCaptured':
        // A capital taken (play-test round 12) puts its owner out; the loser's own defeat message follows.
        if (e.to === me) this.say(e.capital === true ? 'capitalTaken' : 'cityTaken', world.getCity(e.city)?.name ?? '');
        else if (e.from === me && e.capital !== true) this.say('cityLost', world.getCity(e.city)?.name ?? '');
        return;
      case 'cityDestroyed':
        // Never pushed now (saves replay with the current sim); kept so the event type still compiles.
        if (e.by === me) this.say('capitalTaken', world.getCity(e.city)?.name ?? '');
        return;
      case 'playerDefeated':
        if (e.player === me) this.say('defeat');
        return;
      case 'ageUp':
        if (world.players[e.owner]?.isHuman === true && hostile(world, me, e.owner)) this.say('humanAgeUp');
        return;
      case 'countdown': {
        if (!e.on) return;
        const mine = allied(world, me, e.player);
        if (e.countdown === 'wonder') this.say(mine ? 'wonderMine' : 'wonderTheirs');
        else this.say(mine ? 'relicMine' : 'relicTheirs');
        return;
      }
      default:
        return;
    }
  }

  /** Send the waiting message once the gap allows; drop it when it waited too long. */
  flush(): void {
    const m = this.m;
    const world = m.world;
    const time = world.time;
    const moment = this.pending;
    if (moment === null) return;
    const keep = moment === 'defeat' ? MESSAGE_KEEP_DEFEAT : MESSAGE_KEEP;
    if (time - this.pendingAt > keep) {
      this.pending = null;
      return;
    }
    if (time - this.lastAt < AI_MESSAGE_GAP) return;
    const lines = VOICES[m.nation][moment];
    const line = lines[m.rng.int(0, lines.length - 1)]!;
    const text = line.split('{city}').join(this.pendingName !== '' ? this.pendingName : 'your city');
    world.events.push({ kind: 'aiMessage', owner: m.me, text }, world.tick);
    this.lastAt = time;
    this.pending = null;
    this.sent++;
    this.said.push(text);
    if (this.said.length > 8) this.said.shift();
  }
}
