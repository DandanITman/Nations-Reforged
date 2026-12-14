// AI messages (docs/TECH.md section 25.6, GDD 14): short taunts and warnings in the personality's voice
// at moments of the match (its first attack, taking or losing a city, the human aging up, a wonder or
// relic countdown, its defeat), pushed as 'aiMessage' events. At most one every AI_MESSAGE_GAP seconds:
// a moment that cannot be said yet waits a little (the most important one wins), then is dropped.

import { AI_MESSAGE_GAP } from '../../../data/ai';
import { allied, hostile } from '../../cities/sides';
import type { SimEvent } from '../../types';
import type { Mil } from './ctx';
import { MESSAGE_KEEP, MESSAGE_KEEP_DEFEAT } from './tuning';

export type Moment =
  | 'firstAttack'
  | 'cityTaken'
  | 'capitalTaken'
  | 'cityLost'
  | 'humanAgeUp'
  | 'wonderMine'
  | 'wonderTheirs'
  | 'relicMine'
  | 'relicTheirs'
  | 'defeat';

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
  humanAgeUp: 3,
};

type Voice = Record<Moment, readonly string[]>;

/** Lines by personality style; {city} is the city's name. */
const VOICES: Record<'raider' | 'builder' | 'trader' | 'legion', Voice> = {
  // Japan: terse, the blade and the wind.
  raider: {
    firstAttack: ['The wind turns. My riders are coming for {city}.', 'Steel your farms. We ride for {city} at dawn.', 'Your fields look ripe. We come to reap them.'],
    cityTaken: ['{city} flies our banner now. Who is next?', 'Another gate falls. {city} bows to us.'],
    capitalTaken: ['{city} burned, and now it is ours. Who is next?', 'A throne has fallen. {city} bows to us.'],
    cityLost: ['You took {city}. Enjoy it while you can.', '{city} has fallen, but the war is young.'],
    humanAgeUp: ['A new age? Your walls are still made of paper.', 'Grow as you like. We strike faster.'],
    wonderMine: ['Our great work stands. Come and break it, if you dare.'],
    wonderTheirs: ['Your wonder will burn like the rest.', 'A fine monument. It will make a fine bonfire.'],
    relicMine: ['The relics rest in our shrines. Count the days.'],
    relicTheirs: ['Those relics will not stay in your temples for long.'],
    defeat: ['You have won this day. We will remember it.', 'Our capital burns. Well fought.'],
  },
  // Egypt: grand and eternal.
  builder: {
    firstAttack: ["Pharaoh's host marches on {city}. Prepare yourself.", 'The sun rises over your ruin. Our army is coming.'],
    cityTaken: ['{city} joins the eternal kingdom.', '{city} now pays tribute to the throne.'],
    capitalTaken: ['{city} kneels before Pharaoh now.', 'The throne of {city} is ours. The sands will forget its kings.'],
    cityLost: ['{city} is lost, but the river always returns.', 'Take {city}. Our monuments will outlast you.'],
    humanAgeUp: ['Your new age is a grain of sand beside ours.', 'Progress? We counted the stars before you had names.'],
    wonderMine: ['Behold our wonder. Bow before it, or tear it down if you can.', 'The great work stands. Your time is running out.'],
    wonderTheirs: ['Your wonder offends the gods. It will fall.', 'We will bury your wonder in the sand.'],
    relicMine: ['The relics of the ages rest in our temples. Kneel.'],
    relicTheirs: ['Those relics belong in our temples. We will take them back.'],
    defeat: ['The sands take our capital. Rule well, for now.', 'Our kingdom falls. Even the pyramids could not save us.'],
  },
  // England: dry and mercantile.
  trader: {
    firstAttack: ['Business is concluded. Now we march on {city}.', 'Our accountants say {city} is worth taking.'],
    cityTaken: ['{city} is under new management.', '{city} flies our flag now. A fair trade.'],
    capitalTaken: ['{city} is under new management. That firm is wound up.', 'We have acquired {city}, the whole concern.'],
    cityLost: ['You took {city}. We shall send you the bill.', 'A poor bargain, losing {city}. We will take it back.'],
    humanAgeUp: ['A new age. Mind the tax collector.', 'Very modern of you. Our walls are taller still.'],
    wonderMine: ['Our wonder stands. Do try to stop it.'],
    wonderTheirs: ['A wonder? Let us see how it holds against a trebuchet.', 'Lovely masonry. Our siege train will admire it up close.'],
    relicMine: ['The relics are safe in our churches. Do mind the walls.'],
    relicTheirs: ['Those relics would look better in our churches.'],
    defeat: ['The crown falls. Well played, I suppose.', 'Our capital is lost. Do send our regards to the Treasury.'],
  },
  // Rome: stern and imperial.
  legion: {
    firstAttack: ['The legions march on {city}. Open your gates or watch them break.', 'Shields up, eagles high. {city} is next.'],
    cityTaken: ['{city} is a Roman city now. Its people will learn our laws.', 'The eagle stands over {city}.'],
    capitalTaken: ['{city} is a province of Rome now.', 'The eagle stands over {city}. Their capital is ours.'],
    cityLost: ['You hold {city} for now. Rome was not built in a day, nor lost in one.', '{city} is lost. The legions will come back for it.'],
    humanAgeUp: ['A new age. Our roads already reach your door.', 'Grow as you like. Every road leads to Rome.'],
    wonderMine: ['Our great work stands. The world will speak of it for a thousand years.'],
    wonderTheirs: ['Your wonder will make a fine trophy for our triumph.', 'A pretty monument. Our engines will take its measure.'],
    relicMine: ['The relics rest in our temples. Count the days.'],
    relicTheirs: ['Those relics belong in the temples of Rome.'],
    defeat: ['The eagle falls. Rule well, for Rome remembers.', 'Our capital is lost. Even empires end.'],
  },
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
    const lines = VOICES[m.personality.style][moment];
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
