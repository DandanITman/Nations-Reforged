// The hero bar's data (play-test round 4, ui/heroText.ts): the selected own hero, his war cry button
// with its cooldown and why it is greyed, and the crown badge.

import { describe, expect, it } from 'vitest';
import { heroAbilityOf } from '../../src/data/heroes';
import { getUnitType } from '../../src/data/units';
import { castHeroAbility } from '../../src/sim/heroes';
import { World } from '../../src/sim/World';
import { glyphOf } from '../../src/ui/badge';
import { heroView, selectedHero } from '../../src/ui/heroText';
import { flatMap, PLAYERS } from '../sim/helpers';

describe('hero bar', () => {
  it('shows the selected own hero and his war cry with its cooldown', () => {
    const w = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const h = w.spawnSquad(0, 'jp_yoshitsune', { x: 100, z: 100 }, 0);
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 110, z: 100 }, 0);
    const foe = w.spawnSquad(1, 'en_lionheart', { x: 150, z: 100 }, 0);
    expect(selectedHero(w, [sq.id], 0)).toBeNull();
    expect(selectedHero(w, [sq.id, h.id], 0)).toBe(h);
    expect(selectedHero(w, [foe.id], 0)).toBeNull();
    const def = heroAbilityOf('jp_yoshitsune')!;
    const v = heroView(w, h)!;
    expect(v.name).toBe(def.name);
    expect(v.reason).toBe('');
    expect(v.left).toBe(0);
    expect(v.help).toContain('Cooldown');
    expect(castHeroAbility(w, h)).toBe(true);
    const after = heroView(w, h)!;
    expect(after.left).toBeGreaterThan(def.cooldown - 1);
    expect(after.reason).toMatch(/^Ready in /);
  });

  it('draws a crown badge for heroes and the line badge for elite squads', () => {
    expect(glyphOf(getUnitType('en_lionheart'))).toBe('hero');
    expect(glyphOf(getUnitType('en_templar'))).toBe('heavyCav');
    expect(glyphOf(getUnitType('jp_iga_shinobi'))).toBe('shock');
  });
});
