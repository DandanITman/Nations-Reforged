// The idle citizen button (play-test round 4): a count of the human's idle citizens, dimmed at none,
// a click that asks for the next one, and the shared idle rule (sheltering citizens are not idle).

import { describe, expect, it } from 'vitest';
import { idleCount, idleIds } from '../../src/input/civilQueries';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { IdleButton, idleTitle } = await import('../../src/ui/IdleButton');

describe('idle citizen button', () => {
  it('counts only the human player\'s idle citizens, not workers, soldiers, movers or sheltered ones', () => {
    const w = world();
    const a = w.spawnSquad(0, 'jp_citizen', { x: 50, z: 50 }, 0);
    const b = w.spawnSquad(0, 'jp_citizen', { x: 90, z: 50 }, 0);
    const busy = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 50 }, 0);
    busy.job = { kind: 'gather', building: 1 };
    w.spawnSquad(1, 'en_citizen', { x: 52, z: 50 }, 0);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 70 }, 0);
    expect(idleCount(w, 0, 'citizen')).toBe(2);
    b.moving = true;
    expect(idleCount(w, 0, 'citizen')).toBe(1);
    b.moving = false;
    a.garrison = 7;
    expect(idleCount(w, 0, 'citizen')).toBe(1);
    expect(idleIds(w, 0, 'citizen', [])).toEqual([b.id]);
  });

  it('shows the count a few times a second, dims at none, and a click asks for the next citizen', () => {
    const w = world();
    const parent = new FakeEl('div');
    let asked = 0;
    const btn = new IdleButton(asHtml(parent), { world: w, humanPlayer: 0, next: () => asked++ });
    const root = parent.find('rw-idle-btn')[0]!;
    expect(root).toBeDefined();
    const badge = root.find('rw-ibtn-badge')[0]!;
    btn.update(0.3);
    expect(btn.idle).toBe(0);
    expect(root.classList.contains('off')).toBe(true);
    expect(badge.hidden).toBe(true);

    w.spawnSquad(0, 'jp_citizen', { x: 50, z: 50 }, 0);
    w.spawnSquad(0, 'jp_citizen', { x: 80, z: 50 }, 0);
    // Not recounted before the refresh gap is up.
    btn.update(0.05);
    expect(btn.idle).toBe(0);
    btn.update(0.25);
    expect(btn.idle).toBe(2);
    expect(root.classList.contains('off')).toBe(false);
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('2');
    expect(root.title).toContain('2 idle citizens');

    root.dispatch('click');
    root.dispatch('click');
    expect(asked).toBe(2);
  });

  it('titles read plainly', () => {
    expect(idleTitle(0)).toBe('No idle citizens (.)');
    expect(idleTitle(1)).toContain('1 idle citizen.');
  });
});
