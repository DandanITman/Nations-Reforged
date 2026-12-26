// Milestone 7 cards (docs/TECH.md sections 26.2 to 26.4 and 26.6): objectives taken and lost, ruins
// explored, city-states bribed and quests, mercenaries, relics taken, housed and dropped, raiders and gold
// rushes announced (with the place and a live countdown) and started, the dam, wonders and the relic and
// wonder victory countdowns. Only what the human player would know shows. Plain data.

import { OBJECTIVES, RUIN_RESOURCES, type RuinReward, type ThiefPrize } from '../data/objectives';
import { RELICS } from '../data/relics';
import { getWonder } from '../data/wonders';
import { hostile, regionAt } from '../sim/cities';
import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { playerName } from './cityText';
import { costText } from './econText';
import { ALERT_LIFE, clockText, NOTE_LIFE, QUIET_LIFE, regionName, spec, withIcon, type NoteSpec } from './noteCore';
import { raidWarning } from './objectives/objectiveText';

/** An objective's name: a city-state's city name, else its kind's name. */
export function objectiveName(world: World, id: number): string {
  const o = world.getObjective(id);
  if (!o) return 'objective';
  if (o.city >= 0) {
    const c = world.getCity(o.city);
    if (c) return c.name;
  }
  return OBJECTIVES[o.kind].name;
}

/** "the Signal Tower", or a city-state's own name. */
function theObjective(world: World, id: number): string {
  const o = world.getObjective(id);
  if (o && o.city >= 0 && world.getCity(o.city)) return objectiveName(world, id);
  return `the ${objectiveName(world, id)}`;
}

/** A relic's name by relic id. */
export function relicName(world: World, id: number): string {
  const r = world.getRelic(id);
  const def = r ? RELICS.find((d) => d.id === r.type) : undefined;
  return def ? def.name : 'A relic';
}

/** What a ruin gave. */
export function rewardText(reward: RuinReward): string {
  switch (reward) {
    case 'resources':
      return costText(RUIN_RESOURCES);
    case 'squad':
      return 'a squad joins you';
    case 'reveal':
      return 'the land around is revealed';
    case 'tech':
      return 'a free research';
  }
}

/** An objective's icon: its kind's (objectives/<kind>), or '' when it is gone. */
function objectiveIcon(world: World, id: number): string {
  const o = world.getObjective(id);
  return o ? `objectives/${o.kind}` : '';
}

/** A relic's icon (relics/<type>), or '' when it is gone. */
function relicIcon(world: World, id: number): string {
  const r = world.getRelic(id);
  return r ? `relics/${r.type}` : '';
}

/** The place an event is near: its region's name. */
function placeOf(world: World, x: number, z: number): string {
  const r = regionAt(world.map, x, z);
  return r >= 0 ? regionName(world, r) : 'your land';
}

/** What a prize from a thieves' camp does. */
const PRIZE_TEXT: Record<ThiefPrize, string> = {
  cart: 'The stolen cart rolls to your town',
  join: 'The thieves join you and march to your town',
  enemy: 'The thieves show you an enemy town and rob their caravans',
};

/** The card for a milestone 7 event, or null. */
export function mapNoteFor(world: World, e: SimEvent, player: number): NoteSpec | null {
  switch (e.kind) {
    case 'objectiveCaptured':
      if (e.owner !== player) return null;
      return withIcon(
        spec('objective', `obj:${e.objective}`, 'good', `Took ${theObjective(world, e.objective)}`, e.objective, e.x, e.z, NOTE_LIFE),
        objectiveIcon(world, e.objective),
      );
    case 'objectiveLost':
      if (e.owner !== player) return null;
      return spec('objectiveLost', 'objLost', 'bad', `Lost ${theObjective(world, e.objective)}`, e.objective, e.x, e.z, ALERT_LIFE);
    case 'ruinExplored':
      if (e.owner !== player) return null;
      return spec('ruin', `ruin:${e.objective}`, 'good', `Ruins explored: ${rewardText(e.reward)}`, e.objective, e.x, e.z, NOTE_LIFE);
    case 'thievesFound':
      if (e.owner !== player) return null;
      return withIcon(spec('ruin', `thieves:${e.objective}`, 'info', "Thieves' camp found. Beat them and pick a prize", e.objective, e.x, e.z, NOTE_LIFE), 'notes/raiders');
    case 'thievesBeaten':
      if (e.owner !== player) return null;
      return withIcon(
        spec('ruin', `thieves:${e.objective}`, 'good', `Thieves ${e.paid ? 'paid off' : 'beaten'}! Click to pick your prize`, e.objective, e.x, e.z, ALERT_LIFE),
        'notes/raiders',
      );
    case 'thievesPrize':
      if (e.owner !== player) return null;
      return withIcon(spec('ruin', `thieves:${e.objective}`, 'good', PRIZE_TEXT[e.prize], e.objective, e.x, e.z, NOTE_LIFE), 'notes/raiders');
    case 'thievesLeft':
      if (e.owner !== player) return null;
      return withIcon(spec('ruin', `thieves:${e.objective}`, 'info', 'The thieves packed up and left', e.objective, e.x, e.z, NOTE_LIFE), 'notes/raiders');
    case 'thievesRobbed': {
      if (e.owner !== player) return null;
      const got = e.amount > 0;
      const text = got ? `Your thieves robbed ${playerName(world, e.other)}: +${e.amount} wealth` : `Thieves robbed your caravan: ${e.amount} wealth`;
      return withIcon(spec('ruin', 'robbed', got ? 'good' : 'bad', text, e.other, NaN, NaN, NOTE_LIFE), 'notes/raiders');
    }
    case 'bribed': {
      const o = world.getObjective(e.objective);
      const x = o ? o.x : NaN;
      const z = o ? o.z : NaN;
      const name = objectiveName(world, e.objective);
      if (e.owner === player) return spec('cityState', `cs:${e.objective}`, 'good', `${name} joins you`, e.objective, x, z, NOTE_LIFE);
      if (!hostile(world, player, e.owner)) return null;
      return spec('cityState', `cs:${e.objective}`, 'warn', `${playerName(world, e.owner)} won over ${name}`, e.objective, x, z, NOTE_LIFE);
    }
    case 'questStarted': {
      if (e.owner !== player) return null;
      const o = world.getObjective(e.objective);
      const text = `Quest: hold the square of ${objectiveName(world, e.objective)} until the raid ends`;
      return spec('quest', `quest:${e.objective}`, 'info', text, e.objective, o ? o.x : NaN, o ? o.z : NaN, NOTE_LIFE);
    }
    case 'questDone': {
      if (e.owner !== player) return null;
      const o = world.getObjective(e.objective);
      const name = objectiveName(world, e.objective);
      const x = o ? o.x : NaN;
      const z = o ? o.z : NaN;
      if (e.won) return spec('quest', `quest:${e.objective}`, 'good', `Quest done: ${name} joins you`, e.objective, x, z, NOTE_LIFE);
      return spec('quest', `quest:${e.objective}`, 'bad', `Quest failed: ${name}`, e.objective, x, z, NOTE_LIFE);
    }
    case 'mercenariesHired': {
      if (e.owner !== player) return null;
      const sq = world.getSquad(e.squad);
      const text = sq ? `Mercenaries hired: ${sq.name}` : 'Mercenaries hired';
      return spec('mercs', 'mercs', 'good', text, e.squad, sq ? sq.anchor.x : NaN, sq ? sq.anchor.z : NaN, NOTE_LIFE);
    }
    case 'relicTaken': {
      const name = relicName(world, e.relic);
      const icon = relicIcon(world, e.relic);
      if (e.owner === player) return withIcon(spec('relic', `relic:${e.relic}`, 'good', `Relic taken: ${name}`, e.relic, e.x, e.z, NOTE_LIFE), icon);
      if (e.from === player) return withIcon(spec('relic', `relic:${e.relic}`, 'bad', `Relic stolen: ${name}`, e.relic, e.x, e.z, ALERT_LIFE), icon);
      return null;
    }
    case 'relicHoused': {
      if (e.owner !== player) return null;
      const r = world.getRelic(e.relic);
      const def = r ? RELICS.find((d) => d.id === r.type) : undefined;
      const b = world.getBuilding(e.building);
      const text = def ? `${def.name} housed: ${def.help}` : 'Relic housed';
      return withIcon(spec('relic', `relic:${e.relic}`, 'good', text, e.relic, b ? b.x : NaN, b ? b.z : NaN, NOTE_LIFE), relicIcon(world, e.relic));
    }
    case 'relicDropped':
      if (e.owner !== player) return null;
      return withIcon(
        spec('relic', `relic:${e.relic}`, 'warn', `Relic dropped: ${relicName(world, e.relic)}`, e.relic, e.x, e.z, NOTE_LIFE),
        relicIcon(world, e.relic),
      );
    case 'eventAnnounced':
    case 'eventStarted': {
      if (e.target !== player) return null;
      const raid = e.eventKind === 'raiders';
      const event = raid && world.mapEvents.find((m) => m.id === e.event);
      const warning = event ? raidWarning(world, event, player) : null;
      const { x, z } = warning?.city ?? e;
      const key = `event:${e.event}`;
      if (e.kind === 'eventStarted') {
        if (raid) {
          const text = warning ? `${warning.title} attack ${warning.city.name}!` : `Raiders attack near ${placeOf(world, x, z)}!`;
          return withIcon(spec('event', key, 'bad', text, e.event, x, z, ALERT_LIFE), 'notes/raiders');
        }
        return withIcon(spec('event', key, 'good', 'Gold rush! Wealth pours in from your gold mine', e.event, x, z, NOTE_LIFE), 'notes/goldRush');
      }
      const done = warning
        ? `${warning.title} march on ${warning.city.name}`
        : raid ? `Raiders strike near ${placeOf(world, x, z)}` : 'Gold rush at your gold mine';
      const n = spec('event', key, raid ? 'bad' : 'good', done, e.event, x, z, raid ? ALERT_LIFE : NOTE_LIFE);
      n.endsAt = e.startAt;
      n.before = `${done} in `;
      n.after = '';
      n.done = done;
      n.text = `${n.before}${clockText(e.startAt - world.time)}`;
      return n;
    }
    case 'goldRush':
      if (e.owner !== player) return null;
      return spec('goldRush', 'goldRush', 'good', `Gold rush: +${Math.round(e.amount)} wealth`, -1, e.x, e.z, QUIET_LIFE);
    case 'damBroken': {
      if (e.by === player) return spec('dam', 'dam', 'good', 'You broke the dam: the valley floods', -1, e.x, e.z, ALERT_LIFE);
      return spec('dam', 'dam', 'warn', 'The dam has broken: the valley floods', -1, e.x, e.z, ALERT_LIFE);
    }
    case 'wonderDone': {
      const w = getWonder(e.wonder);
      const name = w ? w.name : 'A wonder';
      const b = world.getBuilding(e.building);
      const x = b ? b.x : NaN;
      const z = b ? b.z : NaN;
      const icon = `wonders/${e.wonder}`;
      if (e.owner === player) {
        const text = w && w.bonus !== 'great' ? `${name} finished: ${w.help}` : `${name} finished`;
        return withIcon(spec('wonder', `wonder:${e.building}`, 'good', text, e.building, x, z, ALERT_LIFE), icon);
      }
      if (!hostile(world, player, e.owner)) return null;
      const great = w !== undefined && w.bonus === 'great';
      const text = `${playerName(world, e.owner)} finished ${great ? 'their Great Wonder' : 'a wonder'}: ${name}`;
      return withIcon(spec('wonder', `wonder:${e.building}`, great ? 'bad' : 'warn', text, e.building, x, z, ALERT_LIFE), icon);
    }
    case 'countdown':
      return countdownNote(world, e, player);
    default:
      return null;
  }
}

/** Relic and wonder victory countdowns (GDD 13.2: every player sees them). */
function countdownNote(world: World, e: Extract<SimEvent, { kind: 'countdown' }>, player: number): NoteSpec | null {
  const relic = e.countdown === 'relic';
  const key = `countdown:${e.countdown}`;
  const own = e.player === player;
  const enemy = hostile(world, player, e.player);
  const who = playerName(world, e.player);
  const where = wonderPlace(world, e.player);
  if (!e.on) {
    const text = relic ? 'Relic victory countdown stopped' : 'Wonder victory countdown stopped';
    return spec('countdown', key, own ? 'warn' : enemy ? 'good' : 'info', text, -1, NaN, NaN, NOTE_LIFE);
  }
  const n = spec('countdown', key, own ? 'good' : enemy ? 'bad' : 'info', '', -1, where.x, where.z, ALERT_LIFE);
  n.endsAt = e.endsAt;
  if (relic) {
    n.before = own ? 'Relic victory in ' : `${who} holds every relic: victory in `;
    n.after = own ? ': keep every relic' : '';
  } else {
    n.before = own ? 'Wonder victory in ' : `${who}'s Great Wonder stands: victory in `;
    n.after = own ? ': hold the city' : '';
  }
  n.done = own ? 'Victory is yours' : `${who} wins`;
  n.text = `${n.before}${clockText(e.endsAt - world.time)}${n.after}`;
  return n;
}

/** Where a player's wonder countdown is (its Great Wonder), or NaN. */
function wonderPlace(world: World, player: number): { x: number; z: number } {
  for (const c of world.countdowns) {
    if (c.player !== player || c.building < 0) continue;
    const b = world.getBuilding(c.building);
    if (b) return { x: b.x, z: b.z };
  }
  return { x: Number.NaN, z: Number.NaN };
}
