// The nation panel at the left end of the top bar: banner colours every nation can be read on, the ring of
// ages round the crest, and the flourish when the player reaches a new age.

import { describe, expect, it } from 'vitest';
import { NATIONS, type NationId } from '../../src/data/nations';
import { building, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { TopBar, BANNER_TEXT, bannerColors, luminance } = await import('../../src/ui/TopBar');
const { ageAdvance } = await import('../../src/ui/econText');

describe('nation panel', () => {
  it('keeps the name readable on the banner of every nation', () => {
    for (const id of Object.keys(NATIONS) as NationId[]) {
      const { cloth, stripe } = bannerColors(id);
      const ratio = (luminance(BANNER_TEXT) + 0.05) / (luminance(cloth) + 0.05);
      expect(ratio, id).toBeGreaterThanOrEqual(6);
      expect(stripe, id).not.toBe(cloth);
    }
    // Egypt's gold is too bright for the cloth, so it is the stripe.
    expect(bannerColors('egypt').stripe).toBe(NATIONS.egypt.primary);
  });

  it('fills the ring with the research of the next age and celebrates only a new age', () => {
    const w = world();
    const ps = w.player(0);
    const parent = new FakeEl('div');
    const bar = new TopBar(asHtml(parent), 'japan', 5);
    const panel = parent.find('rw-nation')[0]!;
    const ring = (): unknown => (panel.style.getPropertyValue as (n: string) => string)('--age');
    ps.age = 2;
    bar.update(ps, 'Classical Age', ageAdvance(w, 0));
    expect(ring()).toBe('2');
    expect(panel.title).toBe('Classical Age, 2 of 5');
    expect(panel.classList.contains('rw-age-up')).toBe(false);

    const hall = building(w, 'town_hall', 0, -1);
    hall.research = { id: 'age', progress: 30, time: 75, paid: {} };
    expect(ageAdvance(w, 1)).toBe(0);
    bar.update(ps, 'Classical Age', ageAdvance(w, 0));
    expect(ring()).toBe('2.4');
    expect(panel.title).toBe('Classical Age, 2 of 5 · Advancing to the Medieval Age: 40%');

    hall.research = null;
    ps.age = 3;
    bar.update(ps, 'Medieval Age', ageAdvance(w, 0));
    expect(ring()).toBe('3');
    expect(panel.classList.contains('rw-age-up')).toBe(true);
  });

  it('shows the plain age when the match has no nation', () => {
    const parent = new FakeEl('div');
    new TopBar(asHtml(parent));
    expect(parent.find('rw-nation')).toHaveLength(0);
    expect(parent.find('rw-age')[0]!.title).toBe('Current age');
  });
});
