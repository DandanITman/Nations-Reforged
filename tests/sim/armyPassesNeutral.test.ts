// An army on its way to a city passes a neutral town: its garrison is no enemy line, unless the town is the
// target or the garrison attacks (armies/deploy.ts bystander).

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { run } from './combatHelpers';
import { addCity, flat, rich } from './fortsHelpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 1, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 2, isHuman: true },
  { id: 2, name: 'Neutral', nation: 'england', color: 3, isHuman: false, neutral: true },
];
const LINE = /line|Fighting/;

/** Five squads march from the west to a city in the east; the neutral town with four squads of spearmen lies 70 m off their road. */
function scene(target: 'east' | 'town'): { w: World; a: Army; own: Squad[]; guard: Squad[]; labels: string[]; go: (s: number) => void } {
  const w = new World(flat(600), { seed: 5, players: PLAYERS });
  addCity(w, 0, 40, 40);
  const east = addCity(w, 1, 540, 300);
  const town = addCity(w, 2, 300, 370);
  w.addObjective({ id: w.newObjectiveId(), kind: 'cityState', x: 300, z: 370, region: 0, owner: 2, building: -1, city: town.id, capture: 0, capturer: -1, sight: 0, used: false, timer: 0, unit: '', reward: null, questBy: -1 } as never);
  w.player(0).age = 3;
  rich(w, 0);
  const guard = [0, 1, 2, 3].map((i) => w.spawnSquad(2, 'en_billman', { x: 279 + i * 14, z: 352 }, Math.PI));
  w.issue({ kind: 'setStance', squadIds: guard.map((q) => q.id), stance: 'defensive' });
  const own = ['jp_taisho', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 120 - Math.floor(i / 3) * 14, z: 290 + (i % 3) * 12 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: own.map((q) => q.id) });
  w.step();
  const a = w.armies.at(-1)!;
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: target === 'east' ? east.id : town.id } });
  const labels: string[] = [];
  const go = (s: number): void => void run(w, s, () => (labels.at(-1) !== a.label && labels.push(a.label), false));
  return { w, a, own, guard, labels, go };
}

const front = (own: Squad[]): number => Math.max(...own.filter((q) => !q.destroyed).map((q) => q.anchor.x));

describe('an army that passes a neutral town', () => {
  it('marches on past its garrison', () => {
    const { own, guard, labels, go } = scene('east');
    go(100);
    expect(front(own)).toBeGreaterThan(400);
    expect(labels.filter((l) => LINE.test(l))).toEqual([]);
    expect(guard.every((q) => q.soldiers.every((s) => s.alive))).toBe(true);
  });

  it('meets the garrison when it attacks', () => {
    const { w, own, guard, labels, go } = scene('east');
    go(45);
    w.issue({ kind: 'attack', squadIds: guard.map((q) => q.id), target: own[2]!.id });
    go(25);
    expect(labels.some((l) => LINE.test(l))).toBe(true);
  });

  it('fights the garrison when the town is the target', () => {
    const { guard, labels, go } = scene('town');
    go(150);
    expect(labels.some((l) => LINE.test(l) || /Storming|Attacking/.test(l))).toBe(true);
    expect(guard.some((q) => q.destroyed || q.soldiers.some((s) => !s.alive))).toBe(true);
  });
});
