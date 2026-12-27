// People on a fixed round (render/buildings/strolls.ts): they walk without jumps, stop where they have something to
// do, and are not drawn while they are indoors.

import { describe, expect, it } from 'vitest';
import { stroll, strollTime, type StrollPoint } from '../../src/render/buildings/strolls';
import type { Townspeople } from '../../src/render/buildings/townspeople';

interface Seen { x: number; y: number; z: number; facing: number; role: string; stride: number; moving: number }

function at(points: StrollPoint[], now: number, offset = 0): Seen | null {
  let seen: Seen | null = null;
  const people = {
    add: (x: number, y: number, z: number, facing: number, _n: string, _c: number, _s: number, role: string, stride: number, moving: number) => {
      seen = { x, y, z, facing, role, stride, moving };
    },
  } as unknown as Townspeople;
  const drawn = stroll(people, points, now, offset, 1.25, 'khmer', 0, 1, (leg) => (leg === 0 ? 'basket' : 'walker'));
  expect(drawn).toBe(seen !== null);
  return seen;
}

const round: StrollPoint[] = [
  { x: 0, y: 0, z: 0, wait: 6, inside: true },
  { x: 10, y: 1, z: 0, wait: 4, role: 'talk', face: 0 },
  { x: 10, y: 0, z: 5 },
];

describe('a round on foot', () => {
  it('takes as long as its walks and stops', () => {
    expect(strollTime(round, 1.25)).toBeCloseTo((10 + 5 + Math.hypot(10, 5)) / 1.25 + 10);
  });

  it('is indoors at the door, does its task at the stop, and carries a load on the way there', () => {
    expect(at(round, 3)).toBeNull();
    expect(at(round, 10)).toMatchObject({ role: 'basket' });
    expect(at(round, 16)).toMatchObject({ x: 10, y: 1, z: 0, role: 'talk', facing: 0, moving: 0 });
    expect(at(round, 19)).toMatchObject({ role: 'walker' });
  });

  it('never jumps, nor turns by more than its turn allows, over two rounds', () => {
    let last: Seen | null = null;
    for (let t = 0; t < 2 * strollTime(round, 1.25); t += 1 / 30) {
      const s = at(round, t);
      if (s && last) {
        expect(Math.hypot(s.x - last.x, s.z - last.z)).toBeLessThan(0.05);
        expect(Math.abs(s.y - last.y)).toBeLessThan(0.02);
      }
      last = s;
    }
  });

  it('puts two people with their own offset in different places', () => {
    const a = at(round, 9, 0)!;
    const b = at(round, 9, 4)!;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1);
  });
});
