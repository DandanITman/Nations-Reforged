import { expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { isExpansion, NATIONS } from '../../src/data/nations';
import { iconFile } from '../../src/ui/iconFiles';
import { functionMark } from '../../src/ui/functionMark';

it('uses faction pictures and dedicated character art before falling back to shared vehicles', () => {
  for (const id of Object.keys(NATIONS)) expect(iconFile('factions', id)).toContain('factions/' + id + '.webp');
  for (const t of UNIT_TYPES) {
    if (!isExpansion(t.nation) || t.role === 'supply' || t.line === 'siege' || t.line === 'artillery') continue;
    expect(iconFile('units', t.id), t.id).toContain('units/' + t.id + '.webp');
  }
});

it('matches the eight corner badges to the requested roles and leaves other buildings clear', () => {
  const roles = {
    barracks:'swords', market:'scales', merchant:'scales', stable:'horseshoe', forge:'hammer',
    farm:'wheat', temple:'cross', river_fort:'river', siege_works:'catapult',
  };
  for (const id of Object.keys(roles) as (keyof typeof roles)[]) expect(functionMark(id)).toContain('data-role="' + roles[id] + '"');
  expect(functionMark('house')).toBe('');
  expect(functionMark('library')).toBe('');
});
