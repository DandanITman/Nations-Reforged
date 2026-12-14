import { describe, expect, it, vi } from 'vitest';
import type { Army, ArmyOrder } from '../../src/sim/types';
import type { World } from '../../src/sim/World';

// The armies and generals modules may still be stubs: drive orderProblem and skillCooldown from the test.
const problem = { value: null as string | null };
const cooldown = { value: 0 };
vi.mock('../../src/sim/armies', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/sim/armies')>();
  return { ...real, orderProblem: (_w: World, _a: Army, _o: ArmyOrder): string | null => problem.value };
});
vi.mock('../../src/sim/generals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/sim/generals')>();
  return {
    ...real,
    skillCooldown: (w: World, squad: number): number => (w.getSquad(squad)?.type.special === 'general' ? cooldown.value : -1),
  };
});

const {
  armyCandidates,
  armySquadIds,
  armyStateText,
  entryActive,
  makeArmyReason,
  ORDER_ENTRIES,
  orderEntryReason,
  retreatReason,
  selectedArmy,
  selectedGeneral,
  sendAllEntryReason,
  skillViews,
} = await import('../../src/ui/armyText');
const { armyOrderProblem, sendAllProblem, sendArmyOrder } = await import('../../src/input/armyCommand');
const { army, city, objective, world } = await import('./armyFixtures');
const { RETREATING } = await import('../../src/data/armies');

const entry = (kind: string, push = false) => ORDER_ENTRIES.find((e) => e.kind === kind && e.push === push)!;

describe('army order menu', () => {
  it('lists every order once, Front Line as Hold and Push, smart orders marked', () => {
    const kinds = ORDER_ENTRIES.map((e) => e.kind);
    expect(new Set(kinds).size).toBe(16);
    expect(kinds.filter((k) => k === 'frontLine').length).toBe(2);
    expect(entry('frontLine', true).name).toBe('Front Line: Push');
    expect(ORDER_ENTRIES.filter((e) => e.needsGeneral).map((e) => e.kind)).toEqual(['conquer', 'chainConquest', 'siege', 'frontLine', 'frontLine']);
  });

  it('greys orders with the reason: no general, nothing to aim at, then the sim', () => {
    problem.value = null;
    const w = world();
    const spears = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const a = army(w, 0, [spears]);
    expect(orderEntryReason(w, a, entry('conquer'))).toBe('Needs a general');
    expect(orderEntryReason(w, a, entry('frontLine', true))).toBe('Needs a general');
    expect(orderEntryReason(w, a, entry('attackRegion'))).toBe('');
    expect(orderEntryReason(w, a, entry('defendCity'))).toBe('You have no city to defend');
    expect(orderEntryReason(w, a, entry('captureObjective'))).toBe('No objectives on this map');
    expect(orderEntryReason(w, a, entry('escort'))).toBe('Nothing to escort');
    city(w, 0, 'Edo', 60, 60, true);
    objective(w, 'ruins', 150, 150);
    w.spawnSquad(0, 'jp_citizen', { x: 70, z: 70 }, 0);
    expect(orderEntryReason(w, a, entry('defendCity'))).toBe('');
    expect(orderEntryReason(w, a, entry('captureObjective'))).toBe('');
    expect(orderEntryReason(w, a, entry('escort'))).toBe('');
    // A general unlocks the smart orders once an enemy city is known.
    const general = w.spawnSquad(0, 'jp_taisho', { x: 52, z: 52 }, 0);
    a.squads.push(general.id);
    a.general = general.id;
    expect(orderEntryReason(w, a, entry('conquer'))).toBe('No enemy city found yet');
    city(w, 1, 'York', 240, 240, true);
    expect(orderEntryReason(w, a, entry('conquer'))).toBe('');
    // Orders without a target ask the sim at once.
    problem.value = 'Already retreating';
    expect(orderEntryReason(w, a, entry('retreat'))).toBe('Already retreating');
    problem.value = null;
    a.squads.length = 0;
    expect(orderEntryReason(w, a, entry('retreat'))).toBe('The army has no squads');
  });

  it('give Send All an order when any army can take it', () => {
    problem.value = null;
    const w = world();
    expect(sendAllEntryReason(w, 0, entry('retreat'))).toBe('You have no armies');
    const a = army(w, 0, [w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0)]);
    expect(sendAllEntryReason(w, 0, entry('siege'))).toBe('Needs a general');
    const g = w.spawnSquad(0, 'jp_taisho', { x: 80, z: 50 }, 0);
    army(w, 0, [g, w.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 60 }, 0)], '2nd Army');
    city(w, 1, 'York', 240, 240, true);
    expect(sendAllEntryReason(w, 0, entry('siege'))).toBe('');
    expect(sendAllProblem(w, 0, { kind: 'siege', city: 1 })).toBe('');
    expect(armyOrderProblem(w, a, { kind: 'siege', city: 1 })).toBe('Needs a general');
  });

  it('send orders through the sim rule and say why when refused', () => {
    problem.value = null;
    const w = world();
    const a = army(w, 0, [w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0)]);
    const issued: unknown[] = [];
    const toasts: string[] = [];
    const issue = (c: unknown): void => void issued.push(c);
    const toast = (t: string): void => void toasts.push(t);
    expect(sendArmyOrder(w, issue, toast, 0, a.id, { kind: 'retreat' })).toBe(true);
    expect(issued).toEqual([{ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'retreat' } }]);
    expect(sendArmyOrder(w, issue, toast, 0, a.id, { kind: 'conquer', city: 1 })).toBe(false);
    expect(toasts).toEqual(['Needs a general']);
    expect(sendArmyOrder(w, issue, toast, 0, -1, { kind: 'autoScout' })).toBe(true);
    expect(issued[1]).toEqual({ kind: 'sendAllArmies', player: 0, order: { kind: 'autoScout' } });
    expect(sendArmyOrder(w, issue, toast, 1, a.id, { kind: 'retreat' })).toBe(false);
    expect(toasts[1]).toBe('That army is gone');
  });

  it('light the army current order, Front Line by its mode', () => {
    const w = world();
    const a = army(w, 0, [w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0)]);
    a.order = { kind: 'frontLine', points: [], push: true };
    expect(entryActive(a, entry('frontLine', true))).toBe(true);
    expect(entryActive(a, entry('frontLine', false))).toBe(false);
    expect(entryActive(a, entry('patrol'))).toBe(false);
    expect(armyStateText(a)).toBe('Front Line');
    a.label = 'Holding';
    expect(armyStateText(a)).toBe('Holding');
  });
});

describe('selection and armies', () => {
  it('find the army of a selection only when every own squad is in it', () => {
    const w = world();
    const s1 = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const s2 = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 50 }, 0);
    const s3 = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 50 }, 0);
    const foe = w.spawnSquad(1, 'en_man_at_arms', { x: 80, z: 50 }, 0);
    const a = army(w, 0, [s1, s2]);
    expect(selectedArmy(w, [s1.id], 0)?.id).toBe(a.id);
    expect(selectedArmy(w, [s1.id, s2.id, foe.id], 0)?.id).toBe(a.id);
    expect(selectedArmy(w, [s1.id, s3.id], 0)).toBeNull();
    expect(selectedArmy(w, [], 0)).toBeNull();
    expect(armySquadIds(w, a)).toEqual([s1.id, s2.id]);
  });

  it('pick the general for the skill buttons from the selection or its army', () => {
    const w = world();
    const spears = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const general = w.spawnSquad(0, 'jp_taisho', { x: 55, z: 50 }, 0);
    expect(selectedGeneral(w, [general.id], 0)?.id).toBe(general.id);
    expect(selectedGeneral(w, [spears.id], 0)).toBeNull();
    army(w, 0, [spears, general]);
    expect(selectedGeneral(w, [spears.id], 0)?.id).toBe(general.id);
  });

  it('show skill cooldowns and the army auto-cast switches', () => {
    const w = world();
    const general = w.spawnSquad(0, 'jp_taisho', { x: 55, z: 50 }, 0);
    cooldown.value = 0;
    let views = skillViews(w, general);
    expect(views.map((v) => v.skill)).toEqual(['rally', 'inspire', 'forcedMarch', 'siegeCamp', 'nagashino']);
    expect(views.every((v) => v.auto === null)).toBe(true);
    // Japan's Nagashino Volley (round 10b) shows only once researched.
    expect(views.map((v) => v.shown)).toEqual([true, true, true, true, false]);
    // Rally and Inspire work for a lone general; Forced March needs an army to speed up (the sim's rule);
    // Siege Camp needs its price (play-test round 5).
    const r = w.player(0).resources;
    r.food = 0;
    views = skillViews(w, general);
    expect(views.map((v) => v.reason)).toEqual(['', '', 'Not leading an army', 'Not enough Food', 'Needs Nagashino Volley']);
    r.food = 500;
    r.timber = 500;
    expect(skillViews(w, general)[3]!.reason).toBe('');
    army(w, 0, [general]);
    cooldown.value = 42;
    views = skillViews(w, general);
    expect(views[0]!.reason).toBe('Ready in 42 s');
    expect(views[0]!.left).toBe(42);
    // Siege Camp has no auto-cast switch.
    expect(views.map((v) => v.auto)).toEqual([true, false, true, null, null]);
    cooldown.value = 0;
    general.retreating = true;
    expect(skillViews(w, general)[1]!.reason).toBe('The general is retreating');
  });

  it('grey Make Army without military squads, for a whole army, and at the limit', () => {
    const w = world();
    const cit = w.spawnSquad(0, 'jp_citizen', { x: 50, z: 50 }, 0);
    const s1 = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 50 }, 0);
    const s2 = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 50 }, 0);
    expect(makeArmyReason(w, [cit.id], 0)).toBe('Select military squads first');
    expect(makeArmyReason(w, [cit.id, s1.id], 0)).toBe('');
    expect(armyCandidates(w, [s2.id, cit.id, s1.id], 0)).toEqual([s1.id, s2.id]);
    army(w, 0, [s1, s2]);
    expect(makeArmyReason(w, [s1.id, s2.id], 0)).toBe('They are an army already');
    expect(makeArmyReason(w, [s1.id], 0)).toBe('');
    for (let i = 0; i < 8; i++) army(w, 0, [], `${i + 2}th Army`);
    expect(makeArmyReason(w, [s1.id], 0)).toBe('At most 9 armies');
  });

  it('grey the squad Retreat: military squads, not all retreating, an own city', () => {
    const w = world();
    const spears = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 50 }, 0);
    expect(retreatReason(w, 0, [citizen])).toBe('Select military squads first');
    expect(retreatReason(w, 1, [spears])).toBe('Select military squads first');
    expect(retreatReason(w, 0, [spears, citizen])).toBe('No city to fall back to');
    city(w, 0, 'Edo', 200, 200, true);
    expect(retreatReason(w, 0, [spears, citizen])).toBe('');
    spears.retreating = true;
    expect(retreatReason(w, 0, [spears])).toBe('Already retreating');
  });

  it('a retreating army greys every order: Retreat says it already is', () => {
    problem.value = null;
    const w = world();
    city(w, 0, 'Edo', 60, 60, true);
    const a = army(w, 0, [w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0)]);
    a.order = { kind: 'retreat' };
    expect(orderEntryReason(w, a, entry('retreat'))).toBe('Already retreating');
    expect(orderEntryReason(w, a, entry('defendCity'))).toBe(RETREATING);
    expect(orderEntryReason(w, a, entry('attackRegion'))).toBe(RETREATING);
  });
});
