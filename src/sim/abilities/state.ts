// Squad ability state (play-test round 10b, data/abilities.ts): one slot per ability a squad has, in a
// WeakMap beside the squad (like combat/state.ts). Not saved: saves replay the commands, and the ability
// step is deterministic. Reads here are allocation free; combat hooks call them per blow and per shot.

import { abilitiesOf, type AbilityDef, type AbilityId } from '../../data/abilities';
import type { Squad, SquadOrder } from '../types';
import type { World } from '../World';

export interface AbilitySlot {
  readonly def: AbilityDef;
  /** A toggle switched on, or an active ability cast and still running. */
  on: boolean;
  /** Its effect applies now (a toggle once set up, an active while it lasts). Combat hooks read this. */
  live: boolean;
  /** Sim time it was switched on or cast. */
  since: number;
  /** Sim time an active ability's effect ends. */
  until: number;
  /** Sim time the cooldown ends. */
  readyAt: number;
  /** Auto-cast: the squad uses it on its own when its rule says so (effect hook `auto`). */
  auto: boolean;
  // ---- Free fields for the effect hook (each effect file says what it keeps in them) ----
  n: number;
  x: number;
  z: number;
  target: number;
  /** An order the effect gave the squad, to tell it from a new one. */
  order: SquadOrder | null;
  /** Field works the effect made (Plant Stakes). */
  works: number[];
}

export interface SquadAbilities {
  /** Unit type id the slots were made for (a line upgrade changes it). */
  typeId: string;
  slots: AbilitySlot[];
}

const states = new WeakMap<Squad, SquadAbilities>();
const NONE: SquadAbilities = { typeId: '', slots: [] };

/** True when `owner` is not a human player: the AI (and the neutral side) start with auto-cast on. */
function autoByDefault(world: World, owner: number): boolean {
  const info = world.players[owner];
  return info !== undefined && !info.isHuman;
}

function newSlot(def: AbilityDef, auto: boolean): AbilitySlot {
  return {
    def,
    on: false,
    live: false,
    since: -Infinity,
    until: -Infinity,
    readyAt: -Infinity,
    auto,
    n: 0,
    x: 0,
    z: 0,
    target: -1,
    order: null,
    works: [],
  };
}

/**
 * The squad's ability slots, made on first use (and remade, keeping the state of abilities it still has,
 * after a line upgrade changed its type). Empty for squads without abilities.
 */
export function abilitiesOfSquad(world: World, sq: Squad): SquadAbilities {
  let s = states.get(sq);
  if (s !== undefined && s.typeId === sq.type.id) return s;
  const defs = abilitiesOf(sq.type);
  if (defs.length === 0 && s === undefined) return NONE;
  const auto = autoByDefault(world, sq.owner);
  const preferences = world.playerStates[sq.owner]?.autoAbilities;
  const slots: AbilitySlot[] = [];
  for (let i = 0; i < defs.length; i++) {
    const old = s?.slots.find((x) => x.def === defs[i]);
    const def = defs[i]!;
    slots.push(old ?? newSlot(def, preferences?.[def.id] ?? (auto || def.autoOn === true)));
  }
  s = { typeId: sq.type.id, slots };
  states.set(sq, s);
  return s;
}

/** The squad's slot of ability `id`, or null. Pure read: no state is made (combat hooks). */
export function slotOf(sq: Squad, id: AbilityId): AbilitySlot | null {
  const s = states.get(sq);
  if (s === undefined) return null;
  const slots = s.slots;
  for (let i = 0; i < slots.length; i++) if (slots[i]!.def.id === id) return slots[i]!;
  return null;
}

/** True while ability `id`'s effect applies to the squad. Allocation free. */
export function live(sq: Squad, id: AbilityId): boolean {
  const s = slotOf(sq, id);
  return s !== null && s.live;
}
