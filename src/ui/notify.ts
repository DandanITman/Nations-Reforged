// Notification rules (docs/TECH.md sections 22.5, 23.4, 24.6 and 26.6, GDD 11): which sim events become
// corner cards for the human player and their text. The card data (kinds, merging, alert kinds, priority,
// countdowns) lives in noteCore.ts; milestone 5 cards in notifyWar.ts, milestone 7 cards in notifyMap.ts, AI
// messages in notifyAi.ts. Plain data, no DOM.

import { BUILDINGS } from '../data/buildings';
import { CAPTURE } from '../data/forts';
import { getTech } from '../data/techs';
import { CAMP_UNITS, UNIT_TYPES } from '../data/units';
import type { ToastTone } from '../input/UiState';
import { hostile, regionAt } from '../sim/cities';
import { upgradeName } from '../sim/forts';
import type { SimEvent } from '../sim/types';
import { SIM_DT, type World } from '../sim/World';
import { nationOf, playerName, structureName } from './cityText';
import { ageName } from './econText';
import { ALERT_LIFE, NOTE_LIFE, pickIcon, QUIET_LIFE, REFUSED_LIFE, regionName, spec, TOAST_LIFE, withIcon, type NoteSpec } from './noteCore';
import { aiNoteFor } from './notifyAi';
import { mapNoteFor } from './notifyMap';
import { signatureNoteFor } from './notifySignature';
import { warNoteFor } from './notifyWar';

export * from './noteCore';

/** A razed piece counts as breached when it took a hit this close to the razing (s); captures raze without one. */
const BREACH_HIT_WINDOW = 0.25;

/**
 * The card for one event, or null when the human player should not see it.
 * Only events owned by `player` show. unitTrained shows only when the building's queue ran empty.
 */
export function noteFor(world: World, e: SimEvent, player: number): NoteSpec | null {
  switch (e.kind) {
    case 'tradeArrived':
      if (!e.visitor || e.owner !== player || e.amount < 1) return null;
      return withIcon(spec('event', 'visitingMerchant', 'good', `Visiting merchant · +${Math.floor(e.amount)} Wealth`, -1, e.x, e.z, QUIET_LIFE), 'techs/commerce_2');
    case 'routeMissing': {
      if (e.owner !== player) return null;
      const text = `Trade route needs a caravan: ${regionName(world, e.region)}`;
      return spec('route', 'route', 'warn', text, e.route, e.x, e.z, NOTE_LIFE);
    }
    case 'researchDone': {
      if (e.owner !== player) return null;
      const t = getTech(e.tech);
      const name = t ? t.name : e.tech;
      const n = spec('research', `research:${e.tech}`, 'good', `Research done: ${name}`, -1, NaN, NaN, NOTE_LIFE);
      // The tech's own icon when it has one, else the research done seal.
      return withIcon(n, pickIcon(`techs/${e.tech}`, 'notes/researchDone'));
    }
    case 'ageUp':
      if (e.owner !== player) return null;
      return withIcon(spec('age', `age:${e.age}`, 'good', `Reached the ${ageName(e.age)}`, -1, e.x, e.z, NOTE_LIFE), `ages/age_${e.age}`);
    case 'buildingDone': {
      if (e.owner !== player) return null;
      const b = world.getBuilding(e.building);
      // A finished wonder gets its own card from wonderDone (its name and what it gives).
      if (b && b.type === 'wonder') return null;
      if (b?.floor) {
        const name = structureName(b, nationOf(world, b.owner));
        const note = spec('built', `tier:${b.id}`, 'good', `${name} finished`, b.id, b.x, b.z, NOTE_LIFE);
        return withIcon(note, `districts/${b.type}_${b.floor}`);
      }
      const name = b ? structureName(b, nationOf(world, b.owner)) : 'Building';
      return spec('built', 'built', 'info', `${name} finished`, e.building, b ? b.x : NaN, b ? b.z : NaN, NOTE_LIFE);
    }
    case 'cityLevel': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const name = c ? c.name : 'A city';
      const text = `${name} reached level ${e.level}`;
      return spec('cityLevel', `cityLevel:${e.city}`, 'good', text, -1, c ? c.x : NaN, c ? c.z : NaN, NOTE_LIFE);
    }
    case 'cityFounded': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const text = c ? `New city founded: ${c.name}` : 'New city founded';
      return spec('cityFounded', `cityFounded:${e.city}`, 'good', text, -1, c ? c.x : NaN, c ? c.z : NaN, NOTE_LIFE);
    }
    case 'unitTrained': {
      if (e.owner !== player) return null;
      const b = world.getBuilding(e.building);
      // Quiet: only when the building has nothing more to train.
      if (b && (b.queue.length > 0 || b.repeat !== null)) return null;
      const name = b ? structureName(b, nationOf(world, b.owner)) : 'Building';
      const text = `Training done at the ${name}`;
      const n = spec('trained', 'trained', 'quiet', text, e.building, b ? b.x : NaN, b ? b.z : NaN, QUIET_LIFE);
      // The portrait of the unit trained (the squad may be gone already: then no icon).
      const sq = world.getSquad(e.squad);
      return withIcon(n, sq ? `units/${sq.type.id}` : '');
    }
    case 'lineUpgraded': {
      if (e.owner !== player) return null;
      // Play-test round 12: a line upgrade is research; its card reads like one, with the new unit's portrait.
      const n = spec('upgrade', `upgrade:${e.line}`, 'good', `Research done: Upgrade to ${unitName(e.typeId)}`, -1, NaN, NaN, NOTE_LIFE);
      return withIcon(n, pickIcon(`units/${e.typeId}`, 'commands/lineUpgrade'));
    }
    case 'refused':
      if (e.owner !== player) return null;
      return spec('refused', `refused:${e.reason}`, 'bad', e.reason, -1, NaN, NaN, REFUSED_LIFE);
    case 'aiMessage':
      return aiNoteFor(world, e, player);
    default:
      return siegeNoteFor(world, e, player);
  }
}

/**
 * The broken Town Hall countdown (play-test round 2): the owner is told how long it has to save the city,
 * the capturer how long to hold it; a cancel tells both.
 */
function hallNote(world: World, e: Extract<SimEvent, { kind: 'hallCountdown' }>, player: number): NoteSpec | null {
  const n = hallSpec(world, e, player);
  // Every Town Hall countdown card (started or stopped) shows the countdown hourglass.
  return n ? withIcon(n, 'notes/countdown') : null;
}

/** The Town Hall countdown card before its icon. */
function hallSpec(world: World, e: Extract<SimEvent, { kind: 'hallCountdown' }>, player: number): NoteSpec | null {
  const name = cityName(world, e.city);
  const key = `hall:${e.city}`;
  const secs = CAPTURE.hallCountdown;
  if (e.owner === player) {
    if (!e.on) return spec('captured', key, 'good', `${name} is safe: the countdown stopped`, e.city, e.x, e.z, NOTE_LIFE);
    return spec('attack', key, 'bad', `Town Hall of ${name} is broken: ${secs} s to save it`, e.city, e.x, e.z, ALERT_LIFE);
  }
  if (e.by !== player) return null;
  if (!e.on) return spec('breach', key, 'warn', `Lost the hold on ${name}`, e.city, e.x, e.z, NOTE_LIFE);
  // Play-test round 12: a capital is captured too (its owner is out), not destroyed.
  const what = world.getCity(e.city)?.capital ? 'capture the capital' : 'take it';
  return spec('captured', key, 'good', `Town Hall of ${name} is broken: hold it ${secs} s to ${what}`, e.city, e.x, e.z, ALERT_LIFE);
}

/** A city's name for a card, or a fallback. */
function cityName(world: World, id: number): string {
  return world.getCity(id)?.name ?? 'a city';
}

/** Milestone 4 cards: attacks, captures, losses, breaches, traps, water, forts and the end of the match. */
function siegeNoteFor(world: World, e: SimEvent, player: number): NoteSpec | null {
  switch (e.kind) {
    case 'captureStart': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const text = c?.capital ? 'Capital under siege!' : `${cityName(world, e.city)} is under attack`;
      return withIcon(spec('attack', `attack:${e.city}`, 'bad', text, e.city, e.x, e.z, ALERT_LIFE), 'notes/captureStart');
    }
    case 'hallCountdown':
      return hallNote(world, e, player);
    case 'cityCaptured': {
      const name = cityName(world, e.city);
      // A capital taken (play-test round 12) puts its old owner out of the match.
      const capital = e.capital === true;
      if (e.to === player) {
        return spec('captured', `captured:${e.city}`, 'good', capital ? `Captured the capital ${name}` : `Captured ${name}`, e.city, e.x, e.z, ALERT_LIFE);
      }
      if (e.from === player) return spec('lost', `lost:${e.city}`, 'bad', capital ? `Your capital ${name} has fallen` : `Lost ${name}`, e.city, e.x, e.z, ALERT_LIFE);
      return null;
    }
    case 'cityDestroyed': {
      // Never pushed now (play-test round 12 captures capitals; saves replay with the current sim).
      const name = cityName(world, e.city);
      if (e.owner === player) {
        const lost = spec('destroyed', `destroyed:${e.city}`, 'bad', `Your capital ${name} has fallen`, e.city, e.x, e.z, ALERT_LIFE);
        lost.alert = 'cityLost';
        return lost;
      }
      if (e.by === player) {
        return spec('destroyed', `destroyed:${e.city}`, 'good', `Destroyed the capital ${name}`, e.city, e.x, e.z, ALERT_LIFE);
      }
      return null;
    }
    case 'playerDefeated': {
      if (e.player === player) return spec('defeated', 'defeated', 'bad', 'You have been defeated', -1, NaN, NaN, ALERT_LIFE);
      const tone = e.by === player ? 'good' : 'info';
      return spec('defeated', `defeated:${e.player}`, tone, `${playerName(world, e.player)} is defeated`, -1, NaN, NaN, ALERT_LIFE);
    }
    case 'victory':
      if (e.player === player) return spec('victory', 'victory', 'good', 'Victory!', -1, NaN, NaN, ALERT_LIFE);
      return spec('victory', 'victory', 'bad', `${playerName(world, e.player)} has won`, -1, NaN, NaN, ALERT_LIFE);
    case 'buildingRazed': {
      if (e.owner !== player) return null;
      const b = world.getBuilding(e.building);
      // Only pieces and forts knocked down by a hit: a capture razes its pieces quietly.
      if (!b || !(b.hitAt >= e.tick * SIM_DT - BREACH_HIT_WINDOW)) return null;
      const kind = BUILDINGS[b.type].kind;
      if (kind === 'piece') {
        const text = b.city >= 0 ? `Walls breached at ${cityName(world, b.city)}` : 'Walls breached';
        return spec('breach', `breach:${b.city}`, 'bad', text, e.building, e.x, e.z, ALERT_LIFE);
      }
      if (kind === 'earthwork') {
        const text = b.city >= 0 ? `Ditch filled in at ${cityName(world, b.city)}` : 'Ditch filled in';
        return spec('breach', `ditch:${b.city}`, 'bad', text, e.building, e.x, e.z, ALERT_LIFE);
      }
      if (kind === 'fort') {
        const text = `${structureName(b, nationOf(world, b.owner))} destroyed`;
        return spec('fortLost', `fortLost:${e.building}`, 'bad', text, e.building, e.x, e.z, ALERT_LIFE);
      }
      return null;
    }
    case 'trapFired': {
      if (e.owner !== player) return null;
      const region = regionAt(world.map, e.x, e.z);
      const text = region >= 0 ? `Trap sprung near ${regionName(world, region)}` : 'Trap sprung';
      return withIcon(spec('trap', `trap:${region}`, 'warn', text, e.trap, e.x, e.z, NOTE_LIFE), `traps/${e.trapType}`);
    }
    case 'trapRevealed': {
      if (e.by !== player || e.owner === player) return null;
      const t = world.getTrap(e.trap);
      const n = spec('trapFound', 'trapFound', 'info', 'Enemy trap found', e.trap, t ? t.x : NaN, t ? t.z : NaN, NOTE_LIFE);
      return withIcon(n, t ? `traps/${t.type}` : '');
    }
    case 'waterCut': {
      if (e.owner !== player) return null;
      const name = cityName(world, e.city);
      if (e.cut) return spec('water', `water:${e.city}`, 'bad', `Water cut at ${name}`, e.city, e.x, e.z, ALERT_LIFE);
      return spec('water', `water:${e.city}`, 'good', `Water retaken at ${name}`, e.city, e.x, e.z, NOTE_LIFE);
    }
    case 'patriots': {
      // Own patriots, or an enemy's (an ally's are no news to the human).
      const own = e.owner === player;
      if (!own && !hostile(world, player, e.owner)) return null;
      const text = own ? 'Patriots take up arms' : 'Enemy patriots take up arms';
      return spec('patriots', `patriots:${e.city}`, own ? 'good' : 'warn', text, e.city, e.x, e.z, NOTE_LIFE);
    }
    case 'fortifyPlaced': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const text = e.layout === 'renkaku' && !e.pieces ? `Castle Palace raised at ${cityName(world,e.city)}`
        : `Walls planned at ${cityName(world, e.city)}: ${e.pieces} pieces`;
      const n = spec('fortify', `fortify:${e.city}`, 'info', text, e.city, c ? c.x : NaN, c ? c.z : NaN, NOTE_LIFE);
      return withIcon(n, `layouts/${e.layout}`);
    }
    case 'ditchPlaced': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const text = `Ditch planned at ${cityName(world, e.city)}: ${e.pieces} pieces`;
      const n = spec('fortify', `ditch:${e.city}`, 'info', text, e.city, c ? c.x : NaN, c ? c.z : NaN, NOTE_LIFE);
      return withIcon(n, 'buildings/ditch');
    }
    case 'moatFlooded': {
      if (e.owner !== player || !e.done) return null;
      const text = `The moat at ${cityName(world, e.city)} is full`;
      return withIcon(spec('walls', `moat:${e.city}`, 'good', text, e.city, e.x, e.z, NOTE_LIFE), 'commands/floodMoat');
    }
    case 'wallsUpgraded': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const text = `Walls upgraded at ${cityName(world, e.city)}`;
      return spec('walls', `walls:${e.city}`, 'good', text, e.city, c ? c.x : NaN, c ? c.z : NaN, NOTE_LIFE);
    }
    case 'pieceUpgraded': {
      // Play-test round 5: a castle upgrade finished on one piece or fort.
      if (e.owner !== player || !e.done) return null;
      const b = world.getBuilding(e.building);
      if (!b) return null;
      const at = b.city >= 0 ? cityName(world, b.city) : `the ${structureName(b, nationOf(world, b.owner))}`;
      const what =
        e.upgrade === 'toGate' ? 'New gate ready' : e.upgrade === 'toWall' ? 'Gate walled up' : e.upgrade === 'hoardings' ? 'Hoardings built' : e.upgrade === 'ironGate' ? 'Gate iron-bound' : `${upgradeName(world, b, e.upgrade)} ready`;
      const text = `${what} at ${at}`;
      return withIcon(spec('walls', `upgrade:${e.building}`, 'good', text, e.building, b.x, b.z, NOTE_LIFE), `castle/${e.upgrade}`);
    }
    case 'castleRevealed': {
      const b = world.getBuilding(e.building);
      const c = world.getCity(e.city);
      const x = b ? b.x : NaN;
      const z = b ? b.z : NaN;
      if (e.owner === player) {
        const text = `Castle revealed: the defenders of ${cityName(world, e.city)} are worn out`;
        return spec('castle', `castle:${e.building}`, 'good', text, e.building, x, z, ALERT_LIFE);
      }
      if (c && c.owner === player) {
        const text = `Enemy castle revealed near ${c.name}`;
        return spec('castle', `castle:${e.building}`, 'bad', text, e.building, x, z, ALERT_LIFE);
      }
      return null;
    }
    case 'signal':
      if (e.owner !== player) return null;
      return spec('signal', `signal:${e.chain}`, 'warn', e.beacon === undefined ? 'Watchtower alarm' : 'Great Wall beacon · Enemy sighted', -1, e.x, e.z, NOTE_LIFE);
    default:
      return warNoteFor(world, e, player) ?? mapNoteFor(world, e, player) ?? signatureNoteFor(world, e, player);
  }
}

const unitNames = new Map([...UNIT_TYPES, ...CAMP_UNITS].map((u) => [u.id, u.name]));

/** Unit name by type id, without throwing on an unknown id. */
const unitName = (typeId: string): string => unitNames.get(typeId) ?? typeId;

/** A refusal raised by the UI itself (a click on a greyed button): a short red card like the sim's. */
export function refusedNote(reason: string): NoteSpec {
  return spec('refused', `refused:${reason}`, 'bad', reason, -1, NaN, NaN, REFUSED_LIFE);
}

/** The card for a HUD toast (UiState.toast): a refusal, or a short note of information or good news. */
export function toastNote(text: string, tone: ToastTone): NoteSpec {
  if (tone === 'bad') return refusedNote(text);
  return spec('toast', `toast:${text}`, tone, text, -1, NaN, NaN, TOAST_LIFE);
}
