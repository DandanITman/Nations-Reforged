// Menu side of saves (docs/TECH.md section 17): save names, summaries, dates and the replay card's
// percent.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { percentText } from '../src/menu/ReplayOverlay';
import { AUTOSAVE_NAME, cleanSaveName, makeSave, placeName, SAVE_NAME_MAX, savedAtText, slotOutdated, suggestName } from '../src/save';
import { SIM_DT } from '../src/sim/World';

const OPTIONS: GameOptions = {
  seed: 77,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'twinRivers', size: 'small' },
  players: [
    { id: 0, name: 'Ann', nation: 'england', color: PLAYER_COLORS[0]!, isHuman: true },
    { id: 1, name: 'Bea', nation: 'japan', color: PLAYER_COLORS[1]!, isHuman: true },
  ],
};

describe('save names and text', () => {
  it('tidies typed names', () => {
    expect(cleanSaveName('  Siege   of\tthe north  ')).toBe('Siege of the north');
    expect(cleanSaveName('a\u0000b\u0007c')).toBe('a b c');
    expect(cleanSaveName('x'.repeat(80))).toHaveLength(SAVE_NAME_MAX);
    expect(cleanSaveName('   ')).toBe('');
  });

  it('names the place, the age and the match time', () => {
    const world = createMatch(OPTIONS).world;
    for (let i = 0; i < 1310; i++) world.step(SIM_DT);
    const place = placeName(world, OPTIONS);
    expect(place).toBe('Twin Rivers');
    expect(placeName(world, { ...OPTIONS, tutorial: 'build' }, 'Build')).toBe('Tutorial: Build');
    expect(placeName(world, { ...OPTIONS, mode: 'battle' })).toBe('Battle sandbox');
    expect(suggestName(world, place)).toBe('Twin Rivers 01:05');
    const save = makeSave({ options: OPTIONS, world, humanPlayer: 0 }, '');
    expect(save.name).toBe(AUTOSAVE_NAME);
    expect(save.summary).toBe('Twin Rivers, Ancient Age, 01:05');
  });

  it('shows dates and greys saves from other versions', () => {
    expect(savedAtText('2026-10-24T14:05:00.000Z')).not.toBe('');
    expect(savedAtText('not a date')).toBe('');
    const slot = { id: 'a', name: 'a', savedAt: '', summary: '', autosave: false };
    expect(slotOutdated(slot)).toBe(false);
    expect(slotOutdated({ ...slot, version: 0 })).toBe(true);
  });

  it('shows whole percents, 100 only when done', () => {
    expect(percentText(0)).toBe('0%');
    expect(percentText(0.426)).toBe('42%');
    expect(percentText(0.9999)).toBe('99%');
    expect(percentText(1)).toBe('100%');
    expect(percentText(Number.NaN)).toBe('0%');
    expect(percentText(7)).toBe('100%');
  });
});
