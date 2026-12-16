import { expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { isExpansion, NATIONS } from '../../src/data/nations';
import { factionPicker } from '../../src/menu/factionPicker';
import { NATION_ORDER } from '../../src/menu/lobby';
import { iconFile } from '../../src/ui/iconFiles';
import { functionMark } from '../../src/ui/functionMark';
import { type FakeEl, installFakeDom } from './fakeDom';

it('shows exactly one matching nation crest in the selector and each choice', () => {
  installFakeDom();
  const picker = factionPicker('inca', 1, () => {}) as unknown as FakeEl;
  const choices = picker.find('rw-faction-choice');
  expect(choices.map(choice => choice.dataset.nation)).toEqual(NATION_ORDER);
  expect(choices).toHaveLength(Object.keys(NATIONS).length);
  const checkCrest = (button: FakeEl, id: string) => {
    const url = iconFile('nations', id);
    expect(url, id).toContain('nations/' + id + '.webp');
    const children = button.all();
    const images = children.filter(child => child.tagName === 'IMG' || child.innerHTML.includes('<img'));
    expect(images, id).toHaveLength(1);
    expect(images[0]!.innerHTML).toContain(url);
  };
  checkCrest(picker.find('rw-setup-nation')[0]!, 'inca');
  choices.forEach((choice, i) => checkCrest(choice, NATION_ORDER[i]!));
});

it('uses dedicated character art before falling back to shared vehicles', () => {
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
