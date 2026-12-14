// Panel keys for every build menu button (docs/TECH.md section 30): the 12 letters keep their order, 4 keys
// beside the letter block follow, each routes to the panels, has a key cap, and none is a speed, camera,
// order or group key.

import { describe, expect, it } from 'vitest';
import { routeKey, type KeyMods } from '../../src/input/hotkeys';
import { keyLabel, PANEL_KEYS, UiState } from '../../src/input/UiState';
import { BUILD_ORDER } from '../../src/ui/BuildMenu';

const mods = (over: Partial<KeyMods> = {}): KeyMods => ({ ctrl: false, shift: false, alt: false, repeat: false, numpadShift: false, ...over });

/** The panel letters before the last round, in button order: they keep their buttons. */
const OLD_KEYS = ['KeyZ', 'KeyX', 'KeyC', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyJ', 'KeyK', 'KeyL', 'KeyN'];

describe('panel keys', () => {
  it('give every one of the 17 keyed build menu buttons a key and keep the old letters in place', () => {
    // Play-test round 10b: the Forge is the 18th button, mouse only (the keys after the House's belong to other panels).
    expect(BUILD_ORDER.length).toBe(18);
    expect(BUILD_ORDER.filter((t) => t !== 'forge').length).toBe(17);
    expect(PANEL_KEYS.length).toBeGreaterThanOrEqual(17);
    expect(PANEL_KEYS.slice(0, OLD_KEYS.length)).toEqual(OLD_KEYS);
    expect(new Set(PANEL_KEYS).size).toBe(PANEL_KEYS.length);
  });

  it('route to the panels and show a key cap', () => {
    for (const code of PANEL_KEYS) {
      // Letters have no browser default; the keys beside them do in some browsers (Quick Find).
      expect(routeKey(code, mods(), false)).toEqual({ action: 'panel', prevent: !code.startsWith('Key'), n: 0 });
      expect(routeKey(code, mods({ ctrl: true }), false).action).toBe('none');
      expect(routeKey(code, mods({ repeat: true }), false).action).toBe('none');
      expect(keyLabel(code)).toHaveLength(1);
    }
    expect(keyLabel('BracketLeft')).toBe('[');
    expect(keyLabel('Semicolon')).toBe(';');
    expect(keyLabel('Quote')).toBe("'");
    expect(keyLabel('Backslash')).toBe('\\');
    expect(keyLabel('KeyN')).toBe('N');
    expect(keyLabel('Enter')).toBe('Enter');
  });

  it('never take a speed, camera, order, idle, group or audio key', () => {
    const taken = [
      'Equal',
      'Minus',
      'NumpadAdd',
      'NumpadSubtract',
      // These type + or - on common European layouts (the shell's speed keys read the typed character).
      'BracketRight',
      'Slash',
      'KeyP',
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyQ',
      'KeyE',
      'KeyH',
      'KeyF',
      'KeyR',
      'KeyG',
      'KeyV',
      'KeyB',
      'KeyM',
      'Comma',
      'Period',
      'Space',
      'Tab',
      'Backspace',
      'Enter',
      'Home',
    ];
    for (const code of PANEL_KEYS) expect(taken).not.toContain(code);
    for (const code of PANEL_KEYS) expect(code.startsWith('Digit') || code.startsWith('Numpad')).toBe(false);
  });

  it('leave a key that types + or - to the game speed (Portuguese and Dutch layouts)', () => {
    // Portuguese: the key beside P types +; Dutch: the key beside L does.
    expect(routeKey('BracketLeft', mods({ key: '+' }), false)).toEqual({ action: 'none', prevent: false, n: 0 });
    expect(routeKey('Semicolon', mods({ key: '+' }), false)).toEqual({ action: 'none', prevent: false, n: 0 });
    expect(routeKey('Quote', mods({ key: '-' }), false).action).toBe('none');
    // The same keys typing anything else stay panel keys.
    expect(routeKey('BracketLeft', mods({ key: '[' }), false)).toEqual({ action: 'panel', prevent: true, n: 0 });
    expect(routeKey('Semicolon', mods({ key: 'ö' }), false).action).toBe('panel');
    expect(routeKey('KeyZ', mods({ key: 'z' }), false)).toEqual({ action: 'panel', prevent: false, n: 0 });
  });

  it('run the open build menu first for the new keys too', () => {
    const ui = new UiState();
    const got: string[] = [];
    ui.setHotkeys('squads', new Map([['Backslash', () => got.push('squad')]]));
    ui.setHotkeys('build', new Map([['Backslash', () => got.push('build')]]));
    expect(ui.runHotkey('Backslash', false)).toBe(true);
    ui.setHotkeys('build', null);
    expect(ui.runHotkey('Backslash', false)).toBe(true);
    expect(got).toEqual(['build', 'squad']);
  });
});
