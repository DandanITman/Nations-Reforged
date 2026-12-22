// Milestone 5 cards (docs/TECH.md sections 24.3, 24.4 and 24.6, GDD 11): armies formed (quiet), generals
// lost or slain, skills used (quiet), field works ready (quiet), the town bell, traps disarmed, and the
// alerts module's attack, idle and low income alerts. City lost, objective lost and route missing alerts
// come from their own events (richer text), so their 'alert' events add no second card. Plain data.

import { GENERAL_SKILLS } from '../data/armies';
import { HERO_OF, heroAbilityOf } from '../data/heroes';
import { WAR_MOVES } from '../data/horizonWar';
import { LAST_BELL } from '../data/lastBell';
import { getUnitType } from '../data/units';
import { hostile } from '../sim/cities';
import { SHORT_TEXT } from '../sim/combat/towerShy';
import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { ALERT_LIFE, NOTE_LIFE, pickIcon, QUIET_LIFE, regionName, spec, withIcon, type NoteSpec } from './noteCore';

/** An army's name, or a fallback. */
function armyName(world: World, id: number): string {
  return world.getArmy(id)?.name ?? 'An army';
}

/** Centre of an army's squad anchors into a new point, or NaN when it has none. */
function armyCentre(world: World, id: number): { x: number; z: number } {
  const a = world.getArmy(id);
  let x = 0;
  let z = 0;
  let n = 0;
  if (a) {
    for (const sid of a.squads) {
      const sq = world.getSquad(sid);
      if (!sq) continue;
      x += sq.anchor.x;
      z += sq.anchor.z;
      n++;
    }
  }
  return n > 0 ? { x: x / n, z: z / n } : { x: Number.NaN, z: Number.NaN };
}

/** War moves and heroes' cries (`own` or `foe`, nation) each match has shown a card for. */
const movesSeen = new WeakMap<World, Set<string>>();

/** True the first time `key` is asked for in a match. */
function firstSeen(world: World, key: string): boolean {
  let seen = movesSeen.get(world);
  if (seen === undefined) movesSeen.set(world, (seen = new Set()));
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** Round 17: the first time a nation's war move is used in a match, by the player or against them, a card says what it does or what stops it. */
function warMoveNote(world: World, e: Extract<SimEvent, { kind: 'warMove' }>, player: number): NoteSpec | null {
  const own = e.owner === player;
  if (!own && !hostile(world, player, e.owner)) return null;
  const key = `warMove:${own ? 'own' : 'foe'}:${e.nation}`;
  if (!firstSeen(world, key)) return null;
  const m = WAR_MOVES[e.nation];
  const text = own ? `${m.name}! ${m.own}` : `Enemy ${m.name}! ${m.counter}`;
  return withIcon(spec('skill', key, own ? 'good' : 'warn', text, e.squad, e.x, e.z, ALERT_LIFE), m.icon);
}

/** The card for a milestone 5 event, or null. */
export function warNoteFor(world: World, e: SimEvent, player: number): NoteSpec | null {
  switch (e.kind) {
    case 'armyCreated': {
      if (e.owner !== player) return null;
      const c = armyCentre(world, e.army);
      return spec('army', 'army', 'quiet', `${armyName(world, e.army)} formed`, e.army, c.x, c.z, QUIET_LIFE);
    }
    case 'armyFellBack': {
      // Play-test round 16b: an army broke off a losing fight on its own (sim/armies/caution.ts).
      if (e.owner !== player) return null;
      const why = e.why === 'general' ? 'its general was in danger' : 'the enemy is too strong';
      return spec('army', `fellBack:${e.army}`, 'warn', `${armyName(world, e.army)} fell back: ${why}`, e.army, e.x, e.z, ALERT_LIFE);
    }
    case 'attackMoveShort': {
      // Play-test round 16b (weigh): a hand attack move stopped out of reach of enemy towers (sim/combat/towerShy.ts).
      if (e.owner !== player) return null;
      return spec('army', 'attackMoveShort', 'warn', SHORT_TEXT, -1, e.x, e.z, ALERT_LIFE);
    }
    case 'generalDied': {
      if (e.owner === player) {
        const a = world.getArmy(e.army);
        const text = a ? `The general of the ${a.name} has fallen` : 'Your general has fallen';
        return spec('general', `general:${e.squad}`, 'bad', text, e.squad, e.x, e.z, ALERT_LIFE);
      }
      // An enemy general falling is news only where the human sees it.
      if (!hostile(world, player, e.owner) || !world.vision.visible(player, e.x, e.z)) return null;
      return spec('general', `general:${e.squad}`, 'good', 'Enemy general slain', e.squad, e.x, e.z, NOTE_LIFE);
    }
    case 'skillUsed': {
      if (e.owner !== player) return null;
      const sq = world.getSquad(e.squad);
      const army = sq && sq.army >= 0 ? world.getArmy(sq.army) : undefined;
      const name = GENERAL_SKILLS[e.skill].name;
      const text = army ? `${name}: ${army.name}` : `${name}!`;
      return withIcon(spec('skill', `skill:${e.skill}`, 'quiet', text, e.squad, e.x, e.z, QUIET_LIFE), `skills/${e.skill}`);
    }
    case 'campStruck': {
      // Play-test round 5: a siege camp packed up on its own, or burned. Struck by order or with a fallen
      // general (that has its own card) says nothing.
      if (e.owner !== player) return null;
      const camp = 'skills/strikeCamp';
      if (e.reason === 'burned') return withIcon(spec('fortLost', `camp:${e.squad}`, 'bad', 'Siege camp burned', e.squad, e.x, e.z, ALERT_LIFE), camp);
      if (e.reason === 'moved') return withIcon(spec('skill', `camp:${e.squad}`, 'warn', 'Siege camp packed up: the general moved away', e.squad, e.x, e.z, NOTE_LIFE), camp);
      return null;
    }
    case 'heroFell': {
      const fell = 'notes/heroFell';
      if (e.owner === player) return withIcon(spec('general', `hero:${e.squad}`, 'bad', `${getUnitType(e.typeId).name} has fallen`, e.squad, e.x, e.z, ALERT_LIFE), fell);
      if (!hostile(world, player, e.owner) || !world.vision.visible(player, e.x, e.z)) return null;
      return withIcon(spec('general', `hero:${e.squad}`, 'good', `Enemy hero slain: ${getUnitType(e.typeId).name}`, e.squad, e.x, e.z, NOTE_LIFE), fell);
    }
    case 'heroAbility': {
      const sq = world.getSquad(e.squad);
      const def = e.nation !== undefined ? heroAbilityOf(HERO_OF[e.nation]) : sq && heroAbilityOf(sq.type.id);
      const name = def?.name ?? 'War cry';
      const own = e.owner === player;
      // Round 17: the first cry of an expansion hero in a match says what it does, or what stops it.
      if (def?.counter !== undefined && (own || hostile(world, player, e.owner)) && firstSeen(world, `cry:${own ? 'own' : 'foe'}:${def.nation}`)) {
        const text = own ? `${name}! ${def.help}` : `Enemy ${name}! ${def.counter}`;
        return withIcon(spec('skill', `cry:${def.nation}`, own ? 'good' : 'warn', text, e.squad, e.x, e.z, ALERT_LIFE), `cries/${def.hero}`);
      }
      if (!own) return null;
      // The hero's own war cry icon (cries/<hero id>).
      return withIcon(spec('skill', 'skill:hero', 'quiet', `${name}!`, e.squad, e.x, e.z, QUIET_LIFE), sq ? `cries/${sq.type.id}` : '');
    }
    case 'cryPaid':
      return e.owner === player ? spec('skill', 'cryPaid', 'good', 'An enemy squad fell near Itzcoatl: +1 prestige', e.squad, e.x, e.z, NOTE_LIFE) : null;
    case 'lastBell': {
      const own = e.owner === player;
      if (!own && e.by !== player && !world.vision.visible(player, e.x, e.z)) return null;
      const b = LAST_BELL[e.nation];
      return withIcon(spec('bell', `lastBell:${e.owner}`, own ? 'good' : 'warn', own ? `${b.name}! ${b.help}` : `${b.foe}!`, e.city, e.x, e.z, ALERT_LIFE), b.icon);
    }
    case 'warMove':
      return warMoveNote(world, e, player);
    case 'fieldworkDone': {
      if (e.owner !== player) return null;
      const f = world.getFieldwork(e.fieldwork);
      const n = spec('fieldwork', 'fieldwork', 'quiet', 'Field defenses ready', e.fieldwork, f ? f.x : NaN, f ? f.z : NaN, QUIET_LIFE);
      return withIcon(n, f ? `fieldworks/${f.kind}` : '');
    }
    case 'bell': {
      if (e.owner !== player) return null;
      const c = world.getCity(e.city);
      const name = c ? c.name : 'The city';
      const x = c ? c.x : NaN;
      const z = c ? c.z : NaN;
      if (e.on) return spec('bell', `bell:${e.city}`, 'warn', `Town bell at ${name}: citizens take shelter`, e.city, x, z, NOTE_LIFE);
      return spec('bell', `bell:${e.city}`, 'info', `${name}: citizens go back to work`, e.city, x, z, NOTE_LIFE);
    }
    case 'trapDisarmed': {
      // The trap's own icon while it is still in the world, else the disarm command.
      const t = world.getTrap(e.trap);
      const icon = pickIcon(t ? `traps/${t.type}` : '', 'commands/disarm');
      if (e.by === player) return withIcon(spec('disarm', 'disarm', 'good', 'Enemy trap disarmed', e.trap, e.x, e.z, NOTE_LIFE), icon);
      if (e.owner === player) return withIcon(spec('disarm', 'disarmed', 'warn', 'One of your traps was disarmed', e.trap, e.x, e.z, NOTE_LIFE), icon);
      return null;
    }
    case 'alert': {
      if (e.owner !== player) return null;
      const place = e.region >= 0 ? regionName(world, e.region) : '';
      switch (e.alert) {
        case 'attack':
          return spec('underAttack', 'alert:attack', 'bad', place ? `Under attack: ${place}` : 'Under attack', e.region, e.x, e.z, ALERT_LIFE);
        case 'idle':
          return spec('idle', 'alert:idle', 'warn', place ? `Idle squads near ${place}` : 'Military squads stand idle', e.region, e.x, e.z, NOTE_LIFE);
        case 'lowIncome':
          return spec('lowIncome', 'alert:lowIncome', 'warn', 'Income has fallen by half', -1, e.x, e.z, NOTE_LIFE);
        default:
          // cityLost, objectiveLost and routeMissing: their own events already made the card.
          return null;
      }
    }
    default:
      return null;
  }
}
