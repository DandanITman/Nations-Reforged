// The wall walk (play-test round 6): data/wallWalk.ts must match the fort kit's wall models, so posted men
// stand on the drawn walk (height and stand line) of every nation's wall in every era.

import { describe, expect, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import { wallFormOf, wallWalkOf } from '../../src/data/wallWalk';
import { lookOf } from '../../src/render/forts/look';
import { bucketOf, buildPieceModel, nominal, Variant } from '../../src/render/forts/models';

describe('the wall walk', () => {
  it('picks the form the fort kit draws for each nation and era', () => {
    for (const nation of ['japan', 'egypt', 'england', 'rome'] as NationId[]) for (let era = 1; era <= 4; era++) expect(wallFormOf(nation, era)).toBe(lookOf(nation, era).wall);
  });

  it('stands the men on the walk of every wall form as built, below the wall top', () => {
    const nations: NationId[] = ['japan', 'egypt', 'england', 'rome'];
    for (const nation of nations) {
      for (let era = 1; era <= 4; era++) {
        const l = lookOf(nation, era);
        const n = nominal('wall', l, bucketOf(10), { len: 0, dep: 0, hgt: 0 });
        const m = buildPieceModel('wall', nation, era, bucketOf(10), Variant.Whole);
        const w = wallWalkOf(wallFormOf(nation, era), n.hgt, n.dep);
        // The sim's walk is the drawn model's deck and stand line.
        expect(w.y, `${nation} ${era} deck`).toBeCloseTo(m.deck, 5);
        expect(w.z, `${nation} ${era} stand`).toBeCloseTo(m.walk, 5);
        expect(w.y).toBeGreaterThan(0.3);
        expect(w.y).toBeLessThanOrEqual(n.hgt);
        // The stand line lies on the piece, inside its outer face.
        expect(Math.abs(w.z)).toBeLessThan(n.dep / 2 + 0.6);
      }
    }
  });

});
