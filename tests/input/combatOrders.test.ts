import { describe, expect, it } from 'vitest';
import {
  ATTACK_MOVE_REFUSAL,
  attackMoveCommand,
  firstRanged,
  holdFireToggle,
  nextStance,
  stanceForClick,
  STANCE_CYCLE,
  toggleAttackMove,
} from '../../src/input/combatOrders';
import { UiState } from '../../src/input/UiState';
import type { Stance } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function world(): World {
  return new World(flatMap(200), { players: PLAYERS, seed: 7 });
}

describe('stance cycle (V)', () => {
  it('goes aggressive, defensive, stand ground, skirmish and back', () => {
    const seen: Stance[] = [];
    let s: Stance = 'aggressive';
    for (let i = 0; i < 5; i++) {
      seen.push(s);
      s = nextStance(s);
    }
    expect(seen).toEqual(['aggressive', 'defensive', 'standGround', 'skirmish', 'aggressive']);
    expect(STANCE_CYCLE).not.toContain('holdFire');
  });

  it('leaves Hold Fire for Aggressive', () => {
    expect(nextStance('holdFire')).toBe('aggressive');
  });
});

describe('Hold Fire toggle (G)', () => {
  it('sets Hold Fire unless every squad already holds fire', () => {
    const w = world();
    const a = w.spawnSquad(0, 'jp_bushi_archer', { x: 60, z: 60 }, 0);
    const b = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 60 }, 0);
    expect(holdFireToggle([a, b])).toBe('holdFire');
    a.stance = 'holdFire';
    expect(holdFireToggle([a, b])).toBe('holdFire');
    b.stance = 'holdFire';
    expect(holdFireToggle([a, b])).toBe('aggressive');
    expect(holdFireToggle([])).toBe('holdFire');
  });

  it('a Hold Fire button click toggles; other buttons set their stance', () => {
    const w = world();
    const a = w.spawnSquad(0, 'jp_bushi_archer', { x: 60, z: 60 }, 0);
    expect(stanceForClick([a], 'holdFire')).toBe('holdFire');
    a.stance = 'holdFire';
    expect(stanceForClick([a], 'holdFire')).toBe('aggressive');
    expect(stanceForClick([a], 'skirmish')).toBe('skirmish');
  });
});

describe('firstRanged', () => {
  it('returns the first squad with a ranged weapon, in order', () => {
    const w = world();
    const spear = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const gun = w.spawnSquad(0, 'jp_teppo_ashigaru', { x: 80, z: 60 }, 0);
    const bow = w.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 60 }, 0);
    expect(firstRanged([spear, gun, bow])).toBe(gun);
    expect(firstRanged([bow, gun])).toBe(bow);
    expect(firstRanged([spear])).toBeNull();
  });
});

describe('Attack Move (R)', () => {
  it('orders the military squads only, and nothing without one', () => {
    const w = world();
    const spear = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const civ = w.spawnSquad(0, 'jp_citizen', { x: 80, z: 60 }, 0);
    expect(attackMoveCommand([spear, civ], 120, 140)).toEqual({
      kind: 'attackMove',
      squadIds: [spear.id],
      target: { x: 120, z: 140 },
      facing: null,
      frontage: null,
    });
    expect(attackMoveCommand([civ], 120, 140)).toBeNull();
  });

  it('puts the tool out and away, and refuses a selection with no military squad', () => {
    const w = world();
    const spear = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const civ = w.spawnSquad(0, 'jp_citizen', { x: 80, z: 60 }, 0);
    const ui = new UiState();
    const toasts: string[] = [];
    ui.onToast((t) => toasts.push(t));
    expect(toggleAttackMove(ui, [spear])).toBe(true);
    expect(ui.tool).toEqual({ kind: 'attackMove' });
    expect(toggleAttackMove(ui, [spear])).toBe(true);
    expect(ui.tool).toBeNull();
    expect(toggleAttackMove(ui, [civ])).toBe(false);
    expect(ui.tool).toBeNull();
    expect(toasts).toEqual([ATTACK_MOVE_REFUSAL]);
  });
});
