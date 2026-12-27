// Squad abilities (play-test round 10b, docs/IDEAS_round10.md sections 3 to 5): the `ability` command
// (use, switch on or off, auto-cast on or off; recorded like every command, so saves replay it), the
// common checks, cooldowns and timers, and the auto-cast rules, run once per tick before combat. The
// abilities themselves are rows in data/abilities.ts with one effect hook each in ./effects; combat,
// movement and render read their state through ./hooks.ts. State lives beside each squad (./state.ts),
// not in the save. Deterministic: no clocks, no Math.random; the auto rules look at the world only.

import { abilityDef, isAbilityId, type AbilityDef, type AbilityId } from '../../data/abilities';
import { isExpansion } from '../../data/nations';
import { getTech } from '../../data/techs';
import type { Command, Squad } from '../types';
import type { World } from '../World';
import { atPeace, PEACE_REASON } from '../peace';
import { truced } from '../heroes/buffs';
import type { AbilityEffect } from './effect';
import { EFFECTS } from './effects';
import { abilitiesOfSquad, type AbilitySlot } from './state';

export { abilitiesOfSquad, slotOf, type AbilitySlot } from './state';

/** Ticks between two looks of a squad's auto-cast rules (squads are staggered by id): twice a second. */
const AUTO_EVERY = 10;

/** True when the owner has what the ability needs to unlock. */
export function unlocked(world: World, owner: number, def: AbilityDef): boolean {
  if (def.unlock === 'always') return true;
  return world.playerStates[owner]?.techs.includes(def.unlock.tech) === true;
}

/** Why the squad cannot use (or switch on) the ability now, or '' when it can. */
export function abilityProblem(world: World, sq: Squad, slot: AbilitySlot): string {
  if (sq.destroyed) return 'The squad is gone';
  if (sq.retreating) return 'Retreating';
  if (sq.garrison >= 0) return 'Sheltered in the Town Hall';
  const def = slot.def;
  if (atPeace(world) && (def.id === 'charge' || def.id === 'kirikomi' || def.id === 'pila' ||
      def.id === 'arrowStorm' || def.id === 'incendiary' || def.id === 'wheelAway' ||
      // The war moves of the expansion nations, the shields apart (round 17).
      (isExpansion(sq.type.nation) && def.nations !== undefined && def.id !== 'walkingWalls'))) return PEACE_REASON;
  if (!unlocked(world, sq.owner, def)) {
    const u = def.unlock as { tech: string };
    return `Needs ${getTech(u.tech)?.name ?? u.tech}`;
  }
  if (def.kind === 'active') {
    if (slot.on) return `${def.name} is under way`;
    if (truced(sq, world.time) && def.id !== 'feignedRetreat') return 'Nobody strikes during the truce';
    const left = slot.readyAt - world.time;
    if (left > 1e-9) return `Ready in ${Math.ceil(left)} s`;
  }
  return EFFECTS[def.id].problem?.(world, sq, slot) ?? '';
}

/** Use or switch on: the common fields, the cooldown, then the effect's start. */
function begin(world: World, sq: Squad, slot: AbilitySlot, fx: AbilityEffect): void {
  const def = slot.def;
  const time = world.time;
  slot.on = true;
  slot.live = false;
  slot.since = time;
  if (def.kind === 'active') {
    slot.until = def.duration > 0 ? time + def.duration : Infinity;
    slot.readyAt = time + def.cooldown;
  } else {
    slot.until = -Infinity;
  }
  fx.start(world, sq, slot);
}

/** Switch off, run out or cut short. */
function end(world: World, sq: Squad, slot: AbilitySlot, fx: AbilityEffect): void {
  if (!slot.on) return;
  fx.stop?.(world, sq, slot);
  slot.on = false;
  slot.live = false;
}

/**
 * Use the ability on one squad: cast it (active) or switch it on or off (toggle; `want` null flips it).
 * Returns '' when done, else the reason it was not.
 */
export function useAbility(world: World, sq: Squad, slot: AbilitySlot, want: boolean | null): string {
  const fx = EFFECTS[slot.def.id];
  if (slot.def.kind === 'toggle') {
    const on = want ?? !slot.on;
    if (!on) {
      end(world, sq, slot, fx);
      return '';
    }
    if (slot.on) return '';
  } else if (want === false) {
    return '';
  }
  const why = abilityProblem(world, sq, slot);
  if (why !== '') return why;
  begin(world, sq, slot, fx);
  return '';
}

/** These tell of themselves (warMove.ts). */
const WAR_MOVE_IDS: ReadonlySet<AbilityId> = new Set<AbilityId>(['feignedRetreat', 'deathWhistle', 'stampede', 'greekFire', 'rocketSwarm', 'walkingWalls', 'rollingStones']);

/**
 * The `ability` command: every listed own squad that has the ability uses it ('use' casts or flips,
 * 'on' and 'off' set a toggle) or switches its auto-cast ('auto', 'manual'). One `refused` event when
 * a use reached no squad at all.
 */
export function applyAbilityCommand(world: World, cmd: Command): void {
  if (cmd.kind !== 'ability' || !isAbilityId(cmd.ability)) return;
  const def = abilityDef(cmd.ability);
  // An explicit scope keeps old command logs squad-local. Manual casts always use the listed ids.
  if (cmd.playerWide && (cmd.mode === 'auto' || cmd.mode === 'manual')) {
    const player = world.playerStates[cmd.player];
    if (!player || !world.players[cmd.player]?.isHuman) return;
    const hasSource = cmd.squadIds.some(id => {
      const sq = world.getSquad(id);
      return sq && !sq.destroyed && sq.owner === cmd.player
        && abilitiesOfSquad(world, sq).slots.some(slot => slot.def === def);
    });
    if (!hasSource) return;
    const enabled = cmd.mode === 'auto';
    (player.autoAbilities ??= {})[def.id] = enabled;
    for (const sq of world.squads) {
      if (sq.destroyed || sq.owner !== cmd.player) continue;
      const slot = abilitiesOfSquad(world, sq).slots.find(s => s.def === def);
      if (slot) slot.auto = enabled;
    }
    return;
  }
  let why = '';
  let done = 0;
  for (const id of cmd.squadIds) {
    const sq = world.getSquad(id);
    if (sq === undefined || sq.destroyed || sq.owner !== cmd.player) continue;
    const slot = abilitiesOfSquad(world, sq).slots.find((s) => s.def === def);
    if (slot === undefined) continue;
    switch (cmd.mode) {
      case 'auto':
      case 'manual':
        slot.auto = cmd.mode === 'auto';
        continue;
      case 'use':
      case 'on':
      case 'off': {
        const r = useAbility(world, sq, slot, cmd.mode === 'use' ? null : cmd.mode === 'on');
        if (r === '') {
          done++;
          if (slot.on && !WAR_MOVE_IDS.has(def.id)) world.events.push({ kind: 'abilityUsed', ability: def.id, squad: sq.id, owner: sq.owner, x: sq.anchor.x, z: sq.anchor.z }, world.tick);
        }
        else if (why === '') why = r;
      }
    }
  }
  if (done === 0 && why !== '') world.events.push({ kind: 'refused', owner: cmd.player, reason: why }, world.tick);
}

/**
 * One tick of every squad's abilities, before combat: the effects step, active abilities run out,
 * squads that died clean up, and auto-cast rules are asked (twice a second per squad).
 */
export function stepAbilities(world: World, dt: number): void {
  const time = world.time;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.type.role !== 'military') continue;
    const slots = abilitiesOfSquad(world, sq).slots;
    if (slots.length === 0) continue;
    const look = (world.tick + sq.id) % AUTO_EVERY === 0 && !atPeace(world);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!;
      const fx = EFFECTS[slot.def.id];
      if (sq.destroyed) {
        if (slot.on || slot.works.length > 0) {
          end(world, sq, slot, fx);
          fx.gone?.(world, sq, slot);
        }
        continue;
      }
      // Jigonhsasee's truce (heroes/cries.ts) ends every war move under way but a ride out.
      if (slot.on && slot.def.kind === 'active' && slot.def.id !== 'feignedRetreat' && truced(sq, time)) end(world, sq, slot, fx);
      if (slot.on || slot.works.length > 0) fx.step?.(world, sq, slot, dt);
      if (slot.on && slot.def.kind === 'active' && time >= slot.until) end(world, sq, slot, fx);
      if (!look || !slot.auto || fx.auto === undefined || sq.retreating || sq.garrison >= 0) continue;
      const want = fx.auto(world, sq, slot);
      if (slot.def.kind === 'toggle') {
        if (want !== slot.on) useAbility(world, sq, slot, want);
      } else if (want && !slot.on && time >= slot.readyAt) {
        useAbility(world, sq, slot, true);
      }
    }
  }
}

/** The ability's state for one squad, for the UI. */
export interface AbilityView {
  def: AbilityDef;
  on: boolean;
  auto: boolean;
  /** Cooldown seconds left (0 when ready). */
  left: number;
  /** Why it cannot be used now ('' when it can). */
  reason: string;
}

/** The squad's abilities and their state (UI; pure apart from making the slots on first use). */
export function abilityViews(world: World, sq: Squad): AbilityView[] {
  const out: AbilityView[] = [];
  const slots = abilitiesOfSquad(world, sq).slots;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    out.push({
      def: s.def,
      on: s.on,
      auto: s.auto,
      left: Math.max(0, s.readyAt - world.time),
      reason: s.def.kind === 'toggle' && s.on ? '' : abilityProblem(world, sq, s),
    });
  }
  return out;
}
