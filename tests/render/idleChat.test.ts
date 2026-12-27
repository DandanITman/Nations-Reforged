// Citizens with nothing to do (render/units/idleChat.ts): neighbours talk to each other, the rest is left alone.

import { describe, expect, it } from 'vitest';
import { IdleChat, resting } from '../../src/render/units/idleChat';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';

const citizen = (id: number, x: number, z: number, o: Partial<Squad> = {}) =>
  ({ id, owner: 0, anchor: { x, z }, type: { role: 'citizen' }, job: null, moving: false, engaged: false, retreating: false,
    destroyed: false, garrison: -1, order: { kind: 'hold' }, ...o }) as unknown as Squad;
const world = (squads: Squad[], time = 1) => ({ squads, time }) as unknown as World;
/** Whether `a` talks to `b` at some moment of a round, and is alone at another. */
const talks = (chat: IdleChat, a: Squad) => {
  const seen = new Set<Squad | undefined>();
  for (let t = 0; t < 40; t++) seen.add(chat.talksTo(a, t));
  return seen;
};

describe('idle citizens', () => {
  it('two side by side talk to each other at the same time, and stop now and then', () => {
    const a = citizen(1, 0, 0), b = citizen(2, 1.6, 0), far = citizen(3, 20, 0);
    const chat = new IdleChat();
    chat.update(world([a, b, far]));
    expect(talks(chat, a)).toEqual(new Set([b, undefined]));
    for (let t = 0; t < 80; t++) expect(chat.talksTo(a, t) === b).toBe(chat.talksTo(b, t) === a);
    expect(talks(chat, far)).toEqual(new Set([undefined]));
  });

  it('a third one joins a pair on its clock', () => {
    const list = [citizen(1, 0, 0), citizen(2, 1.4, 0), citizen(3, 0.6, 2)];
    const chat = new IdleChat();
    chat.update(world(list));
    for (let t = 0; t < 80; t++) expect(new Set(list.map((s) => chat.talksTo(s, t) !== undefined)).size).toBe(1);
  });

  it('leaves workers, walkers, prisoners of a building and other sides alone', () => {
    const a = citizen(1, 0, 0);
    for (const o of [{ job: { kind: 'gather' } }, { moving: true }, { garrison: 4 }, { owner: 1 }] as unknown as Partial<Squad>[]) {
      const b = citizen(2, 1.4, 0, o);
      const chat = new IdleChat();
      chat.update(world([a, b]));
      expect(talks(chat, a)).toEqual(new Set([undefined]));
      if (b.owner === 0) expect(resting(b)).toBe(false);
    }
  });
});
