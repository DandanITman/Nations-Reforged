import { describe, expect, it } from 'vitest';
import { digitOf, routeKey, type KeyMods } from '../../src/input/hotkeys';
import { PANEL_KEYS } from '../../src/input/UiState';

const mods = (over: Partial<KeyMods> = {}): KeyMods => ({ ctrl: false, shift: false, alt: false, repeat: false, numpadShift: false, ...over });

describe('hotkey routing', () => {
  it('saves and recalls control groups with digits, Ctrl or Shift saving', () => {
    expect(digitOf('Digit3')).toBe(3);
    expect(digitOf('Numpad9')).toBe(9);
    expect(digitOf('Digit0')).toBe(0);
    expect(routeKey('Digit4', mods(), false)).toEqual({ action: 'recallGroup', prevent: true, n: 4 });
    expect(routeKey('Digit4', mods({ ctrl: true }), false).action).toBe('saveGroup');
    expect(routeKey('Digit4', mods({ shift: true }), false).action).toBe('saveGroup');
    expect(routeKey('Numpad4', mods({ numpadShift: true }), false).action).toBe('saveGroup');
    // Alt + digit is left to the browser; a held digit does nothing more.
    expect(routeKey('Digit4', mods({ alt: true }), false)).toEqual({ action: 'none', prevent: false, n: 0 });
    expect(routeKey('Digit4', mods({ repeat: true }), false)).toEqual({ action: 'none', prevent: true, n: 0 });
  });

  it('routes the GDD 17 keys: Ctrl + A military, comma idle military, Backspace last alert, Home cities', () => {
    expect(routeKey('KeyA', mods({ ctrl: true }), false)).toEqual({ action: 'selectMilitary', prevent: true, n: 0 });
    // A alone pans the camera (RTSCamera); the controller leaves it be.
    expect(routeKey('KeyA', mods(), false).action).toBe('none');
    expect(routeKey('Comma', mods(), false).action).toBe('nextIdleMilitary');
    expect(routeKey('Comma', mods({ ctrl: true }), false).action).toBe('allIdleMilitary');
    expect(routeKey('Period', mods(), false).action).toBe('nextIdleCitizen');
    expect(routeKey('Period', mods({ ctrl: true }), false).action).toBe('allIdleCitizens');
    expect(routeKey('Backspace', mods(), false)).toEqual({ action: 'lastAlert', prevent: true, n: 0 });
    expect(routeKey('Home', mods(), false)).toEqual({ action: 'cycleCity', prevent: true, n: 0 });
    expect(routeKey('Home', mods({ repeat: true }), false).action).toBe('none');
    expect(routeKey('Enter', mods(), false).action).toBe('finishTool');
    expect(routeKey('NumpadEnter', mods(), false).action).toBe('finishTool');
  });

  it('keeps every older key and leaves pause and speed to the game shell', () => {
    expect(routeKey('KeyH', mods(), false).action).toBe('stop');
    expect(routeKey('KeyF', mods(), false).action).toBe('formation');
    expect(routeKey('KeyR', mods(), false).action).toBe('attackMove');
    expect(routeKey('KeyG', mods(), false).action).toBe('holdFire');
    expect(routeKey('KeyV', mods(), false).action).toBe('stance');
    expect(routeKey('KeyB', mods(), false).action).toBe('buildMenu');
    expect(routeKey('Space', mods(), false).action).toBe('focusSelection');
    expect(routeKey('Escape', mods(), false)).toEqual({ action: 'escape', prevent: false, n: 0 });
    expect(routeKey('Tab', mods(), false)).toEqual({ action: 'none', prevent: true, n: 0 });
    for (const code of ['KeyP', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract']) {
      expect(routeKey(code, mods(), false)).toEqual({ action: 'none', prevent: false, n: 0 });
    }
    expect(PANEL_KEYS).not.toContain('KeyP');
  });

  it('gives panel letters to the panels and Q and E to a building ghost', () => {
    for (const code of PANEL_KEYS) expect(routeKey(code, mods(), false).action).toBe('panel');
    expect(routeKey('KeyZ', mods({ ctrl: true }), false).action).toBe('none');
    expect(routeKey('KeyQ', mods(), true)).toEqual({ action: 'rotateGhost', prevent: true, n: 1 });
    expect(routeKey('KeyE', mods(), true)).toEqual({ action: 'rotateGhost', prevent: true, n: -1 });
    expect(routeKey('KeyQ', mods(), false).action).toBe('none');
  });

  it('swallows Alt + order letters so no browser menu opens', () => {
    expect(routeKey('KeyH', mods({ alt: true }), false)).toEqual({ action: 'none', prevent: true, n: 0 });
    expect(routeKey('KeyR', mods({ alt: true }), false)).toEqual({ action: 'none', prevent: true, n: 0 });
    expect(routeKey('KeyZ', mods({ alt: true }), false)).toEqual({ action: 'none', prevent: false, n: 0 });
    expect(routeKey('AltLeft', mods({ alt: true }), false)).toEqual({ action: 'none', prevent: true, n: 0 });
  });
});
