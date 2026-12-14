import { describe, expect, it } from 'vitest';
import { tipParts } from '../../src/ui/tipText';

describe('HUD tooltip parts', () => {
  it('splits the name at the first colon and keeps the key cap', () => {
    const p = tipParts('Stop: the squads halt where they are.', 'H', false, false);
    expect(p).toEqual({ name: 'Stop', key: 'H', lines: ['the squads halt where they are.'], reason: '', tone: '' });
  });

  it('takes the last line as the reason of a greyed button', () => {
    const p = tipParts('Dig In: builds field defenses.\nClick, then click the ground.\nSelect military squads first', 'Z', true, false);
    expect(p.name).toBe('Dig In');
    expect(p.lines).toEqual(['builds field defenses.', 'Click, then click the ground.']);
    expect(p.reason).toBe('Select military squads first');
    expect(p.tone).toBe('bad');
  });

  it('shows a warning in its own tone and leaves a single line alone', () => {
    expect(tipParts('Ashigaru: 50 Food.\nPopulation is full', '', false, true)).toMatchObject({ reason: 'Population is full', tone: 'warn' });
    expect(tipParts('Give one order to every army', '', true, false)).toMatchObject({
      name: 'Give one order to every army',
      lines: [],
      reason: '',
      tone: '',
    });
  });

  it('does not split at a colon past 40 characters, and drops a repeated key from the name', () => {
    const long = 'A very long first line that goes on and on: then a colon';
    expect(tipParts(long, '', false, false).name).toBe(long);
    expect(tipParts('Attack Move (R): click the ground.', 'R', false, false).name).toBe('Attack Move');
  });
});
