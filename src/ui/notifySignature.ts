// Signature power cards (play-test round 10b, data/signatures.ts, sim/signature): the owner sees what the
// power does; a hostile player sees a warning when it can see the building, or (for the powers that act on
// the whole land) when it has ever seen the building. Plain data, no DOM.

import { isExpansion } from '../data/nations';
import { SIGNATURES, SIGNATURE_POWERS } from '../data/signatures';
import { hostile } from '../sim/cities';
import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { playerName } from './cityText';
import { ALERT_LIFE, NOTE_LIFE, pickIcon, spec, withIcon, type NoteSpec } from './noteCore';

/** What the owner is told when it casts each power. */
const OWN_TEXT: Record<string, string> = {
  beaconFires: 'Beacon Fires lit: towers and forts shoot faster, with fire arrows',
  legionMuster: 'Legion Muster: two veteran squads march out under the eagle',
  swiftRelay: 'Swift Relay: every army force marches, and scouts ride ahead',
  nileInundation: 'Nile Inundation: the river rises, farms by the water make double food',
};

/** What an enemy who sees it is told. */
const FOE_TEXT: Record<string, string> = {
  beaconFires: 'lights the Beacon Fires: their towers shoot faster, with fire arrows',
  legionMuster: 'musters veteran legions',
  swiftRelay: 'sends the Swift Relay: their armies march fast',
  nileInundation: 'calls the Nile Inundation',
};

/** The card for a signature event, or null (not one, or the player should not see it). */
export function signatureNoteFor(world: World, e: SimEvent, player: number): NoteSpec | null {
  if (e.kind !== 'signaturePower') return null;
  const def = SIGNATURE_POWERS[e.power];
  const b = world.getBuilding(e.building);
  const nation = world.players[e.owner]?.nation;
  const power = nation && isExpansion(nation) ? SIGNATURES[nation].power : undefined;
  // The power's painted icon, else its building's, else the plain building card's.
  const icon = pickIcon(`powers/${e.power}`, b ? `buildings/${b.type}` : '', 'notes/buildingDone');
  if (e.owner === player) {
    const text = power ? power.name + '. ' + power.help : OWN_TEXT[e.power] ?? `${def.name}!`;
    return withIcon(spec('wonder', `power:${e.power}`, 'good', text, e.building, e.x, e.z, NOTE_LIFE), icon);
  }
  if (!hostile(world, player, e.owner)) return null;
  // A power that acts far from the building warns anyone who knows the building; Legion Muster only one who sees the gate.
  const sees = b !== undefined && (e.power === 'legionMuster' ? world.vision.buildingInSight(player, b) : world.vision.buildingSeen(player, b));
  if (!sees) return null;
  const text = `${playerName(world, e.owner)} ${power ? 'uses ' + power.name : FOE_TEXT[e.power] ?? `casts ${def.name}`}`;
  return withIcon(spec('wonder', `power:${e.owner}:${e.power}`, 'warn', text, e.building, e.x, e.z, ALERT_LIFE), icon);
}
