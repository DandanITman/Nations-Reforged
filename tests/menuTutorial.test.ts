// The main menu's Tutorial page (docs/TECH.md section 29): a tutorial starts with its id, the session's
// debug flag and the tutorial module's match options.

import { describe, expect, it } from 'vitest';
import { tutorialStart } from '../src/menu/TutorialList';

describe('tutorial start', () => {
  it('starts a tutorial with its id and the debug flag', () => {
    const o = tutorialStart('command', true);
    expect(o.tutorial).toBe('command');
    expect(o.debug).toBe(true);
    expect(o.mode).toBe('skirmish');
    expect(o.players !== undefined && o.players.length >= 1).toBe(true);
    expect(o.players![0]!.isHuman).toBe(true);
    expect(tutorialStart('build', false).debug).toBe(false);
  });
});
